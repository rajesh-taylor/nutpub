// HKDF-SHA256 from a seed, one output per job: info = utf8("refueler.nutpub.<purpose>.v1") ‖ 0x00, no salt (Rajesh's
// encryption rule: one key per job, derived and tagged). WebCrypto only, so a page that needs just this (the ticket's
// seal, client/seal.js, on the home page's passkey) doesn't load Cashu's maths with it (session 73; moved here from
// blind.js unchanged, which still exports it).
const utf8 = new TextEncoder();
export async function derive(seed, purpose, length = 32) {
  const key = await crypto.subtle.importKey('raw', seed, 'HKDF', false, ['deriveBits']);
  const tag = utf8.encode(`refueler.nutpub.${purpose}.v1`);
  const info = new Uint8Array(tag.length + 1);
  info.set(tag);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info }, key, length * 8));
}
