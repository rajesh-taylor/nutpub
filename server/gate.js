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
// Paid and given in one go (session fx04): the payment and what it buys (the route's `grant`) are one transaction. A signal
// lost, or a Worker stopped, between the two would otherwise take the sats and give nothing.
import { PaymentRequest, getTokenMetadata, getDecodedToken, getEncodedToken, hashToCurve, hasValidDleq, sumProofs, blindMessage, unblindSignature, pointFromHex } from '@cashu/cashu-ts';
import { mintUrl, mintTest, dleqOn } from './mint.js';
import { held } from './onsale.js';
import { one, sql, batch } from './db.js';
import { showOf } from './shows.js';
import { rateKept } from './rate.js';
import { gigKey } from './tickets.js';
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

// What's kept with a payment (session kp01), so its receipt adds up a year on: its pounds, the price used and when that was
// read, room or home, whose gift, and which gig. Whatever isn't known is empty, never guessed. In pence, to a millionth:
// 360 payments of 10 sats must come to the same pounds as one of 3,600.
export function kept({ sats, rate = null, place = null, gift = null, gig = null }) {
  const price = Number.isFinite(rate?.gbp) && rate.gbp > 0 ? rate.gbp : null;
  return { pence: price && Math.round(sats * price) / 1e6, price, price_at: price && rate.at ? new Date(rate.at).toISOString() : null,
    place: place === 'room' || place === 'home' ? place : null, gift: gift === 'artist' || gift === 'nutpub' ? gift : null, gig: gig || null };
}
// Read before the payment is written, from this database alone, and never waited for: what can't be had is left empty.
const orNull = async (fn) => { try { return (await fn()) ?? null; } catch (e) { console.log(`kept: ${String(e.message || e).slice(0, 120)}`); return null; } };
export const gigNow = async () => (await gigKey()).id;

// One transaction, so two requests carrying the same token can't both pass: a secret seen before fails the whole
// batch, and so does a grant that can't be given. Returns the payment's id, 'reused', or 'refused' (nothing kept then).
// notes: { rate, place, gift, gig }, for kept() above. A database without those columns yet takes the payment without them.
async function record(token, proofs, sats, kind, pubkey, grant = [], notes = {}) {
  const at = now();
  const write = (first) => batch([first, ...proofs.map((p) => sql('INSERT INTO seen (secret, at) VALUES (?, ?)', p.secret, at)), ...grant]);
  const k = (await orNull(() => kept({ ...notes, sats }))) || kept({ sats });
  try {
    const [first] = await write(sql('INSERT INTO locked (token, sats, kind, pubkey, at, pence, price, price_at, place, gift, gig) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id',
      token, sats, kind, pubkey, at, k.pence, k.price, k.price_at, k.place, k.gift, k.gig)).catch((e) => {
      if (!/locked has no column/i.test(String(e.message))) throw e;
      console.log(`kept: ${String(e.message).slice(0, 120)}`);
      return write(sql('INSERT INTO locked (token, sats, kind, pubkey, at) VALUES (?, ?, ?, ?, ?) RETURNING id', token, sats, kind, pubkey, at));
    });
    return first.results[0].id;
  } catch (e) {
    if (!/UNIQUE|constraint/i.test(String(e.message))) throw e;
    return (await used(proofs)) ? 'reused' : 'refused';
  }
}
const used = async (proofs) => !!(await one(`SELECT 1 AS x FROM seen WHERE secret IN (${proofs.map(() => '?').join(',')})`, ...proofs.map((p) => p.secret)));

