// Passkeys for tickets (WebAuthn): no account, no email. Made on the phone straight after paying and kept by its
// password manager (iCloud Keychain, Google, Proton Pass, Bitwarden, KeePassDX), so "Find my ticket" brings the
// ticket back after the browser's data is cleared, or on a new phone.
//
// We keep the passkey's public key and which purchase it opens; never anything about the person. Its user handle (the
// 32 bytes the password manager keeps with it) is made on the phone and never sent here: it's the blind-signed
// ticket's seed (blind.js), so Find my ticket rebuilds the ticket on the phone without us linking buyer to door.
// Sealed tickets (session 59, client/seal.js): where the passkey gives a PRF answer, the seed is sealed with it on the
// phone and we keep the sealed copy beside the passkey (kv 'seal:<id>'), 61 bytes we can't open. The user handle is
// then 32 random bytes of the phone's own.
//
// Signatures are checked with WebCrypto only (webauthn.js): ES256 (P-256, most phones), Ed25519, RS256 (Windows Hello).
import { one, run, kv, stageDb } from './db.js';
import { json, body, now, randomHex } from './http.js';
import { isSealed } from '../client/seal.js';
import { b64u, concat, checkCreate as create, checkGet as get } from './webauthn.js';
export { b64u, ALG_IDS, derToRaw, readAuthData } from './webauthn.js';

// Development only (plain http): a page on localhost, or on this stage's own <id>.localhost, makes and checks passkeys
// for that name. Another stage's name is refused, as on the live site.
// Session 76: nutpub.localhost and <id>.nutpub.localhost too (development's thenutpub.com, see stages.js DEV_SITE).
export function devHost(origin, stage = stageDb()?.id ?? '') {
  const m = /^http:\/\/(?:([a-z0-9-]+)\.)??(nutpub\.)?localhost(?::\d+)?$/.exec(String(origin)); // an artist's own address may have dashes (session 70)
  if (!m) return null;
  const base = m[2] ? 'nutpub.localhost' : 'localhost';
  if (m[1] && m[1] !== stage) return null;
  return m[1] ? `${m[1]}.${base}` : base;
}

// thenutpub.com from <id>.thenutpub.com (nutpub.localhost from <id>.nutpub.localhost): where an artist's passkey belongs.
export const parentOf = (host) => String(host).split('.').slice(1).join('.');

// A page on localhost is checked against its own name; want.parent (session 77): a stage's own page asking the artist's
// passkey, which belongs to the site above it.
const inDev = (want) => (want.dev ? { ...want, devOrigin: (origin) => { const host = devHost(origin); return host ? { origin, rpId: want.parent ? parentOf(host) : host } : {}; } } : want);
export const checkCreate = (r, want) => create(r, inDev(want));
export const checkGet = (r, stored, want) => get(r, stored, inDev(want));

// ---- Routes. The site is whatever the page was loaded from (thenutpub.com).
// A challenge is made without writing anything (pages fetch one ahead, so most are never used): the time, 16 random
// bytes and an HMAC over both, under a key of its own kept in kv. Only a used one is written down, so it can't be
// used twice.
const CHALLENGE_MS = 5 * 60 * 1000;
// `wrangler dev` hands the Worker the live site's address (http://thenutpub.com), so plain http means development:
// there a page on localhost may make and check passkeys for localhost (they can't open a live ticket's passkey).
export const site = (c) => ({ origin: `https://${c.url.host}`, rpId: c.url.hostname, dev: c.url.protocol === 'http:' });
const hmacKeys = new Map(); // one per stage: each keeps its own in its kv
async function challengeKey() {
  const id = stageDb()?.id ?? '';
  if (hmacKeys.has(id)) return hmacKeys.get(id);
  let hex = await kv.get('passkeyChallengeKey');
  if (!hex) { await run("INSERT OR IGNORE INTO kv (key, value) VALUES ('passkeyChallengeKey', ?)", JSON.stringify(randomHex(32))); hex = await kv.get('passkeyChallengeKey'); }
  const raw = Uint8Array.from(hex.match(/../g), (b) => parseInt(b, 16));
  const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  hmacKeys.set(id, key);
  return key;
}
const tag = async (bytes) => new Uint8Array(await crypto.subtle.sign('HMAC', await challengeKey(), bytes)).slice(0, 16);
export async function makeChallenge(ms = Date.now()) {
  const head = new Uint8Array(24);
  new DataView(head.buffer).setBigUint64(0, BigInt(ms));
  head.set(crypto.getRandomValues(new Uint8Array(16)), 8);
  return b64u.enc(concat(head, await tag(head)));
}
export async function challengeOk(value, ms = Date.now()) {
  let b;
  try { b = b64u.dec(value); } catch { return false; }
  if (b.length !== 40) return false;
  const at = Number(new DataView(b.buffer, b.byteOffset, 8).getBigUint64(0));
  if (!(at <= ms + 5000 && ms - at < CHALLENGE_MS)) return false;
  const want = await tag(b.slice(0, 24));
  let d = 0; for (let i = 0; i < 16; i++) d |= want[i] ^ b[24 + i];
  return d === 0;
}
export const spend = async (value) => {
  await run('DELETE FROM challenges WHERE at < ?', Date.now() - CHALLENGE_MS);
  return (await run('INSERT OR IGNORE INTO challenges (value, at) VALUES (?, ?)', value, Date.now())).meta.changes === 1;
};
const fail = (e) => json({ error: 'passkey', detail: String(e.message || e) }, 400);
const old = () => json({ error: 'old_challenge' }, 400);

