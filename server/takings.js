// The artist's takings: every payment the gate accepted, locked to its owner's key and kept here as the token
// itself. Only Takings (/takings), in the browser that holds the key, can collect them. The server only ever learns
// the public key, and marks a payment collected only when the mint says it's spent.
import { replayNow } from './replay.js';
import { getDecodedToken } from '@cashu/cashu-ts';
import { one, all, run, kv } from './db.js';
import { keysetIds, proofStates } from './gate.js';
import { showOf, lastOrdersAt, gigOver, current, barCollab } from './shows.js';
import { json, body, now } from './http.js';
import { FEE_PERCENT } from './config.js';
import { cardMoney } from './stripe.js';
import { mintTest } from './mint.js';
import { isFree } from '../client/ticketview.js';
import { gigLine } from './closing.js';
import { gigNow } from './gate.js';
import { giftsBackIfOver } from './gifts.js';
import { invoiceFor } from './payout.js';

export const artistKey = () => kv.get('artistKey');
const COMPRESSED = /^0[23][0-9a-f]{64}$/; // a 33-byte compressed secp256k1 public key, in hex

const totals = (list) => ({ sats: list.reduce((s, p) => s + p.sats, 0), count: list.length });

export function mountTakings(route, admin) { // the artist's alone: a show producer sees no takings, not even the totals (Rajesh 22 Nov, session 55)
  // The takings page sends the public key it made. The private key never leaves that browser.
  route('PUT', '/api/admin/artist-key', admin, async (c) => {
    const b = await body(c);
    const pubkey = String(b?.pubkey || '').toLowerCase();
    if (!COMPRESSED.test(pubkey)) return json({ error: 'bad_key', detail: 'a 33-byte compressed public key, in hex' }, 400);
    // first: made by itself on a page that found none (client/artist-key.js). Two browsers at once: the first one's stays, and both
    // are told, so the 12 words kept are always the ones for the key that payments are locked to.
    if (b.first === true) { await run('INSERT OR IGNORE INTO kv (key, value) VALUES (?, ?)', 'artistKey', JSON.stringify(pubkey)); const now = await artistKey(); if (now) return json({ pubkey: now }); }
    await kv.set('artistKey', pubkey);
    return json({ pubkey });
  });

  // Payments not collected yet. `here`: locked to the current key (the rest wait for the browser with the old one).
  route('GET', '/api/admin/locked', admin, async (c) => {
    await giftsBackIfOver(); // tips for the chat nobody took (as01c)
    const list = await all("SELECT id, token, sats, kind, pubkey, at FROM locked WHERE collected_at IS NULL AND kind NOT IN ('upfront', 'aside', 'left') ORDER BY id"); // upfront: the NutPub's, not the artist's. aside, left: tips for the chat, until they're taken or back
    const key = await artistKey();
    // Drinks are locked to the bar's key; after last orders the artist's key may take those still waiting (refund path).
    return json({ pubkey: key, lastOrdersAt: lastOrdersAt(await showOf(c)), waiting: list,
      totals: { all: totals(list), here: totals(list.filter((p) => p.pubkey === key)) } });
  });

  // The page says it collected these. Never taken on its word: each must be spent at the mint (NUT-07),
  // which, locked to its owner, only the owner's key can have done.
  route('POST', '/api/admin/locked/collected', admin, async (c) => {
    const b = await body(c);
    const by = ['artist', 'bar'].includes(b?.by) ? b.by : null;
    const ids = [...new Set((Array.isArray(b?.ids) ? b.ids : []).map(Number).filter(Number.isInteger))].slice(0, 500);
    const collected = [];
    const notYet = [];
    // One question to the mint for all of them (it used to be one per payment).
    const rows = [];
    for (const id of ids) {
      const row = await one('SELECT token FROM locked WHERE id = ? AND collected_at IS NULL', id);
      if (!row) continue;
      try { rows.push({ id, proofs: getDecodedToken(row.token, await keysetIds()).proofs }); } catch { notYet.push(id); }
    }
    let states;
    try {
      states = rows.length ? await proofStates(rows.flatMap((r) => r.proofs)) : [];
    } catch (e) {
      return json({ error: 'mint_unreachable', detail: String(e.message || e), collected }, 502);
    }
    let at = 0;
    for (const r of rows) {
      const mine = states.slice(at, at += r.proofs.length);
      if (mine.every((s) => s === 'SPENT')) {
        await run('UPDATE locked SET collected_at = ?, collected_by = ? WHERE id = ? AND collected_at IS NULL', now(), by, r.id);
        collected.push(r.id);
      } else notYet.push(r.id);
    }
    return json({ collected, notYet });
  });

  // The night's takings by kind, since the last New night.
  route('GET', '/api/admin/takings', admin, async (c) => {
    await giftsBackIfOver();
    const kinds = Object.fromEntries(['piece', 'tip', 'ticket', 'drink', 'replay'].map((k) => [k, { waiting: 0, collected: 0, count: 0 }]));
    const rows = await all(`SELECT CASE WHEN gift = 'artist' THEN 'own' ELSE kind END AS kind, collected_at IS NOT NULL AS collected, COALESCE(SUM(sats), 0) AS sats, COUNT(*) AS n
                            FROM locked WHERE at >= ? AND kind NOT IN ('upfront', 'aside', 'left') GROUP BY 1, 2`, await kv.get('nightStart', ''));
    for (const r of rows) {
      const k = (kinds[r.kind] ??= { waiting: 0, collected: 0, count: 0 });
      k[r.collected ? 'collected' : 'waiting'] += r.sats;
      k.count += r.n;
    }
    const stream = await one('SELECT COALESCE(SUM(sats), 0) AS s, COUNT(*) AS n FROM paid');
    const tips = await one('SELECT COALESCE(SUM(sats), 0) AS s, COUNT(*) AS n FROM tips');
    const zaps = await one('SELECT COALESCE(SUM(l.sats), 0) AS s, COUNT(*) AS n FROM nutzaps z JOIN locked l ON l.id = z.locked WHERE l.at >= ?', await kv.get('nightStart', ''));
    // Tickets sold so far (New night cancels them), all the artist's (a Bar collab's drink is settled with the venue).
    // Let in: the door's list of tickets in (blind-signed: it can't say whose), all venue tickets.
    const inside = (await one('SELECT COUNT(*) AS n FROM door_in')).n;
    // card: of those, bought by card (session 80), with their pounds.
    const sold = Object.fromEntries((await all('SELECT t.kind, COUNT(*) AS n, COALESCE(SUM(t.sats), 0) AS sats, COUNT(ct.pi) AS card, COALESCE(SUM(ct.pence), 0) AS pence FROM tickets t LEFT JOIN card_tickets ct ON ct.pass = t.pass GROUP BY t.kind'))
      .map((r) => [r.kind, { count: r.n, sats: r.sats, card: r.card, pence: r.pence, inside: r.kind === 'room' ? inside : 0 }]));
    const card = await cardMoney(); // card tips through the artist's own Stripe (session 62): null with no Stripe
    return json({
      line: await gigLine(await showOf(c), card), // the receipt, as Finish gig will keep it (kp01)
      locked: kinds,
      sold,
      before: 0, // the server's own purse, before Sat 10 Oct: emptied on 29 Oct
      stream: { sats: stream.s, pieces: stream.n },
      tips: { sats: tips.s, count: tips.n },
      nutzaps: { sats: zaps.s, count: zaps.n }, // of the tips, those that came as Nutzaps
      testMoney: mintTest() && !isFree(await showOf(c)), // Demo, beside the total (fr01)
      feePercent: FEE_PERCENT, // shown as its own line; not taken yet (needs each payment split)
      over: await gigOver(await current(c)), // Finish gig shows once the gig is over
      replay: await replayNow(await showOf(c)), // the replay's days left, for its tile (session 34)
      upfront: await kv.get('freePaid', null), // a free stream, paid before the gig: its own line on the receipt (session 35)
      // A Bar collab (session 85c): drinks poured of room tickets sold, paid to the venue before the night.
      bar: barCollab(await showOf(c)) ? await one("SELECT (SELECT COUNT(*) FROM pours) AS poured, (SELECT COUNT(*) FROM tickets WHERE kind = 'room') AS sold") : null,
      card,
      // Send to my Lightning wallet (session 72): on real sats only, to the address on Plan gig ('' : no button).
      lightning: mintTest() ? '' : (await showOf(c)).lightning || '',
    });
  });

  // Sats that landed in a wallet of the artist's own, told as it happens by the browser that moved them (night/move.js,
  // kp01): { id, sats, fee, at }. Its own id, so one told twice counts once. Never where they went.
  route('POST', '/api/admin/moves', admin, async (c) => {
    const b = (await body(c)) || {};
    const whole = (n, least) => Number.isSafeInteger(n) && n >= least;
    if (!/^[0-9a-f]{32}$/.test(b.id || '') || !whole(b.sats, 1) || !whole(b.fee ?? 0, 0)) return json({ error: 'bad_move' }, 400);
    const at = Math.min(whole(b.at, 1) ? b.at : Date.now(), Date.now());
    await run('INSERT OR IGNORE INTO moves (id, at, sats, fee, gig) VALUES (?, ?, ?, ?, ?)', b.id, new Date(at).toISOString(), b.sats, b.fee ?? 0, await gigNow());
    return json({ ok: true });
  });

  // An invoice from the artist's own Lightning address, for Send to my Lightning wallet (payout.js). The page pays it
  // from the artist's wallet in that browser; the server never holds a coin. Real sats only.
  route('POST', '/api/admin/lightning/invoice', admin, async (c) => {
    if (mintTest()) return json({ error: 'test_mint', detail: 'Test sats can’t go to a Lightning wallet: Move them as a code instead.' }, 409);
    const sats = Number((await body(c))?.sats);
    try {
      const out = await invoiceFor((await showOf(c)).lightning, sats);
      console.log(`lightning invoice: ${sats} sats`);
      return json({ ...out, address: (await showOf(c)).lightning });
    } catch (e) {
      return json({ error: 'no_invoice', detail: e.detail || 'No invoice: try again in a minute.' }, e.status || 502);
    }
  });

  // Past gigs: the one-line totals kept by Finish gig (or 7 days on), newest first. `id` is the gig's start.
  route('GET', '/api/admin/gigs', admin, async () => json((await kv.get('gigs', [])).map((g) => ({ id: g.start || g.ended, ...g })).reverse()));

  // Delete one, after the page has asked. Only the line goes: the money was never in it.
  route('POST', '/api/admin/gigs/delete', admin, async (c) => {
    const id = String((await body(c))?.id || '');
    const gigs = await kv.get('gigs', []);
    const left = gigs.filter((g) => (g.start || g.ended) !== id);
    if (left.length === gigs.length) return json({ error: 'not_found' }, 404);
    await kv.set('gigs', left);
    return json({ deleted: id });
  });
}
