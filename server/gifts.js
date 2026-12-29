// Tips for the chat (session as01c, Rajesh 27 Dec): the artist sets some aside, paid once; they, their producer or the main mod
// leave 5 to 20 for the chat with one press; each fan takes one a time, and it's a tip to the artist like any other.
//
// The coin: each one is a payment of its own of 210 sats, with the ordinary tip's lock (gate.js: the artist's key, no end, no
// refund key). The artist pays and the artist is paid, so "back" needs no other key: it's theirs to collect either way. Nothing
// here signs, encrypts or makes a key, and this server can't spend one. The NutPub's own (np01) can't use this lock: whoever
// pays for those isn't the artist, so an unused one would need a way back to the NutPub.
//
// Each stays one row of `locked` from start to finish, its `kind` saying where it is, so no coin is ever copied, in two places or
// in none: 'aside' (set aside) → 'left' (in the chat, `round`: which time) → 'tip' (a fan took it), or 'back' (nobody did). `gift`:
// 'artist', for good, so Takings can tell it from new money. gift_takers holds one line a fan a time.
import { one, all, sql, batch, kv } from './db.js';
import { json, body, now, randomHex } from './http.js';
import { cashuGate, kept, gigNow } from './gate.js';
import { rateKept } from './rate.js';
import { current, currentShow, showOf, gigOver, calledOff, stageNow, ukDate } from './shows.js';
import { addMessage, messageSql, noGuestLinks } from './messages.js';
import { noBadWords } from './wordlist.js';
import { modOf } from './mods.js';
import { GIFT, LEAST_LEFT, MOST_LEFT, MOST_ASIDE, saidLeft } from '../client/gift-words.js';

const nameOf = async (c) => (await showOf(c)).artist || 'the artist';
const over = async (settled) => !!calledOff(settled) || (await stageNow(settled.show)) === 'closed' || gigOver(settled);

// Room or home, for a tip (kp01): as their ticket says; with none, home, unless the gig isn't streamed.
export const tipFrom = async (c) => (await one('SELECT kind FROM tickets WHERE pass = ?', c.pass))?.kind || ((await showOf(c)).stream.mode === 'off' ? 'room' : 'home');

// How many are set aside, and how many are left of the ones in the chat now. Numbers only: nothing about who took one.
export async function giftsNow(c) {
  const [n, open] = await Promise.all([one("SELECT COUNT(*) AS n FROM locked WHERE kind = 'aside'"), one("SELECT round, COUNT(*) AS n FROM locked WHERE kind = 'left' GROUP BY round")]);
  const took = open ? (await one('SELECT COUNT(*) AS n FROM gift_takers WHERE round = ?', open.round)).n : 0;
  return { aside: n.n, left: open?.n || 0, of: open ? open.n + took : 0, sats: GIFT, on: await nameOf(c), over: await gigOver(await current(c)) }; // over: they're the artist's again, by the same rule as giftsBackIfOver
}
// The chat's news for one phone: the ones left now, until it has had one.
export async function giftFor(c, pass) {
  if (!pass) return null;
  const row = await one("SELECT round FROM locked WHERE kind = 'left' AND NOT EXISTS (SELECT 1 FROM gift_takers t WHERE t.round = locked.round AND t.pass = ?) LIMIT 1", pass);
  return row && { round: row.round, sats: GIFT, on: await nameOf(c) };
}

// Back to the artist: they wait on Takings with the rest. In one step each, so one being left or taken at that moment is one or
// the other. all: those left in the chat too, which is never before the show ends.
const backNow = async (all_) => sql(`UPDATE locked SET kind = 'back', round = NULL, at = ?, gig = ? WHERE kind ${all_ ? "IN ('aside', 'left')" : "= 'aside'"}`, now(), await gigNow()).run();
export const giftsBack = () => backNow(true);
// Asked whenever the money is looked at or the gig is cleared, not at the press of End night: one pressed by mistake is opened again.
export async function giftsBackIfOver() {
  if (!(await one("SELECT 1 AS x FROM locked WHERE kind IN ('aside', 'left') LIMIT 1"))) return;
  if (await gigOver(await currentShow())) await giftsBack(); // a postponed one isn't
}
// The gig has moved to another night: those in the chat are set aside again.
export const giftsWait = () => sql("UPDATE locked SET kind = 'aside', round = NULL WHERE kind = 'left'");

