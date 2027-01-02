// A place kept for whoever is paying for a ticket in Bitcoin (session fx04). Their sats are locked to the artist before they
// reach us, with no way back, so everything that could refuse a ticket is settled first: asking the price keeps one place
// for that phone, and only then does its wallet pay. A place, never money: the NutPub holds no sat here either.
//
// Two minutes, if nothing more is heard. Just before it asks the mint, the phone tells us the coins it's about to make
// (gate.js coinsFor: locked to the artist, so knowing them spends nothing). From then on the place goes to nobody else
// until the mint has said whether it made them: made, the ticket is given here, whether or not the phone ever comes back;
// not made, nothing was paid and the place is free again.
import { one, all, run, sql } from './db.js';
import { isFull } from './rules.js';
import { json, body, now, randomHex } from './http.js';
import { coinsFor, madeFrom, takeMade } from './gate.js';
import { artistKey } from './takings.js';
import { gigKey, hasTicket, signedSql, signedFor } from './tickets.js';
import { holdPlace, half, heldUp, BUSY } from './limits.js';
import { ticketSplit, showOf } from './shows.js';
import { wholeLeft } from '../client/ways.js';
import { towards, minuteHere, notComing } from './whole.js';

export const ASKED_MS = 2 * 60_000; // from asking the price
export const PAYING_MS = 5 * 60_000; // from naming the coins; then the mint is asked
const TOLD_MS = 60 * 60_000; // the price somebody was told is theirs for this long, while Bitcoin moves (follow.js): their own wallet may take a while
const AGAIN_MS = 30_000; // the mint didn't answer: not asked again before this

const LIVE = '(until > ? OR coins IS NOT NULL)';
// Venue tickets out, and places kept for anybody but `pass`. Values: pass, now.
const TAKEN = `((SELECT COUNT(*) FROM tickets WHERE kind = 'room') + (SELECT COUNT(*) FROM places WHERE kind = 'room' AND pass != ? AND ${LIVE} AND pass NOT IN (SELECT pass FROM tickets)))`;

// "The room is full", for every ticket and every page: the venue's number (blank: no limit) against the tickets out and the
// places being paid for. pass: a fan's own place never counts against them.
export async function roomFull(show, pass = '') {
  if (!show.capacity) return false;
  const full = async () => isFull(show.capacity, (await one(`SELECT ${TAKEN} AS n`, pass, Date.now())).n);
  return (await full()) && (!(await settlePlaces()) || full());
}
// The same rule inside a ticket's own statement, so two people can't both have the last one. Values: capacity, pass, now, capacity.
export const ROOM_LEFT = `(? IS NULL OR ${TAKEN} < ?)`;

export const placeOf = (pass) => one('SELECT * FROM places WHERE pass = ?', pass);

// One place for this phone, or false: sold out. Its own place, coins and all, stays as it was.
// told: the price this phone has been told, in pounds and sats, and when first.
export async function takePlace(c, { show, kind, sats, blind = null, told = {} }) {
  const cap = kind === 'room' ? show.capacity || null : null;
  const at = Date.now();
  const { meta } = await run(`INSERT INTO places (pass, kind, sats, until, blind, gig, told, pounds, since) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${ROOM_LEFT}
    ON CONFLICT(pass) DO UPDATE SET kind = excluded.kind, sats = excluded.sats, until = excluded.until, blind = excluded.blind, gig = excluded.gig, told = excluded.told, pounds = excluded.pounds, since = excluded.since WHERE places.coins IS NULL`,
  c.pass, kind, sats, at + ASKED_MS, blind, (await gigKey()).id, told.price ?? null, told.fiat ?? null, told.since ?? null, cap, c.pass, at, cap);
  return meta.changes === 1 || !!(await placeOf(c.pass))?.coins;
}
// Somebody is about to pay, in Bitcoin or by card: everything in the way is said now, before a sat or a penny moves, and a
// place is kept. An answer to give, or null: go on. One address keeps half the places at most (limits.js).
export async function keepPlace(c, { show, kind, blind = null }) {
  const soldOut = () => json({ error: 'sold_out', detail: 'Sold out.' }, 409);
  if (kind === 'room') {
    if (await roomFull(show, c.pass)) return soldOut();
    if (show.capacity && (await holdPlace(c, Date.now() + ASKED_MS, half(show.capacity))).share) { await heldUp(c, 'places'); return json({ error: 'busy', detail: BUSY.card(60_000) }, 429); }
  }
  if (kind === 'home') await minuteHere(show, c.pass); // one on its way comes off too (fz01a)
  const told = await toldTo(c.pass, show, kind);
  const at = { ...show, [kind === 'home' ? 'online' : 'ticket']: { ...show[kind === 'home' ? 'online' : 'ticket'], price: told.price } };
  const sats = (kind === 'home' ? wholeLeft(at, await towards(show, c.pass)) : ticketSplit(at).artist) || NEVER; // less what the minutes have paid (ww01)
  return (await takePlace(c, { show, kind, sats, blind: kind === 'room' ? blind : null, told })) ? null : soldOut();
}
// The price for this phone: the one it was told first, where only Bitcoin has moved since and it's less than now's; or now's.
async function toldTo(pass, show, kind) {
  const { price, fiat, follows } = kind === 'home' ? show.online : show.ticket;
  const p = follows ? await placeOf(pass) : null;
  const same = p?.told && p.kind === kind && p.pounds === fiat && p.gig === (await gigKey()).id && Date.now() - p.since < TOLD_MS;
  return same ? { price: Math.min(p.told, price), fiat, since: p.since } : { price, fiat, since: Date.now() };
}
const NEVER = 1e12; // a gig sold by card only: no payment in sats is ever enough
// The payment is here: this phone's place, a minute more while the mint is asked about it. Null: it has none (any more).
export async function myPlace(pass, kind) {
  const at = Date.now();
  await run(`UPDATE places SET until = MAX(until, ?) WHERE pass = ? AND ${LIVE}`, at + 60_000, pass, at);
  const p = await placeOf(pass);
  return p && p.kind === kind && p.gig === (await gigKey()).id && (p.coins || p.until > at) ? p : null;
}
// The ticket for a place, as statements kept with its payment (gate.js grant). With no place there's no ticket: `at` is
// then empty, which the table refuses, and the payment with it.
export async function ticketSql({ pass, kind, sats, blind }) {
  return [sql(`INSERT INTO tickets (pass, sats, at, kind, code) VALUES (?, ?, (SELECT ? FROM places WHERE pass = ? AND ${LIVE}), ?, ?)`, pass, sats, now(), pass, Date.now(), kind, randomHex(12)),
    ...(kind === 'room' ? [await signedSql(pass, blind)] : []),
    sql('DELETE FROM places WHERE pass = ?', pass)];
}

