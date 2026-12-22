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
import { take, warm, prfCan, b64u as enc } from './passkey.js';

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

// ---- The page's side (Keys, Your takings, the stage's own page). The passkey belongs to thenutpub.com (in development,
// nutpub.localhost); a stage at <address>.thenutpub.com asks it with that site as rpId. Session 77: a press that keeps a
// copy, or signs in, is signed over a challenge of the stage's own and checked there (server/takings-seal.js).

const parentSite = () => location.hostname.split('.').slice(1).join('.') || location.hostname;
const hexOf = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
const unhex = (s) => Uint8Array.from(s.match(/../g), (h) => parseInt(h, 16));
const stageId = () => location.hostname.split('.')[0];
const ask = (adminKey, method = 'GET', data) => fetch('/api/admin/takings-seal', { method, headers: { 'X-Admin': adminKey, 'Content-Type': 'application/json' }, body: data ? JSON.stringify(data) : undefined })
  .then(async (r) => ({ ok: r.ok, status: r.status, ...(await r.json().catch(() => ({}))) }));
export const sealState = (adminKey) => ask(adminKey);
export const canAsk = () => !!window.PublicKeyCredential && prfCan();
export { warm };
const cancelled = (e) => e?.name === 'NotAllowedError' || e?.name === 'AbortError';

// One press of the passkey: { cred, prf, signed } (prf null where the passkey or browser gave none), or null if the
// artist closed the sheet. `ids`: the passkeys to offer (none: any of the site's). `server`: the challenge is the
// stage's, and `signed` is what it checks; else a challenge of the page's own (opening a copy asks nothing of it).
async function press(ids, server = true) {
  const challenge = server ? await take() : null;
  let cred;
  try {
    cred = await navigator.credentials.get({ publicKey: { challenge: challenge ? unb64u(challenge) : crypto.getRandomValues(new Uint8Array(32)), rpId: parentSite(),
      ...(ids?.length ? { allowCredentials: ids.map((id) => ({ type: 'public-key', id: unb64u(id) })) } : {}), userVerification: 'preferred', timeout: 120000,
      extensions: { prf: { eval: { first: TAKINGS_INPUT } } } } });
  } catch (e) { if (cancelled(e)) return null; throw e; }
  const prf = cred.getClientExtensionResults?.().prf?.results?.first;
  const r = cred.response;
  return { cred: cred.id, prf: prf ? new Uint8Array(prf) : null,
    signed: challenge && { challenge, id: cred.id, clientDataJSON: enc(r.clientDataJSON), authenticatorData: enc(r.authenticatorData), signature: enc(r.signature) } };
}

// Plan gig's Postpone and Cancel (mo36a, server/plans.js): a press for the stage to check, or null if the sheet was closed.
export const signedPress = async (ids) => (await press(ids))?.signed || null;

// Keep a copy: the seed and keys in this browser, sealed with whichever of `passkeys` is pressed; the stage checks the
// press. 'kept' | 'cancelled' | 'no-prf' | 'no-key' | 'not-yours' | 'failed'.
export async function keepWithPasskey(adminKey, wallet, passkeys) {
  const { seedHex } = await import('./wallet.js');
  const seed = seedHex();
  if (!seed) return 'no-key';
  const pairs = (await wallet.coco.keyring.getAllKeyPairs()).filter((p) => (p.purpose ?? 'p2pk') === 'p2pk').slice(-MAX_KEYS);
  if (!pairs.length) return 'no-key';
  const got = await press(passkeys);
  if (!got) return 'cancelled';
  if (!got.prf) return 'no-prf';
  const sealed = await sealTakings(got.prf, { seed: unhex(seed), keys: pairs.map((p) => p.secretKey) }, sealAad(stageId(), got.cred));
  const r = await ask(adminKey, 'PUT', { sealed, press: got.signed });
  return r.ok ? 'kept' : r.status === 403 ? 'not-yours' : 'failed';
}

// The keys back in this browser's keyring, and the sats collected before: the seed put back where this browser has
// none (Coco's restore finds them), else swept from the old seed into this one (as recover.js does).
async function restore(back, mintUrl) {
  const { putSeed, openWallet, TAKINGS } = await import('./wallet.js');
  const put = putSeed(hexOf(back.seed));
  const wallet = await openWallet(mintUrl, TAKINGS);
  for (const k of back.keys) await wallet.coco.keyring.addKeyPair(k);
  const find = put === 'other' ? wallet.coco.wallet.sweep(mintUrl, back.seed, { units: ['sat'] }) : wallet.coco.wallet.restore(mintUrl);
  await Promise.race([find.catch(() => {}), new Promise((ok) => setTimeout(ok, 20000))]);
}

// Bring it back (Keys, Your takings): the passkey opens the copy here. 'back' | 'cancelled' | 'no-prf' | 'wrong' | 'failed'.
export async function bringBack(adminKey, mintUrl, seals) {
  const ids = Object.keys(seals || {});
  if (!ids.length) return 'failed';
  const got = await press(ids, false);
  if (!got) return 'cancelled';
  if (!got.prf) return 'no-prf';
  if (!seals[got.cred]) return 'wrong';
  let back;
  try { back = await openTakings(got.prf, seals[got.cred], sealAad(stageId(), got.cred)); } catch { return 'wrong'; }
  await restore(back, mintUrl);
  return 'back';
}

// Sign in with your passkey, on the stage's own page (session 77): one press. The stage checks it and gives back its
// setup key, kept in this browser as a sign-in link's would be; where that passkey keeps a copy, the same press's PRF
// answer opens it here and the key comes back with the money. null if the artist closed the sheet, else
// { spare: 'back' | 'none' | 'no-prf' | 'wrong' }; an error (with the stage's words) if the passkey isn't this gig's.
export async function signInHere() {
  const got = await press(null);
  if (!got) return null;
  const r = await fetch('/api/stage/passkey', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(got.signed) });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(out.error === 'not_yours' ? out.detail : 'That didn’t work: try again.');
  try { localStorage.setItem('nutpub-admin', out.key); } catch {}
  if (!out.sealed) return { spare: 'none' };
  if (!got.prf) return { spare: 'no-prf' };
  let back;
  try { back = await openTakings(got.prf, out.sealed, sealAad(stageId(), got.cred)); } catch { return { spare: 'wrong' }; }
  const health = await fetch('/api/health').then((x) => x.json());
  await restore(back, health.mint.url);
  return { spare: 'back' };
}
