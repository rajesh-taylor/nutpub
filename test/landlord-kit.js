// A passkey that says what it's told (np01): a stand-in for Proton Pass and a security key, for the NutPub's own sign-in.
import { b64u } from '../server/webauthn.js';

const utf8 = new TextEncoder();
const sha = async (b) => new Uint8Array(await crypto.subtle.digest('SHA-256', b));
const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
function der(raw) {
  const int = (b) => { let i = 0; while (i < b.length - 1 && b[i] === 0) i += 1; b = b.slice(i); if (b[0] & 0x80) b = join(Uint8Array.of(0), b); return join(Uint8Array.of(2, b.length), b); };
  const both = join(int(raw.slice(0, 32)), int(raw.slice(32)));
  return join(Uint8Array.of(0x30, both.length), both);
}
// uv: unlocked with a fingerprint or a PIN. count: a security key counts its presses; a password manager says 0.
export async function passkey({ site = 'https://thenutpub.com', uv = true, counts = false } = {}) {
  const { privateKey, publicKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const id = crypto.getRandomValues(new Uint8Array(32)); let n = 0;
  const spki = b64u.enc(await crypto.subtle.exportKey('spki', publicKey));
  const page = (type, challenge, origin) => b64u.enc(utf8.encode(JSON.stringify({ type, challenge, origin, crossOrigin: false })));
  const auth = async (made, is) => { if (counts) n += 1; const head = join(await sha(utf8.encode(is.rp || new URL(is.site).hostname)), Uint8Array.of((made ? 0x41 : 0x01) | (is.uv ? 0x04 : 0)), new Uint8Array([0, 0, 0, n]));
    return made ? join(head, new Uint8Array(16), Uint8Array.of(0, id.length), id, new Uint8Array(4)) : head; };
  return {
    id: b64u.enc(id),
    make: async (challenge, over = {}) => { const is = { site, uv, ...over }; return { challenge, id: b64u.enc(id), alg: -7, publicKey: spki, clientDataJSON: page('webauthn.create', challenge, is.site), authenticatorData: b64u.enc(await auth(true, is)) }; },
    use: async (challenge, over = {}) => { const is = { site, uv, ...over }; const c = page('webauthn.get', challenge, is.site), a = await auth(false, is);
      const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, join(a, await sha(b64u.dec(c)))));
      return { challenge, id: b64u.enc(id), clientDataJSON: c, authenticatorData: b64u.enc(a), signature: b64u.enc(der(sig)) }; },
  };
}
