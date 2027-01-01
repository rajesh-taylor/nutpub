// Every press that moves sats, cut at every step (fz01a): each thing it asks over the air never leaves, or its answer is lost, or the tab closes there;
// and the tab closes between every two things the wallet writes down. Then the page is opened again: every sat is in the wallet, in the note on its
// way out, or the artist's, once. The real wallet (Coco) and payments (client/paying.js), over a mint of our own. The random evenings are beside it:
// add-sats.test.js, night-evenings.test.js. ALL=1: whatever the mint charges, not only the dearest. Run: npm test
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { getDecodedToken, PaymentRequest } from '@cashu/cashu-ts';
import { browser, begin, hurry, calm, nap, until, skip, tabHere } from './evening-kit.js';
import { MINT, artist } from './mint-kit.js';
import { payments, oneAtATime } from '../client/paying.js';
import { moveOut } from '../client/viewer/moveout.js';
console.info = () => {};
const KEY = 'nutpub-note'; let now = null;
afterEach(() => { for (const t of now?.tabs || []) if (!t.dead) t.close(); now = null; calm(); });
const lock = (sats) => new PaymentRequest([], `p${Math.random()}`, sats, 'sat', [MINT], undefined, true, { kind: 'P2PK', data: artist, tags: [] }).toEncodedCreqA();

// The NutPub, small: a tip of 210 is asked for, and taken once; late money is taken whatever it was for.
function nutpub() {
  const had = new Map();
  const say = (x, status = 200, headers = {}) => new Response(JSON.stringify(x), { status, headers });
  return { took: () => [...had.values()].reduce((a, n) => a + n, 0), times: () => had.size, served: async (url, o) => { const token = new Headers(o.headers).get('X-Cashu'); if (!token) return say({ amount: 210 }, 402, { 'X-Cashu': lock(210) }); if (had.has(token)) return say({ error: 'reused' }, 400); had.set(token, 210); return say({ tipped: 210 }, 200, { 'X-Paid': '1' }); } };
}
async function world(ppk) {
  hurry(25); const b = now = browser({ set: { ppk } }); const np = nutpub(); begin({ m: b.m, served: np.served });
  const s = { b, np, n: 0, step: 0, hit: false, armed: false, t: null, inTx: false };
  // A tab can close between any two things it writes: each of the wallet's transactions, each write outside one, and each note of ours.
  const gate = () => { if (!s.armed || tabHere.getStore() !== s.t || s.inTx) return false; if (s.t.dead) return true; s.n += 1; if (s.n !== s.step) return false; s.hit = true; s.t.close(); return true; };
  const never = () => new Promise(() => {});
  const tx = b.repo.withTransaction.bind(b.repo); b.repo.withTransaction = async (fn) => { if (gate()) return never(); s.inTx = true; try { return await tx(fn); } finally { s.inTx = false; } };
  for (const r of Object.keys(b.repo)) if (/Repository$/.test(r)) b.repo[r] = new Proxy(b.repo[r], { get: (x, k) => { const v = x[k]; return typeof v !== 'function' ? v : (...a) => (/^(update|create|save|set|delete|add|reserve|release)/.test(String(k)) && gate() ? never() : v.apply(x, a)); } });
  s.open = async () => {
    const t = await b.tab(); await t.opening; const w = t.w;
    t.mover = t.run(() => moveOut({ wallet: w, key: KEY, lock: oneAtATime(b.name, 'note') })); await t.run(() => t.mover.find());
    t.pays = t.run(() => payments({ name: b.name, wallet: async () => w, pass: () => 'p', tries: () => 2, cap: 60_000 })); return t;
  };
  s.fund = async (t, n) => { const q = await t.run(() => t.w.topup(n)); b.m.scan(q.request); assert.ok(await until(() => t.run(() => t.w.topupDone(q.id)))); };
  return s;
}
// What's pressed, and what it needs before. paidIn: sats that come in with the press itself.
const PRESS = {
  'Move to my own wallet': { do: (s, t) => t.mover.out() },
  'Move to my own wallet, more sats since': { first: async (s, t) => { await t.run(() => t.mover.out()); await s.fund(t, 300); }, do: (s, t) => t.mover.out() },
  'a tip': { do: (s, t) => t.pays.pay({ what: 'tip', url: '/api/tip/210', most: 210 }) },
  'Add sats': { do: async (s, t) => { const q = await t.w.topup(500); s.b.m.scan(q.request); for (let i = 0; i < 5; i += 1) { if (await t.w.topupDone(q.id)) return; await new Promise((ok) => setTimeout(ok, 500)); } } },
  'Paste sats': { first: (s) => { s.note = s.b.m.plain(640); }, do: (s, t) => t.w.paste(s.note.token) },
  'the note pasted back': { first: async (s, t) => { await t.run(() => t.mover.out()); }, do: (s, t) => t.mover.back(t.mover.note.token, () => t.w.paste(t.mover.note.token)) },
};
for (const [name, press] of Object.entries(PRESS)) test(`${name}, cut off at every step, and the tab closed between every two things written down: no sats lost`, { timeout: 120_000 }, async () => {
  const bad = []; let steps = 0;
  for (const ppk of process.env.ALL ? [0, 100, 1000] : [1000]) for (const how of ['before', 'after', 'close', 'closewrite']) for (let step = 1; step < 60; step += 1) {
    const s = await world(ppk); const { b } = s; let t = s.t = await s.open(); await s.fund(t, 1140); await press.first?.(s, t);
    s.step = step; if (how === 'closewrite') s.armed = true; else t.cut = () => { s.n += 1; if (s.n !== step) return ''; s.hit = true; if (how === 'close') { t.close(); return ''; } return how; };
    await Promise.race([t.run(() => press.do(s, t)).catch(() => null), nap(1200), until(() => t.dead, 1200).then(() => nap(15))]);
    if (!s.hit) { t.close(); calm(); break; }
    steps += 1; s.armed = false; t.cut = ''; if (!t.dead) t.close(); await nap(5); skip(180_000); t = await s.open();
    const books = async () => { const n = JSON.parse(b.notes.get(KEY) || 'null'); const out = n && getDecodedToken(n.token, [b.m.keyset.id]).proofs.every((p) => !b.m.isSpent(p.secret)) ? n.amount : 0; const pasted = s.note && s.note.secrets.every((x) => b.m.isSpent(x)) ? 640 : 0;
      const here = await t.run(() => t.w.balance()); return { here, out, artists: s.np.took(), charge: b.m.taken, in: b.m.got + pasted, all: here + out + s.np.took() + b.m.taken }; };
    const ok = await until(async () => { await t.run(() => t.pays.resume()); skip(10_000); const x = await books(); return x.all === x.in && !t.run(() => t.pays.list()).length; }, 1500);
    if (!ok) bad.push(`${how} at ${step}, charge ${ppk}: ${JSON.stringify(await books())}, kept ${t.run(() => t.pays.list()).length}`); if (s.np.times() > 1) bad.push(`${how} at ${step}: paid ${s.np.times()} times`);
    t.close(); calm();
  }
  assert.deepEqual(bad, []); assert.ok(steps > 4, `${steps} steps`);
});

