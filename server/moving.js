// The stage's own line for sats on their way to the artist's own wallet (session ms01a; the rules: client/move/moving.js).
// One move at a time for a stage: whichever of the artist's phones opens it first has it, and the others watch. Opened only by
// a press of the artist's passkey for that address, that many sats and that most of a fee. What it holds, before the mint is
// asked for anything: the mint's own number for each payment, how much, and which of the wallet's numbers its change will use;
// so a browser that's been wiped can still see it through. Never the address (a fingerprint), a coin or a key.
//
// Said plainly: whoever has one of the mint's numbers can ask the mint where it went. So they're here only until the sats
// have landed, and never in a log. A line of its own (`moving`), not in `moves`: receipts add up `moves`, and sats still on
// their way aren't moved yet. Each payment gets its line in `moves` as it lands.
//
// Not mounted yet: the second session (ms01b) adds it to app.js, with the screens.
import { one, all, run, kv } from './db.js';
import { json, body } from './http.js';
import { gigNow } from './gate.js';
import { makeChallenge, challengeOk, spend } from './passkey.js';
import { passkeysOf, pressed } from './takings-seal.js';
import { moveOk } from '../client/move/ok.js';

export const LEFT_MS = 10 * 60_000; // opened and nothing written in it: that phone never asked the mint for anything
const MOST = 40;                    // payments in one move
const LAST = 'move:last';            // in kv: the last move's own id
const ID = /^[0-9a-f]{32}$/;
const whole = (n, least = 0) => Number.isSafeInteger(n) && n >= least;

const line = () => one('SELECT id, at, gig, sats, fee, finger, parts FROM moving WHERE one = 1');
const left = (l) => !!l && !l.parts && Date.now() - l.at >= LEFT_MS;
const told = async (l) => {
  if (!l) return null;
  const parts = l.parts && JSON.parse(l.parts);
  const landed = parts ? (await all(`SELECT id, sats, fee FROM moves WHERE id IN (${parts.map(() => '?').join()})`, ...parts.map((p) => p.id))) : [];
  return { id: l.id, at: l.at, sats: l.sats, fee: l.fee, finger: l.finger, parts, landed };
};
// A payment as the browser wrote it down: q: the mint's number for it. most: the most it may cost. put: the sats put in.
// k, from, n: the wallet's own numbers kept for its change. extra: coins' fees paid while getting ready.
const partOf = (p) => (ID.test(p?.id || '') && /^[\x21-\x7e]{1,128}$/.test(p.q || '') && whole(p.sats, 1) && whole(p.most) && whole(p.put, 1) && p.put >= p.sats && whole(p.extra ?? 0)
  && /^[0-9a-f]{16,66}$/.test(p.k || '') && whole(p.from) && whole(p.n) && p.n <= 64 && whole(p.until)
  ? { id: p.id, q: p.q, sats: p.sats, most: p.most, put: p.put, extra: p.extra ?? 0, k: p.k, from: p.from, n: p.n, until: p.until } : null);

