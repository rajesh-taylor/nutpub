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
    sql("DELETE FROM places WHERE pass = ? AND kind = 'home' AND coins IS NULL", pass), sql('DELETE FROM kv WHERE key = ?', COMING + pass)];
}

// ---- A minute on its way (fz01a). Its sats are the artist's the moment the mint makes them, so a whole show priced, or paid for, before the
// NutPub has heard of them is paid past its price: 510 sats for 500 (two-tabs, 1 Jan). So asking for a minute is marked, and the whole show
// waits for that minute, COMING_MS at most: most are asked for and here within a second, and one never paid holds nobody up for longer.
// The mark goes down before the place is looked at, and a place's coins are only kept where there's no mark (places.js): one of the two
// always sees the other.
const COMING = 'minute:';
const COMING_MS = 8000;
export const notComing = { text: `NOT EXISTS (SELECT 1 FROM kv WHERE key = '${COMING}' || ? AND CAST(value AS INTEGER) > ?)`, values: (pass) => [pass, Date.now() - COMING_MS] };
// wholeHere, for a minute that's being asked for: marked, and let go of again if it isn't to be paid.
export async function minuteAsked(show, pass) {
  if (!sellsBoth(show) || !show.online?.price) return '';
  await run('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', COMING + pass, String(Date.now()));
  const whole = await wholeHere(show, pass);
  if (whole) await run('DELETE FROM kv WHERE key = ?', COMING + pass);
  return whole;
}
// The payment for a minute, sent. One asked for before the card payment was being made (its mark is still there) is let in, and that payment is
// then stopped and priced again (cardticket.js): turned away, its sats would be the artist's and count for nothing.
export async function minuteSent(show, pass) {
  const whole = await wholeHere(show, pass);
  if (whole !== 'paying' || (await placeOf(pass))?.coins) return whole;
  return (await one(`SELECT 1 AS x WHERE ${notComing.text}`, ...notComing.values(pass))) ? whole : '';
}
export async function minuteHere(show, pass) {
  if (!sellsBoth(show)) return;
  for (let i = 0; i < COMING_MS / 200 && !(await one(`SELECT 1 AS x WHERE ${notComing.text}`, ...notComing.values(pass))); i += 1) await new Promise((ok) => setTimeout(ok, 200));
}
// A minute whose signal went, sent late while the night's still on (/api/late): it counts as any other, without being watched.
export async function lateSql(show, pass, sats) {
  return [sql('INSERT INTO live_paid (pass, until, sats) SELECT id, 0, ? FROM passes WHERE id = ? ON CONFLICT(pass) DO UPDATE SET sats = sats + excluded.sats', sats, pass), ...(await wholeSql(show, pass))];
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
// Any ticket at all, and the room's: what was told to whoever bought one stays too (or01c). Values: now, in ms.
const OUT = (room) => `(EXISTS (SELECT 1 FROM tickets${room ? " WHERE kind = 'room'" : ''}) OR EXISTS (SELECT 1 FROM places WHERE ${room ? "kind = 'room' AND " : ''}(until > ? OR coins IS NOT NULL)))`;
// Values: the night's start.
const MINUTES_OUT = '(EXISTS (SELECT 1 FROM live_paid) OR EXISTS (SELECT 1 FROM paid WHERE at >= ?))';
export async function waysOut(show) {
  if (demoGig(show)) return { whole: false, minutes: false, any: false, room: false };
  const at = Date.now(), r = await one(`SELECT ${WHOLE_OUT} AS whole, ${MINUTES_OUT} AS minutes, ${OUT()} AS anybody, ${OUT(true)} AS room`, at, await from(), at, at);
  return { whole: !!r.whole, minutes: !!r.minutes, any: !!r.anybody, room: !!r.room };
}
// The same, inside the statement that saves the gig. whole, minutes: that way is being taken off sale; any, room: something everybody with a
// ticket, or one for the room, was told. The words and their values.
export const stillNobody = async ({ whole, minutes, any = false, room = false }) => { const at = Date.now(); return { text: `(? OR NOT ${WHOLE_OUT}) AND (? OR NOT ${MINUTES_OUT}) AND (? OR NOT ${OUT()}) AND (? OR NOT ${OUT(true)})`, values: [whole ? 0 : 1, at, minutes ? 0 : 1, await from(), any ? 0 : 1, at, room ? 0 : 1, at] }; };
