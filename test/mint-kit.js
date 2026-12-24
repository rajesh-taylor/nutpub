// A mint of our own for tests: it signs coins, keeps what it signed (restore, NUT-09) and what was spent, and can be slow or
// away. Nothing leaves the laptop. Used by paid-once.test.js and paying.test.js, over stage-kit.js.
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { getEncodedToken, blindMessage, createBlindSignature, createDLEQProof, unblindSignature, getPubKeyFromPrivKey, hashToCurve } from '@cashu/cashu-ts';

export const MINT = 'https://mint.test';
export const KEYSET = '00ad268c4d1f5826';
const hex = (b) => Buffer.from(b).toString('hex');
const text = new TextEncoder();
const PRIVS = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [String(2 ** i), Uint8Array.from(Buffer.from(`${'6d'.repeat(31)}${(i + 1).toString(16).padStart(2, '0')}`, 'hex'))]));
const KEYS = Object.fromEntries(Object.entries(PRIVS).map(([a, k]) => [a, hex(getPubKeyFromPrivKey(k))]));
export const artist = hex(secp256k1.getPublicKey(secp256k1.utils.randomSecretKey(), true));

export function mint() {
  const signed = new Map(); // B_ → what the mint gave for it
  const spent = new Set();
  const m = { slow: 0, away: false, asked: {} };
  // The coins a phone is about to have made for n sats: { amount, id, secret, r, B_ }.
  m.coins = (n, key = artist) => Array.from({ length: 20 }, (_, i) => 2 ** i).filter((a) => n & a).map((amount) => {
    const secret = JSON.stringify(['P2PK', { nonce: hex(crypto.getRandomValues(new Uint8Array(32))), data: key, tags: [['sigflag', 'SIG_INPUTS']] }]);
    const { B_, r } = blindMessage(text.encode(secret));
    return { amount, id: KEYSET, secret, r: r.toString(16).padStart(64, '0'), B_: B_.toHex(true) };
  });
  // The mint makes them (the phone's swap).
  m.sign = (coins) => { for (const c of coins) {
    const B = secp256k1.Point.fromHex(c.B_), { e, s } = createDLEQProof(B, PRIVS[c.amount]);
    signed.set(c.B_, { id: c.id, amount: c.amount, C_: createBlindSignature(B, PRIVS[c.amount], KEYSET).C_.toHex(true), dleq: { e: hex(e), s: hex(s) } });
  } };
  // The payment they make, as the phone would send it.
  m.token = (coins) => { m.sign(coins); return getEncodedToken({ mint: MINT, unit: 'sat', proofs: coins.map((c) => {
    const g = signed.get(c.B_);
    return { id: c.id, amount: c.amount, secret: c.secret, C: unblindSignature(secp256k1.Point.fromHex(g.C_), BigInt(`0x${c.r}`), secp256k1.Point.fromHex(KEYS[c.amount])).toHex(true), dleq: { ...g.dleq, r: c.r } };
  }) }); };
  m.pay = (n, key) => m.token(m.coins(n, key));
  m.spend = (coins) => { for (const c of coins) spent.add(hashToCurve(text.encode(c.secret)).toHex(true)); };
  m.fetch = async (u, o = {}) => {
    const url = new URL(u?.url || u);
    if (url.origin !== MINT) throw new Error(`asked ${url}`);
    m.asked[url.pathname] = (m.asked[url.pathname] || 0) + 1;
    if (m.slow) await new Promise((ok) => setTimeout(ok, m.slow));
    if (m.away) throw new TypeError('fetch failed');
    const say = (x) => Response.json(x), body = o.body ? JSON.parse(o.body) : null;
    if (url.pathname === '/v1/keysets') return say({ keysets: [{ id: KEYSET, unit: 'sat', active: true }] });
    if (url.pathname.startsWith('/v1/keys')) return say({ keysets: [{ id: KEYSET, unit: 'sat', keys: KEYS }] });
    if (url.pathname === '/v1/checkstate') return say({ states: body.Ys.map((Y) => ({ Y, state: spent.has(Y) ? 'SPENT' : 'UNSPENT' })) });
    if (url.pathname === '/v1/restore') { const have = body.outputs.filter((x) => signed.has(x.B_)); return say({ outputs: have, signatures: have.map((x) => signed.get(x.B_)) }); }
    throw new Error(`asked ${url}`);
  };
  return m;
}
