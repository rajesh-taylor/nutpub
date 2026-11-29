// The NUT-24 gate: 402 with a NUT-18 payment request (creqA) in X-Cashu; the retry carries a cashuB token in X-Cashu.
// Every payment is locked to its owner's key (NUT-11 P2PK). The gate checks it and never swaps it: this server
// can't spend a sat. The owner collects on Takings, the one place the key is.
// Checks, cheapest first: token parses -> mint -> unit -> amount -> keyset (no mint call) -> locked -> to the owner
// -> exactly the conditions asked for -> not used here -> signed by the mint, NUT-12 -> unspent at the mint, NUT-07.
// Each refusal has its own code.
// Signed by the mint (session 71): each coin's DLEQ proof, checked with cashu-ts against the mint's public keys. A coin
// the mint never signed is unspent to NUT-07, so without this a made-up coin at the asked price passed every 402.
// About 3 ms of CPU a coin (a ticket 8-12 coins): the site has 30 s of CPU a request (session 72 checked
// the dashboard), so every stage checks. DLEQ=0 can still turn it off, on a test-mint stage only (mint.js); a forged coin
// then gets no further than Collect, where the mint refuses it, and nothing is marked collected until it's spent.
// Session 72: each stage's own mint (mint.js), so the keys below are kept per mint.
import { PaymentRequest, getTokenMetadata, getDecodedToken, hashToCurve, hasValidDleq, sumProofs } from '@cashu/cashu-ts';
import { mintUrl, dleqOn } from './mint.js';
import { one, sql, batch } from './db.js';
import { showOf } from './shows.js';
import { json, randomHex, now } from './http.js';

const norm = (url) => String(url || '').replace(/\/+$/, '');
export const MAX_COINS = 64;

// The mint's keyset ids (token v4 carries short ids), kept for 10 minutes per Worker and mint. `fresh`: a coin carries an
// id the list hasn't got (the mint has just made new keys): ask again now, at most every 30 s, rather than refuse a good
// coin for up to 10 minutes (session 72). Old keysets the mint still lists stay good: it still takes their coins.
const keysets = new Map();
export async function keysetIds(fresh = false) {
  const mint = mintUrl();
  const had = keysets.get(mint);
  const age = had ? Date.now() - had.at : Infinity;
  if (age > 600_000 || (fresh && age > 30_000)) {
    const { keysets: list } = await fetch(`${mint}/v1/keysets`, { signal: AbortSignal.timeout(8000) }).then((r) => r.json());
    keysets.set(mint, { ids: list.map((k) => k.id), at: Date.now() });
  }
  return keysets.get(mint).ids;
}

// The mint's public keys for one keyset (NUT-01: an amount's key never changes for an id), kept per Worker and mint.
// Only ids the mint lists (keysetIds) get here.
const mintKeys = new Map();
async function keysOf(id) {
  const mint = mintUrl();
  const at = `${mint} ${id}`;
  if (!mintKeys.has(at)) {
    const res = await fetch(`${mint}/v1/keys/${id}`, { signal: AbortSignal.timeout(8000) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.detail || `mint said ${res.status}`), { status: res.status });
    const ks = Array.isArray(data.keysets) ? data.keysets.find((k) => k?.id === id) : null;
    if (!ks || typeof ks.keys !== 'object' || !ks.keys) throw new Error(`the mint sent no keys for ${id}`);
    mintKeys.set(at, ks);
  }
  return mintKeys.get(at);
}
// NUT-12: null if the mint signed every coin, else the refusal's code. A coin must carry its DLEQ proof (cashu-ts's
// `require`: NUT-12 alone accepts a coin without one, and a forger would leave it off). Stops at the first bad coin.
// cashu-ts-rc14 has no hasValidDleq: there, `verifyReceivedProofs(proofs, (id) => keys[id], { require: true })`.
export async function unsigned(proofs) {
  const keys = {};
  for (const id of new Set(proofs.map((p) => p.id))) keys[id] = await keysOf(id);
  for (const p of proofs) {
    if (!p.dleq) return 'no_dleq';
    let ok = false;
    try { ok = hasValidDleq(p, keys[p.id], { require: true }); } catch {} // an amount the keyset lacks, a point that isn't one
    if (!ok) return 'bad_dleq';
  }
  return null;
}

