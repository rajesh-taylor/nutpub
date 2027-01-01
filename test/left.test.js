// The way back (session ty01b): sats left from an earlier night, said over the next gig's ticket, and found again on the wallet page. client/left.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { markLeft, leftFrom, sureLeft, walletAt, nightKey, mintLeft, noteLeft, sawOn, markSaw, stakeIn } from '../client/left.js';
import { moveOut } from '../client/viewer/moveout.js';

const box = (from = {}) => { const m = new Map(Object.entries(from)); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), get length() { return m.size; } }; };
const A = nightKey({ date: '2027-01-08', artist: 'Longy' }), B = nightKey({ date: '2027-02-12', artist: 'Longy' });
const M = 'https://mint.example/', M2 = 'https://other.example';

test('sats left are said over the next gig’s ticket, never the same gig’s, and gone with the last of them', () => {
  const s = box();
  assert.deepEqual(leftFrom(B, s), []);
  markLeft('-home', 700, A, M, s);
  assert.deepEqual(leftFrom(A, s), []); assert.deepEqual(leftFrom(B, s), ['-home']);
  markLeft('', 50, A, M, s); assert.deepEqual(leftFrom(B, s), ['-home', '']); // the room's wallet too
  markLeft('-home', 900, B, M, s); assert.deepEqual(leftFrom(B, s), ['-home', '']); // topped up at the next one: some are still from last time
  markLeft('-home', 0, B, M, s); assert.deepEqual(leftFrom(B, s), ['']);
  assert.equal(walletAt('-home'), '/wallet.html?as=home&left'); assert.equal(walletAt(''), '/wallet.html?left');
});
test('a gig on another mint never crosses them out: its wallet says 0 of these', () => {
  const s = box();
  markLeft('-home', 700, A, M, s); markLeft('-home', 0, B, M2, s);
  assert.deepEqual(leftFrom(B, s), ['-home']); assert.equal(mintLeft('-home', s), 'https://mint.example');
  markLeft('-home', 0, B, 'https://mint.example', s); assert.deepEqual(leftFrom(B, s), []);
});
test('a note still on its way counts, from any night, until somebody has it', () => {
  const s = box({ 'nutpub-note-home': JSON.stringify({ amount: 640, token: 'cashuBx' }) });
  assert.deepEqual(leftFrom(A, s), ['-home']); assert.equal(noteLeft('-home', s).amount, 640);
  s.setItem('nutpub-note-home', 'broken'); assert.deepEqual(leftFrom(A, s), []);
});
test('which side somebody watched from: sats first, from any night, then tonight’s show', () => {
  const s = box();
  assert.equal(stakeIn('-home', A, s), 0);
  markSaw('-home', A, s); assert.equal(sawOn('-home', A, s), true); assert.deepEqual([stakeIn('-home', A, s), stakeIn('', A, s), stakeIn('-home', B, s)], [1, 0, 0]);
  markLeft('', 50, A, M, s); assert.deepEqual([stakeIn('', A, s), stakeIn('', B, s)], [2, 2]); markLeft('', 0, A, M, s); assert.equal(stakeIn('', A, s), 0);
  s.setItem('nutpub-note-home', JSON.stringify({ token: 'cashuB…', amount: 640 })); assert.equal(stakeIn('-home', B, s), 2);
  const none = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); }, removeItem() { throw new Error('no'); } };
  assert.doesNotThrow(() => markSaw('', A, none)); assert.equal(stakeIn('', A, none), 0);
});
test('counted: a mark that’s no longer true goes; one nobody can count stays', async () => {
  const s = box(); markLeft('-home', 700, A, M, s); markLeft('', 20, A, M, s);
  const asked = []; const count = async (k, mint) => { asked.push([k, mint]); return k ? 0 : null; };
  assert.deepEqual(await sureLeft(B, { store: s, count }), ['']);
  assert.deepEqual(asked, [['-home', 'https://mint.example'], ['', 'https://mint.example']]);
  assert.deepEqual(leftFrom(B, s), ['']);
});
test('no storage, or a full one: nothing breaks, nothing is said', () => {
  const none = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); }, removeItem() { throw new Error('no'); } };
  assert.doesNotThrow(() => markLeft('', 5, A, M, none)); assert.deepEqual(leftFrom(B, none), []);
});

