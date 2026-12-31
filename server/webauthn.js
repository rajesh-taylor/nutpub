// A passkey's answer, checked (WebAuthn, ES256, Ed25519 and RS256 with WebCrypto): no server and no storage in here, so
// the door phone can check its own helper's press when there's no signal (client/door.js, session wn14e). The server's
// side, its challenges and its routes: passkey.js.
const utf8 = new TextEncoder();
export const b64u = {
  enc: (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  dec: (text) => {
    const s = String(text || '').replace(/-/g, '+').replace(/_/g, '/');
    return Uint8Array.from(atob(s + '='.repeat((4 - (s.length % 4)) % 4)), (ch) => ch.charCodeAt(0));
  },
};
const sha256 = async (bytes) => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
const equal = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
export const concat = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };

const ALGS = {
  [-7]: { key: { name: 'ECDSA', namedCurve: 'P-256' }, verify: { name: 'ECDSA', hash: 'SHA-256' }, der: 32 },
  [-8]: { key: { name: 'Ed25519' }, verify: { name: 'Ed25519' } },
  [-257]: { key: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, verify: { name: 'RSASSA-PKCS1-v1_5' } },
};
export const ALG_IDS = Object.keys(ALGS).map(Number);

// An ECDSA signature arrives in DER (SEQUENCE { INTEGER r, INTEGER s }); WebCrypto wants r and s side by side.
export function derToRaw(der, size = 32) {
  const fail = () => { throw new Error('bad_signature'); };
  if (der[0] !== 0x30 || der.length < 8) fail();
  let o = 2;
  if (der[1] & 0x80) o = 2 + (der[1] & 0x7f);
  const part = () => {
    if (der[o] !== 0x02) fail();
    const len = der[o + 1];
    let n = der.slice(o + 2, o + 2 + len);
    o += 2 + len;
    while (n.length > size && n[0] === 0) n = n.slice(1);
    if (n.length > size) fail();
    return concat(new Uint8Array(size - n.length), n);
  };
  const r = part();
  const s = part();
  if (o !== der.length) fail();
  return concat(r, s);
}

// The authenticator's data: the site's hash (32 bytes), flags, the sign count; on registration, the credential's id.
export function readAuthData(bytes) {
  if (bytes.length < 37) throw new Error('bad_auth_data');
  const flags = bytes[32];
  const out = { rpIdHash: bytes.slice(0, 32), up: !!(flags & 0x01), uv: !!(flags & 0x04), synced: !!(flags & 0x10),
    count: new DataView(bytes.buffer, bytes.byteOffset + 33, 4).getUint32(0) };
  if (flags & 0x40 && bytes.length >= 55) {
    const len = (bytes[53] << 8) | bytes[54];
    out.credentialId = bytes.slice(55, 55 + len);
  }
  return out;
}

// What both ceremonies check: the browser's own record (type, challenge, origin) and the site's hash.
async function common({ clientDataJSON, authenticatorData }, want) {
  const cd = JSON.parse(new TextDecoder().decode(b64u.dec(clientDataJSON)));
  if (want.devOrigin) want = { ...want, ...want.devOrigin(cd.origin) }; // the server in development (passkey.js)
  if (cd.type !== want.type) throw new Error('wrong_type');
  if (cd.challenge !== want.challenge) throw new Error('wrong_challenge');
  if (cd.origin !== want.origin || cd.crossOrigin === true) throw new Error('wrong_origin');
  const auth = readAuthData(b64u.dec(authenticatorData));
  if (!equal(auth.rpIdHash, await sha256(utf8.encode(want.rpId)))) throw new Error('wrong_site');
  if (!auth.up) throw new Error('no_presence');
  return auth;
}

// A new passkey (attestation "none": we trust the phone, as everywhere else). Returns what to keep.
export async function checkCreate(r, want) {
  const auth = await common(r, { ...want, type: 'webauthn.create' });
  const alg = Number(r.alg);
  if (!ALGS[alg]) throw new Error('unsupported_alg');
  if (!auth.credentialId || b64u.enc(auth.credentialId) !== r.id) throw new Error('wrong_id');
  await crypto.subtle.importKey('spki', b64u.dec(r.publicKey), ALGS[alg].key, false, ['verify']); // a key that loads
  return { id: r.id, publicKey: r.publicKey, alg, count: auth.count, synced: auth.synced, verified: auth.uv };
}

// A passkey check: its signature over the authenticator's data and the hash of the browser's record.
export async function checkGet(r, stored, want) {
  const auth = await common(r, { ...want, type: 'webauthn.get' });
  const a = ALGS[stored.alg];
  if (!a) throw new Error('unsupported_alg');
  const key = await crypto.subtle.importKey('spki', b64u.dec(stored.publicKey), a.key, false, ['verify']);
  const signed = concat(b64u.dec(r.authenticatorData), await sha256(b64u.dec(r.clientDataJSON)));
  let sig = b64u.dec(r.signature);
  if (a.der) sig = derToRaw(sig, a.der);
  if (!(await crypto.subtle.verify(a.verify, key, sig, signed))) throw new Error('bad_signature');
  // Synced passkeys always say 0; one that counts must count up, or it's been copied.
  if (auth.count && stored.count && auth.count <= stored.count) throw new Error('cloned');
  return auth;
}
