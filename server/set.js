// The set: a recorded clip cut into 10-second pieces (scripts/cut-set.sh). Each piece's sound is its own 402,
// priced on the setup page; its picture goes only to a pass that has paid for that piece (no second charge).
// "Free, with tips" shows serve every piece without a 402. The tip button is a 402 of its own.
// The pieces ship with the site's files under /set-media/, which the Worker serves only through these routes.
// Every 402 is locked to the artist's key (server/gate.js); the takings are in server/takings.js.
import { ASSETS } from './config.js';
import { one, run, sql, stageDb } from './db.js';
import { cashuGate, gigNow } from './gate.js';
import { current, showOf, piecePrice, freeStatus, notOpen } from './shows.js';
import { artistKey } from './takings.js';
import { hasTicket } from './tickets.js';
import { messageSql, tipMessage, noGuestLinks } from './messages.js';
import { modOf, hasLink } from './mods.js';
import { nostrOf, handle } from './nostr.js';
import { nutzapInfo, checkNutzap, tokenProofs, nutzapSql, WHY } from './nutzap.js';
import { MIN_TIP } from './chat.js';
import { tipFrom } from './gifts.js';
import { noBadWords, caught, extraWords, NOT_WELCOME } from './wordlist.js';
import { json, body, randomHex, now } from './http.js';
import { filmPlays, isStopped, NOT_LIVE, NOT_OPEN, STOPPED } from './live.js';
import { houseOf } from './house.js';
import { nextPrice } from '../client/ways.js';
import { minuteSent, minuteAsked, wholeSql, towards, paying } from './whole.js';
import { lateMinute, lateReplay, replayGig, replayPlaying, replayPieceOk, replayPieceSeen, replayPieceNext, replayPieceKeep } from './replay.js';

const MAX_PIECE = 100_000; // the set loops; n counts pieces played, n % pieces() is the file

// Each gig plays its own clip (show.set): '' is the default set (Longy's clip), a name is one under /set-media/sets/.
const SETS = /^[a-z0-9-]{1,40}$/;
const folder = async (c) => { const name = (await showOf(c)).set; return SETS.test(name) ? `/set-media/sets/${name}` : '/set-media'; };
const segments = new Map();
const pieces = async (c) => {
  const dir = await folder(c);
  if (!segments.has(dir)) {
    const res = await ASSETS.fetch(new URL(`${dir}/set.json`, c.url));
    segments.set(dir, res.ok ? (await res.json()).segments : 0);
  }
  return segments.get(dir);
};
// Practice stages (every <id>.thenutpub.com): a set stops after 20 minutes for each viewer, so a tab left playing
// doesn't eat the free plan's requests. Longy's stays as it was.
export const PRACTICE_PIECES = 120;
const free = async (c) => (await showOf(c)).stream.mode === 'free';
const hasPaid = async (pass, piece) => !!(await one('SELECT 1 AS x FROM paid WHERE pass = ? AND piece = ?', pass, piece));
const tipped = async (pass) => (await one('SELECT COALESCE(SUM(sats), 0) AS sats FROM tips WHERE pass = ?', pass)).sats;

