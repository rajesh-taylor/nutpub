// A mint of our own for tests: it signs coins, keeps what it signed (restore, NUT-09) and what was spent, and can be slow or
// away. Nothing leaves the laptop. Used by paid-once.test.js and paying.test.js, over stage-kit.js.
// Since ms01a it swaps, quotes a payment to a Bitcoin address, pays it now, later or never, and gives change (m.set, below), so
// moving.test.js can make an hour pass, or have a mint do what testnut never shows.
// Since as01b it takes Lightning: an invoice asked for, paid by somebody (m.scan), and its coins made once (NUT-04).
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { getEncodedToken, blindMessage, createBlindSignature, createDLEQProof, unblindSignature, getPubKeyFromPrivKey, hashToCurve, deriveKeysetId } from '@cashu/cashu-ts';

export const MINT = 'https://mint.test';
export const KEYSET = '00ad268c4d1f5826';
const hex = (b) => Buffer.from(b).toString('hex');
const text = new TextEncoder();
const PRIVS = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [String(2 ** i), Uint8Array.from(Buffer.from(`${'6d'.repeat(31)}${(i + 1).toString(16).padStart(2, '0')}`, 'hex'))]));
const KEYS = Object.fromEntries(Object.entries(PRIVS).map(([a, k]) => [a, hex(getPubKeyFromPrivKey(k))]));
export const artist = hex(secp256k1.getPublicKey(secp256k1.utils.randomSecretKey(), true));

