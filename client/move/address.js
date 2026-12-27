// Is this a Bitcoin address? (session ms01a). Its own checksum is worked out, never its shape: the test mint takes an address
// with one letter wrong and pays it, and a real mint only says something went wrong at its end. So this check is all there is.
//   bc1q…  BIP-173 (bech32)     bc1p…  BIP-350 (bech32m)     1… and 3…  the old kinds (base58, two SHA-256s)
// From @scure/base and WebCrypto; the published good and bad addresses are in test/published/bitcoin-addresses.json.
// Not one word here goes to a log, and nothing pasted is kept.
import { bech32, bech32m, base58 } from '@scure/base';

const SEGWIT = { bc: 'main', tb: 'test', bcrt: 'test' };
const OLD = { 0x00: ['main', 'p2pkh'], 0x05: ['main', 'p2sh'], 0x6f: ['test', 'p2pkh'], 0xc4: ['test', 'p2sh'] };
const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
const sha256 = async (b) => new Uint8Array(await crypto.subtle.digest('SHA-256', b));

// A newer address: { net, version, program } or null. BIP-350's own steps: version 0 with the first checksum, 1 to 16 with the
// second, 2 to 40 bytes, and 20 or 32 for version 0.
function segwit(text) {
  for (const [kind, coder] of [['bech32', bech32], ['bech32m', bech32m]]) {
    const d = coder.decodeUnsafe(text, 90);
    const net = d && SEGWIT[d.prefix];
    if (!net || !d.words.length) continue;
    const version = d.words[0];
    if (version > 16 || (version === 0) !== (kind === 'bech32')) return null;
    const program = coder.fromWordsUnsafe(d.words.slice(1)); // null: letters left over
    if (!program || program.length < 2 || program.length > 40 || (version === 0 && ![20, 32].includes(program.length))) return null;
    return { net, version, program };
  }
  return null;
}
// An older one, or anything else written the same way: { version, payload } or null.
async function checked58(text) {
  if (text.length > 120) return null;
  let b;
  try { b = base58.decode(text); } catch { return null; }
  if (b.length < 5) return null;
  const body = b.slice(0, -4), sum = await sha256(await sha256(body));
  return b.slice(-4).every((x, i) => x === sum[i]) ? { version: body[0], payload: body.slice(1) } : null;
}

// Any Bitcoin address there is: { net: 'main' | 'test', kind, script } or null. script: what Bitcoin itself is told, in hex.
export async function decodeAddress(text) {
  const s = segwit(text);
  if (s) {
    const kind = s.version === 0 ? (s.program.length === 20 ? 'p2wpkh' : 'p2wsh') : s.version === 1 && s.program.length === 32 ? 'p2tr' : 'unused';
    return { net: s.net, kind, script: `${hex([s.version ? 0x50 + s.version : 0, s.program.length])}${hex(s.program)}` };
  }
  const o = await checked58(text);
  const [net, kind] = (o && o.payload.length === 20 && OLD[o.version]) || [];
  return net ? { net, kind, script: kind === 'p2pkh' ? `76a914${hex(o.payload)}88ac` : `a914${hex(o.payload)}87` } : null;
}

// What to say for each no. Few words, and what to do.
export const SAY = {
  empty: 'Paste a Bitcoin address.',
  lightning: 'That’s a Lightning address. Paste a Bitcoin one.',
  secret: 'That’s a private key, not an address. Never paste it anywhere.',
  coin: 'That address is for another coin. Paste a Bitcoin one.',
  test: 'That’s a test address. Real sats can’t go there.',
  capitals: 'Some capitals, some small letters: that address has a mistake in it. Copy it again.',
  mistake: 'There’s a mistake in that address. Copy it again.',
  unused: 'Bitcoin doesn’t use that kind of address yet. Paste another.',
  not: 'That isn’t a Bitcoin address.',
};

const COINS = /^(ltc1|tltc1|lq1|ex1|dgb1|vtc1|grs1|btg1|bitcoincash:|bchtest:|ecash:|ethereum:|litecoin:|dogecoin:|0x[0-9a-f]{40}$|addr1|cosmos1)/i;
const SECRETS = [0x80, 0xef]; // a private key, written the old way (a WIF)

// What somebody pasted: { ok: true, address, kind } or { ok: false, why, say }. test: the mint is the test one, the only
// one a test address passes on. Spaces go (the page shows an address in fours); so do bitcoin: and what follows the address.
export async function readAddress(pasted, { test = false } = {}) {
  const no = (why) => ({ ok: false, why, say: SAY[why] });
  let t = String(pasted ?? '').replace(/\s+/g, '');
  if (!t) return no('empty');
  if (/^(nsec1|xprv|yprv|zprv|tprv)/i.test(t)) return no('secret');
  if (/^(lightning:|lnurl|lnbc|lntb|lno1|lntbs)/i.test(t) || /^[^@]+@[^@]+\.[^@]+$/.test(t)) return no('lightning');
  if (/^bitcoin:/i.test(t)) {
    const [, address, rest = ''] = /^bitcoin:(?:\/\/)?([^?]*)\??(.*)$/i.exec(t);
    if (/(^|&)req-/i.test(rest)) return no('not'); // it asks for something this page doesn't know (BIP-21): refused, not ignored
    if (!address) return no(/(^|&)(lightning|lno)=/i.test(rest) ? 'lightning' : 'not');
    t = address;
  }
  if (COINS.test(t)) return no('coin');
  const a = await decodeAddress(t);
  if (a) {
    if (a.net === 'test' && !test) return no('test');
    if (a.kind === 'unused') return no('unused'); // a right checksum, but today anybody could take what's sent there
    // One way of writing it, so the same address is always the same: the newer ones in small letters.
    return { ok: true, address: /^(bc|tb|bcrt)1/i.test(t) ? t.toLowerCase() : t, kind: a.kind };
  }
  if (/^(bc|tb|bcrt)1/i.test(t)) return no(t !== t.toLowerCase() && t !== t.toUpperCase() ? 'capitals' : 'mistake');
  const o = await checked58(t);
  if (o) return no(SECRETS.includes(o.version) && [32, 33].includes(o.payload.length) ? 'secret' : o.payload.length === 20 ? 'coin' : 'not');
  if (/^[13][1-9A-HJ-NP-Za-km-z]{24,34}$/.test(t)) return no('mistake');
  return no('not');
}