export function mountMoving(route, admin) { // the artist's alone, never a producer's
  // What's on its way now, a one-time number for the next press, and which move was the last to end: a phone that didn't see it
  // through asks the mint what's here before it shows a figure.
  route('GET', '/api/admin/moving', admin, async () => json({ moving: await told(await line().then((l) => (left(l) ? null : l))), last: await kv.get(LAST), once: await makeChallenge(), now: Date.now() }));

  // Move them: { id, sats, fee, finger, press }. The press signs moveOk() of the one-time number it carries.
  route('POST', '/api/admin/moving', admin, async (c) => {
    const b = (await body(c)) || {};
    if (!ID.test(b.id || '') || !whole(b.sats, 1) || !whole(b.fee) || !/^[0-9a-f]{64}$/.test(b.finger || '')) return json({ error: 'bad_move' }, 400);
    const now = await line();
    if (now?.id === b.id) return now.sats === b.sats && now.fee === b.fee && now.finger === b.finger ? json({ moving: await told(now) }) : json({ error: 'bad_move' }, 400); // asked twice: the same one
    if (now && !left(now)) return json({ error: 'moving', moving: await told(now) }, 409);
    let want;
    try { want = await moveOk({ once: b.press?.challenge, finger: b.finger, sats: b.sats, fee: b.fee }); } catch { return json({ error: 'no_press' }, 400); }
    const p = await pressed(c, b.press, await passkeysOf(c), { signed: want, face: true });
    if (p.no) return p.no;
    // Two phones at the very same moment: one row, so one of them.
    if (now) await run('DELETE FROM moving WHERE one = 1 AND id = ? AND parts IS NULL', now.id);
    const { meta } = await run('INSERT OR IGNORE INTO moving (one, id, at, gig, sats, fee, finger) VALUES (1, ?, ?, ?, ?, ?, ?)', b.id, Date.now(), await gigNow(), b.sats, b.fee, b.finger);
    const l = await line();
    return meta.changes === 1 && l?.id === b.id ? json({ moving: await told(l) }) : json({ error: 'moving', moving: await told(l) }, 409);
  });

  // The payments, written down once and for good before the mint is asked to pay the first of them.
  route('POST', '/api/admin/moving/parts', admin, async (c) => {
    const b = (await body(c)) || {};
    const parts = Array.isArray(b.parts) && b.parts.length && b.parts.length <= MOST ? b.parts.map(partOf) : [null];
    const l = await line();
    if (!l || l.id !== b.id) return json({ error: 'not_moving' }, 409);
    const sum = (f) => parts.reduce((n, p) => n + f(p), 0);
    if (parts.some((p) => !p) || new Set(parts.map((p) => p.id)).size !== parts.length || new Set(parts.map((p) => p.q)).size !== parts.length
      || sum((p) => p.sats) !== l.sats || sum((p) => p.most) > l.fee) return json({ error: 'bad_move' }, 400);
    const text = JSON.stringify(parts);
    if (l.parts) return l.parts === text ? json({ moving: await told(l) }) : json({ error: 'bad_move' }, 409);
    await run('UPDATE moving SET parts = ? WHERE one = 1 AND id = ? AND parts IS NULL', text, b.id);
    return json({ moving: await told(await line()) });
  });

  // One of them landed: { id, part, fee, at }. Its line in `moves`, for the receipt; told twice, it counts once.
  route('POST', '/api/admin/moving/landed', admin, async (c) => {
    const b = (await body(c)) || {};
    const l = await line();
    const p = l?.id === b.id && l.parts && JSON.parse(l.parts).find((x) => x.id === b.part);
    if (!p) return (ID.test(b.part || '') && await one('SELECT 1 AS x FROM moves WHERE id = ?', b.part)) ? json({ ok: true }) : json({ error: 'not_moving' }, 409);
    if (!whole(b.fee)) return json({ error: 'bad_move' }, 400);
    const at = Math.min(whole(b.at, 1) ? b.at : Date.now(), Date.now());
    await run('INSERT OR IGNORE INTO moves (id, at, sats, fee, gig) VALUES (?, ?, ?, ?, ?)', p.id, new Date(at).toISOString(), p.sats, b.fee, l.gig);
    return json({ ok: true });
  });

  // The end of it: { id, back, once }. back: the payments the mint didn't make, whose sats are in the wallet again. Every one has
  // landed or come back, or the line stays. The mint's numbers go with it. once: that press's one-time number, used up here
  // too, so a Move them that got lost on its way can't open a line after its page has given up.
  route('POST', '/api/admin/moving/over', admin, async (c) => {
    const b = (await body(c)) || {};
    if (typeof b.once === 'string' && await challengeOk(b.once)) await spend(b.once);
    const l = await line();
    if (!l || l.id !== b.id) return json({ ok: true }); // told already
    const back = new Set(Array.isArray(b.back) ? b.back : []);
    const now = await told(l);
    if ((now.parts || []).some((p) => !back.has(p.id) && !now.landed.some((x) => x.id === p.id))) return json({ error: 'moving', moving: now }, 409);
    await kv.set(LAST, b.id);
    await run('DELETE FROM moving WHERE one = 1 AND id = ?', b.id);
    return json({ ok: true });
  });
}
