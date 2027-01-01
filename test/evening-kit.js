// One evening from a seed (fz01a): a browser whose storage outlives its tabs, each tab with its own signal, and the real wallet over the
// tests' own mint. A tab that closes stops where it is: nothing it was doing goes on, and its locks are let go of, as a browser does.
// Time runs FAST times as fast, so an invoice's ten minutes are seconds. Used by the evenings' own tests.
import { AsyncLocalStorage } from 'node:async_hooks';
import { MemoryRepositories } from '@cashu/coco-core';
import { mint, MINT } from './mint-kit.js';

export const tabHere = new AsyncLocalStorage();
const never = () => new Promise(() => {});
const RealDate = globalThis.Date;
const real = { now: RealDate.now, set: globalThis.setTimeout, every: globalThis.setInterval, fetch: globalThis.fetch, timeout: AbortSignal.timeout };
export const nap = (ms) => new Promise((ok) => real.set(ok, ms));
let on = false; let jumped = 0; let evening = 0; // nothing set going in one evening goes off after it
// by: how many times as fast. from: what the clock says as it starts (ms).
export function hurry(by = 25, from = real.now()) {
  const t0 = real.now(); on = true; jumped = 0;
  const now = () => Math.round(from + (real.now() - t0) * by + jumped);
  globalThis.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(now()); } static now() { return now(); } };
  const alive = (fn) => { const tab = tabHere.getStore(); const its = evening; return (...a) => { if (!tab?.dead && its === evening) fn(...a); }; }; // a closed tab's timers never go off
  globalThis.setTimeout = (fn, ms = 0, ...a) => real.set(alive(fn), ms / by, ...a);
  globalThis.setInterval = (fn, ms = 0, ...a) => { const tab = tabHere.getStore(); const its = evening; const id = real.every(() => { if (tab?.dead || its !== evening) clearInterval(id); else fn(...a); }, Math.max(5, ms / by)); return id; };
  AbortSignal.timeout = (ms) => { const c = new AbortController(); real.set(() => c.abort(new DOMException('The operation timed out.', 'TimeoutError')), Math.max(400, ms / by)).unref?.(); return c.signal; };
}
export const skip = (ms) => { jumped += ms; }; // the clock goes on, and nothing waits for it
export function calm() { if (!on) return; on = false; evening += 1; globalThis.Date = RealDate; globalThis.setTimeout = real.set; globalThis.setInterval = real.every; globalThis.fetch = real.fetch; AbortSignal.timeout = real.timeout; }

// A browser's locks: one at a time a name, in order, and whatever a closed tab held is free.
const held = new Map();
const lockOf = (name) => { if (!held.has(name)) held.set(name, { on: null, line: [] }); return held.get(name); };
function turn(name) {
  const l = lockOf(name); if (l.on || !l.line.length) return;
  const it = l.line.shift(); if (it.tab?.dead) return turn(name);
  l.on = it;
  const free = () => { if (l.on === it) { l.on = null; turn(name); } };
  it.free = free;
  (it.tab ? tabHere.run(it.tab, async () => it.fn()) : (async () => it.fn())()).then((x) => { free(); it.ok(x); }, (e) => { free(); it.no(e); });
}
Object.defineProperty(globalThis.navigator, 'locks', { configurable: true, value: { request(name, opts, fn) {
  if (!fn) { fn = opts; opts = {}; }
  return new Promise((ok, no) => {
    const it = { fn, ok, no, tab: tabHere.getStore() }; const l = lockOf(name); l.line.push(it);
    opts.signal?.addEventListener('abort', () => { const i = l.line.indexOf(it); if (i >= 0) { l.line.splice(i, 1); no(opts.signal.reason); } });
    turn(name);
  });
} } });

// What a page sends and keeps goes by whose tab it is; anything asked with no tab is the NutPub's own. tab.cut: 'before', it never leaves;
// 'after', it's done and the answer never comes back; a function of the address says which, or neither.
let asked = null; // the night's: { m, served(url, o, tab), outside(url, o) }
const cutNow = (tab, url, o) => (typeof tab?.cut === 'function' ? tab.cut(url, o) : tab?.cut) || '';
async function sent(u, o = {}) {
  const tab = tabHere.getStore(); const url = String(u?.url || u); const { m } = asked;
  if (!tab) return url.startsWith(MINT) ? m.fetch(u, o) : asked.outside(u, o);
  if (tab.dead) return never();
  const off = () => new TypeError('Failed to fetch'); const how = cutNow(tab, url, o);
  const late = o.signal ? new Promise((_, no) => { if (o.signal.aborted) no(o.signal.reason); o.signal.addEventListener('abort', () => no(o.signal.reason)); }) : never(); late.catch(() => {});
  if (how === 'before') throw off();
  const res = await Promise.race([url.startsWith(MINT) ? m.fetch(u, o) : tabHere.exit(() => asked.served(url, o, tab)), late]);
  if (tab.dead) return never();
  if (how === 'after' || (typeof tab.cut === 'string' && tab.cut)) throw off();
  return res;
}
const noteBook = () => tabHere.getStore()?.b.notes || new Map();
const alive = () => !tabHere.getStore()?.dead;
export function begin({ m, served = null, outside = null }) {
  asked = { m, served, outside }; globalThis.fetch = sent;
  globalThis.localStorage = { get length() { return noteBook().size; }, key: (i) => [...noteBook().keys()][i] ?? null, getItem: (k) => noteBook().get(k) ?? null, setItem: (k, v) => { if (alive()) noteBook().set(k, String(v)); }, removeItem: (k) => { if (alive()) noteBook().delete(k); } };
}
let n = 0;
// One browser: what it keeps outlives its tabs.
export function browser({ m = null, set = {}, name = `nutpub-e${n += 1}` } = {}) {
  const notes = new Map();
  const b = { m: m || mint({ named: true, clock: () => Date.now() }), repo: new MemoryRepositories(), name, notes, tabs: [] };
  Object.assign(b.m.set, set);
  if (!m) begin({ m: b.m });
  b.tab = async (more = {}) => {
    const t = { id: b.tabs.length + 1, b, dead: false, cut: '', ...more };
    b.tabs.push(t);
    t.run = (fn) => tabHere.run(t, fn);
    t.opening = t.run(async () => { const w = await (await import('../client/wallet.js')).openWallet(MINT, name, { repo: b.repo }); t.w = w; return w; });
    t.opening.catch(() => {});
    t.close = () => { t.dead = true; for (const l of held.values()) l.line = l.line.filter((x) => x.tab !== t); for (const l of held.values()) if (l.on?.tab === t) l.on.free(); Promise.resolve(t.w?.coco.dispose?.()).catch(() => {}); };
    return t;
  };
  b.open = () => b.tabs.filter((t) => !t.dead);
  // Every coin here: how many sats, whoever holds them just now, and none of them twice or spent.
  b.coins = async () => {
    const all = [...new Map([...await b.repo.proofRepository.getAllReadyProofs(), ...await b.repo.proofRepository.getReservedProofs()].map((c) => [c.secret, c])).values()];
    return { sats: all.reduce((t, c) => t + Number(c.amount), 0), spent: all.filter((c) => b.m.isSpent(c.secret)).reduce((t, c) => t + Number(c.amount), 0) };
  };
  // Paid in, and not turned into coins yet.
  b.waiting = () => [...b.m.invoices.values()].filter((q) => q.state === 'PAID').reduce((t, q) => t + q.amount, 0);
  return b;
}
export const until = async (what, ms = 8000) => { for (const end = real.now() + ms; real.now() < end; await nap(15)) if (await what()) return true; return false; };
