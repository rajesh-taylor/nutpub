// A ticket for the room or for watching online: bought in Bitcoin, or free, signed blind by the gig's key; and what a fan's
// phone holds. A card ticket is cardticket.js's; the door's check is door.js's. Nothing here holds a sat.
import QRCode from 'qrcode';
import { one, all, run, kv, siteUrl } from './db.js';
import { cashuGate } from './gate.js';
import { makeGigKey, signBlind, isPoint, shortY } from './blind.js';
import { current, showOf, calledOff, ticketSplit, stageNow, barCollab, ukDate } from './shows.js';
import { artistKey } from './takings.js';
import { json, body, now, randomHex, str } from './http.js';
import { isFree, FREE_WORDS, nightIsOver, ukTime } from '../client/ticketview.js';
import { isFull, dayToCome } from './rules.js';
import { takeTicket, ticketBack, half, heldUp, BUSY } from './limits.js';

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
  await run("INSERT OR IGNORE INTO kv (key, value) VALUES ('gigKey', ?)", JSON.stringify(makeGigKey()));
  return kv.get('gigKey');
}
// The blinded ticket a phone sent with its 402 (X-Blind, a point in hex), and the gig's signature on it, kept with the
// purchase: the same phone, or its passkey on another one, rebuilds the same blinded ticket and asks again (NUT-09 style).
const blindOf = (c) => String(c.req.headers.get('X-Blind') || '').toLowerCase();
export const signedFor = async (pass, B_) => {
  const b = await one('SELECT blind, signed FROM blinded WHERE pass = ?', pass);
  return b && b.blind === B_ ? { sig: JSON.parse(b.signed) } : {};
};
export const keepSigned = async (pass, B_) => run('INSERT OR IGNORE INTO blinded (pass, blind, signed) VALUES (?, ?, ?)', pass, B_, JSON.stringify(signBlind(B_, await gigKey())));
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

export function mountTickets(route, pass) {
  // ---- The door, step 1: the artist's part of the ticket. Paid already: in (a retry is safe).
  // ?as=home buys the Watch online ticket instead: its own price, and it watches the stream but isn't a way into
  // the room. A venue ticket watches from home too.
  const home = (c) => c.url.searchParams.get('as') === 'home';
  const ticketOn = async (c) => {
    const show = await showOf(c);
    if (home(c)) return show.stream.mode === 'ticket' && show.online.price ? null : json({ error: 'not_ready', detail: 'No Watch online ticket on this show.' }, 409);
    if (isFree(show)) return json({ error: 'free', detail: 'This ticket is free: get it on the gig page.' }, 409);
    return show.ticket.on && show.ticket.price ? null : json({ error: 'not_ready', detail: 'No ticket price set yet.' }, 409);
  };
  // No date, no tickets, free or paid: asked before any payment, and never of somebody who has theirs.
  const dated = async (c) => ((await showOf(c)).date ? null : json({ error: 'not_ready', detail: FREE_WORDS.changed }, 409));
  // The room's limit: venue tickets only, checked before any payment. Blank capacity: no limit.
  const roomFull = async (c) => {
    const cap = (await showOf(c)).capacity;
    return isFull(cap, cap ? (await one("SELECT COUNT(*) AS n FROM tickets WHERE kind = 'room'")).n : 0);
  };
  // A venue ticket's 402 carries the blinded ticket (X-Blind): checked before any payment. Paid already: the signature
  // again, for the same blinded ticket.
  route('GET', '/api/door/ticket', pass, ticketOn,
    async (c) => ((await hasTicket(c.pass)) ? json({ in: true, ...(await signedFor(c.pass, blindOf(c))) }) : null),
    dated,
    async (c) => (!home(c) && !isPoint(blindOf(c)) ? json({ error: 'no_blind', detail: 'Reload the page, then buy the ticket again.' }, 400) : null),
    async (c) => (!home(c) && (await roomFull(c)) ? json({ error: 'sold_out', detail: 'Sold out.' }, 409) : null),
    cashuGate(async (c) => (home(c) ? (await showOf(c)).online.price : ticketSplit(await showOf(c)).artist),
      async (c) => `${(await showOf(c)).title || 'The show'}: ${home(c) ? 'watch online' : 'venue ticket'}`,
      { lockTo: artistKey, kind: 'ticket' }),
    async (c) => {
      await run('INSERT OR IGNORE INTO tickets (pass, sats, at, kind, code) VALUES (?, ?, ?, ?, ?)', c.pass, c.paid, now(), home(c) ? 'home' : 'room', randomHex(12));
      if (home(c)) return json({ in: true });
      await keepSigned(c.pass, blindOf(c)); // a Bar collab's drink rides on this ticket's door QR (session 85c)
      return json({ in: true, ...(await signedFor(c.pass, blindOf(c))) });
    });

  // A free ticket (session wn15): the same blind-signed ticket with nothing to pay, so no mint, no card and no Stripe. One
  // per pass, and a pass is one browser: a speed bump, not a lock (a private window or another phone gets another). The
  // count and the ticket are one statement, so two people can't both get the last place.
  route('POST', '/api/door/free', pass, async (c) => {
    const show = await showOf(c);
    const blind = str((await body(c))?.blind).toLowerCase();
    if (!isPoint(blind)) return json({ error: 'no_blind', detail: FREE_WORDS.changed }, 400);
    if (!isFree(show) || !show.capacity) return json({ error: 'not_ready', detail: FREE_WORDS.changed }, 409);
    if (!(await hasTicket(c.pass))) {
      if (calledOff(await current(c))) return json({ error: 'called', detail: FREE_WORDS.changed }, 409);
      if (!show.date) return dated(c);
      if (nightIsOver(show, await stageNow(show), ukTime())) return json({ error: 'over', detail: FREE_WORDS.over }, 409);
      // One internet address at a time (limits.js): before the gig's day, half the places at most.
      if (await roomFull(c)) return json({ error: 'full', detail: FREE_WORDS.full }, 409);
      const may = await takeTicket(c, dayToCome(show.date, ukDate()) ? half(show.capacity) : null);
      if (may.share || may.wait) await heldUp(c, may.share ? 'tickets' : 'ticketsWait');
      if (may.share) return json({ error: 'busy', detail: BUSY.tickets }, 429);
      if (may.wait) return json({ error: 'soon', wait: may.wait, detail: BUSY.ticketSoon(may.wait) }, 429);
      const made = await run(`INSERT OR IGNORE INTO tickets (pass, sats, at, kind, code) SELECT ?, 0, ?, 'room', ?
        WHERE (SELECT COUNT(*) FROM tickets WHERE kind = 'room') < ?`, c.pass, now(), randomHex(12), show.capacity);
      if (made.meta.changes !== 1) {
        await ticketBack(c);
        if (!(await hasTicket(c.pass))) return json({ error: 'full', detail: FREE_WORDS.full }, 409);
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
    return json({ ...held, passkeyIds, soldOut: await roomFull(c) });
  });

  // Gig 3 (17 Nov): the fan's page as a QR, in Show Time's Judges line, so the judge's phone becomes the fan. A plain link
  // (the phone's camera app opens it); the page is public anyway.
  route('GET', '/api/fan-qr.svg', async (c) => {
    const page = (await showOf(c)).page;
    return svg(await QRCode.toString(`${siteOf(c)}/${page}`, { type: 'svg', margin: 1, color: { dark: '#050914', light: '#efe3c8' } }));
  });
}
