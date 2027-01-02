// A ticket for the room or for watching online: bought in Bitcoin, or free, signed blind by the gig's key; and what a fan's
// phone holds. A card ticket is cardticket.js's; the door's check is door.js's. Nothing here holds a sat.
import QRCode from 'qrcode';
import { one, all, run, sql, kv, siteUrl } from './db.js';
import { cashuGate } from './gate.js';
import { makeGigKey, signBlind, isPoint, shortY } from './blind.js';
import { current, currentShow, showOf, calledOff, stageNow, barCollab, ukDate, notOpen } from './shows.js';
import { artistKey } from './takings.js';
import { json, body, now, randomHex, str } from './http.js';
import { isFree, FREE_WORDS, nightIsOver, ukTime } from '../client/ticketview.js';
import { dayToCome } from './rules.js';
import { settleCards } from './cardticket.js';
import { tryNow } from './setlist.js';
import { demoGig } from './onsale.js';
import { noStreamYet } from './live.js';
import { roomFull, keepPlace, myPlace, ticketSql, settlePlaces, mountPlaces, ROOM_LEFT } from './places.js';
import { sellsWhole, sellsBoth } from '../client/ways.js';
import { wholeHere, paidSoFar } from './whole.js';
import { pricesNow } from './follow.js';
import { takeTicket, ticketBack, holdPlace, half, heldUp, BUSY } from './limits.js';

// A Bar collab's drink (session 85c): poured once per ticket, by the ticket's fingerprint (Y, as the door's list), so
// the bar can't tell whose drink it pours either. The fan's phone finds its own in the list, as it does at the door.
const pouredList = async () => (await all('SELECT y, at FROM pours')).map((r) => [shortY(r.y), r.at]);
export const hasTicket = async (pass) => !!(await one('SELECT 1 AS x FROM tickets WHERE pass = ?', pass));
const ticketOf = (pass) => one('SELECT kind, sats, at, (SELECT COUNT(*) FROM passkeys p WHERE p.pass = t.pass) AS keys FROM tickets t WHERE pass = ?', pass); // kind: 'room' | 'home'
const siteOf = (c) => siteUrl(c);