// Is this token good for `amount`, locked to `pubkey`, and unspent? { proofs, sats, took } or { no: [status, code, detail] }.
async function check(token, { amount, pubkey, want = [], signed = true, kept = false }) {
  const no = (...why) => ({ no: why });
  const t0 = Date.now(); // session 73: wall time across the mint's answers (real on Cloudflare too; CPU alone isn't)
  let meta;
  try { meta = getTokenMetadata(token); } catch (e) { return no(400, 'bad_token', e.message); }
  if (norm(meta.mint) !== mintUrl()) return no(400, 'wrong_mint', `${meta.mint} is not this show's mint`);
  if ((meta.unit || 'sat') !== 'sat') return no(400, 'wrong_unit', meta.unit);
  // Session 68: at most 64 coins (the database takes 100 values a question, and each coin costs CPU to check).
  const coins = meta.incompleteProofs?.length ?? 0;
  if (!coins || coins > MAX_COINS) return no(400, 'too_many_coins', `${coins} coins; ${MAX_COINS} at most`);
  const asked = amount ?? Number(meta.amount); // null: whatever it holds (paid late, below)
  if (Number(meta.amount) < asked) return no(400, 'too_little', `${meta.amount} < ${asked} sats`);
  // Never more than asked, bar a sat a coin for the mint's fee: wallets lock exactly the amount (a swap), and with
  // DLEQ=0 (see the top) a forged coin can't put a fortune in the chat or on Takings.
  // kept: a phone sends again what it paid before (client/paying.js, fx04). The price may have come down since: it's still good.
  if (!kept && Number(meta.amount) > asked + coins) return no(400, 'too_much', `${meta.amount} > ${asked} sats`);

  let proofs, ids;
  const decode = async (fresh) => {
    ids = await keysetIds(fresh);
    proofs = getDecodedToken(token, ids).proofs;
    return proofs.every((p) => ids.includes(p.id));
  };
  try {
    if (!(await decode(false).catch(() => false))) await decode(true); // new keys at the mint: its list once more
  } catch (e) {
    return no(400, 'unknown_keyset', e.message);
  }
  const stranger = proofs.find((p) => !ids.includes(p.id));
  if (stranger) return no(400, 'unknown_keyset', `${String(stranger.id).slice(0, 70)} is not this mint's`);
  for (const p of proofs) {
    const why = lockProblem(p.secret, pubkey, want);
    if (why) return no(400, why, LOCK[why]);
  }
  if (new Set(proofs.map((p) => p.secret)).size < proofs.length) return no(400, 'reused', 'the same coin twice');
  if (await used(proofs)) return no(400, 'reused', 'token already used here');

  const t1 = Date.now();
  if (dleqOn() && signed) {
    let why;
    try { why = await unsigned(proofs); } catch (e) {
      if (e.status) return no(400, 'mint_refused', String(e.message || e));
      return no(502, 'mint_unreachable', String(e.message || e));
    }
    if (why) return no(400, why, SIGNED[why]);
  }

  // The mint's word that none of it is spent (or mid-spend) yet. Locked to its owner alone, the payer can't
  // spend it after this, so unspent now means the owner's to collect.
  const t2 = Date.now();
  let states;
  try {
    states = await proofStatesAgain(proofs);
  } catch (e) {
    const msg = String(e.message || e);
    if (e.status && e.status !== 429 && e.status < 500) return no(400, 'mint_refused', msg);
    return no(502, 'mint_unreachable', msg);
  }
  const t3 = Date.now();
  if (states.some((s) => s !== 'UNSPENT')) return no(400, 'reused', 'spent (or being spent) at the mint');
  return { proofs, sats: Number(sumProofs(proofs)), took: `${proofs.length} coins · keys ${t2 - t1} ms, mint's unspent? ${t3 - t2} ms, ${t3 - t0} ms in all` };
}

// price(c) -> sats (null: whatever the token holds, for one paid late); label(c) -> the request's description; lockTo(c) ->
// the owner's pubkey (null until their takings page has been opened once); tags(c) -> extra NUT-11 tags the lock must carry
// (default none); kind: 'piece' | 'tip' | 'ticket' | 'drink' | 'replay' (or a function of c); signed: false skips the
// NUT-12 check (no payment does since session 72). grant(c, sats) -> what it buys, as statements kept with the payment or
// not at all; one that can't be given takes nothing, and refused(c) answers. On success: c.paid = sats locked to the
// owner, c.lockedId = the payment's id. place(c), gift(c), gig(c): kept with the payment (kp01), each only if it can be had.
export function cashuGate(price, label, { lockTo, kind, tags = () => [], signed = true, owner = async (c) => (await showOf(c)).artist || 'the artist', grant = () => [], refused = null, place = () => null, gift = () => null, gig = gigNow }) {
  return async (c) => {
    if (held() && !mintTest()) return refuse(c, 409, 'demo', 'Only test sats here.'); // a Demo never takes a real sat (fr01)
    const amount = await price(c);
    const pubkey = await lockTo(c);
    const want = await tags(c);
    if (!pubkey || want.some((t) => t.some((v) => v == null))) {
      return refuse(c, 409, 'not_ready', `Open ${await owner(c)}’s takings page once first.`);
    }
    const token = c.req.headers.get('X-Cashu')?.trim();
    const rate = await rateKept();

    if (!token) {
      const lock = { kind: 'P2PK', data: pubkey, tags: want }; // no tags: the owner's for good
      const pr = new PaymentRequest(undefined, randomHex(8), amount, 'sat', [mintUrl()], await label(c), true, lock);
      log(c, `402 ${amount} sats`);
      return json({ error: 'payment_required', amount, unit: 'sat', mints: [mintUrl()] }, 402,
        { 'X-Cashu': pr.toEncodedCreqA(), 'Access-Control-Expose-Headers': 'X-Cashu' });
    }

    const { no, proofs, sats, took } = await check(token, { amount, pubkey, want, signed, kept: !!c.req.headers.get('X-Kept') });
    if (no) return refuse(c, ...no);
    const what = typeof kind === 'function' ? kind(c) : kind; // 'piece' or 'replay' on the set's sound (session 34)
    const notes = { rate, place: await orNull(() => place(c)), gift: await orNull(() => gift(c)), gig: await orNull(() => gig(c)) };
    const id = await record(token, proofs, sats, what, pubkey, await grant(c, sats), notes);
    if (id === 'reused') return refuse(c, 400, 'reused', 'token already used here');
    if (id === 'refused') return (refused && (await refused(c))) || refuse(c, 409, 'refused', 'nothing was taken');
    log(c, `paid ${sats} sats (${what}) · ${took}`);
    c.paid = sats;
    c.lockedId = id;
    c.took = true; // X-Paid on the answer (app.js): the phone crosses its note out (client/paying.js)
    return null;
  };
}