// An invoice's shape, its time in it as a real one has (client/topping.js lifeOf): nobody could pay it.
const ABC = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const five = (n, len) => Array.from({ length: len }, (_, i) => ABC[Math.floor(n / 32 ** (len - 1 - i)) % 32]).join('');
const bolt11 = (sats, at, id) => { const name = [...id].map((c) => five(c.charCodeAt(0), 2)).join(''); return `lnbc${sats * 10}n1${five(Math.floor(at / 1000), 7)}p${five(name.length, 2)}${name}${'q'.repeat(110)}`; };
// named: its keys under the name they really make, or the fan's wallet (Coco) won't take them (sats-in.test.js).
export function mint({ quick = false, clock = Date.now, named = false } = {}) {
  const ID = named ? deriveKeysetId(KEYS, { versionByte: 0 }) : KEYSET;
  const { sign1, isOurs, y } = quick ? QUICK : REAL;
  const signed = new Map(); // B_ → what the mint gave for it
  const spent = new Set();
  const m = { slow: 0, away: false, asked: {}, quotes: new Map(), paid: [], taken: 0, given: 0, invoices: new Map(), got: 0, issued: 0, hold: null,
    // What this mint is like. fee(sats): its reserve; keeps: how much of it it really uses. ppk: thousandths of a sat a coin.
    // pays: 'now' | 'soon' (at the next question) | 'held' (until m.mine()) | 'no' (refused). change: 'give' | 'late' (20 s after) | 'none'.
    // again: what the same request gets a second time: 'same' or 'no'. strict: a number that ran out isn't paid (testnut pays it).
    // most: coins in one request (testnut: 1,000, code 11014).
    set: { min: 1, max: 500_000, ppk: 0, fee: (n) => Math.ceil(n / 50), keeps: 1, life: 120_000, pays: 'soon', change: 'give', again: 'same', strict: false, most: 1000, onchain: true, forget: false, invoice: 600_000 } };
  // The coins a phone is about to have made for n sats: { amount, id, secret, r, B_ }.
  m.coins = (n, key = artist) => Array.from({ length: 20 }, (_, i) => 2 ** i).filter((a) => n & a).map((amount) => {
    const secret = JSON.stringify(['P2PK', { nonce: hex(crypto.getRandomValues(new Uint8Array(32))), data: key, tags: [['sigflag', 'SIG_INPUTS']] }]);
    const { B_, r } = blindMessage(text.encode(secret));
    return { amount, id: ID, secret, r: r.toString(16).padStart(64, '0'), B_: B_.toHex(true) };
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
  // A note of somebody else's, to be pasted: coins locked to nobody. { token, secrets }.
  m.plain = (n) => { const coins = m.split(n).map((amount) => { const secret = hex(crypto.getRandomValues(new Uint8Array(32))); const { B_, r } = blindMessage(text.encode(secret)); return { amount, id: ID, secret, r: r.toString(16).padStart(64, '0'), B_: B_.toHex(true) }; });
    return { token: m.token(coins), secrets: coins.map((c) => c.secret) }; };
  m.blinds = (n) => m.split(n).map((amount) => ({ amount, id: ID, B_: blindMessage(text.encode(hex(crypto.getRandomValues(new Uint8Array(32))))).B_.toHex(true) })); // what somebody else's wallet asks to be signed
  m.spend = (coins) => { for (const c of coins) spent.add(hashToCurve(text.encode(c.secret)).toHex(true)); };
  // ---- Moving sats out (ms01a).
  const pending = new Map(), kept = new Set(); // a coin's Y → the payment it's in; blanks waiting for change
  const no = (code, detail) => Response.json({ code, detail }, { status: 400 });
  const feeOf = (n) => Math.ceil(n * m.set.ppk / 1000), total = (list) => list.reduce((n, x) => n + x.amount, 0);
  const sizes = Object.keys(PRIVS).map(Number).sort((a, b) => b - a);
  m.keyset = { id: ID, unit: 'sat', keys: KEYS };
  m.split = (n) => { const out = []; for (const s of sizes) while (n >= s) { out.push(s); n -= s; } return out; };
  const signTo = (B_, amount, id) => { const s = sign1(B_, amount, id); signed.set(B_, s); return s; };
  m.give = signTo; // a coin of anybody's, as if it had been paid for
  m.isSpent = (secret) => spent.has(y(secret));
  const usable = (ins) => { const Ys = ins.map((c) => y(c.secret)); if (new Set(Ys).size !== Ys.length || !ins.every(isOurs)) return no(10003, 'Token not verified'); if (Ys.some((Y) => spent.has(Y))) return no(11001, 'Token already spent'); if (Ys.some((Y) => pending.has(Y))) return no(11002, 'Proofs are pending'); return null; };
  const ask = {
    swap({ inputs, outputs }) {
      if (Math.max(inputs.length, outputs.length) > m.set.most) return no(11014, 'Maximum inputs exceeded');
      const bad = usable(inputs); if (bad) return bad;
      if (outputs.some((o) => signed.has(o.B_) || kept.has(o.B_))) return no(11003, 'Blinded message already signed');
      if (total(outputs) + feeOf(inputs.length) !== total(inputs)) return no(11005, 'Not balanced');
      for (const c of inputs) spent.add(y(c.secret));
      m.taken += feeOf(inputs.length);
      return { signatures: outputs.map((o) => signTo(o.B_, o.amount, o.id)) };
    },
    invoice({ amount }) {
      const quote = `i${hex(crypto.getRandomValues(new Uint8Array(12)))}`;
      const q = { quote, request: bolt11(amount, clock(), quote), amount, unit: 'sat', state: 'UNPAID', expiry: Math.floor((clock() + m.set.invoice) / 1000) };
      m.invoices.set(quote, q);
      return { ...q };
    },
    issue({ quote, outputs }) {
      const q = m.invoices.get(quote);
      if (!q) return no(20000, 'Unknown quote');
      if (q.state === 'UNPAID') return no(20001, 'Quote not paid');
      if (q.state === 'ISSUED') return no(20002, 'Tokens already issued');
      if (outputs.some((o) => signed.has(o.B_) || kept.has(o.B_))) return no(11003, 'Blinded message already signed');
      if (total(outputs) !== q.amount) return no(11005, 'Not balanced');
      q.state = 'ISSUED'; m.issued += q.amount;
      return { signatures: outputs.map((o) => signTo(o.B_, o.amount, o.id)) };
    },
    quote({ request, amount }) {
      if (amount < m.set.min || amount > m.set.max) return no(11006, 'Amount outside of limit range');
      const q = { quote: `q${hex(crypto.getRandomValues(new Uint8Array(12)))}`, amount, unit: 'sat', method: 'onchain', state: 'UNPAID', expiry: Math.floor((clock() + m.set.life) / 1000), request,
        fee_options: [{ fee_index: 3, fee_reserve: m.set.fee(amount), estimated_blocks: 1 }], selected_fee_index: null, outpoint: null };
      m.quotes.set(q.quote, q);
      return m.seen(q);
    },
    melt({ quote, fee_index, inputs, outputs = [] }) {
      const q = m.quotes.get(quote);
      if (!q) return no(20000, 'Unknown quote');
      if (q.state !== 'UNPAID') return m.set.again === 'same' ? { ...m.seen(q), state: 'PENDING' } : no(q.state === 'PAID' ? 20006 : 20005, 'Quote already paid or pending');
      if (m.set.pays === 'no') return no(20004, 'Payment failed');
      if (m.set.strict && clock() > q.expiry * 1000) return no(20007, 'Quote is expired');
      const bad = usable(inputs); if (bad) return bad;
      if (outputs.some((o) => signed.has(o.B_) || kept.has(o.B_))) return no(11003, 'Blinded message already signed');
      const way = q.fee_options.find((x) => x.fee_index === fee_index);
      if (!way) return no(50000, `fee_index ${fee_index} not found`);
      if (total(inputs) < q.amount + way.fee_reserve + feeOf(inputs.length)) return no(11005, 'Not enough');
      for (const c of inputs) pending.set(y(c.secret), quote);
      for (const o of outputs) kept.add(o.B_);
      Object.assign(q, { state: 'PENDING', selected_fee_index: fee_index, ins: inputs, outs: outputs, reserve: way.fee_reserve });
      if (m.set.pays === 'now') m.settle(q);
      return m.seen(q);
    },
  };
  m.seen = ({ ins, outs, reserve, back, due, at, ...q }) => ({ ...q, ...(q.state === 'PAID' && back?.length ? { change: back } : {}) });
  // It has gone to Bitcoin: the coins are spent, and what's over comes back on the blanks.
  m.settle = (q) => {
    const fee = Math.round(q.reserve * m.set.keeps);
    let over = m.set.change === 'none' ? 0 : total(q.ins) - q.amount - feeOf(q.ins.length) - fee;
    const amounts = m.split(over).slice(0, q.outs.length);
    over = amounts.reduce((n, a) => n + a, 0);
    for (const c of q.ins) { pending.delete(y(c.secret)); spent.add(y(c.secret)); }
    for (const o of q.outs) kept.delete(o.B_);
    m.paid.push({ q: q.quote, to: q.request, sats: q.amount }); m.given += over; m.taken += total(q.ins) - q.amount - over;
    Object.assign(q, { state: 'PAID', at: clock(), outpoint: `${'0'.repeat(64)}:0`, back: [], due: { amounts, at: clock() + (m.set.change === 'late' ? 20_000 : 0) } });
    m.changed();
  };
  // Its change is signed when it's due: until then nobody can find it, however they ask.
  m.changed = () => { for (const q of m.quotes.values()) if (q.due && clock() >= q.due.at) { q.back = q.due.amounts.map((a, i) => signTo(q.outs[i].B_, a, q.outs[i].id)); q.due = null; } };
  // Bitcoin gets on with what's been held: paid, or failed, its coins as they were.
  m.mine = (how = 'paid') => { for (const q of m.quotes.values()) if (q.state === 'PENDING') { if (how === 'paid') m.settle(q); else { for (const c of q.ins) pending.delete(y(c.secret)); for (const o of q.outs) kept.delete(o.B_); q.state = 'UNPAID'; } } };

  // A fan's wallet pays an invoice: true, or false: it has run out (their wallet won't), or it was paid before.
  m.scan = (request, { late = false } = {}) => { const q = [...m.invoices.values()].find((x) => x.request === request); if (!q || q.state !== 'UNPAID' || (!late && clock() > q.expiry * 1000)) return false; q.state = 'PAID'; m.got += q.amount; return true; };

  m.fetch = async (u, o = {}) => {
    m.changed();
    const url = new URL(u?.url || u);
    if (url.origin !== MINT) throw new Error(`asked ${url}`);
    m.asked[url.pathname] = (m.asked[url.pathname] || 0) + 1;
    if (m.slow) await new Promise((ok) => setTimeout(ok, m.slow));
    if (m.away) throw new TypeError('fetch failed');
    const say = (x) => Response.json(x), body = o.body ? JSON.parse(o.body) : null;
    if (url.pathname === '/v1/keysets') return say({ keysets: [{ id: ID, unit: 'sat', active: true, input_fee_ppk: m.set.ppk }] });
    if (url.pathname.startsWith('/v1/keys')) return say({ keysets: [{ id: ID, unit: 'sat', keys: KEYS }] });
    if (url.pathname === '/v1/checkstate') return say({ states: body.Ys.map((Y) => ({ Y, state: spent.has(Y) ? 'SPENT' : pending.has(Y) ? 'PENDING' : 'UNSPENT' })) });
    if (url.pathname === '/v1/restore') { const have = body.outputs.filter((x) => signed.has(x.B_)); return say({ outputs: have, signatures: have.map((x) => signed.get(x.B_)) }); }
    const answer = (r) => (r instanceof Response ? r : say(r));
    if (url.pathname === '/v1/info') return say({ nuts: { ...(named ? Object.fromEntries([7, 8, 9, 10, 11, 12].map((x) => [x, { supported: true }])) : {}), 4: { methods: [{ method: 'bolt11', unit: 'sat', min_amount: 1, max_amount: 500_000 }], disabled: false }, 5: { methods: [{ method: 'bolt11', unit: 'sat', min_amount: 1, max_amount: 500_000 }, ...(m.set.onchain ? [{ method: 'onchain', unit: 'sat', min_amount: m.set.min, max_amount: m.set.max }] : [])], disabled: false } } });
    if (url.pathname === '/v1/swap') { const r = ask.swap(body); await m.hold?.('swap'); return answer(r); }
    if (url.pathname === '/v1/mint/quote/bolt11') return answer(ask.invoice(body));
    if (url.pathname.startsWith('/v1/mint/quote/bolt11/')) { const q = m.invoices.get(url.pathname.split('/').pop()); return q ? say({ ...q }) : no(20000, 'Unknown quote'); }
    if (url.pathname === '/v1/mint/bolt11') { const r = ask.issue(body); await m.hold?.('issue'); return answer(r); }
    if (url.pathname === '/v1/melt/quote/onchain') return answer(ask.quote(body));
    if (url.pathname === '/v1/melt/onchain') return answer(ask.melt(body));
    if (url.pathname.startsWith('/v1/melt/quote/onchain/')) {
      const q = m.quotes.get(url.pathname.split('/').pop());
      if (!q || (m.set.forget && clock() > q.expiry * 1000)) return no(20000, 'Unknown quote');
      const was = m.seen(q);
      if (q.state === 'PENDING' && m.set.pays === 'soon') { m.settle(q); return say(was); }
      return say(was);
    }
    throw new Error(`asked ${url}`);
  };
  return m;
}
// How a coin is signed and told from a made-up one. QUICK: names in place of the sums, for a thousand nights in a few seconds;
// moving.test.js's own coins go with it.
const REAL = {
  sign1(B_, amount, id) {
    const B = secp256k1.Point.fromHex(B_), { e, s } = createDLEQProof(B, PRIVS[amount]);
    return { id, amount, C_: createBlindSignature(B, PRIVS[amount], id).C_.toHex(true), dleq: { e: hex(e), s: hex(s) } };
  },
  isOurs: (c) => { try { return hashToCurve(text.encode(c.secret)).multiply(secp256k1.Point.Fn.fromBytes(PRIVS[c.amount])).toHex(true) === c.C; } catch { return false; } },
  y: (secret) => hashToCurve(text.encode(secret)).toHex(true),
};
const QUICK = { sign1: (B_, amount, id) => ({ id, amount, C_: `${amount}*${B_}` }), isOurs: (c) => c.C === `${c.amount}*B${c.secret}`, y: (secret) => `Y${secret}` };
