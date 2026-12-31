// The whole show and the minutes, on a gig that sells both (session ww01; the rules: client/ways.js). The minutes count towards the whole
// show: at its price they stop, and it's a Watch online ticket like any other, so every rule about tickets holds with nothing added.
// Bought halfway, what's been paid comes off. While it's being paid for, no minute is charged, so nothing is ever paid twice.
import { one, sql, run, kv } from './db.js';
import { json, now, randomHex } from './http.js';
import { sellsBoth } from '../client/ways.js';
import { hasTicket } from './tickets.js';
import { placeOf, settlePlaces, ASKED_MS } from './places.js';
import { settleCards } from './cardticket.js';
import { demoGig } from './onsale.js';

// The sats a browser has paid for minutes on this gig: a live stream's, and a film's ten seconds. Values: pass, pass, the night's start.
const PAID = '(COALESCE((SELECT sats FROM live_paid WHERE pass = ?), 0) + COALESCE((SELECT SUM(sats) FROM paid WHERE pass = ? AND at >= ?), 0))';
const from = () => kv.get('nightStart', '');
export const paidSoFar = async (pass) => (await one(`SELECT ${PAID} AS n`, pass, pass, await from())).n;
// What's been paid, where it counts: on a gig that sells both.
export const towards = async (show, pass) => (sellsBoth(show) && show.online?.price ? paidSoFar(pass) : 0);

// Kept with a minute's payment (gate.js grant): its ticket, once the minutes come to the whole show's price; and a price asked for the
// whole show before this minute was paid is asked again, as less is left.
export async function wholeSql(show, pass) {
  if (!sellsBoth(show) || !show.online?.price) return [];
  return [sql(`INSERT OR IGNORE INTO tickets (pass, sats, at, kind, code) SELECT ?, 0, ?, 'home', ? WHERE ${PAID} >= ?`, pass, now(), randomHex(12), pass, pass, await from(), show.online.price),
    sql("DELETE FROM places WHERE pass = ? AND kind = 'home' AND coins IS NULL", pass)];
}

// Before a minute is asked for, or the whole show sold: 'in', it's theirs already (its price came down under what they've paid, or a
// payment this browser never heard the end of went through); 'paying', it's being paid for just now; or '' to go on.
export async function wholeHere(show, pass) {
  if (!sellsBoth(show) || !show.online?.price) return '';
  if ((await paidSoFar(pass)) >= show.online.price) { await run("INSERT OR IGNORE INTO tickets (pass, sats, at, kind, code) VALUES (?, 0, ?, 'home', ?)", pass, now(), randomHex(12)); return 'in'; }
  const p = await placeOf(pass);
  if (p?.kind === 'home' && p.coins) {
    await settlePlaces({ pass });
    if (await hasTicket(pass)) return 'in';
    if ((await placeOf(pass))?.coins) return 'paying';
  }
  const card = await one("SELECT json_extract(value, '$.at') AS at FROM kv WHERE key LIKE 'cardTicket:%' AND json_extract(value, '$.back') IS NULL AND json_extract(value, '$.kind') = 'home' AND json_extract(value, '$.pass') = ? ORDER BY 1 DESC", pass);
  if (!card) return '';
  if (Date.now() - Date.parse(card.at) < ASKED_MS) return 'paying';
  try { await settleCards(pass); } catch { return 'paying'; } // Stripe can't say: nobody pays twice
  return (await hasTicket(pass)) ? 'in' : '';
}
export const PAYING = { error: 'paying', detail: 'Your ticket is being paid for.' };
export const paying = () => json(PAYING, 409);

// ---- Neither way comes off sale once somebody has it (shows.js saveShow). A Demo's hold nothing, as its tickets don't.
// Values: now, in ms. Somebody asked for the price, or whose payment is on its way, counts: their ticket is as good as sold.
const WHOLE_OUT = "(EXISTS (SELECT 1 FROM tickets WHERE kind = 'home') OR EXISTS (SELECT 1 FROM places WHERE kind = 'home' AND (until > ? OR coins IS NOT NULL)))";
// Values: the night's start.
const MINUTES_OUT = '(EXISTS (SELECT 1 FROM live_paid) OR EXISTS (SELECT 1 FROM paid WHERE at >= ?))';
export async function waysOut(show) {
  if (demoGig(show)) return { whole: false, minutes: false };
  const r = await one(`SELECT ${WHOLE_OUT} AS whole, ${MINUTES_OUT} AS minutes`, Date.now(), await from());
  return { whole: !!r.whole, minutes: !!r.minutes };
}
// The same, inside the statement that saves the gig. whole, minutes: that way is being taken off sale. The words and their values.
export const stillNobody = async ({ whole, minutes }) => ({ text: `(? OR NOT ${WHOLE_OUT}) AND (? OR NOT ${MINUTES_OUT})`, values: [whole ? 0 : 1, Date.now(), minutes ? 0 : 1, await from()] });