// The places whose coins were named and then nothing more was heard: the mint is asked. pass: this one too, though its time
// isn't up. all: every one (Finish gig). How many are settled.
export async function settlePlaces({ pass = '', all: every = false } = {}) {
  const at = Date.now();
  const rows = await all(`SELECT * FROM places WHERE coins IS NOT NULL AND (until <= ? OR pass = ? OR ?) LIMIT 50`, at, pass, every ? 1 : 0);
  const gig = rows.length ? (await gigKey()).id : '';
  let done = 0;
  for (const p of rows) {
    const gone = sql('DELETE FROM places WHERE pass = ? AND coins = ?', p.pass, p.coins);
    try {
      const coins = JSON.parse(p.coins);
      const token = await madeFrom(coins);
      if (!token) {
        if (p.until <= at) { await gone.run(); done += 1; } // never made: nothing was paid
        continue;
      }
      const it = { amount: p.sats, pubkey: String(JSON.parse(coins[0].secret)[1].data).toLowerCase(), kind: 'ticket', place: p.kind, gig: p.gig };
      const ticket = p.gig === gig ? await ticketSql(p) : null; // another gig since: the payment is the artist's, its night has been
      let took = await takeMade(token, { ...it, grant: () => ticket || [gone] });
      if (took === 'refused') took = await takeMade(token, { ...it, grant: () => [gone] });
      if (took === 'reused') await gone.run();
      console.log(`place: a payment of ${p.sats} sats finished for a phone that went quiet (${ticket ? 'ticket' : 'no ticket'}, ${took})`);
      done += 1;
    } catch (e) {
      console.log(`place: not settled yet: ${String(e.message || e).slice(0, 120)}`);
      await run('UPDATE places SET until = ? WHERE pass = ? AND until <= ?', at + AGAIN_MS, p.pass, at);
    }
  }
  return done;
}

export function mountPlaces(route, pass) {
  // The coins this phone is about to have made. { coins: [{ amount, id, secret, r }] }, and `not`: the first secret of the
  // ones it named before and never had made. With no coins: it isn't paying after all, and the place is free again.
  // Another phone with the same pass, still paying: this one waits.
  route('POST', '/api/door/ticket/place', pass, async (c) => {
    const b = (await body(c)) || {};
    const inNow = async () => { const { blind } = (await one('SELECT blind FROM blinded WHERE pass = ?', c.pass)) || {}; return json({ in: true, ...(await signedFor(c.pass, blind)) }); };
    if (await hasTicket(c.pass)) return inNow();
    let p = await placeOf(c.pass);
    if (p?.coins && JSON.parse(p.coins)[0].secret !== String(b.not || '') && JSON.stringify(b.coins) !== p.coins) {
      await settlePlaces({ pass: c.pass });
      if (await hasTicket(c.pass)) return inNow();
      p = await placeOf(c.pass);
      if (p?.coins) return json({ error: 'paying', detail: 'Your Bitcoin payment is still going through.' }, 409);
    }
    if (!b.coins?.length) { if (p) { await run('DELETE FROM places WHERE pass = ?', c.pass); await holdPlace(c, 0, null); } return json({ ok: true }); }
    if (!p || (!p.coins && p.until <= Date.now())) return json({ error: 'ask_again', detail: 'Ask the price again first.' }, 409);
    const coins = await coinsFor(b.coins, { amount: p.sats, pubkey: await artistKey() }).catch(() => undefined);
    if (coins === undefined) return json({ error: 'mint_unreachable', detail: 'The mint isn’t answering.' }, 502);
    if (!coins) return json({ error: 'bad_coins', detail: 'Not a payment for this ticket.' }, 400);
    const keep = () => run(`UPDATE places SET coins = ?, until = ? WHERE pass = ? AND coins IS ? AND (kind != 'home' OR ${notComing.text})`, JSON.stringify(coins), Date.now() + PAYING_MS, c.pass, p.coins, ...notComing.values(c.pass));
    let { meta } = await keep();
    if (meta.changes !== 1 && p.kind === 'home') { // a minute on its way (whole.js): once it's here the price is less, and is asked again
      await minuteHere(await showOf(c), c.pass);
      if (!(await placeOf(c.pass))) return json({ error: 'ask_again', detail: 'Ask the price again first.' }, 409);
      ({ meta } = await keep());
    }
    if (meta.changes !== 1) return json({ error: 'paying', detail: 'Your Bitcoin payment is still going through.' }, 409);
    return json({ until: PAYING_MS });
  });
}
