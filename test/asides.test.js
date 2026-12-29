// Setting tips aside from the artist's own wallet (session as01c, client/asides.js): the real wallet (Coco) over the tests' mint, and
// the real server. One invoice pays for them all, then each is a payment of its own; cut off anywhere, the next visit goes on, and
// there are never more than were asked for nor a sat gone. Run: npm test
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryRepositories } from '@cashu/coco-core';
import { kit, people, gig, day, PEOPLE as P, SETUP } from './stage-kit.js';
import { mint, artist } from './mint-kit.js';
import { kv, run, all } from '../server/db.js';

const store = new Map();
globalThis.localStorage = { get length() { return store.size; }, key: (i) => [...store.keys()][i] ?? null, getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, String(v)); }, removeItem: (k) => { store.delete(k); } };
globalThis.WebSocket = undefined;
const { openWallet } = await import('../client/wallet.js');
const { asides } = await import('../client/asides.js');
console.info = () => {};
const nap = (ms) => new Promise((ok) => setTimeout(ok, ms));

let k; let m; let repo; let name; let n = 0; let cut; let open;
beforeEach(async () => {
  store.clear(); open = []; k = kit(); m = mint({ named: true }); m.set.ppk = 100; repo = new MemoryRepositories(); name = `nutpub-artist-${n += 1}`; cut = () => false; console.log = () => {};
  globalThis.fetch = async (u, o = {}) => {
    const url = String(u.url || u);
    if (!url.startsWith('/')) return m.fetch(u, o);
    if (cut(url, o, 'asked')) throw new TypeError('fetch failed');
    const r = url === '/api/health' ? Response.json({ mint: { url: 'https://mint.test', test: true } }) : await k.raw(o.method || 'GET', url, o.headers, o.body && JSON.parse(o.body));
    if (cut(url, o, 'answered')) throw new TypeError('fetch failed');
    return r;
  };
  await k.on(async () => { await people(gig({ stream: { mode: 'free' }, date: day(0) })); await kv.set('stage', 'on'); await kv.set('nightStart', new Date(Date.now() - 1000).toISOString()); });
  assert.equal((await k.call('PUT', '/api/admin/artist-key', P.artist, { pubkey: artist })).status, 200);
});
afterEach(async () => { for (const w of open) await Promise.race([Promise.resolve(w.coco.dispose?.()).catch(() => {}), nap(300)]); });
const tab = async (said = [], rest = () => nap(1)) => {
  const a = await asides({ key: SETUP, set: () => {}, progress: (p) => said.push(p), say: (t) => said.push(t), ready: async () => {}, rest, tries: () => 1,
    wallet: async (url) => { const w = await openWallet(url, name, { repo }); open.push(w); a_.w = w; return w; } });
  return Object.assign(a, { w: a_.w });
};
const a_ = {};
const fund = async (a, sats) => { const { id, request } = await a.w.topup(sats); assert.ok(m.scan(request)); for (let i = 0; i < 200 && !(await a.w.topupDone(id)); i += 1) await nap(10); };
const rows = () => k.on(() => all("SELECT * FROM locked WHERE kind = 'aside' ORDER BY id"));

for (const tips of process.env.MANY ? [Number(process.env.MANY)] : [10]) { // the wallet asks the mint 20 times at once, then every 3 seconds: MANY=50 takes two and a half minutes
  test(`${tips} set aside from one invoice, all of them, the mint’s charge kept with each`, async () => {
    const a = await tab(), due = await a.due(tips);
    await fund(a, due); assert.equal(await a.due(tips), 0);
    await a.start(tips);
    const got = await rows();
    assert.equal(got.length, tips);
    assert.equal(got.reduce((t, r) => t + r.fee, 0) + (await a.w.balance()), due - tips * 210, 'every sat is a tip, the mint’s, or still here');
    assert.ok(await a.w.balance() <= 2 + tips / 4, `${await a.w.balance()} left over`);
    assert.equal(localStorage.getItem('nutpub-asides'), null);
  });
}

const ten = async () => { const a = await tab(); await fund(a, await a.due(10)); return a; };
const right = async (a, got = 10) => { const r = await rows(); assert.equal(r.length, got); assert.equal(new Set(r.map((x) => x.token)).size, got, 'each its own'); assert.equal(m.got - r.reduce((t, x) => t + x.sats + x.fee, 0), await a.w.balance(), 'every sat is a tip, the mint’s, or still here'); };

test('the signal drops half way: it says so, goes on by itself, and there are ten, not eleven', async () => {
  const a = await ten(); let i = 0;
  cut = (url, o, at) => url === '/api/admin/gifts/pay' && at === (i % 2 ? 'asked' : 'answered') && !!o.headers['X-Cashu'] && (i += 1) < 9;
  await a.start(10); cut = () => false; await right(a);
});
test('the page closed half way: the next visit does the rest', async () => {
  let paid = 0; let stop; const shut = new Promise((ok) => { stop = ok; });
  const a = await tab([], () => { stop(); return new Promise(() => {}); }); await fund(a, await a.due(10)); // it never gets past its fourth: the page has gone
  cut = (url, o, at) => { if (url !== '/api/admin/gifts/pay' || !o.headers['X-Cashu'] || at !== 'answered') return false; return (paid += 1) >= 4; };
  a.start(10); await shut; // the server has the fourth, and this page never hears so
  cut = () => false; assert.equal((await rows()).length, 4);
  const said = []; const b = await tab(said); await b.goOn(); await right(b);
  assert.ok(said.some((p) => p?.of === 10), 'how many of the ten');
});
test('two of the artist’s tabs at once: ten between them', async () => {
  const a = await ten(), b = await tab();
  await Promise.all([a.start(10), nap(30).then(() => b.goOn())]); await right(b);
});
test('an invoice paid after the card was shut: set aside on the next visit, once', async () => {
  const a = await tab(); const { id, request } = await a.w.topup(await a.due(10));
  localStorage.setItem('nutpub-asides', JSON.stringify({ left: 0, of: 0, asked: { [id]: { tips: 10, at: Date.now() } } }));
  await a.goOn(); assert.equal((await rows()).length, 0, 'not paid yet');
  assert.ok(m.scan(request));
  const b = await tab(); for (let i = 0; i < 20 && !(await rows()).length; i += 1) { await b.goOn(); await nap(20); }
  await right(b); await b.goOn(); await right(b); assert.equal(localStorage.getItem('nutpub-asides'), null);
});
test('the show is over half way: it stops, and the sats stay in this browser for the next time', async () => {
  const said = []; const a = await tab(said); await fund(a, await a.due(10));
  await k.on(() => kv.set('stage', 'closed'));
  await a.start(10);
  assert.equal((await rows()).length, 0); assert.ok(said.includes('The show is over.')); assert.equal(await a.w.balance(), m.got); assert.equal(await a.due(10), 0, 'nothing more to pay for the next ten');
});
