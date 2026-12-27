// What an invited artist's stage may sell (fr01, Rajesh 25 Dec): for now only a free ticket for the room goes on sale for
// real. A priced ticket, a live stream and tips all work there, so the artist can try them, and each is a Demo: test sats
// from the test mint, the demo card on the NutPub's demo account, a film in place of the stream, and a ticket no door lets
// in. Held here, on the server, whatever a page says.
//
// One switch for each stage, off: the Worker's own secret PAID_STAGES, the stages' addresses with commas between
// (npx wrangler secret put PAID_STAGES). No page and no address of the site writes it, so an artist, a producer or a mod
// can't. On, a stage still sells for real only with real money: its own mint (its invite's), and Stripe's live keys.
//
// A gig already on sale for real stays so to its end, whatever changes meanwhile. Longy's own stage, the judges' gigs, the
// practice stages and the demos at /try aren't invited stages: all of this passes them by.
import { getTokenMetadata } from '@cashu/cashu-ts';
import { one, all, run, sql, batch, kv, stageDb } from './db.js';
import { PAID_STAGES } from './config.js';
import { currentShow, calledOff, ukDate, keepOldKey } from './shows.js';
import { makeGigKey } from './blind.js';
import { isFree } from '../client/ticketview.js';

export const paidOn = () => !!stageDb()?.kept && !!stageDb().mint && PAID_STAGES.has(stageDb().id);
// Only free tickets for real here. Until a request has looked (holdFree), an invited stage is held.
export const held = () => !!stageDb()?.kept && !paidOn() && !stageDb().asBefore;
// This gig is a Demo: not a free one, on a stage held to free ones.
export const demoGig = (show) => held() && !isFree(show);

const forSale = (show) => (show.ticket.on && !show.ticket.free && !!(show.ticket.price || show.ticket.fiat)) || show.stream.mode !== 'off';
// Before anything else is asked of an invited stage (app.js serve, stage.js). The gig's key says which kind of gig it signs
// for, a Demo or a real one, and is changed here when the gig changes, so nothing of a Demo is ever counted in a real gig.
export async function holdFree() {
  const st = stageDb();
  if (!st?.kept) return;
  const settled = await currentShow(), { show } = settled;
  let key = await kv.get('gigKey');
  // A stage from before this rule, the first time: a priced gig on sale then is real to its end (its key says which gig).
  let before = await kv.get('soldBefore', null);
  if (before === null) {
    const on = !paidOn() && !isFree(show) && forSale(show) && show.date >= ukDate() && !calledOff(settled);
    if (on && !key?.priv) key = await kv.set('gigKey', makeGigKey());
    before = await kv.set('soldBefore', on ? key.id : '');
  }
  const real = !!key?.priv && !key.demo && !isFree(show);
  // Sold for real, then switched off: whoever paid has a real ticket.
  st.asBefore = real && (before === key.id || !!(await one(`SELECT 1 AS x WHERE EXISTS (SELECT 1 FROM tickets) OR EXISTS (SELECT 1 FROM places WHERE coins IS NOT NULL)`)));
  if (key?.demo && !demoGig(show)) await demoOver(key);
  else if (real && demoGig(show)) await run("DELETE FROM kv WHERE key = 'gigKey'"); // a free gig, given a price before anyone had a ticket
  // Switched on: test sats and demo card tips left from before aren't the artist's takings.
  if (held()) { if (!(await kv.get('wasHeld', false))) await kv.set('wasHeld', true); } else if (paidOn() && (await kv.get('wasHeld', false))) await testSatsOver();
}

// A Demo is over: its gig turned free, or the stage was switched on. Its tickets, its payments and its chat go; nothing in
// them was worth anything. Its key stays with the old ones, so its tickets still say Demo at the door.
const ofThisGig = async () => { const start = await kv.get('nightStart', ''); return [...['tips', 'paid', 'messages'].map((t) => sql(`DELETE FROM ${t} WHERE at >= ?`, start)), sql('DELETE FROM card_tips')]; };
async function demoOver({ id }) {
  await keepOldKey();
  await batch([...['tickets', 'places', 'blinded', 'card_tickets', 'passkeys', 'live_paid', 'door_words'].map((t) => sql(`DELETE FROM ${t}`)), ...(await ofThisGig()),
    sql('DELETE FROM locked WHERE gig = ?', id), sql('DELETE FROM moves WHERE gig = ?', id), sql("DELETE FROM kv WHERE key = 'gigKey' OR key LIKE 'cardTicket:%' OR key LIKE 'cardSaid:%'")]);
}
// Told by the mint each payment names: one from the stage's own mint is real sats, and is never touched here.
async function testSatsOver() {
  const own = (token) => { try { return String(getTokenMetadata(token).mint).replace(/\/+$/, '') === stageDb().mint; } catch { return true; } };
  const test = (await all('SELECT id, token FROM locked')).filter((r) => !own(r.token)).map((r) => r.id);
  await batch([...(await ofThisGig()), sql('DELETE FROM locked WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify(test)), sql("DELETE FROM kv WHERE key = 'wasHeld'")]);
}
