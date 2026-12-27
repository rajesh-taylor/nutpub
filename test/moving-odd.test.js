// Moving sats out, when something's odd (session ms01a, from its review): a stage that answers with an error, a mint whose limits
// make no sense or whose answer has a piece missing, a wallet of more coins than one swap may have, two phones that used
// the same numbers, and a note that has fallen behind on the page that wrote it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { world, sums, TO } from './move-kit.js';
import { MINT } from './mint-kit.js';
import { cut } from '../client/move/moving.js';

const night = async (set = {}, sats = 300_000, opts) => { const w = world(opts); Object.assign(w.mint.set, set); const b = w.browser(); if (sats) await w.fund(b, sats); return { w, b, m: w.mint, pg: w.page(b), start: sats }; };
const melts = (m) => m.asked['/v1/melt/onchain'] || 0, isMelt = (path) => path.endsWith('/v1/melt/onchain');
const small = async (w, b, many, each = 16) => { for (let i = 0; i < many; i += 1) await w.fund(b, each); return many * each; };
const go = async (pg, sats) => { const q = await pg.ask(TO, sats); assert.ok(!q.no, JSON.stringify(q)); return { q, r: await pg.move(q) }; };
const note = (b) => JSON.parse(b.kept.get('nutpub-moving') || 'null');

