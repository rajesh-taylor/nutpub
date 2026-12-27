// The coins of a move (session ms01a): what's in this browser's wallet, held for a payment, swapped and sent to the mint. No
// rules in here, only steps, each safe to do again; the rules are in moving.js.
//
// It works on the wallet's own store (Coco's, client/wallet.js), but asks the mint itself instead of through Coco's payout.
// In coco-core 2.0.0 an answer that's lost and a quote that still says "unpaid" gives the sats back at once, though the first
// request may still be on its way; and each opening of the wallet, in any tab, frees every coin held for a payout that's
// ready. A coin marked "inflight" is one Coco leaves alone, whoever holds it, until the mint says it's spent. So that is how
// a move holds its own. When Coco's next release is in (they've rewritten that part), look at this again.
//
// `repo`: the wallet's store. `seed()`: its 64 bytes. Every coin made here comes from that seed and a number used once, as
// Coco makes them, so the passkey or the 12 words bring them back like any other. Nothing here is ever logged: a mint's
// error can have an address or a coin in it, so it's thrown on as a word of our own.
import { Amount, OutputData, hashToCurve } from '@cashu/cashu-ts';

const TRY_MS = 20_000;      // one question's most
const MANY = 400;           // coins in one question to the mint
const LOT = 400;            // coins in one swap: a mint takes so many and no more (testnut: 1,000)
const CHANGE_MS = 60_000;   // paid, and no word of change: asked again for this long, then there is none
export const MOST = 1_000_000; // in one payment, whatever a mint allows
const BACK = 300;           // of the wallet's numbers looked through behind the last one used here, and past the last one found
const LOOK = 'move:look';   // coins the mint says are on their way for somebody else with this key
export const markOf = (id) => `move:${id}`;

const text = new TextEncoder();
export const num = (a) => (a == null ? 0 : Number(typeof a === 'object' ? a.toString() : a));
const sum = (list, f = (x) => num(x.amount)) => list.reduce((n, x) => n + f(x), 0);
export const silent = () => Object.assign(new Error('The mint isn’t answering. Try again in a minute.'), { code: 'silent' });
const refused = (code) => Object.assign(new Error('The mint said no.'), { code: 'refused', mint: code });

// Coins and their public points, as cashu-ts makes them. (The thousand random nights put something quicker in its place.)
const cashu = {
  coin(amount, seed, counter, k) {
    const o = OutputData.createSingleDeterministicData(amount, seed, counter, k);
    return { B_: o.blindedMessage.B_, secret: new TextDecoder().decode(o.secret), proof: (sig, keys) => o.toProof({ ...sig, amount: Amount.from(sig.amount) }, { id: k, keys }) };
  },
  y: (secret) => hashToCurve(text.encode(secret)).toHex(true),
};