// The mint's word on each proof (NUT-07): 'UNSPENT' | 'PENDING' | 'SPENT', in the proofs' order.
const utf8 = new TextEncoder();
export async function proofStates(proofs) {
  const Ys = proofs.map((p) => hashToCurve(utf8.encode(p.secret)).toHex(true));
  const res = await fetch(`${mintUrl()}/v1/checkstate`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ Ys }), signal: AbortSignal.timeout(8000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.detail || `mint said ${res.status}`), { status: res.status });
  return Ys.map((Y) => data.states?.find((s) => s.Y === Y)?.state);
}
// The public test mint now and then drops a request when tips come quickly (Rajesh 21 Nov, gig 1's taps): ask once
// more, after a breath, before telling the fan it isn't answering. A plain refusal (4xx) is final.
async function proofStatesAgain(proofs) {
  try { return await proofStates(proofs); } catch (e) {
    if (e.status && e.status !== 429 && e.status < 500) throw e;
    await new Promise((ok) => setTimeout(ok, 600));
    return proofStates(proofs);
  }
}

// One line per 402, refusal and payment, so a phone that "didn't pay" can be traced. Never the token itself.
const log = (c, what) => console.log(`${c.req.method} ${c.url.pathname} ${what}`);
const refuse = (c, status, error, detail) => {
  log(c, `${status} ${error}${detail ? `: ${String(detail).slice(0, 120)}` : ''}`);
  return json({ error, detail }, status);
};

const LOCK = {
  not_locked: 'not locked to the owner’s key (NUT-11 P2PK)',
  wrong_lock: 'locked to another key, or with extra conditions',
  has_refund: 'has a locktime or refund keys: it could go back to the payer',
};
const SIGNED = {
  no_dleq: 'a coin without its DLEQ proof (NUT-12): send the coins with their proofs',
  bad_dleq: 'a coin the mint never signed (NUT-12)',
};
const tagText = (tags) => tags.map((t) => t.map((v) => String(v).toLowerCase()).join(' ')).sort().join('|');
// What's wrong with one proof's lock, or null if it's locked to `pubkey` with exactly the tags asked for (none: the
// owner's for good; a drink: locktime at last orders and a refund to the artist). Anything else changes who can spend it.
function lockProblem(secret, pubkey, want) {
  try {
    const [kind, { data, tags = [] }] = JSON.parse(secret);
    if (kind !== 'P2PK') return 'not_locked';
    if (String(data).toLowerCase() !== pubkey) return 'wrong_lock';
    const rest = tags.filter(([k, v]) => !(k === 'sigflag' && v === 'SIG_INPUTS'));
    if (!want.length && rest.some(([k]) => k === 'locktime' || k === 'refund')) return 'has_refund';
    if (tagText(rest) !== tagText(want)) return 'wrong_lock';
    return null;
  } catch {
    return 'not_locked'; // a plain secret: anyone holding the token could spend it
  }
}

// One transaction, so two requests carrying the same token can't both pass: a secret seen before fails the whole
// batch. Returns the payment's id, or false.
async function record(token, proofs, sats, kind, pubkey) {
  const at = now();
  try {
    const [first] = await batch([
      sql('INSERT INTO locked (token, sats, kind, pubkey, at) VALUES (?, ?, ?, ?, ?) RETURNING id', token, sats, kind, pubkey, at),
      ...proofs.map((p) => sql('INSERT INTO seen (secret, at) VALUES (?, ?)', p.secret, at)),
    ]);
    return first.results[0].id;
  } catch (e) {
    if (/UNIQUE|constraint/i.test(String(e.message))) return false;
    throw e;
  }
}

