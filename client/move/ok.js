// What the artist's passkey signs to move sats out (session ms01a): this address, this many sats and the most it may cost,
// once. The browser and the stage (server/moving.js) each work it out for themselves, so a press for one move is no use for
// another. Nothing is encrypted here and there's no key in it: two SHA-256s, each under a tag used for nothing else.
//
// The stage is never told the address, only a fingerprint of it. Every address on Bitcoin can be read by anybody, so a plain
// fingerprint could be looked up; 32 random bytes that stay in the browser go in with it.
export const MOVE_OK = 'refueler.nutpub.move-ok.v1';
export const MOVE_TO = 'refueler.nutpub.move-to.v1';

const text = new TextEncoder();
const hexed = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
export const unhex = (s) => Uint8Array.from(String(s).match(/../g) || [], (h) => parseInt(h, 16));
export const randomHex = (n) => hexed(crypto.getRandomValues(new Uint8Array(n)));
const b64u = (b) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const be64 = (n) => { if (!Number.isSafeInteger(n) || n < 0) throw new Error('not a whole number'); const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(n)); return b; };
const sha256 = async (tag, ...parts) => new Uint8Array(await crypto.subtle.digest('SHA-256', Uint8Array.from([text.encode(tag), [0], ...parts].flatMap((x) => [...x]))));

// The address's fingerprint, in hex. salt: 32 random bytes in hex, one move's own.
export async function fingerprint(address, salt) {
  if (!/^[0-9a-f]{64}$/.test(salt)) throw new Error('no salt');
  return hexed(await sha256(MOVE_TO, unhex(salt), text.encode(address)));
}
// What goes to the passkey as its challenge. once: the stage's one-time number (40 bytes, base64url, server/passkey.js).
// Every part has its own fixed length, so no two moves can be written the same way.
export async function moveOk({ once, finger, sats, fee }) {
  if (!/^[A-Za-z0-9_-]{54}$/.test(once || '') || !/^[0-9a-f]{64}$/.test(finger || '')) throw new Error('not a move');
  return b64u(await sha256(MOVE_OK, text.encode(once), unhex(finger), be64(sats), be64(fee)));
}
