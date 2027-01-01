// Sats in, and one wallet in two tabs (session as01b): the real wallet (client/wallet.js, Coco) over the tests' mint. Two tabs
// are two wallets opened on the same storage, as a browser has them; scripts/two-tabs.js does it again in real browsers.
// Whatever happens: every sat paid in is here once, every sat that leaves is asked for once. Run: npm test
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryRepositories } from '@cashu/coco-core';
import { PaymentRequest } from '@cashu/cashu-ts';
import { mint, MINT, artist } from './mint-kit.js';

const store = new Map();
globalThis.localStorage = { get length() { return store.size; }, key: (i) => [...store.keys()][i] ?? null, getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, String(v)); }, removeItem: (k) => { store.delete(k); } };
globalThis.WebSocket = undefined; // the mint is asked, not listened to
const { openWallet } = await import('../client/wallet.js');
console.info = () => {};

const nap = (ms) => new Promise((ok) => setTimeout(ok, ms));
const until = async (what, ms = 6000) => { for (const end = Date.now() + ms; Date.now() < end; await nap(20)) if (await what()) return; assert.fail('it never happened'); };
let real; let tabs; let n = 0;
beforeEach(() => { real = globalThis.fetch; tabs = []; store.clear(); });
afterEach(async () => { globalThis.fetch = real; for (const t of tabs) await Promise.race([Promise.resolve(t.coco.dispose?.()).catch(() => {}), nap(300)]); });
// One browser: its storage outlives its tabs.
function browser(set = {}) {
  const b = { m: mint({ named: true }), repo: new MemoryRepositories(), name: `nutpub-t${n += 1}` };
  Object.assign(b.m.set, set);
  globalThis.fetch = (u, o) => b.m.fetch(u, o);
  b.tab = async (ms) => { const w = await openWallet(MINT, b.name, { repo: b.repo, ms }); tabs.push(w); return w; };
  b.fund = async (w, sats) => { const { id, request } = await w.topup(sats); assert.ok(b.m.scan(request)); await until(() => w.topupDone(id)); };
  // What's here is what came in less what went out, and the mint agrees that every coin here is good.
  b.right = async (w, out = 0) => {
    const coins = await b.repo.proofRepository.getAllReadyProofs();
    assert.equal(await w.balance(), b.m.got - out, 'the balance');
    assert.equal(new Set(coins.map((c) => c.secret)).size, coins.length, 'a coin twice');
    assert.ok(coins.every((c) => !b.m.isSpent(c.secret)), 'a spent coin counted as money');
  };
  return b;
}
const lock = (sats) => new PaymentRequest([], `p${Math.random()}`, sats, 'sat', [MINT], undefined, true, { kind: 'P2PK', data: artist, tags: [] }).toEncodedCreqA();

test('sats in: scanned once, here once', async () => {
  const b = browser(), w = await b.tab();
  await b.fund(w, 1500); await b.right(w); assert.equal(await w.balance(), 1500); assert.equal(b.m.issued, 1500);
});

test('an unpaid QR takes nothing and gives nothing', async () => {
  const b = browser(), w = await b.tab();
  const { id } = await w.topup(1500);
  assert.equal(await w.topupDone(id), false); assert.equal(await w.balance(), 0); assert.equal(b.m.issued, 0);
});

test('paid while the page was away: it’s here on the way back, once', async () => {
  const b = browser(), w = await b.tab();
  const { request } = await w.topup(900);
  await w.coco.dispose?.(); b.m.scan(request);
  const again = await b.tab(); await again.landTopups(); await until(async () => await again.balance() === 900);
  await b.right(again); assert.equal(b.m.issued, 900);
});

test('two tabs land the same payment at once: here once', async () => {
  const b = browser(), one = await b.tab(), two = await b.tab();
  const { id, request } = await one.topup(700); b.m.scan(request); b.m.slow = 40;
  await until(async () => (await Promise.all([one.topupDone(id), two.topupDone(id)])).every(Boolean));
  b.m.slow = 0; await b.right(one); assert.equal(await two.balance(), 700); assert.equal(b.m.issued, 700);
});

test('an invoice says when it runs out', async () => {
  const b = browser({ invoice: 600_000 }), w = await b.tab();
  const { until: at } = await w.topup(700);
  assert.ok(Math.abs(at - Date.now() - 600_000) < 2000);
});

test('a phone whose clock is an hour out still knows how long an invoice lasts, a new one or one shown again', async () => {
  const b = browser({ invoice: 600_000 }), w = await b.tab(); const real = Date.now;
  try {
    for (const out of [-3600e3, 3600e3]) {
      Date.now = () => real() + out;
      const { until: at, id } = await w.topup(700 + out / 3600e3); assert.ok(Math.abs(at - Date.now() - 600_000) < 2000, `${at - Date.now()}`);
      const again = await w.topup(700 + out / 3600e3, { again: true }); assert.equal(again.id, id); assert.ok(Math.abs(again.until - at) < 2000);
    }
  } finally { Date.now = real; }
});