// price(c) -> sats; label(c) -> the request's description; lockTo(c) -> the owner's pubkey (null until their
// takings page has been opened once); tags(c) -> extra NUT-11 tags the lock must carry (default none); kind: 'piece' |
// 'tip' | 'ticket' | 'drink' | 'replay' (or a function of c); signed: false skips the NUT-12 check (no payment does
// since session 72). On success: c.paid = sats locked to the owner, c.lockedId = the payment's id.
export function cashuGate(price, label, { lockTo, kind, tags = () => [], signed = true, owner = async (c) => (await showOf(c)).artist || 'the artist' }) {
  return async (c) => {
    const amount = await price(c);
    const pubkey = await lockTo(c);
    const want = await tags(c);
    if (!pubkey || want.some((t) => t.some((v) => v == null))) {
      return refuse(c, 409, 'not_ready', `Open ${await owner(c)}’s takings page once first.`);
    }
    const token = c.req.headers.get('X-Cashu')?.trim();

    if (!token) {
      const lock = { kind: 'P2PK', data: pubkey, tags: want }; // no tags: the owner's for good
      const pr = new PaymentRequest(undefined, randomHex(8), amount, 'sat', [mintUrl()], await label(c), true, lock);
      log(c, `402 ${amount} sats`);
      return json({ error: 'payment_required', amount, unit: 'sat', mints: [mintUrl()] }, 402,
        { 'X-Cashu': pr.toEncodedCreqA(), 'Access-Control-Expose-Headers': 'X-Cashu' });
    }

    const t0 = Date.now(); // session 73: wall time across the mint's answers (real on Cloudflare too; CPU alone isn't)
    let meta;
    try { meta = getTokenMetadata(token); } catch (e) { return refuse(c, 400, 'bad_token', e.message); }
    if (norm(meta.mint) !== mintUrl()) return refuse(c, 400, 'wrong_mint', `${meta.mint} is not this show's mint`);
    if ((meta.unit || 'sat') !== 'sat') return refuse(c, 400, 'wrong_unit', meta.unit);
    // Session 68: at most 64 coins (the database takes 100 values a question, and each coin costs CPU to check).
    const coins = meta.incompleteProofs?.length ?? 0;
    if (!coins || coins > MAX_COINS) return refuse(c, 400, 'too_many_coins', `${coins} coins; ${MAX_COINS} at most`);
    if (Number(meta.amount) < amount) return refuse(c, 400, 'too_little', `${meta.amount} < ${amount} sats`);
    // Never more than asked, bar a sat a coin for the mint's fee: wallets lock exactly the amount (a swap), and with
    // DLEQ=0 (see the top) a forged coin can't put a fortune in the chat or on Takings.
    if (Number(meta.amount) > amount + coins) return refuse(c, 400, 'too_much', `${meta.amount} > ${amount} sats`);

    let proofs, ids;
    const decode = async (fresh) => {
      ids = await keysetIds(fresh);
      proofs = getDecodedToken(token, ids).proofs;
      return proofs.every((p) => ids.includes(p.id));
    };
    try {
      if (!(await decode(false).catch(() => false))) await decode(true); // new keys at the mint: its list once more
    } catch (e) {
      return refuse(c, 400, 'unknown_keyset', e.message);
    }
    const stranger = proofs.find((p) => !ids.includes(p.id));
    if (stranger) return refuse(c, 400, 'unknown_keyset', `${String(stranger.id).slice(0, 70)} is not this mint's`);
    for (const p of proofs) {
      const why = lockProblem(p.secret, pubkey, want);
      if (why) return refuse(c, 400, why, LOCK[why]);
    }
    if (await one(`SELECT 1 AS x FROM seen WHERE secret IN (${proofs.map(() => '?').join(',')})`, ...proofs.map((p) => p.secret))) {
      return refuse(c, 400, 'reused', 'token already used here');
    }

    const t1 = Date.now();
    if (dleqOn() && signed) {
      let why;
      try { why = await unsigned(proofs); } catch (e) {
        if (e.status) return refuse(c, 400, 'mint_refused', String(e.message || e));
        return refuse(c, 502, 'mint_unreachable', String(e.message || e));
      }
      if (why) return refuse(c, 400, why, SIGNED[why]);
    }

    // The mint's word that none of it is spent (or mid-spend) yet. Locked to its owner alone, the payer can't
    // spend it after this, so unspent now means the owner's to collect.
    const t2 = Date.now();
    let states;
    try {
      states = await proofStatesAgain(proofs);
    } catch (e) {
      const msg = String(e.message || e);
      if (e.status) return refuse(c, 400, 'mint_refused', msg);
      return refuse(c, 502, 'mint_unreachable', msg);
    }
    const t3 = Date.now();
    if (states.some((s) => s !== 'UNSPENT')) return refuse(c, 400, 'reused', 'spent (or being spent) at the mint');

    const sats = Number(sumProofs(proofs));
    const what = typeof kind === 'function' ? kind(c) : kind; // 'piece' or 'replay' on the set's sound (session 34)
    const id = await record(token, proofs, sats, what, pubkey);
    if (!id) return refuse(c, 400, 'reused', 'token already used here');
    log(c, `paid ${sats} sats (${what}) · ${proofs.length} coins · keys ${t2 - t1} ms, mint's unspent? ${t3 - t2} ms, ${Date.now() - t0} ms in all`);
    c.paid = sats;
    c.lockedId = id;
    return null;
  };
}