const svg = (text) => new Response(text, { headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-cache' } });

// Tonight's gig key: made once, kept here; its private half never leaves the server. New night deletes it (shows.js),
// so the next ticket is signed by a new one and last night's tickets don't get in.
export async function gigKey() {
  const g = await kv.get('gigKey');
  if (g?.priv) return g;
  const demo = demoGig((await currentShow()).show) || !!(await tryNow()); // a Demo's tickets say so, and open no door (fr01)
  await run("INSERT OR IGNORE INTO kv (key, value) VALUES ('gigKey', ?)", JSON.stringify(makeGigKey(demo)));
  return kv.get('gigKey');
}
// The blinded ticket a phone sent with its 402 (X-Blind, a point in hex), and the gig's signature on it, kept with the
// purchase: the same phone, or its passkey on another one, rebuilds the same blinded ticket and asks again (NUT-09 style).
const blindOf = (c) => String(c.req.headers.get('X-Blind') || '').toLowerCase();
export const signedFor = async (pass, B_) => {
  const b = await one('SELECT blind, signed FROM blinded WHERE pass = ?', pass);
  return b && b.blind === B_ ? { sig: JSON.parse(b.signed) } : {};
};
export const signedSql = async (pass, B_) => sql('INSERT OR IGNORE INTO blinded (pass, blind, signed) VALUES (?, ?, ?)', pass, B_, JSON.stringify(signBlind(B_, await gigKey())));
export const keepSigned = async (pass, B_) => (await signedSql(pass, B_)).run();
// The ticket's door QR is drawn on the phone itself (viewer.js), from the ticket and its key.

// What this phone holds: its ticket, and its drink (poured once the bar has collected it). For a venue ticket: the
// blinded ticket and the gig's signature on it (useless without the 32 bytes on the phone, so a copied ticket link
// can't show the door QR), and the door's list of tickets in, in short form: the phone looks for its own there, so it
// never says which ticket is its own.
export const heldBy = async (id, c) => {
  const t = await ticketOf(id);
  const room = t?.kind === 'room';
  const b = room ? await one('SELECT blind, signed FROM blinded WHERE pass = ?', id) : null;
  const inside = room ? (await all('SELECT y, at FROM door_in')).map((r) => [shortY(r.y), r.at]) : [];
  const show = room ? await showOf(c) : null;
  // A Bar collab (session 85c): the night's pours, as the door's list, and whether the artist has told the room yet.
  const bar = room && barCollab(show) ? { poured: await pouredList(), said: await kv.get('drinkSaid', null) } : null;
  // A ticket bought by card that the artist refunded in full, in Stripe (session 81): its row in tickets went; this says why.
  const back = t ? null : await one('SELECT kind, pence FROM card_tickets WHERE pass = ? AND refunded >= pence', id);
  return { ticket: !!t, ticketKind: t?.kind ?? null, ticketSats: t?.sats ?? 0, ticketAt: t?.at ?? null, passkey: (t?.keys ?? 0) > 0,
    blind: b?.blind ?? null, sig: b ? JSON.parse(b.signed) : null, inside, ...(bar ? { bar } : {}),
    ...(back ? { refunded: `Your ${back.kind === 'home' ? 'Watch online ticket' : 'ticket'} was refunded. The money is going back to your card.`, refundedPence: back.pence } : {}) };
};

// Inside a free ticket's own statement: the gig is still free, in the room, as the ticket is written (shows.js saveShow holds
// the other end), so a price saved in the same moment never leaves a free ticket out.
const STILL_FREE = "EXISTS (SELECT 1 FROM shows WHERE id = 'current' AND json_extract(settings, '$.ticket.free') = 1 AND json_extract(settings, '$.stream.mode') = 'off')";

export function mountTickets(route, pass) {
  // ---- The door, step 1: the artist's part of the ticket. Paid already: in (a retry is safe).
  // ?as=home buys the Watch online ticket instead: its own price, and it watches the stream but isn't a way into
  // the room. A venue ticket watches from home too.
  const home = (c) => c.url.searchParams.get('as') === 'home';
  const ticketOn = async (c) => {
    const show = await showOf(c);
    if (home(c)) return sellsWhole(show) && show.online.price ? null : json({ error: 'not_ready', detail: 'No Watch online ticket on this show.' }, 409);
    if (isFree(show)) return json({ error: 'free', detail: 'This ticket is free: get it on the gig page.' }, 409);
    return show.ticket.on && show.ticket.price ? null : json({ error: 'not_ready', detail: 'No ticket price set yet.' }, 409);
  };
  // No date, no tickets, free or paid: asked before any payment, and never of somebody who has theirs.
  // Nor before the artist has opened it (Your ticket, myticket.js).
  const dated = async (c) => (notOpen(await current(c)) ? json({ error: 'not_open', detail: FREE_WORDS.notyet }, 409) : (await showOf(c)).date ? null : json({ error: 'not_ready', detail: FREE_WORDS.changed }, 409));
  const inNow = async (c) => json({ in: true, ...(await signedFor(c.pass, blindOf(c))) });
  const soldOut = () => json({ error: 'sold_out', detail: 'Sold out.' }, 409);
  // Everything that could refuse a ticket, before any payment (session fx04): the sats are the artist's the moment they're
  // paid, so asking the price keeps this phone's place (places.js), and nobody with one is refused after. A payment from a
  // phone with no place (a wallet that never asked, or asked too long ago) is looked at the same way, and not taken on a no.
  const placed = async (c) => {
    const show = await showOf(c), kind = home(c) ? 'home' : 'room', paying = !!c.req.headers.get('X-Cashu');
    c.place = paying ? await myPlace(c.pass, kind) : null;
    if (c.place) return null;
    if (await settlePlaces({ pass: c.pass }) && await hasTicket(c.pass)) return inNow(c); // paid, and the phone never heard
    try { await settleCards(c.pass); } catch (e) { return json({ error: 'stripe', detail: e.message }, 502); } // nor by card
    if (await hasTicket(c.pass) || (kind === 'home' && (await wholeHere(show, c.pass)) === 'in')) return inNow(c); // or the minutes have paid for it (ww01)
    if (calledOff(await current(c))) return json({ error: 'called', detail: FREE_WORDS.changed }, 409);
    if (nightIsOver(show, await stageNow(show), ukTime())) return json({ error: 'over', detail: FREE_WORDS.over }, 409);
    const off = kind === 'home' && (await noStreamYet(show)); // sp01b
    if (off) return json(off, 409);
    const no = await keepPlace(c, { show, kind, blind: blindOf(c) });
    if (no) return no;
    c.place = await myPlace(c.pass, kind);
    return c.place ? null : soldOut();
  };
  mountPlaces(route, pass);
  // A venue ticket's 402 carries the blinded ticket (X-Blind): checked before any payment. Paid already: the signature
  // again, for the same blinded ticket.
  route('GET', '/api/door/ticket', pass, pricesNow, ticketOn,
    async (c) => ((await hasTicket(c.pass)) ? inNow(c) : null),
    dated,
    async (c) => (!home(c) && !isPoint(blindOf(c)) ? json({ error: 'no_blind', detail: 'Reload the page, then buy the ticket again.' }, 400) : null),
    placed,
    cashuGate((c) => c.place.sats,
      async (c) => `${(await showOf(c)).title || 'The show'}: ${home(c) ? 'watch online' : 'venue ticket'}`,
      { lockTo: artistKey, kind: 'ticket', place: (c) => c.place.kind,
        grant: (c, sats) => ticketSql({ pass: c.pass, kind: c.place.kind, sats, blind: blindOf(c) }), // a Bar collab's drink rides on this ticket's door QR (session 85c)
        refused: async (c) => ((await hasTicket(c.pass)) ? inNow(c) : soldOut()) }),
    async (c) => { await holdPlace(c, 0, null); return home(c) ? json({ in: true }) : inNow(c); });

  // A free ticket (session wn15): the same blind-signed ticket with nothing to pay, so no mint, no card and no Stripe. One
  // per pass, and a pass is one browser: a speed bump, not a lock (a private window or another phone gets another). The
  // count and the ticket are one statement, so two people can't both get the last place.
  route('POST', '/api/door/free', pass, async (c) => {
    const show = await showOf(c);
    const blind = str((await body(c))?.blind).toLowerCase();
    if (!isPoint(blind)) return json({ error: 'no_blind', detail: FREE_WORDS.changed }, 400);
    const now_ = await current(c);
    if (notOpen(now_)) return dated(c);
    if (!isFree(show) || !(show.capacity || now_.making)) return json({ error: 'not_ready', detail: FREE_WORDS.changed }, 409); // no number of places: no limit, on Your ticket only
    if (!(await hasTicket(c.pass))) {
      if (calledOff(await current(c))) return json({ error: 'called', detail: FREE_WORDS.changed }, 409);
      if (!show.date) return dated(c);
      if (nightIsOver(show, await stageNow(show), ukTime())) return json({ error: 'over', detail: FREE_WORDS.over }, 409);
      // One internet address at a time (limits.js): before the gig's day, half the places at most.
      if (await roomFull(show, c.pass)) return json({ error: 'full', detail: FREE_WORDS.full }, 409);
      const may = await takeTicket(c, show.capacity && dayToCome(show.date, ukDate()) ? half(show.capacity) : null);
      if (may.share || may.wait) await heldUp(c, may.share ? 'tickets' : 'ticketsWait');
      if (may.share) return json({ error: 'busy', detail: BUSY.tickets }, 429);
      if (may.wait) return json({ error: 'soon', wait: may.wait, detail: BUSY.ticketSoon(may.wait) }, 429);
      const made = await run(`INSERT OR IGNORE INTO tickets (pass, sats, at, kind, code) SELECT ?, 0, ?, 'room', ? WHERE ${ROOM_LEFT} AND ${STILL_FREE}`,
      c.pass, now(), randomHex(12), show.capacity, c.pass, Date.now(), show.capacity);
      if (made.meta.changes !== 1) {
        await ticketBack(c);
        if (!(await hasTicket(c.pass))) return isFree((await currentShow()).show) ? json({ error: 'full', detail: FREE_WORDS.full }, 409) : json({ error: 'not_ready', detail: FREE_WORDS.changed }, 409);
      }
    }
    await keepSigned(c.pass, blind);
    return json({ in: true, ...(await signedFor(c.pass, blind)) });
  });

  // On the page's first load only (not /api/tick): this ticket's passkeys by id (WebAuthn's own, not secret), so the
  // page can tell the password manager they're the only ones for it (client/passkey.js, tidyPasskeys).
  route('GET', '/api/door/me', pass, async (c) => {
    const held = await heldBy(c.pass, c);
    // The venue ticket's own door code (session 85): the wallet card's serial, asked by this browser's pass only.
    if (held.ticketKind === 'room') held.code = (await one('SELECT code FROM tickets WHERE pass = ?', c.pass))?.code ?? null;
    const passkeyIds = held.passkey ? (await all('SELECT id FROM passkeys WHERE pass = ? ORDER BY created', c.pass)).map((r) => r.id) : [];
    const show = await showOf(c);
    // paid: the minutes, where they count towards the whole show (ww01), so the ticket page can say what's left.
    return json({ ...held, passkeyIds, soldOut: await roomFull(show, c.pass), ...(sellsBoth(show) ? { paid: await paidSoFar(c.pass) } : {}) });
  });

  // Gig 3 (17 Nov): the fan's page as a QR, in Show Time's Judges line, so the judge's phone becomes the fan. A plain link
  // (the phone's camera app opens it); the page is public anyway.
  route('GET', '/api/fan-qr.svg', async (c) => {
    const page = (await showOf(c)).page;
    return svg(await QRCode.toString(`${siteOf(c)}/${page}`, { type: 'svg', margin: 1, color: { dark: '#050914', light: '#efe3c8' } }));
  });
}