export function mountSet(route) {
  // A pass: this phone's place in the show. Free to get; it's what paid pieces are recorded against.
  route('POST', '/api/pass', async () => {
    const id = randomHex(12);
    await run('INSERT INTO passes (id, created) VALUES (?, ?)', id, now());
    return json({ pass: id });
  });

  const pass = async (c) => {
    c.pass = c.req.headers.get('X-Pass') || '';
    if (!(await one('SELECT id FROM passes WHERE id = ?', c.pass))) return json({ error: 'no_pass' }, 403);
    return null;
  };
  const piece = async (c) => {
    if (await isStopped()) return json(STOPPED, 409); // np01
    if (!filmPlays()) return json(NOT_LIVE, 409); // a stage that sells for real: the artist's own stream or nothing (live.js)
    const n = Number(c.params.n);
    if (!Number.isInteger(n) || n < 0 || n > MAX_PIECE) return json({ error: 'bad_piece' }, 400);
    if (stageDb()?.id && n >= PRACTICE_PIECES) return json({ error: 'practice_over', detail: 'Practice sets stop after 20 minutes.' }, 410);
    if (!(await pieces(c))) return json({ error: 'no_set', detail: 'Run scripts/cut-set.sh first.' }, 404);
    if (notOpen(await current(c)) && !(await replayPlaying(c))) return json(NOT_OPEN, 409); // not on sale yet; the last gig's replay may still be on
    c.piece = n;
    return null;
  };
  const send = async (c, kind) => {
    const file = `${await folder(c)}/${kind}/seg-${String(c.piece % (await pieces(c))).padStart(3, '0')}.${kind === 'audio' ? 'wav' : 'mp4'}`;
    const res = await ASSETS.fetch(new URL(file, c.url));
    if (!res.ok) return json({ error: 'no_set' }, 404);
    return new Response(res.body, { headers: { 'Content-Type': res.headers.get('Content-Type'), 'Cache-Control': 'no-store' } });
  };

  // `next`: where this pass carries on. A reload must not start again at piece 0, or pieces already paid for
  // would replay free (charged once) and an empty pocket would look like it plays.
  route('GET', '/api/pass/me', pass, async (c) => {
    const [spent, next, live] = await Promise.all([
      one('SELECT COALESCE(SUM(sats), 0) AS sats FROM paid WHERE pass = ?', c.pass),
      one('SELECT COALESCE(MAX(piece) + 1, 0) AS n FROM paid WHERE pass = ?', c.pass),
      one('SELECT COALESCE(SUM(sats), 0) AS sats FROM live_paid WHERE pass = ?', c.pass),
    ]);
    // The replay (sessions 34-35) starts again from the top, and counts its own pieces: live ones don't carry over.
    const replay = await replayPlaying(c);
    if (replay && !replay.recorded) return json({ spent: spent.sats, live: live.sats, tipped: await tipped(c.pass), pieces: await pieces(c), next: await replayPieceNext(c.pass) });
    return json({ spent: spent.sats, live: live.sats, tipped: await tipped(c.pass), pieces: await pieces(c), next: next.n });
  });

  // The sound for piece n. Already paid for it: the same piece again, charged once (a retry after a lost reply).
  route('GET', /^\/api\/set\/audio\/(?<n>\d+)$/, pass, piece,
    async (c) => {
      const { stream } = await showOf(c);
      if (stream.mode === 'off') return json({ error: 'no_stream', detail: 'No stream tonight: this gig is at the venue only.' }, 409);
      // After End night, the replay: free with a ticket or once bought (/api/replay/buy), twice through at most.
      const replay = await replayPlaying(c);
      if (replay) {
        if (replay.recorded) return json({ error: 'replay_recorded', detail: 'The replay is the night’s recording.' }, 409);
        const ok = await replayPieceOk(replay, c.pass, c.piece, await pieces(c));
        if (ok === 'over') return json({ error: 'show_over', detail: 'The show’s over.' }, 403);
        if (ok === 'unpaid') return json({ error: 'replay_unpaid', detail: 'Buy the replay first.' }, 403);
        if (ok === 'watched') return json({ error: 'watched', detail: 'You’ve watched it twice through.' }, 409);
        await replayPieceKeep(c.pass, c.piece, await pieces(c));
        return send(c, 'audio');
      }
      if (stream.mode === 'free' && !(await freeStatus(await showOf(c))).covered) return json({ error: 'unpaid_stream', detail: 'This free stream hasn’t been paid for yet.' }, 409); // session 35
      // A ticket plays the set; so does a mod's page (session 55e: mods watch free, as they do a live stream).
      if ((await free(c)) || (await hasTicket(c.pass)) || (await hasPaid(c.pass, c.piece)) || (await modOf(c)) || (await houseOf(c))) return send(c, 'audio');
      if (stream.mode === 'ticket') return json({ error: 'ticket_needed', detail: 'Buy Watch online first: one price for the whole show.' }, 403);
      if (!stream.perMinute) return json({ error: 'not_ready', detail: 'No price a minute set yet.' }, 409);
      const whole = await (c.req.headers.get('X-Cashu') ? minuteSent : minuteAsked)(await showOf(c), c.pass); // both ways on sale (ww01), as a live minute's
      return whole === 'in' ? send(c, 'audio') : whole ? paying() : null;
    },
    cashuGate(async (c) => { const show = await showOf(c); return nextPrice(show, piecePrice(show), await towards(show, c.pass)); }, async (c) => `${(await showOf(c)).title || 'The set'}: 10 seconds`, { lockTo: artistKey, kind: 'piece', place: () => 'home',
      grant: async (c, sats) => [sql('INSERT OR IGNORE INTO paid (pass, piece, sats, at) VALUES (?, ?, ?, ?)', c.pass, c.piece, sats, now()), ...(await wholeSql(await showOf(c), c.pass))] }),
    async (c) => send(c, 'audio'));

  // The picture for piece n: only for a pass that paid for that piece's sound.
  route('GET', /^\/api\/set\/video\/(?<n>\d+)$/, pass, piece, async (c) => {
    if ((await showOf(c)).stream.mode === 'off') return json({ error: 'no_stream', detail: 'No stream tonight: this gig is at the venue only.' }, 409);
    if (await replayPlaying(c)) {
      if (!(await replayPieceSeen(c.pass, c.piece))) return json({ error: 'not_paid', detail: 'Play the sound first.' }, 403);
      return send(c, 'video');
    }
    if (!(await free(c)) && !(await hasTicket(c.pass)) && !(await hasPaid(c.pass, c.piece)) && !(await modOf(c)) && !(await houseOf(c))) {
      return json({ error: 'not_paid', detail: 'Pay for these 10 seconds first.' }, 403);
    }
    return send(c, 'video');
  });

  // A tip and its line in the chat, highlighted, with or without words: kept with the payment, or none of it (fx04).
  const TIP = { lockTo: artistKey, kind: 'tip', place: tipFrom, grant: async (c, sats) => [sql('INSERT INTO tips (pass, sats, at) VALUES (?, ?, ?)', c.pass, sats, now()), await messageSql(c.pass, tipMessage(c), sats, await modOf(c))] };
  const thanks = async (c) => json({ tipped: c.paid, total: await tipped(c.pass) });

  // The tip button: its own 402, at the label and price set on the setup page.
  route('GET', '/api/tip', pass, noGuestLinks(tipMessage), noBadWords(tipMessage),
    async (c) => ((await showOf(c)).tip.price ? null : json({ error: 'not_ready', detail: 'No tip price set yet.' }, 409)),
    cashuGate(async (c) => (await showOf(c)).tip.price, async (c) => (await showOf(c)).tip.label || 'A tip', TIP),
    thanks);

  // Tip sats, your amount: the viewer picks the amount; a 402 of its own for exactly that.
  route('GET', /^\/api\/tip\/(?<sats>[^/]+)$/, pass, noGuestLinks(tipMessage), noBadWords(tipMessage),
    async (c) => {
      const n = Number(c.params.sats);
      if (!Number.isInteger(n) || n > 1_000_000) return json({ error: 'bad_amount' }, 400);
      if (n < MIN_TIP) return json({ error: 'too_small', detail: `${MIN_TIP} sats or more` }, 400);
      c.amount = n;
      return null;
    },
    cashuGate((c) => c.amount, (c) => `A tip of ${c.amount} sats`, TIP),
    thanks);

  // A Nutzap (NIP-61, server/nutzap.js): a tip of n sats with the fan's signed public note. First POST, no payment: the
  // 402. Then the payment (X-Cashu) with the note (the body): the note checked against the payment, then the gate.
  // The words come with the first POST too (X-Message, as a tip's) and are checked before the 402: the payment locks the
  // sats to the artist, so words refused only after it would cost the fan their sats (19 Dec).
  route('POST', /^\/api\/nutzap\/(?<sats>[^/]+)$/, pass, noGuestLinks(tipMessage), noBadWords(tipMessage),
    async (c) => {
      const n = Number(c.params.sats);
      if (!Number.isInteger(n) || n > 1_000_000) return json({ error: 'bad_amount' }, 400);
      if (n < MIN_TIP) return json({ error: 'too_small', detail: `${MIN_TIP} sats or more` }, 400);
      c.amount = n;
      c.fan = await nostrOf(c.pass);
      if (!c.fan) return json({ error: 'not_signed_in', detail: 'Sign in with Nostr first: a Nutzap carries your name.' }, 403);
      c.zapTo = await nutzapInfo(await artistKey());
      if (!c.zapTo) return json({ error: 'not_ready', detail: 'This artist hasn’t turned Nutzaps on yet.' }, 409);
      const token = c.req.headers.get('X-Cashu')?.trim();
      if (!token) return null; // the 402
      c.zap = (await body(c))?.event;
      let proofs;
      try { proofs = await tokenProofs(token); } catch (e) { return json({ error: 'bad_token', detail: e.message }, 400); }
      const why = await checkNutzap(c.zap, { proofs, fan: c.fan.pubkey, artist: c.zapTo.pubkey });
      if (why) return json({ error: why, detail: WHY[why] }, 400);
      if (hasLink(c.zap.content) && !(await modOf(c))) return json({ error: 'no_links', detail: 'Links are for the moderators.' }, 400);
      if (caught(c.zap.content, await extraWords())) return json({ error: 'not_welcome', detail: NOT_WELCOME }, 400);
      return null;
    },
    cashuGate((c) => c.amount, (c) => `A Nutzap of ${c.amount} sats`, { ...TIP,
      grant: async (c, sats) => [sql('INSERT INTO tips (pass, sats, at) VALUES (?, ?, ?)', c.pass, sats, now()),
        await messageSql(c.pass, c.zap.content, sats, await modOf(c)), nutzapSql(c.zap, handle(c.fan))] }), // a mod's Nutzap shows as the mod (session 55b)
    thanks);

  // Paid, but the signal went before it got here, and what it was for has gone since (session fx04): a minute of a show
  // that has ended, a replay past its days. The sats were locked to the artist when the fan's wallet made them, so nobody
  // else can ever have them: kept here for the artist to collect, and the fan's page says where they went. A minute says whose it was
  // and when (X-Pass, X-At), and a replay which night's (X-Of): it counts towards that replay, or buys it (ty01b).
  route('POST', '/api/late',
    async (c) => { c.what = { minute: 'piece', piece: 'piece', replay: 'replay', tip: 'tip', ticket: 'ticket' }[c.url.searchParams.get('what')]; return c.what && c.req.headers.get('X-Cashu') ? null : json({ error: 'bad_payment' }, 400); },
    cashuGate(() => null, () => '', { lockTo: artistKey, kind: (c) => c.what,
      place: (c) => (c.what === 'piece' || c.what === 'replay' ? 'home' : null), gig: (c) => (c.what === 'replay' ? replayGig() : gigNow()), // no pass is sent with a tip, so it can't say
      grant: (c, sats) => { const h = (k) => c.req.headers.get(k); return c.what === 'piece' ? lateMinute(h('X-Pass'), Number(h('X-At')), sats) : c.what === 'replay' ? lateReplay(h('X-Pass'), h('X-Of'), sats) : []; } }),
    async (c) => json({ late: true, sats: c.paid }));
  return pass;
}
