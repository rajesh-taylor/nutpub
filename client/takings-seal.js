// The takings key kept with the artist's passkey (session 76, se03). Safari forgets a site's storage after 7 days of use
// without a visit, and the takings key lives only in this browser (wallet.js). Where the artist chooses it, a copy is
// sealed with their passkey's PRF answer and kept by the stage, which can't open it. After a wipe, the same passkey opens
// it again here: no 12 words needed. The words are never sealed: only they lock other devices out (recover.js).
//
// What's sealed: the wallet's 64-byte seed, then the keyring's secret keys (32 bytes each, at most 8: the takings key,
// and an older one kept after the words opened the gig). The seed brings back sats collected here and not yet moved.
//   key   = HKDF-SHA256(the PRF answer, no salt, info = utf8("refueler.nutpub.takings-seal.v1") ‖ 0x00), one job only
//   seal  = 0x01 ‖ nonce (12 random bytes, new every time) ‖ AES-GCM(key, nonce, seed ‖ keys, aad)
//   aad   = utf8("refueler.nutpub.takings-seal.v1") ‖ 0x00 ‖ utf8(stage id) ‖ 0x00 ‖ utf8(passkey id)
// The AAD ties a copy to its stage and its passkey: moved to another gig, or opened with another passkey, it fails.
// The PRF input differs from the ticket seal's, so even one passkey would give the two jobs different answers.
// Known answers: test/takings-seal.test.js.
import { derive } from '../server/hkdf.js';

const VERSION = 1;
export const TAKINGS_SEAL = 'refueler.nutpub.takings-seal.v1';
const utf8 = (s) => new TextEncoder().encode(s);
// What the passkey is asked to answer (PRF's input). The answer, not this, is the secret.
export const TAKINGS_INPUT = utf8(TAKINGS_SEAL);
export const MAX_KEYS = 8;

const cat = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const ZERO = Uint8Array.of(0);
export const sealAad = (stage, cred) => cat(TAKINGS_INPUT, ZERO, utf8(String(stage)), ZERO, utf8(String(cred)));

const keyFrom = async (prf) => {
  if (!(prf instanceof Uint8Array) || prf.length < 32) throw new Error('bad_prf');
  return crypto.subtle.importKey('raw', await derive(prf, 'takings-seal'), 'AES-GCM', false, ['encrypt', 'decrypt']);
};
const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (text) => { const s = String(text).replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(s + '='.repeat((4 - (s.length % 4)) % 4)), (ch) => ch.charCodeAt(0)); };

// Seal the seed and keys. `nonce` is for the known-answer tests only: every real seal takes 12 fresh random bytes.
export async function sealTakings(prf, { seed, keys = [] }, aad, nonce = crypto.getRandomValues(new Uint8Array(12))) {
  if (!(seed instanceof Uint8Array) || seed.length !== 64) throw new Error('bad_seed');
  if (!Array.isArray(keys) || keys.length > MAX_KEYS || keys.some((k) => !(k instanceof Uint8Array) || k.length !== 32)) throw new Error('bad_keys');
  if (!(nonce instanceof Uint8Array) || nonce.length !== 12) throw new Error('bad_nonce');
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: aad }, await keyFrom(prf), cat(seed, ...keys)));
  return b64u(cat(Uint8Array.of(VERSION), nonce, ct));
}

// Open it: { seed, keys }, or an error ('bad_seal') if the answer, the passkey, the stage or the copy is wrong.
export async function openTakings(prf, text, aad) {
  let b;
  try { b = unb64u(text); } catch { throw new Error('bad_seal'); }
  const n = (b.length - 1 - 12 - 16 - 64) / 32;
  if (b[0] !== VERSION || !Number.isInteger(n) || n < 0 || n > MAX_KEYS) throw new Error('bad_seal');
  let plain;
  try {
    plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(1, 13), additionalData: aad }, await keyFrom(prf), b.slice(13)));
  } catch { throw new Error('bad_seal'); }
  return { seed: plain.slice(0, 64), keys: Array.from({ length: n }, (_, i) => plain.slice(64 + 32 * i, 96 + 32 * i)) };
}