export function mountPasskeys(route, pass) {
  route('POST', '/api/passkey/challenge', async () => json({ challenge: await makeChallenge(), ms: CHALLENGE_MS }));

  // Keep this ticket with a passkey: only the browser that holds the ticket's pass can add one.
  route('POST', '/api/passkey', pass, async (c) => {
    const b = await body(c);
    if (!(await one('SELECT 1 AS x FROM tickets WHERE pass = ?', c.pass))) return json({ error: 'no_ticket' }, 403);
    if ((await one('SELECT COUNT(*) AS n FROM passkeys WHERE pass = ?', c.pass)).n >= 5) return json({ error: 'too_many' }, 409);
    if (!(await challengeOk(b?.challenge))) return old();
    if (b.sealed !== undefined && !isSealed(b.sealed)) return fail(new Error('bad_seal'));
    let k;
    try { k = await checkCreate(b, { ...site(c), challenge: b.challenge }); } catch (e) { return fail(e); }
    if (!(await spend(b.challenge))) return old();
    const put = await run('INSERT OR IGNORE INTO passkeys (id, pass, pubkey, alg, count, synced, created) VALUES (?, ?, ?, ?, ?, ?, ?)',
      k.id, c.pass, k.publicKey, k.alg, k.count, k.synced ? 1 : 0, now());
    // Already here for another ticket: not kept, so never said to be, and that ticket's sealed copy is left alone.
    if (put.meta.changes !== 1) {
      const had = await one('SELECT pass, pubkey FROM passkeys WHERE id = ?', k.id);
      if (had?.pass !== c.pass || had.pubkey !== k.publicKey) return json({ error: 'used' }, 409);
    }
    if (b.sealed) await kv.set(`seal:${k.id}`, b.sealed);
    return json({ ok: true, synced: k.synced, sealed: !!b.sealed });
  });

  // Find my ticket: a passkey check gives back the purchase's pass and kind.
  route('POST', '/api/passkey/check', async (c) => {
    const b = await body(c);
    if (!(await challengeOk(b?.challenge))) return old();
    const k = await one('SELECT id, pass, pubkey AS publicKey, alg, count FROM passkeys WHERE id = ?', String(b?.id || ''));
    if (!k) return json({ error: 'no_ticket', detail: 'This passkey’s ticket was for another night.' }, 404);
    let auth;
    try { auth = await checkGet(b, k, { ...site(c), challenge: b.challenge }); } catch (e) { return fail(e); }
    if (!(await spend(b.challenge))) return old();
    await run('UPDATE passkeys SET count = ?, used = ? WHERE id = ?', auth.count, now(), k.id);
    const t = await one('SELECT kind FROM tickets WHERE pass = ?', k.pass);
    if (!t) return json({ error: 'no_ticket', detail: 'This passkey’s ticket was for another night.' }, 404);
    // The phone has the passkey's user ID (the ticket's 32 bytes) itself, or opens the sealed copy with the passkey's
    // PRF answer: it rebuilds the blinded ticket and asks /api/door/me for the gig's signature again. Nothing here opens
    // the ticket.
    const sealed = await kv.get(`seal:${k.id}`, null);
    return json({ pass: k.pass, kind: t.kind, ...(sealed ? { sealed } : {}) });
  });
}

export const passkeysOf = async (pass) => (await one('SELECT COUNT(*) AS n FROM passkeys WHERE pass = ?', pass)).n;
