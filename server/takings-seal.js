// The takings key kept with the artist's passkey (session 76, se03; client/takings-seal.js). The stage keeps one sealed
// copy per passkey (kv 'takings-seal:<passkey id>'), bytes it can't open: only that passkey's PRF answer opens them, in the
// artist's browser. Only the artist's own passkeys for this stage (thenutpub.com's artist_keys and key_stages) may have
// one, never a producer's or a mod's. A copy is set once per passkey: the same again is fine, another is refused. The
// 12 words opening the gig (POST /api/recover) clear them all: the gig is off every passkey then, and the keys are new.
// Session 77: a copy is kept only with a press of that very passkey, checked here (its signature over a challenge of
// this stage's own), so a stolen setup key alone can't store a junk copy. And the stage's own page signs the artist in
// with one press after the browser forgot the site: the passkey checked here, the setup key back, and that passkey's
// copy with it, which the same press's PRF answer opens in the browser. No Back to your gigs first.
import { all, kv, run, stageDb, adminKey } from './db.js';
import { json, body, now } from './http.js';
import { checkGet, challengeOk, spend, site, parentOf } from './passkey.js';
import { isTakingsSeal } from '../client/takings-seal.js';

const PREFIX = 'takings-seal:';
const MAX = 5;
const CRED = /^[A-Za-z0-9_-]{16,256}$/;

// The artist's passkeys for this stage, from thenutpub.com's D1: [{ id, name, synced }], oldest first.
export async function passkeysOf(c) {
  const DB = c.env?.DB;
  const stage = stageDb()?.id;
  if (!DB || !stage) return [];
  const { results } = await DB.prepare("SELECT a.id, a.name, a.synced FROM artist_keys a JOIN key_stages k ON k.key = COALESCE(a.artist, a.id) WHERE k.stage = ? AND k.role = 'artist' ORDER BY a.created")
    .bind(stage).all();
  return results.map((r) => ({ id: r.id, name: r.name || 'The NutPub', synced: !!r.synced }));
}
const seals = async () => Object.fromEntries((await all('SELECT key, value FROM kv WHERE key LIKE ?', `${PREFIX}%`))
  .map((r) => [r.key.slice(PREFIX.length), JSON.parse(r.value)]));
export const clearTakingsSeals = () => run('DELETE FROM kv WHERE key LIKE ?', `${PREFIX}%`);

const NOT_YOURS = () => json({ error: 'not_yours', detail: 'That passkey doesn’t open this gig.' }, 403);
// A press of one of `allowed` (the artist's passkeys here), checked against thenutpub.com's copy of its public key,
// for the site above this stage. { id } or { no: reply }. The challenge is this stage's own, spent once.
// signed: what the passkey must have signed, when that's more than the one-time number itself (moving.js: with an address and
// an amount). face: it must say it knew who pressed (a face, a finger or a PIN), not only that somebody did.
export async function pressed(c, b, allowed, { signed = b?.challenge, face = false } = {}) {
  if (!(await challengeOk(b?.challenge))) return { no: json({ error: 'old_challenge' }, 400) };
  const id = String(b?.id || '');
  if (!CRED.test(id) || !allowed.some((p) => p.id === id)) return { no: NOT_YOURS() };
  const k = await c.env.DB.prepare('SELECT id, pubkey AS publicKey, alg, count FROM artist_keys WHERE id = ?').bind(id).first();
  if (!k) return { no: NOT_YOURS() };
  let auth;
  try { auth = await checkGet(b, k, { ...site(c), rpId: parentOf(c.url.hostname), parent: true, challenge: signed }); if (face && !auth.uv) throw new Error('not_sure_who'); } catch (e) { return { no: json({ error: 'passkey', detail: String(e.message || e) }, 400) }; }
  if (!(await spend(b.challenge))) return { no: json({ error: 'old_challenge' }, 400) };
  await c.env.DB.prepare('UPDATE artist_keys SET count = ?, used = ? WHERE id = ?').bind(auth.count, now(), id).run();
  return { id };
}

export function mountTakingsSeal(route, admin) {
  const onStage = () => (stageDb()?.id ? null : json({ error: 'not_found' }, 404));

  // The stage's own page, signed out: does an artist passkey open it? (Then it offers Sign in with your passkey.)
  route('GET', '/api/stage/passkey', onStage, async (c) => json({ artist: (await passkeysOf(c)).length > 0 }));

  // Sign in with your passkey, on the stage itself: one press, the setup key back, and that passkey's copy if it keeps one.
  route('POST', '/api/stage/passkey', onStage, async (c) => {
    const b = await body(c);
    const { id, no } = await pressed(c, b, await passkeysOf(c));
    if (no) return no;
    const sealed = (await seals())[id] ?? null;
    console.log(`stage signed in with its artist passkey${sealed ? ', spare kept' : ''}`);
    return json({ key: adminKey(), cred: id, sealed });
  });

  // Keys: the artist's passkeys (ids, and each one's name and whether it syncs) and the copies kept.
  route('GET', '/api/admin/takings-seal', onStage, admin, async (c) => {
    const keys = await passkeysOf(c);
    return json({ passkeys: keys.map((k) => k.id), about: Object.fromEntries(keys.map((k) => [k.id, { name: k.name, synced: k.synced }])), seals: await seals() });
  });

  // Keep a copy: the setup key, and a press of that passkey (the press's id is the copy's).
  route('PUT', '/api/admin/takings-seal', onStage, admin, async (c) => {
    const b = await body(c);
    const sealed = String(b?.sealed || '');
    if (!isTakingsSeal(sealed)) return json({ error: 'bad_seal' }, 400);
    const { id, no } = await pressed(c, b?.press, await passkeysOf(c));
    if (no) return no;
    const have = await seals();
    if (have[id] && have[id] !== sealed) return json({ error: 'set', detail: 'This passkey already keeps a copy.' }, 409);
    if (!have[id] && Object.keys(have).length >= MAX) return json({ error: 'full', detail: `${MAX} passkeys keep a copy already.` }, 409);
    await kv.set(PREFIX + id, sealed);
    return json({ ok: true, cred: id });
  });
}