test('a sat the mint’s charge would take whole: no note is made of it, and one made before today never keeps the sats after it from leaving', async () => {
  const s = await world(1000); const t = await s.open(); await s.fund(t, 1); assert.equal(await t.run(() => t.mover.out()), null); assert.equal(await t.run(() => t.w.balance()), 1);
  const { token } = await t.run(async () => t.w.coco.ops.send.execute(await t.w.coco.ops.send.prepare({ mintUrl: MINT, amount: 1 }))); s.b.notes.set(KEY, JSON.stringify({ amount: 1, token: t.w.coco.wallet.encodeToken(token) })); t.mover.look();
  await s.fund(t, 5000); const n = await t.run(() => t.mover.out()); assert.equal(n.amount, 5000); assert.equal(await t.run(() => t.w.balance()), 0);
});
test('more moved out, and the answer lost: pressed again on the same page, all of it is in the new note', async () => {
  const s = await world(100); const { b } = s; const t = await s.open(); await s.fund(t, 1140); await t.run(() => t.mover.out()); await s.fund(t, 300);
  t.cut = (url) => (/swap/.test(url) ? 'after' : ''); await assert.rejects(t.run(() => t.mover.out()), /No signal/); t.cut = '';
  const n = await t.run(() => t.mover.out()); assert.equal(n.amount, 1440 - b.m.taken); assert.equal(b.m.taken, 1);
});
// What an artist is paid is locked to them, and their own Move collects it: every coin of it, by many at once and one by one, in one tab or two.
// (1 Jan 2027: putting a note back was changed to refuse locked coins, and Move collected nothing. The browser check caught it, no quick one did.)
test('the artist’s Move: ten payments locked to them come in, whole, and go out as one code; pressed in two tabs, once', async () => {
  for (const ppk of [0, 1000]) for (const tabs of [1, 2]) {
    hurry(25); const b = now = browser({ set: { ppk } }); begin({ m: b.m }); const ts = [];
    for (let i = 0; i < tabs; i += 1) { const t = await b.tab(); await t.opening; ts.push(t); }
    const { publicKeyHex: key } = await ts[0].run(() => ts[0].w.coco.keyring.generateKeyPair()); const paid = Array.from({ length: 10 }, (x, i) => ({ id: i + 1, token: b.m.pay(210, key) })); const at = `charge ${ppk}, ${tabs} tabs`;
    const all = await Promise.all(ts.map((t) => t.run(async () => { const r = await t.w.collectAll(paid, { saved: async () => {} }); return { ...r, out: await t.w.takeHome() }; })));
    assert.deepEqual(all.flatMap((r) => r.swapped).sort((x, y) => x - y), paid.map((p) => p.id), `${at}: each payment collected once`);
    const out = all.filter((r) => r.out); assert.equal(out.length, 1, `${at}: one code`); assert.equal(out[0].out.amount + b.m.taken, 2100, `${at}: all of it, but the mint’s charge`);
    const [t] = ts; await t.run(() => t.w.collect(b.m.pay(500, key), key)); assert.equal(await t.run(() => t.w.balance()), 500 - Math.ceil(6 * ppk / 1000), `${at}: one by itself, its charge taken once`);
    for (const x of ts) x.close(); calm();
  }
});