// A sealed copy as the stage takes it: 93 to 349 bytes in base64url.
export const isTakingsSeal = (text) => {
  const t = String(text || '');
  if (!/^[\w-]+$/.test(t)) return false;
  for (let n = 0; n <= MAX_KEYS; n++) if (t.length === Math.ceil(((93 + 32 * n) * 4) / 3)) return true;
  return false;
};

// ---- The page's side (Cellar). The passkey belongs to thenutpub.com (on localhost, to localhost); a stage at
// <address>.thenutpub.com asks it with that site as rpId. Only the artist's own passkeys for this stage are offered.
const parentSite = () => location.hostname.split('.').slice(1).join('.') || location.hostname;
const hexOf = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
const unhex = (s) => Uint8Array.from(s.match(/../g), (h) => parseInt(h, 16));
const stageId = () => location.hostname.split('.')[0];
const ask = (adminKey, method = 'GET', data) => fetch('/api/admin/takings-seal', { method, headers: { 'X-Admin': adminKey, 'Content-Type': 'application/json' }, body: data ? JSON.stringify(data) : undefined })
  .then(async (r) => ({ ok: r.ok, status: r.status, ...(await r.json().catch(() => ({}))) }));
export const sealState = (adminKey) => ask(adminKey);

const unb = (t) => unb64u(t);
// One press of the passkey, its PRF answer: { cred, prf }, null if the artist closed the sheet, or { noPrf: true }.
async function press(ids) {
  let cred;
  try {
    cred = await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), rpId: parentSite(),
      allowCredentials: ids.map((id) => ({ type: 'public-key', id: unb(id) })), userVerification: 'preferred', timeout: 120000,
      extensions: { prf: { eval: { first: TAKINGS_INPUT } } } } });
  } catch (e) { if (e?.name === 'NotAllowedError' || e?.name === 'AbortError') return null; throw e; }
  const prf = cred.getClientExtensionResults?.().prf?.results?.first;
  return prf ? { cred: cred.id, prf: new Uint8Array(prf) } : { noPrf: true };
}

// Keep a copy: the seed and keys in this browser, sealed with whichever of the artist's passkeys is pressed.
// 'kept' | 'cancelled' | 'no-prf' | 'no-key' | 'failed'.
export async function keepWithPasskey(adminKey, wallet, passkeys) {
  const { seedHex } = await import('./wallet.js');
  const seed = seedHex();
  if (!seed) return 'no-key';
  const pairs = (await wallet.coco.keyring.getAllKeyPairs()).filter((p) => (p.purpose ?? 'p2pk') === 'p2pk').slice(-MAX_KEYS);
  if (!pairs.length) return 'no-key';
  const got = await press(passkeys);
  if (!got) return 'cancelled';
  if (got.noPrf) return 'no-prf';
  const sealed = await sealTakings(got.prf, { seed: unhex(seed), keys: pairs.map((p) => p.secretKey) }, sealAad(stageId(), got.cred));
  return (await ask(adminKey, 'PUT', { cred: got.cred, sealed })).ok ? 'kept' : 'failed';
}

// Bring it back after a wipe: the passkey opens the copy here, the keys go back in this browser's keyring, and the sats
// collected here before come back (the seed restored when this browser has none, else swept, as recover.js does).
// 'back' | 'cancelled' | 'no-prf' | 'wrong' | 'failed'.
export async function bringBack(adminKey, mintUrl, seals) {
  const ids = Object.keys(seals || {});
  if (!ids.length) return 'failed';
  const got = await press(ids);
  if (!got) return 'cancelled';
  if (got.noPrf) return 'no-prf';
  if (!seals[got.cred]) return 'wrong';
  let back;
  try { back = await openTakings(got.prf, seals[got.cred], sealAad(stageId(), got.cred)); } catch { return 'wrong'; }
  const { putSeed, openWallet, TAKINGS } = await import('./wallet.js');
  const put = putSeed(hexOf(back.seed)); // 'put': this browser had none, so the old seed is its own again
  const wallet = await openWallet(mintUrl, TAKINGS);
  for (const k of back.keys) await wallet.coco.keyring.addKeyPair(k);
  const find = put === 'other' ? wallet.coco.wallet.sweep(mintUrl, back.seed, { units: ['sat'] }) : wallet.coco.wallet.restore(mintUrl);
  await Promise.race([find.catch(() => {}), new Promise((ok) => setTimeout(ok, 20000))]);
  return 'back';
}