test('the mint’s charge is read from the mint, and it’s what each payment really takes', async () => {
  for (const [ppk, charge] of [[0, 0], [100, 1]]) {
    const b = browser({ ppk }), w = await b.tab(); await b.fund(w, 1560); assert.equal(await w.charge(), charge);
    let took = 0; for (let i = 0; i < 6; i += 1) { const p = await w.prepare(lock(25)); await w.make(p.op, Date.now()); await w.done(p.op); took += 25 + p.fee; }
    assert.equal(took, 150 + 6 * charge); assert.equal(await w.balance(), 1560 - took); // 150 a minute is the artist's, whole
  }
});

test('Give the rest: everything but the mint’s charge, in one payment, and nothing worth moving is left', async () => {
  for (const ppk of [0, 100, 1000]) {
    const b = browser({ ppk }), w = await b.tab(); await b.fund(w, 1140); await b.fund(w, 37);
    const all = await w.balance(), n = await w.most(); assert.ok(n > 0 && n <= all);
    const p = await w.prepare(lock(n)); await w.make(p.op, Date.now()); await w.done(p.op);
    assert.equal(await w.balance(), all - p.sats - p.fee); assert.equal(await w.most(), 0, `${ppk}`); assert.ok(await w.balance() <= 1);
  }
  const b = browser({ ppk: 1000 }), w = await b.tab(); assert.equal(await w.most(), 0); await b.fund(w, 1); assert.equal(await w.most(), 0); // the charge would take it all
});

test('an invoice that runs out while somebody pays it: both land, each once', async () => {
  const b = browser({ invoice: 1000 }), w = await b.tab();
  const old = await w.topup(500), now = await w.topup(500, { again: true });
  assert.notEqual(old.request, now.request); // the old one had run out of time to show again
  b.m.scan(old.request, { late: true }); b.m.scan(now.request, { late: true }); // its second, too, can be up by now
  await until(async () => (await Promise.all([w.topupDone(old.id), w.topupDone(now.id)])).every(Boolean));
  await b.right(w); assert.equal(await w.balance(), 1000);
});

test('asking whether it’s paid never uses up what paying needs: 40 questions, then a payment at once', async () => {
  const b = browser(), w = await b.tab(); await b.fund(w, 1000);
  const { id } = await w.topup(300);
  for (let i = 0; i < 40; i += 1) await w.topupDone(id);
  const t = Date.now(); await w.pay(lock(10)); assert.ok(Date.now() - t < 1000, `${Date.now() - t} ms`);
});

test('an invoice nobody paid is let go of a day after it ran out, and only when the mint says so', async () => {
  const b = browser({ invoice: -25 * 3600e3 }), w = await b.tab();
  await w.topup(500); const paid = await w.topup(600); b.m.scan(paid.request, { late: true });
  const open = await browserAgain(b);
  await until(async () => await open.balance() === 600);
  await until(async () => (await open.coco.ops.mint.listPending()).length === 0);
  const asked = b.m.asked['/v1/mint/quote/bolt11'];
  const third = await browserAgain(b); assert.equal(await third.balance(), 600); assert.equal(b.m.asked['/v1/mint/quote/bolt11'], asked);
});
const browserAgain = async (b) => { for (const t of tabs.splice(0)) await Promise.race([t.coco.dispose?.(), nap(300)]); return b.tab(); };

// ---- One wallet in two tabs.
test('playing by the minute in one tab while others open: every piece paid once, no sat let go of', async () => {
  const b = browser({ ppk: 100 }), w = await b.tab(); await b.fund(w, 2000);
  let went = 0; b.m.hold = async () => { await nap(60); };
  const play = (async () => { for (let i = 0; i < 8; i += 1) { const p = await w.prepare(lock(10)); assert.ok(await w.make(p.op, Date.now())); await w.done(p.op); went += 10 + p.fee; } })();
  // Each tab that opens pays for something too: a ticket, a tip.
  const open = (async () => { for (let i = 0; i < 4; i += 1) { await nap(70); const o = await b.tab(); const p = await o.prepare(lock(21)); assert.ok(await o.make(p.op, Date.now())); await o.done(p.op); went += 21 + p.fee; } })();
  await Promise.all([play, open]); b.m.hold = null;
  await b.right(w, went); assert.equal((await b.repo.proofRepository.getReservedProofs()).length, 0);
});

test('two tabs pay at the same moment, again and again: neither is refused', async () => {
  const b = browser(), one = await b.tab(); await b.fund(one, 3000); const two = await b.tab();
  b.m.hold = () => nap(20);
  for (let i = 0; i < 6; i += 1) await Promise.all([one.pay(lock(21)), two.pay(lock(10))]);
  b.m.hold = null; await b.right(one, 6 * 31);
});