export function purse({ repo, mintUrl, seed, ask: fetched = (...a) => fetch(...a), maker = cashu, lot = LOT }) {
  const url = mintUrl.replace(/\/+$/, '');
  const proofs = repo.proofRepository;
  let sets = null; // the mint's keysets for sats: { id: { fee, active } }
  const keys = {};

  // An answer with a piece missing isn't one either: the callers below check for what they need.
  const must = (x, ok) => { if (!Array.isArray(x) || !x.every((i) => i && typeof i === 'object' && ok(i))) throw silent(); return x; };
  const signature = (s) => typeof s.C_ === 'string' && Number.isSafeInteger(num(s.amount));
  const coinOf = (o, sig, pub) => { try { return o.proof(sig, pub); } catch { throw silent(); } };
  async function ask(path, body) {
    let res, out = null;
    try {
      res = await fetched(`${url}${path}`, { method: body ? 'POST' : 'GET', cache: 'no-store', signal: AbortSignal.timeout(TRY_MS),
        ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
      out = await res.json();
    } catch { throw silent(); }
    if (res.ok && out && typeof out === 'object') return out;
    // A no with the mint's own number for it is an answer. Anything else (a 500, too many questions, a web page) isn't one.
    if (res.status >= 400 && res.status < 500 && ![408, 425, 429].includes(res.status) && Number.isInteger(out?.code)) throw refused(out.code);
    throw silent();
  }

  async function keysets(again = false) {
    if (!sets || again) sets = Object.fromEntries(must((await ask('/v1/keysets')).keysets, (k) => typeof k.id === 'string').filter((k) => k.unit === 'sat').map((k) => [k.id, { fee: num(k.input_fee_ppk), active: !!k.active }]));
    return sets;
  }
  const keysOf = async (k) => (keys[k] ||= must((await ask(`/v1/keys/${k}`)).keysets, (x) => x.id !== k || (x.keys && typeof x.keys === 'object')).find((x) => x.id === k)?.keys ?? (() => { throw silent(); })());
  // The keyset new coins are made in: the cheapest of those in use.
  async function making() {
    const all = await keysets(true);
    const [k] = Object.keys(all).filter((id) => all[id].active).sort((a, b) => all[a].fee - all[b].fee || (a < b ? -1 : 1));
    if (!k) throw silent();
    return { k, sizes: Object.keys(await keysOf(k)).map(Number).sort((a, b) => b - a) };
  }
  // What the mint takes for coins put in: each its keyset's thousandths of a sat, rounded up once.
  const feeOf = (coins) => Math.ceil(sum(coins, (c) => sets[c.id]?.fee ?? 0) / 1000);
  const split = (n, sizes) => { const out = []; for (const s of sizes) while (n >= s) { out.push(s); n -= s; } return out.reverse(); };

  // This many of the wallet's own numbers, never to be used again, whatever becomes of the coins.
  async function numbers(k, n) {
    const take = async (r) => { const from = (await r.counterRepository.getCounter(url, k))?.counter ?? 0; await r.counterRepository.setCounter(url, k, from + n); return from; };
    return repo.withTransaction ? repo.withTransaction(take) : take(repo);
  }
  async function past(k, next) { if (((await repo.counterRepository.getCounter(url, k))?.counter ?? 0) < next) await repo.counterRepository.setCounter(url, k, next); }

  const coins = async () => (await proofs.getAvailableProofs(url)).filter((c) => !c.unit || c.unit === 'sat');
  const ofMark = async (mark) => (await proofs.getProofsByOperationId(url, mark)).filter((c) => c.usedByOperationId === mark && c.state !== 'spent').sort((a, b) => (a.secret < b.secret ? -1 : 1));
  const spent = (list) => proofs.setProofState(url, list.map((c) => c.secret), 'spent');
  // Ready first, then nobody's: closed between the two, Coco lets go of it by itself.
  async function letGo(list) { const s = list.map((c) => c.secret); if (s.length) { await proofs.setProofState(url, s, 'ready'); await proofs.releaseProofs(url, s); } }
  // These coins for this payment, all of them or none. Held already is fine.
  async function hold(mark, secrets) {
    const have = await proofs.getProofsBySecrets(url, secrets);
    if (have.length !== secrets.length || have.some((c) => c.state === 'spent' || (c.usedByOperationId && c.usedByOperationId !== mark) || (c.state !== 'ready' && c.usedByOperationId !== mark))) return false;
    try { await proofs.reserveProofs(url, have.filter((c) => !c.usedByOperationId).map((c) => c.secret), mark); } catch { return false; }
    await proofs.setProofState(url, have.filter((c) => c.state === 'ready').map((c) => c.secret), 'inflight');
    return true;
  }
  const inputs = (list) => list.map((c) => ({ amount: num(c.amount), id: c.id, secret: c.secret, C: c.C, ...(c.witness ? { witness: c.witness } : {}) }));
  // UNSPENT, PENDING or SPENT, for each.
  async function states(list) {
    const out = [];
    for (let i = 0; i < list.length; i += MANY) {
      const Ys = list.slice(i, i + MANY).map((c) => maker.y(c.secret));
      const by = Object.fromEntries(must((await ask('/v1/checkstate', { Ys })).states, () => true).map((s) => [s.Y, s.state]));
      out.push(...Ys.map((Y) => by[Y]));
    }
    if (out.some((s) => !['UNSPENT', 'PENDING', 'SPENT'].includes(s))) throw silent();
    return out;
  }
  // Coins the mint has signed, kept; one kept already is left as it is.
  async function keep(list) {
    const have = new Set((await proofs.getProofsBySecrets(url, list.map((c) => c.secret))).map((c) => c.secret));
    const fresh = list.filter((c) => !have.has(c.secret));
    if (fresh.length) await proofs.saveProofs(url, fresh.map((c) => ({ ...c, mintUrl: url, unit: 'sat' })));
  }
  const make = async (k, from, amounts) => { const s = await seed(); return amounts.map((a, i) => ({ amount: a, id: k, ...maker.coin(a, s, from + i, k) })); };
  const asked = (outs) => outs.map((o) => ({ amount: o.amount, id: o.id, B_: o.B_ }));
  // What the mint signed of these, by their own names (NUT-09): one per output, or undefined.
  async function signed(outs) {
    const r = await ask('/v1/restore', { outputs: asked(outs) });
    if (must(r.outputs, () => true).length !== must(r.signatures, signature).length) throw silent();
    const by = new Map(r.outputs.map((o, i) => [o.B_, r.signatures[i]]));
    return outs.map((o) => by.get(o.B_));
  }

  // ---- What the mint allows, and what it asks.
  // The least and the most in one payment to a Bitcoin address, read each time; null: it doesn't do that.
  async function limits() {
    const melt = (await ask('/v1/info')).nuts?.['5'];
    const m = !melt?.disabled && Array.isArray(melt?.methods) && melt.methods.find((x) => x?.method === 'onchain' && x.unit === 'sat');
    if (!m) return null;
    const min = Math.max(1, num(m.min_amount)), max = Math.min(MOST, m.max_amount == null ? MOST : num(m.max_amount));
    return max >= min ? { min, max } : null; // a most of nought, or under its least: not just now
  }
  // The mint's price for one payment, and its number for it. Refused if it's for anything but this address and these sats.
  async function quote(address, sats) {
    const q = await ask('/v1/melt/quote/onchain', { request: address, unit: 'sat', amount: sats });
    const ways = (Array.isArray(q.fee_options) ? q.fee_options : []).filter((o) => Number.isInteger(o?.fee_index) && Number.isSafeInteger(num(o.fee_reserve)) && num(o.fee_reserve) >= 0);
    if (q.request !== address || num(q.amount) !== sats || (q.unit ?? 'sat') !== 'sat' || (q.state ?? 'UNPAID') !== 'UNPAID' || !/^[\x21-\x7e]{1,128}$/.test(q.quote || '') || !ways.length) throw silent();
    // The cheapest that's in within about an hour; if none is, the quickest.
    const blocks = (o) => num(o.estimated_blocks) || 1;
    const soon = ways.filter((o) => blocks(o) <= 6).sort((a, b) => num(a.fee_reserve) - num(b.fee_reserve) || blocks(a) - blocks(b));
    const way = soon[0] || ways.sort((a, b) => blocks(a) - blocks(b))[0];
    return { q: q.quote, to: address, sats, way: way.fee_index, reserve: num(way.fee_reserve), until: q.expiry ? num(q.expiry) * 1000 : null };
  }

  // The coins for these payments, worked out and nothing done yet: which go in, what they're swapped for, and what it all
  // costs at most. Every payment gets coins of its own, new ones, that no other request has ever named. short: sats missing.
  // tidy: more coins than one swap may have, so these lots are swapped for fewer first, and it's worked out again; what that
  // costs is in the fee already.
  async function plan(quotes) {
    const { k, sizes } = await making();
    const big = (a, b) => num(b.amount) - num(a.amount), all = (await coins()).sort(big), ppk = sets[k].fee;
    const parts = quotes.map((q) => {
      const need = q.sats + q.reserve;
      let put = need, list, cost;
      while (list = split(put, sizes), cost = Math.ceil(list.length * ppk / 1000), put - cost < need) put = Math.max(put + 1, need + cost);
      return { ...q, k, put, list, n: put > q.sats ? (put - q.sats).toString(2).length : 0 };
    });
    const need = sum(parts, (p) => p.put), pick = (from) => { const ins = []; let got = 0, f = 0; for (const c of from) { if (got - Math.ceil(f / 1000) >= need) break; ins.push(c); got += num(c.amount); f += sets[c.id]?.fee ?? 0; } return { ins, got }; };
    let { ins, got } = pick(all), tidy = null, tidyFee = 0;
    if (ins.length > lot) {
      tidy = lots(all).filter((l) => sum(l) > feeOf(l)); tidyFee = sum(tidy, feeOf);
      ({ ins, got } = pick(tidy.flatMap((l) => split(sum(l) - feeOf(l), sizes)).map((amount) => ({ amount, id: k })).sort(big)));
    }
    const coinFee = feeOf(ins), over = got - coinFee - need;
    if (over < 0) return { short: -over, have: sum(all) };
    const outs = [...parts.flatMap((p, i) => p.list.map((a) => [a, i])), ...split(over, sizes).map((a) => [a, -1])].sort((a, b) => a[0] - b[0]);
    return { k, ins: ins.map((c) => c.secret), outs, coinFee, parts, tidy, fee: need - sum(parts, (p) => p.sats) + coinFee + tidyFee, have: sum(all) };
  }
  const lots = (all) => Array.from({ length: Math.ceil(all.length / lot) }, (_, i) => all.slice(i * lot, (i + 1) * lot));

  // ---- A swap, as written down: { mark, k, from, ins, outs: [[sats, mark or '']] }. Only ever pushed on, never dropped: the
  // same request again, or what the mint made of the last one. True: the new coins are here. False: the mint won't, and the
  // old coins are as they were, or another phone has them.
  async function swap(job) {
    const outs = await make(job.k, job.from, job.outs.map(([a]) => a));
    const old = () => proofs.getProofsBySecrets(url, job.ins);
    // Another phone with this key, woken in between, may have used these same numbers: then what the mint signed isn't this swap,
    // and the old coins may well still be good. Ours only if every amount is, and every old coin has gone.
    const gone = async () => (await states(await old())).every((x) => x === 'SPENT');
    if ((await proofs.getProofsBySecrets(url, outs.map((o) => o.secret))).length === outs.length) { if (!(await gone())) return false; await spent(await old()); return true; }
    const got = async () => {
      const s = await signed(outs);
      if (!s.every(Boolean)) return null;
      return s.every((x, i) => num(x.amount) === job.outs[i][0]) && await gone() ? s : 'not ours';
    };
    let sigs = await got();
    if (!sigs) {
      if (!(await hold(job.mark, job.ins))) return false;
      try { sigs = must((await ask('/v1/swap', { inputs: inputs(await old()), outputs: asked(outs) })).signatures, signature); if (sigs.length !== outs.length) throw silent(); } catch (e) {
        sigs = await got(); // whatever it said, or didn't: it knows whether it made them
        if (!sigs) { if (e.code === 'refused') return false; throw e; }
      }
    }
    if (sigs === 'not ours') return false;
    const pub = await keysOf(job.k);
    await keep(outs.map((o, i) => ({ ...coinOf(o, sigs[i], pub), ...(job.outs[i][1] ? { state: 'inflight', usedByOperationId: job.outs[i][1] } : { state: 'ready' }) })));
    await spent(await old());
    return true;
  }
  // All of these for new ones of the same worth, less the mint's fee: the job for swap(), or null: too little to be worth one.
  async function anew(mark, list) {
    const { k, sizes } = await making();
    const n = sum(list) - feeOf(list);
    if (n < 1) return null;
    const outs = split(n, sizes).map((a) => [a, '']);
    return { mark, k, from: await numbers(k, outs.length), ins: list.map((c) => c.secret), outs, cost: feeOf(list) };
  }

  // ---- A payment, as written down: { id, q, way, sats, put, k, from, n, ... }.
  const change = async (p) => make(p.k, p.from, Array(p.n).fill(0));
  // The mint is asked to pay it: the very same words each time. Its answer: PENDING, PAID or UNPAID.
  async function pay(p) {
    const outs = await change(p);
    return (await ask('/v1/melt/onchain', { quote: p.q, fee_index: p.way, inputs: inputs(await ofMark(markOf(p.id))), ...(outs.length ? { outputs: asked(outs) } : {}), prefer_async: true })).state;
  }
  const check = (q) => ask(`/v1/melt/quote/onchain/${encodeURIComponent(q)}`);
  // Paid: what came back is kept and counted. The sats that came back, or null: nothing yet, ask again.
  // waited: how long ago it was first seen paid, in ms. (No clock in here: a phone's own can be wrong.)
  async function land(p, answer, waited) {
    const outs = await change(p);
    let sigs = Array.isArray(answer.change) ? must(answer.change, signature) : [];
    if (!sigs.length && outs.length) {
      sigs = await signed(outs);
      if (!sigs.some(Boolean)) { if (waited < CHANGE_MS) return null; sigs = []; }
    }
    const pub = sigs.length ? await keysOf(p.k) : null;
    const back = outs.flatMap((o, i) => (sigs[i] ? [{ ...coinOf(o, sigs[i], pub), state: 'ready' }] : []));
    await keep(back);
    await spent(await ofMark(markOf(p.id)));
    return sum(back);
  }

  // The wallet put right by the mint: coins made with this key that aren't here (another phone's, or a wiped browser's), and
  // what became of those that are. A coin on its way isn't counted as here.
  async function look() {
    for (const k of Object.keys(await keysets(true))) {
      // From a little way back: another phone may have made coins with numbers this one used for change that never came.
      const at = (await repo.counterRepository.getCounter(url, k))?.counter ?? 0;
      for (let none = 0, next = Math.max(0, at - BACK); none * 100 < BACK || next < at; next += 100) {
        const outs = await make(k, next, Array(100).fill(0)), sigs = await signed(outs);
        if (!sigs.some(Boolean)) { none += 1; continue; }
        none = 0;
        const known = new Set((await proofs.getProofsBySecrets(url, outs.map((o) => o.secret))).map((c) => c.secret));
        const pub = await keysOf(k), found = outs.flatMap((o, i) => (sigs[i] && !known.has(o.secret) ? [coinOf(o, sigs[i], pub)] : [])), st = await states(found);
        await keep(found.flatMap((c, i) => (st[i] === 'SPENT' ? [] : [{ ...c, ...(st[i] === 'PENDING' ? { state: 'inflight', usedByOperationId: LOOK } : { state: 'ready' }) }])));
        await past(k, next + sigs.findLastIndex(Boolean) + 1);
      }
    }
    const here = [...await coins(), ...await ofMark(LOOK)], st = await states(here), of = (s) => here.filter((c, i) => st[i] === s);
    await spent(of('SPENT'));
    await letGo(of('UNSPENT').filter((c) => c.state !== 'ready'));
    for (const c of of('PENDING')) if (c.state === 'ready') await hold(LOOK, [c.secret]);
  }
  // Coins held by a move that's over (its page closed at the wrong moment): given back, if the mint still has them unspent.
  async function loose(marks) {
    const held = [...await proofs.getReservedProofs(), ...await proofs.getInflightProofs([url])].filter((c) => c.usedByOperationId?.startsWith('move:') && !marks.has(c.usedByOperationId));
    const list = [...new Map(held.map((c) => [c.secret, c])).values()];
    if (!list.length) return;
    const st = await states(list);
    await spent(list.filter((c, i) => st[i] === 'SPENT'));
    await letGo(list.filter((c, i) => st[i] === 'UNSPENT'));
  }

  return { limits, quote, plan, lots, numbers, past, hold, swap, anew, pay, check, land, look, loose, states, coins,
    figure: async () => sum(await coins()), held: (id) => ofMark(markOf(id)), letGo, spent };
}
