// What a ticket's door QR holds (wn14c-test): the proof (blind.js, doorProof: 166 bytes) as digits. A QR packs digits
// tighter than letters, so the code is 57 squares a side, not 77, and reads from further away in a dim room. No crypto
// here, so the door and the bar read a link without loading any. The server's own routes still take the b64u form.
const BYTES = 166;
const DIGITS = 400; // 166 bytes are never more
export function proofDigits(proof) {
  const bin = atob(proof.replace(/-/g, '+').replace(/_/g, '/'));
  return BigInt(`0x${[...bin].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('')}`).toString().padStart(DIGITS, '0');
}
export function digitsProof(d) {
  if (!/^\d{400}$/.test(d || '')) return null;
  const h = BigInt(d).toString(16).padStart(BYTES * 2, '0');
  if (h.length !== BYTES * 2) return null; // digits past the last proof there could be
  return btoa(String.fromCharCode(...h.match(/../g).map((x) => parseInt(x, 16)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
// A ticket link's proof, from what follows its #: d= is digits, b= the letters of a page opened before this change.
export const proofIn = (params) => digitsProof(params.get('d')) || params.get('b') || null;