test('a tab that never lets go doesn’t keep the wallet shut: another opens, and lets go of nothing', async () => {
  const b = browser(), one = await b.tab(); await b.fund(one, 1000);
  let free; b.m.hold = () => new Promise((ok) => { free = ok; });
  const paying = one.pay(lock(100)); await until(() => free);
  const t = Date.now(), two = await b.tab(300); assert.ok(Date.now() - t < 2000);
  assert.ok((await b.repo.proofRepository.getReservedProofs()).length > 0, 'still held for the payment');
  assert.ok(await two.balance() < 1000); b.m.hold = null; free(); assert.ok(await paying); await b.right(two, 100);
});

test('sats added while it plays: neither waits for the other, and both are right', async () => {
  const b = browser(), w = await b.tab(); await b.fund(w, 500);
  const { id, request } = await w.topup(1500); let went = 0;
  const play = (async () => { for (let i = 0; i < 6; i += 1) { const t = Date.now(); await w.pay(lock(25)); went += 25; assert.ok(Date.now() - t < 2500, 'a gap'); } })();
  b.m.scan(request); await until(() => w.topupDone(id)); await play; await b.right(w, went);
});

// ---- Sats out, and a pasted note.
test('emptied once: two presses at the same moment, in two tabs', async () => {
  const b = browser(), one = await b.tab(); await b.fund(one, 1140); const two = await b.tab();
  b.m.hold = () => nap(40);
  const out = await Promise.all([one.takeHome().catch(() => null), two.takeHome().catch(() => null)]);
  b.m.hold = null; assert.equal(out.filter(Boolean).length, 1, 'one of them has the note'); assert.equal(out.find(Boolean).amount, 1140); await b.right(one, 1140);
});

test('a pasted note: added once; again, already spent, another mint and no note at all are said, and add nothing', async () => {
  const b = browser(), w = await b.tab();
  const giver = { ...b, repo: new MemoryRepositories(), name: `${b.name}-giver` }; const g = await openWallet(MINT, giver.name, { repo: giver.repo }); tabs.push(g);
  const { id, request } = await g.topup(2000); b.m.scan(request); await until(() => g.topupDone(id)); b.m.got -= 2000;
  const { token } = await g.takeHome();
  assert.deepEqual(await w.paste(`  ${token}\n`), { sats: 2000 }); b.m.got += 2000; await b.right(w);
  assert.deepEqual(await w.paste(token), { no: 'spent' });
  assert.deepEqual(await w.paste('hello'), { no: 'none' }); assert.deepEqual(await w.paste(''), { no: 'none' });
  const { getEncodedToken } = await import('@cashu/cashu-ts');
  const other = getEncodedToken({ mint: 'https://other.test', unit: 'sat', proofs: [{ id: '00ad268c4d1f5826', amount: 8, secret: 'x', C: `02${'11'.repeat(32)}` }] });
  assert.deepEqual(await w.paste(other), { no: 'mint' }); assert.equal(b.m.asked.other, undefined);
  b.m.away = true; assert.deepEqual(await w.paste(token), { no: 'signal' }); b.m.away = false;
  await b.right(w);
});

test('a pasted note whose answer was lost: pasted again, it’s here, once', async () => {
  const b = browser(), w = await b.tab();
  const g = await openWallet(MINT, `${b.name}-giver`, { repo: new MemoryRepositories() }); tabs.push(g);
  const { id, request } = await g.topup(300); b.m.scan(request); await until(() => g.topupDone(id));
  const { token } = await g.takeHome();
  b.m.hold = async (what) => { if (what === 'swap') { b.m.away = true; throw new TypeError('Failed to fetch'); } };
  assert.deepEqual(await w.paste(token), { no: 'signal' }); assert.equal(await w.balance(), 0);
  b.m.hold = null; b.m.away = false;
  assert.deepEqual(await w.paste(token), { sats: 300 }); await b.right(w);
  assert.deepEqual(await w.paste(token), { no: 'spent' });
});

test('the same note pasted twice at once, in two tabs: added once', async () => {
  const b = browser(), one = await b.tab(), two = await b.tab();
  const g = await openWallet(MINT, `${b.name}-giver`, { repo: new MemoryRepositories() }); tabs.push(g);
  const { id, request } = await g.topup(300); b.m.scan(request); await until(() => g.topupDone(id));
  const { token } = await g.takeHome(); b.m.hold = () => nap(40);
  const got = await Promise.all([one.paste(token), two.paste(token)]); b.m.hold = null;
  assert.equal(got.filter((x) => x.sats === 300).length, 1); assert.equal(got.filter((x) => x.no === 'spent').length, 1); await b.right(one);
});

test('enough for the price and not for the mint’s charge: it says so in words the pages know, and nothing is paid', async () => {
  const b = browser({ ppk: 1000 }), w = await b.tab(); await b.fund(w, 128);
  await assert.rejects(w.prepare(lock(128)), (e) => /insufficient|not enough|balance/i.test(e.message)); assert.equal(await w.balance(), 128);
});