async function leave(c) {
  const n = (await body(c))?.n;
  if (!Number.isInteger(n) || n < LEAST_LEFT || n > MOST_LEFT || n % LEAST_LEFT) return json({ error: 'how_many', detail: `${LEAST_LEFT} to ${MOST_LEFT}, in fives.` }, 400);
  const settled = await current(c);
  if (await over(settled)) return json({ error: 'over', detail: 'The show is over.' }, 409);
  if ((await stageNow(settled.show)) === 'doors' && settled.show.date !== ukDate()) return json({ error: 'not_yet', detail: 'Leave them on the night.' }, 409);
  // One statement: none while some are still in the chat, and all n of them or none.
  const round = randomHex(8);
  const left = await all(`UPDATE locked SET kind = 'left', round = ?1 WHERE id IN (SELECT id FROM locked WHERE kind = 'aside' ORDER BY id LIMIT ?2)
    AND NOT EXISTS (SELECT 1 FROM locked WHERE kind = 'left') AND (SELECT COUNT(*) FROM locked WHERE kind = 'aside') >= ?2 RETURNING id`, round, n);
  const is = await giftsNow(c);
  if (!left.length) return is.left ? json({ error: 'already', detail: `${is.left} are still in the chat.`, gifts: is }, 409) : json({ error: 'too_many', detail: is.aside ? `${is.aside} set aside.` : 'None set aside.', gifts: is }, 409);
  await addMessage(null, saidLeft(n), 0, { name: await nameOf(c) }, null, 0, is.on);
  console.log(`gifts: ${n} left`);
  return json({ ...is, gifts: is });
}

export function mountGifts(route, admin, crew, pass) {
  // One set aside: its own 402, always 210, from the artist's wallet in their browser (client/asides.js), one after another. What
  // the mint charged for it comes with it, for the receipt: the artist's own number about their own money.
  const fee = (c) => { const n = Number(c.req.headers.get('X-Mint-Fee')); return Number.isInteger(n) && n > 0 && n <= 64 ? n : 0; };
  route('GET', '/api/admin/gifts/pay', admin, async (c) => {
    if (c.req.headers.get('X-Cashu')) return null; // paid already: locked to the artist, so never turned away
    if (await over(await current(c))) return json({ error: 'over', detail: 'The show is over.' }, 409);
    return (await giftsNow(c)).aside < MOST_ASIDE ? null : json({ error: 'enough', detail: `${MOST_ASIDE} set aside is the most.` }, 409);
  }, cashuGate(() => GIFT, () => 'A tip for the chat', { lockTo: () => kv.get('artistKey'), kind: 'aside', gift: () => 'artist',
    grant: (c) => [sql('UPDATE locked SET fee = ? WHERE id = (SELECT MAX(id) FROM locked)', fee(c))] }),
  async (c) => json(await giftsNow(c)));

  route('GET', '/api/admin/gifts', crew, async (c) => json(await giftsNow(c)));
  route('POST', '/api/admin/gifts/leave', crew, leave);
  route('POST', '/api/admin/gifts/back', admin, async (c) => { await backNow(false); return json(await giftsNow(c)); });
  route('POST', '/api/mod/gifts/leave', async (c) => {
    const m = await modOf(c);
    if (!m) return json({ error: 'not_mod', detail: 'You’re no longer a mod on this gig.' }, 403);
    return m.main ? null : json({ error: 'not_main', detail: 'Only the main mod can leave tips.' }, 403);
  }, leave);

  // ---- A fan takes one. The line that says so, the tip and its words in the chat are one step: all of it, or none.
  const text = async (c) => { const t = (await body(c))?.text; return typeof t === 'string' ? t : ''; };
  const gone = () => json({ error: 'gone', detail: 'They’ve all gone.' }, 410);
  route('POST', '/api/gift', pass, noGuestLinks(text), noBadWords(text), async (c) => {
    const round = (await body(c))?.round;
    if (!/^[0-9a-f]{16}$/.test(typeof round === 'string' ? round : '')) return gone();
    const had = () => one('SELECT 1 AS x FROM gift_takers WHERE round = ? AND pass = ?', round, c.pass);
    const again = () => json({ tipped: GIFT, again: true }); // twice, two tabs, a reload: it went the first time
    if (await had()) return again();
    if (await over(await current(c))) return gone();
    const at = now(), k = kept({ sats: GIFT, rate: await rateKept(), place: await tipFrom(c), gig: await gigNow() });
    try {
      await batch([
        // None left: no number to put here, and the whole of it is undone. Had one: the same fan and time can't be in twice.
        sql("INSERT INTO gift_takers (round, pass, locked, at) VALUES (?1, ?2, (SELECT MIN(id) FROM locked WHERE kind = 'left' AND round = ?1), ?3)", round, c.pass, at),
        sql("UPDATE locked SET kind = 'tip', at = ?, pence = ?, price = ?, price_at = ?, place = ?, gig = ? WHERE id = (SELECT locked FROM gift_takers WHERE round = ? AND pass = ?)", at, k.pence, k.price, k.price_at, k.place, k.gig, round, c.pass),
        await messageSql(c.pass, await text(c), GIFT, await modOf(c), null, 0, await nameOf(c)),
      ]);
    } catch (e) {
      if (!/UNIQUE|NOT NULL|constraint/i.test(String(e.message))) throw e;
      return (await had()) ? again() : gone();
    }
    return json({ tipped: GIFT });
  });
}