// ---- A payment the phone was about to make (places.js): its coins, told to us before the mint is asked for them. They're
// locked to the owner's key, so knowing them spends nothing. If the phone is never heard from again the mint still says
// whether it signed them (NUT-09), and then the payment is finished here as if the phone had sent it.
// coins: [{ amount, id, secret, r }], r the blinding factor in hex. Null if they aren't a payment of `amount` to `pubkey`.
export async function coinsFor(list, { amount, pubkey }) {
  if (!Array.isArray(list) || !list.length || list.length > MAX_COINS || !pubkey) return null;
  const coins = list.map((x) => ({ amount: Number(x?.amount), id: String(x?.id || ''), secret: String(x?.secret || ''), r: String(x?.r || '').toLowerCase() }));
  if (new Set(coins.map((x) => x.secret)).size !== coins.length) return null;
  if (coins.some((x) => !Number.isSafeInteger(x.amount) || x.amount < 1 || x.secret.length > 1000 || !/^(?!0+$)[0-9a-f]{64}$/.test(x.r) || lockProblem(x.secret, pubkey, []))) return null;
  const sum = coins.reduce((n, x) => n + x.amount, 0);
  if (sum < amount || sum > amount + coins.length) return null;
  const known = async (fresh) => { const ids = await keysetIds(fresh); return coins.every((x) => ids.includes(x.id)); };
  return (await known(false)) || (await known(true)) ? coins : null;
}
// Did the mint sign them? The token they make, or null: it never did, so nothing was paid. Throws if the mint can't say.
export async function madeFrom(coins) {
  const asked = coins.map((x) => ({ amount: x.amount, id: x.id, B_: blindMessage(utf8.encode(x.secret), BigInt(`0x${x.r}`)).B_.toHex(true) }));
  const res = await fetch(`${mintUrl()}/v1/restore`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ outputs: asked }), signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`mint said ${res.status}`);
  const { outputs, signatures } = await res.json();
  if (!Array.isArray(outputs) || !Array.isArray(signatures) || outputs.length !== signatures.length) throw new Error('the mint sent something odd');
  if (!signatures.length) return null;
  const proofs = [];
  for (const [i, x] of coins.entries()) {
    const sig = signatures[outputs.findIndex((o) => o.B_ === asked[i].B_)];
    if (!sig || sig.id !== x.id || Number(sig.amount) !== x.amount) throw new Error('the mint signed only some of them');
    const { keys } = await keysOf(x.id);
    proofs.push({ id: x.id, amount: x.amount, secret: x.secret, C: unblindSignature(pointFromHex(sig.C_), BigInt(`0x${x.r}`), pointFromHex(keys[x.amount])).toHex(true),
      ...(sig.dleq ? { dleq: { e: sig.dleq.e, s: sig.dleq.s, r: x.r } } : {}) });
  }
  return getEncodedToken({ mint: mintUrl(), unit: 'sat', proofs });
}
// That token, taken as the gate takes one: the payment's id, 'reused' (it came by itself meanwhile), 'refused', or throws.
// place, gig: as the place was kept (places.js); its price is the last one read when it lands.
export async function takeMade(token, { amount, pubkey, kind, grant, place, gig }) {
  const { no, proofs, sats } = await check(token, { amount, pubkey });
  if (no?.[1] === 'reused') return 'reused';
  if (no) throw new Error(`${no[1]}: ${no[2] || ''}`);
  return record(token, proofs, sats, kind, pubkey, grant(sats), { rate: await rateKept(), place, gig });
}