test('the stage answers with an error, once: nobody takes that for the end of a move', async () => {
  for (const status of [403, 500, 503]) {
    const { w, b, m, start } = await night({ pays: 'held' });
    const pg = w.page(b, { lose: (what, n, path) => (isMelt(path) && n < 99 ? 'late' : null) }); await go(pg, 100_000); // asked for, and the question is still on its way
    const b2 = w.browser(), p2 = w.page(b2); assert.equal((await p2.step()).state, 'phone');
    const call = w.call; w.call = async (how, ...a) => (how === 'GET' ? { status, error: 'x' } : call(how, ...a));
    let r = await p2.step(); assert.equal(r.state, 'phone', `${status}: it goes on watching`); r = await pg.step(); assert.equal(r.state, 'going');
    assert.equal((await w.page(w.browser()).step()).no, 'stage'); assert.equal((await w.page(w.browser()).ask(TO, 1000)).no, 'stage');
    w.call = call; assert.ok(w.line(), 'the line is still there');
    await w.late(); m.mine(); assert.equal((await w.see(pg)).moved, 100_000); await w.see(p2); assert.equal(await sums(w, b, start), 100_000);
  }
});
test('a mint whose limits make no sense: no payment, and no page that hangs', async () => {
  for (const [sats, min, max] of [[20_000, 1, 0], [12_000, 10_000, 5000], [5, 1, NaN], [5, 1, -3]]) { let turns = 0; assert.equal(cut(sats, { min, get max() { assert.ok((turns += 1) < 500, `it never ends: ${sats}, ${min} to ${max}`); return max; } }), null); }
  for (const set of [{ max: 0 }, { min: 10_000, max: 5000 }]) { const { pg } = await night(set); assert.equal((await pg.ask(TO, 'all')).no, 'little'); }
});
test('all of it, on a mint of small payments: as many as one move may have', async () => {
  const { w, b, pg, start } = await night({ max: 1000, fee: () => 0 }, 60_000);
  const q = await pg.ask(TO, 'all'); assert.deepEqual([q.no, q.sats, q.payments], [undefined, 40_000, 40]);
  await pg.move(q); await w.see(pg); assert.equal(await sums(w, b, start), 40_000);
});
test('more coins than one swap may have: made into fewer first, and the fee shown has it all in', async () => {
  for (const ppk of [0, 100]) {
    const { w, b, m, pg } = await night({ ppk, keeps: 1 }, 0); const start = await small(w, b, 1100);
    const { q, r } = await go(pg, 'all'); assert.equal(r.no, undefined, r.say); const end = await w.see(pg);
    assert.equal(end.state, 'over'); assert.equal(await sums(w, b, start), q.sats); assert.ok(end.fee <= q.fee, `${end.fee}, and he said yes to ${q.fee}`); assert.ok(end.here < 60, `${end.here} left`);
    assert.equal(m.taken, end.fee, 'the receipt has every sat of it');
  }
  // Dearer: it says so before a sat goes on getting ready.
  const { w, b, m, pg } = await night({ ppk: 100 }, 0); const start = await small(w, b, 1100), q = await pg.ask(TO, 10_000);
  m.set.fee = (n) => Math.ceil(n / 20); const r = await pg.move(q); assert.equal(r.no, 'dearer'); assert.equal(m.asked['/v1/swap'] || 0, 0); assert.equal(await sums(w, b, start), 0);
});
test('the same, closed at every step', async () => {
  const one = async (at, how) => {
    const { w, b, m } = await night({ ppk: 100, most: 60 }, 0, { lot: 40 }), start = await small(w, b, 100);
    const pg = w.page(b, { die: at ? { at, how } : null }); let r = await pg.ask(TO, 1000); if (!r.no && r.state !== 'closed') r = await pg.move(r); if (r.state !== 'closed') r = await w.see(pg);
    if (at) { w.time += 1000; const again = w.page(b); r = await w.see(again); await w.late(); }
    const out = await sums(w, b, start); assert.ok([0, 1000].includes(out)); assert.equal(r.here, start - out - m.taken); return pg.life.steps;
  };
  const n = await one(0); assert.ok(n > 60);
  for (let at = 1; at <= n; at += 1) for (const how of ['before', 'after', 'late']) await one(at, how).catch((e) => { e.message = `${how} step ${at} of ${n}: ${e.message}`; throw e; });
});
test('another phone’s payment, never made, in a wallet of many coins: made anew a lot at a time', async () => {
  const { w, b, m } = await night({ most: 60, strict: true }, 0, { lot: 40 }), start = await small(w, b, 100);
  const pg = w.page(b, { lose: (what, n, path) => (isMelt(path) ? 'before' : null) }); assert.equal((await go(pg, 1000)).r.no, undefined); pg.life.end();
  const b2 = w.browser(), p2 = w.page(b2); assert.equal((await p2.step()).state, 'phone'); w.time += 3 * 3_600_000;
  const r = await w.see(p2); assert.equal(r.state, 'over', JSON.stringify(r)); assert.equal(r.here, start); assert.equal(await sums(w, b2, start), 0); void m;
});
test('two phones used the same numbers: coins that look like this swap’s aren’t a reason to write the old ones off', async () => {
  const { w, b, pg, m, start } = await night({ ppk: 0 }, 5000);
  const old = await pg.purse.coins(), job = await pg.purse.anew('move:x', old), c = b.repo.counterRepository, at = (await c.getCounter(MINT, job.k)).counter;
  await c.setCounter(MINT, job.k, job.from); const more = await w.fund(b, m.split(5000).length === job.outs.length ? 5000 : 2 ** job.outs.length - 1); await c.setCounter(MINT, job.k, at);
  assert.equal(await pg.purse.swap(job), false); await pg.purse.loose(new Set());
  assert.equal(await w.figure(b), start + more, 'all of them are still here');
});
test('more came back than was over (another phone’s coins, on the same numbers): the move still ends, and no fee is under nought', async () => {
  const { w, b, m, pg } = await night({ pays: 'held', change: 'none' }); await go(pg, 100_000);
  const p = note(b).parts[0], b2 = w.browser(); await b2.repo.counterRepository.setCounter(MINT, p.k, p.from); await w.fund(b2, 65_536 + 32_768);
  m.mine(); const r = await w.see(pg); assert.equal(r.state, 'over', JSON.stringify(r)); assert.equal(w.line(), undefined); assert.deepEqual(w.moves().map((x) => [x.sats, x.fee]), [[100_000, 0]]);
});
test('the page that wrote the note reads it as carefully as any other', async () => {
  const { w, b, m, start } = await night({ pays: 'held' });
  let lose = true; const pg = w.page(b, { lose: (what, n, path) => (lose && isMelt(path) ? 'late' : null) }); await go(pg, 100_000); lose = false;
  for (let i = 0; i < 20 && note(b).parts[0]?.s !== 'set'; i += 1) b.behind(2 * i + 1); assert.equal(note(b).parts[0].s, 'set'); // what another tab wrote hasn't reached this one
  m.set.pays = 'no'; await pg.step(); m.set.pays = 'now'; await w.late(); // the first question turns up after all
  await w.see(pg); await sums(w, b, start);
});
test('stopped, and the page closed before it was put back: opened again, nothing is sent', async () => {
  let tried = 0;
  for (let at = 1; at < 200; at += 1) {
    const { w, b, m, start } = await night({ ppk: 100 }), pg = w.page(b, { die: { at, how: 'after' }, lose: (what) => (what === 'stage /parts' ? 'after' : null) });
    const q = await pg.ask(TO, 100_000), r = q.state === 'closed' ? q : await pg.move(q); if (r.state !== 'closed') { assert.equal(r.no, 'stage'); break; }
    const stopped = !!note(b)?.why; w.time += 1000; await w.see(w.page(b));
    if (stopped) { tried += 1; assert.equal(melts(m), 0, `closed at ${at}: he was told to press again`); assert.equal(await sums(w, b, start), 0); }
  }
  assert.ok(tried >= 2, `${tried}`);
});
test('a mint’s answer with a piece missing is no answer: it’s asked again, and the other payments go on', async () => {
  for (const path of ['/v1/keysets', '/v1/keys/', '/v1/restore', '/v1/checkstate', '/v1/info', '/v1/swap', '/v1/melt/quote/onchain']) for (const odd of [{}, { keysets: [{}], states: [null], outputs: [{}], signatures: [null], nuts: { 5: { methods: 7 } } }]) {
    const { w, b, m, pg, start } = await night({ max: 60_000 }), inner = m.fetch; let on = true;
    m.fetch = async (u, o) => (on && new URL(u).pathname.startsWith(path) ? Response.json(odd) : inner(u, o));
    let r = await pg.ask(TO, 100_000); if (!r.no) r = await pg.move(r); assert.ok(['silent', 'little'].includes(r.no), `${path}: ${JSON.stringify(r)}`);
    on = false; await w.see(pg); assert.equal(await sums(w, b, start), 0, path);
  }
  const { w, b, m, pg, start } = await night({ max: 60_000, pays: 'held', keeps: 0.5 }); await go(pg, 100_000); m.mine(); const inner = m.fetch; let n = 0;
  m.fetch = async (u, o) => (new URL(u).pathname.startsWith('/v1/melt/quote/onchain/') && (n += 1) === 1 ? Response.json({ state: 'PAID', change: [{}] }) : inner(u, o));
  const r = await pg.step(); assert.equal(r.moved, 40_000, 'the second one landed'); m.fetch = inner; await w.see(pg); assert.equal(await sums(w, b, start), 100_000);
});