// ---- The same sats, once: two tabs, and a note on its way.
function mint(sats) {
  const w = { balance: sats, notes: new Map(), made: 0, taken: new Set() };
  w.wallet = { balance: async () => { await 0; return w.balance; }, takeHome: async () => { const amount = w.balance; if (!amount) return null; await new Promise((r) => setTimeout(r, 5)); w.balance = 0; const token = `cashuB${++w.made}`; w.notes.set(token, amount); return { amount, token }; },
    landed: async (t) => w.taken.has(t), receive: async (t) => { w.balance += w.notes.get(t); w.notes.delete(t); } };
  return w;
}
const oneLock = () => { let last = Promise.resolve(); return (fn) => { const run = last.then(fn); last = run.catch(() => {}); return run; }; };
test('two tabs that press at once hand over the one note, and either hears it has landed', async () => {
  const w = mint(900), store = box(), lock = oneLock();
  const tabs = [1, 2].map(() => moveOut({ wallet: w.wallet, key: 'nutpub-note-home', store, lock }));
  const [a, b] = await Promise.all(tabs.map((t) => t.out()));
  assert.equal(w.made, 1); assert.equal(a.token, b?.token); assert.equal(a.amount, 900);
  w.taken.add(a.token);
  assert.equal(await tabs[0].taken(), 900);
  assert.equal(tabs[1].look(), null); assert.equal(await tabs[1].out(), null); // the other tab: nothing left, and never a second one
});
test('a note on its way is the same one on the wallet page, weeks later', async () => {
  const w = mint(640), store = box();
  const { token } = await moveOut({ wallet: w.wallet, key: 'nutpub-note-home', store }).out();
  assert.deepEqual(leftFrom(B, store), ['-home']);
  const later = moveOut({ wallet: w.wallet, key: 'nutpub-note-home', store });
  assert.equal((await later.out()).token, token); assert.equal(w.made, 1);
  w.taken.add(token); assert.equal(await later.taken(), 640); assert.deepEqual(leftFrom(B, store), []);
});
test('this page has the only copy (the browser wouldn’t keep it): looking again never loses it', async () => {
  const w = mint(100); const store = box(); store.setItem = () => { throw new Error('full'); };
  const m = moveOut({ wallet: w.wallet, key: 'k', store }); const { token } = await m.out();
  assert.equal(m.look()?.token, token); assert.equal((await m.out()).token, token); assert.equal(w.made, 1);
});

// Random evenings (SEED=<n> runs one again): up to three tabs, pressed in any order, hearing of each other late or never; the note taken by
// somebody's wallet, or pasted back; more sats in between. After every evening: no note anybody could still take has been forgotten.
const rand = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
async function evening(seed) {
  const r = rand(seed), store = box(), lock = oneLock(), wait = () => new Promise((ok) => setTimeout(ok, r() * 3));
  let balance = 0, added = 0, taken = 0, n = 0; const open = new Map(), spent = new Set();
  const wallet = { balance: async () => { await wait(); return balance; }, landed: async (t) => { const is = spent.has(t); await wait(); return is; },
    takeHome: async () => { await wait(); const amount = balance; if (!amount) return null; balance = 0; const token = `cashuB${seed}x${++n}`; open.set(token, amount); return { amount, token }; },
    receive: async (t) => { await wait(); if (spent.has(t)) throw new Error('spent'); spent.add(t); balance += open.get(t); open.delete(t); } };
  const tabs = Array.from({ length: 1 + Math.floor(r() * 3) }, () => moveOut({ wallet, key: 'k', store, lock }));
  const jobs = [];
  for (let i = 0; i < 24; i += 1) {
    const tab = tabs[Math.floor(r() * tabs.length)], what = r();
    if (what < 0.25) { const s = 1 + Math.floor(r() * 900); balance += s; added += s; }
    else if (what < 0.5) jobs.push(tab.out().catch(() => {}));
    else if (what < 0.75) jobs.push(tab.taken());
    else if (what < 0.83) { const t = tab.note?.token; if (t && open.has(t)) { spent.add(t); taken += open.get(t); open.delete(t); } }
    else if (what < 0.92) { const t = tab.note?.token; if (t) jobs.push(tab.back(t, async () => { await wallet.receive(t); return { sats: 1 }; }).catch(() => {})); }
    else tab.look();
    if (r() < 0.6) await wait();
  }
  await Promise.all(jobs);
  const kept = JSON.parse(store.getItem('k') || 'null')?.token;
  const lost = [...open.keys()].filter((t) => t !== kept);
  assert.deepEqual(lost, [], `SEED=${seed}: a note nobody has, forgotten`);
  assert.equal(balance + taken + [...open.values()].reduce((a, b) => a + b, 0), added, `SEED=${seed}: the sats add up`);
}
test('random evenings in up to three tabs: a note still on its way is never forgotten', async () => {
  const one = Number(process.env.SEED); const from = one || Math.floor(Math.random() * 1e9);
  await Promise.all(Array.from({ length: one ? 1 : Number(process.env.EVENINGS) || 400 }, (_, i) => evening(from + i)));
});

test('the wallet page and the show page keep the one note, behind the one lock', () => {
  const show = readFileSync('client/viewer/watch.js', 'utf8'), page = readFileSync('client/wallet-page.js', 'utf8');
  assert.match(show, /key: `nutpub-note\$\{KEEP\}`, lock: oneAtATime\(`nutpub\$\{KEEP\}`, 'note'\)/);
  assert.match(page, /key: NOTE\(KEEP\), lock: oneAtATime\(`nutpub\$\{KEEP\}`, 'note'\)/);
  const line = readFileSync('client/ticketpage/left.js', 'utf8');
  assert.match(line, /if \(PREVIEW \|\| DEMO \|\| LOOK\) return;/); assert.doesNotMatch(line, /openWallet|wallet\.js/); // no wallet on the ticket page for it
});
