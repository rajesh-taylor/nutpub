// Moving sats out to the artist's own wallet (session ms01a): the rules (client/move/moving.js) on a real stage with a real passkey,
// and a mint that can be slow, silent, dear, or change its mind (test/mint-kit.js). ap03b's plan, ms01, tests 3 to 9 and 11.
// 1: address.test.js. 2: moving-closed.test.js. 10: moving-nights.test.js. In real browsers: npm run moving.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initializeCoco } from '@cashu/coco-core';
import { world, sums, said, pressOf, TO, TO2, LONGY, JO, AWAY } from './move-kit.js';
import { MINT } from './mint-kit.js';
import { SETUP } from './stage-kit.js';
import { cut, SAYS, walletLock } from '../client/move/moving.js';
import { fingerprint, moveOk, randomHex, MOVE_OK, MOVE_TO } from '../client/move/ok.js';

const night = async (set = {}, sats = 300_000, opts) => { const w = world(opts); Object.assign(w.mint.set, set); const b = w.browser(); await w.fund(b, sats); return { w, b, m: w.mint, pg: w.page(b), start: sats }; };
const melts = (m) => m.asked['/v1/melt/onchain'] || 0;
const go = async (pg, sats, to = TO) => { const q = await pg.ask(to, sats); assert.ok(!q.no, JSON.stringify(q)); return pg.move(q); };

test('a move: the address, the fee, one press, paid, and what came back is counted', async () => {
  const { w, b, pg, start } = await night({ ppk: 100, keeps: 0.5 });
  const q = await pg.ask(TO.toUpperCase(), 100_000);
  assert.deepEqual([q.to, q.sats, q.payments], [TO, 100_000, 1]); assert.ok(q.fee >= 2000 && q.fee < 2010, `${q.fee}`);
  let r = await pg.move(q);
  assert.equal(r.state, 'going'); assert.equal(r.going, 100_000);
  r = await w.see(pg);
  assert.equal(r.state, 'over'); assert.equal(r.moved, 100_000); assert.ok(r.fee < q.fee, 'the exact fee, less than the most');
  assert.equal(r.here, start - 100_000 - r.fee); assert.equal(await sums(w, b, start), 100_000); assert.equal(w.presses, 1);
  assert.deepEqual(w.mint.paid.map((p) => p.to), [TO]);
  assert.equal((await pg.step()).state, 'still');
});
test('everything there is: down to what can’t be sent', async () => {
  for (const [ppk, sats] of [[0, 71_800], [100, 71_800], [100, 1_234_567], [2000, 9_999]]) {
    const { w, b, pg, start } = await night({ ppk, keeps: 1 }, sats);
    await go(pg, 'all'); const r = await w.see(pg);
    assert.equal(r.state, 'over'); const out = await sums(w, b, start);
    assert.ok(r.here <= start * 0.001 + 40, `${r.here} left of ${start}, ${out} out`);
  }
});

// ---- 3. Two tabs, and two phones with the same key.
test('two tabs both press: paid once, and the other says so, with no figure of its own', async () => {
  const { w, b, pg, start } = await night();
  const other = w.page(b), [q1, q2] = [await pg.ask(TO, 100_000), await other.ask(TO2, 90_000)];
  const rs = await Promise.all([pg.move(q1), other.move(q2)]);
  assert.deepEqual(rs.map((r) => r.no ?? r.state).sort(), ['going', 'tab']); assert.equal(w.presses, 1);
  const lost = rs.find((r) => r.no); assert.equal(lost.say, 'Moving in your other tab.');
  w.mint.set.pays = 'held';
  // While one is at it, the other only reads.
  let seen; const slow = w.mint.fetch; w.mint.slow = 5;
  const first = pg.step(); await new Promise((ok) => setTimeout(ok, 2)); seen = await other.step(); await first; w.mint.slow = 0; w.mint.fetch = slow;
  assert.equal(seen.state, 'tab'); assert.equal(seen.here, null); assert.equal(seen.say, SAYS.tab);
  w.mint.set.pays = 'soon';
  await Promise.all([w.see(pg), w.see(other)]);
  assert.equal(await sums(w, b, start), rs[0].no ? 90_000 : 100_000);
});
test('two phones with the same key both press: paid once; the other watches, and is right afterwards', async () => {
  const { w, b, pg, start } = await night({ ppk: 100, keeps: 0.3, pays: 'held' });
  const b2 = w.browser(); for (const c of await b.repo.proofRepository.getAvailableProofs(MINT)) await b2.repo.proofRepository.saveProofs(MINT, [{ ...c }]);
  await b2.repo.counterRepository.setCounter(MINT, '00ad268c4d1f5826', 40);
  const p2 = w.page(b2), [q1, q2] = [await pg.ask(TO, 200_000), await p2.ask(TO, 200_000)];
  const rs = await Promise.all([pg.move(q1), p2.move(q2)]);
  assert.deepEqual(rs.map((r) => r.no ?? r.state).sort(), ['going', 'phone']);
  const [mine, theirs, mb, tb] = rs[0].no ? [p2, pg, b2, b] : [pg, p2, b, b2];
  for (let i = 0; i < 3; i += 1) { const r = await theirs.step(); assert.equal(r.state, 'phone'); assert.equal(r.here, null, 'no figure it can’t be sure of'); assert.equal(r.say, SAYS.phone); w.time += 5000; }
  assert.equal((await theirs.ask(TO, 1000)).no, 'tab'); // it's watching a move, so it can't start one
  w.mint.mine();
  const [x, y] = [await w.see(mine), await w.see(theirs)];
  assert.equal(x.state, 'over'); assert.equal(melts(w.mint), 1, 'the mint was asked to pay once');
  assert.equal(await sums(w, mb, start), 200_000); assert.equal(await sums(w, tb, start), 200_000, 'the other phone’s figure too'); assert.equal(y.here, x.here);
});
test('the other phone presses while they’re on their way: nothing of its own goes', async () => {
  const { w, b, pg, start } = await night({ pays: 'held' }), b2 = w.browser(), p2 = w.page(b2); await p2.purse.look();
  const q2 = await p2.ask(TO2, 50_000); await go(pg, 100_000);
  const r = await p2.move(q2); assert.equal(r.no, 'phone'); assert.equal(r.say, SAYS.phone); assert.equal(melts(w.mint), 1);
  w.mint.mine(); await w.see(pg); const s = await p2.step(); assert.deepEqual([s.state, s.here, s.sure], ['still', 198_000, true], 'its figure, though it never saw them go');
  const later = w.page(b2); w.mint.away = true; assert.equal((await later.step()).sure, false, 'the mint isn’t answering: it can’t be sure'); w.mint.away = false;
  assert.equal(await sums(w, b, start), 100_000); assert.equal(await sums(w, b2, start), 100_000);
});
test('a phone that stopped halfway through getting ready, opened after another used the same coin numbers: it writes nothing off', async () => {
  const w = world(); w.mint.set.ppk = 100; const b = w.browser(), b2 = w.browser(); await w.fund(b, 145_801); await w.page(b2).purse.look();
  const pg = w.page(b); // closed as it asks for its swap, and the mint never hears
  const q = await pg.ask(TO, 'all'), real = w.mint.fetch; w.mint.fetch = async (u, o) => { if (String(u).endsWith('/v1/swap')) { pg.life.end(); return new Promise(() => {}); } return real(u, o); };
  assert.equal((await pg.move(q)).state, 'closed'); w.mint.fetch = real; w.time += 700_000;
  const p2 = w.page(b2); await go(p2, 129_581); await w.see(p2);
  const r = await w.see(w.page(b)); assert.equal(r.moved, 0); await w.page(b).step();
  assert.equal(await sums(w, b, 145_801), 129_581); assert.equal(await sums(w, b2, 145_801), 129_581);
});
test('a press agreed to before the other phone moved them: there isn’t that much any more, and nothing goes', async () => {
  const { w, b, pg, start } = await night();
  const b2 = w.browser(), p2 = w.page(b2); await p2.purse.look();
  const old = await p2.ask(TO, 200_000);
  await go(pg, 200_000); await w.see(pg);
  const r = await p2.move(old);
  assert.equal(r.no, 'short'); assert.equal(await sums(w, b, start), 200_000); assert.equal(await sums(w, b2, start), 200_000);
});
test('a phone with its clock wrong by a day still moves them, once', async () => {
  for (const wrong of [-86_400_000, 86_400_000]) {
    const { w, b, pg, start } = await night(); b.wrong = wrong;
    await go(pg, 100_000); assert.equal((await w.see(pg)).moved, 100_000); await sums(w, b, start);
  }
});

// ---- 4. The browser wiped while a move is waiting; the passkey brings the key back.
test('wiped while it’s waiting: still there, never sent again, and its change is found', async () => {
  const { w, b, pg, start } = await night({ ppk: 100, keeps: 0.4, pays: 'held' }, 1_200_000);
  await go(pg, 1_100_000); const asked = melts(w.mint);
  const nb = w.browser(), np = w.page(nb);
  let r = await np.step();
  assert.equal(r.state, 'phone'); assert.equal(r.going, 1_100_000); assert.equal(r.here, null);
  for (let i = 0; i < 7; i += 1) { w.time += 600_000; r = await np.step(); }
  assert.equal(r.slow, true); w.mint.mine();
  r = await w.see(np);
  assert.equal(r.state, 'over'); assert.equal(melts(w.mint), asked, 'not one more');
  assert.equal(await sums(w, nb, start), 1_100_000); assert.equal(r.here, start - 1_100_000 - w.mint.taken);
  assert.equal(nb.kept.size, 0); void b;
});
test('taken over, long after its number ran out: paid is paid, though its change isn’t back yet', async () => {
  const { w, b, pg, start } = await night({ pays: 'held', change: 'late', keeps: 0.5 });
  await go(pg, 100_000); w.time += 3 * 3_600_000; w.mint.mine();
  const nb = w.browser(), np = w.page(nb); await np.step(); assert.equal(w.moves().length, 0);
  const r = await w.see(np); assert.deepEqual([r.moved, r.back], [100_000, 0]); assert.equal(await sums(w, nb, start), 100_000); void b;
});
test('a note from before its payments were written in, and a mint that isn’t answering: it waits, then sees them through', async () => {
  const { w, b, pg, m, start } = await night({ pays: 'held' }); await go(pg, 100_000);
  const n = JSON.parse(b.kept.get('nutpub-moving')); b.kept.set('nutpub-moving', JSON.stringify({ ...n, parts: [], told: undefined }));
  const p2 = w.page(b); m.away = true; const r = await p2.step(); assert.deepEqual([r.no, r.here], ['silent', null]);
  m.away = false; m.mine(); assert.equal((await w.see(p2)).moved, 100_000); assert.equal(melts(m), 1); assert.equal(await sums(w, b, start), 100_000);
});
test('wiped at every step: nothing lost, never more than was agreed', async () => {
  const run = async (at, how, when = 0) => {
    const { w, b, start } = await night({ ppk: 100, keeps: 0.5 }, 600_000);
    const pg = w.page(b, { die: at && { at, how } });
    let r = await pg.ask(TO, 550_000); if (r.state !== 'closed') r = await pg.move(r); if (r.state === 'going') r = await w.see(pg);
    if (r.state !== 'closed') return pg.life.steps;
    const nb = w.browser(), np = w.page(nb);
    await np.purse.look(); // what the passkey does
    if (when === 0) await w.late();
    r = await w.see(np, { every: 200_000, meanwhile: async (i) => { if (i + 1 === when) await w.late(); } });
    assert.ok(['over', 'still'].includes(r.state), JSON.stringify(r));
    await w.late(); w.time += 700_000; await np.step(); await np.purse.look();
    const out = await sums(w, nb, start, { list: 'sats' });
    assert.ok(out <= 550_000); return 0;
  };
  const n = await run(0);
  for (let at = 1; at <= n; at += 1) for (const [how, when] of [['before'], ['after'], ['late', 0], ['late', 2], ['late', 99]]) await run(at, how, when).catch((e) => { e.message = `wiped ${how} step ${at} of ${n}, turning up at ${when}: ${e.message}`; throw e; });
});

// ---- 5. What a mint can do.
test('the mint says no: nothing went, and it’s all here', async () => {
  const { w, b, pg, start } = await night({ pays: 'no', ppk: 100 });
  const r = await go(pg, 100_000);
  assert.equal(r.state, 'over'); assert.equal(r.moved, 0); assert.equal(r.back, 100_000);
  assert.equal(await sums(w, b, start), 0);
});
test('the mint says nothing: it’s asked about the same payment until it answers, and paid once', async () => {
  for (const how of ['before', 'after']) {
    const w = world(), b = w.browser(); await w.fund(b, 300_000); let on = true;
    const pg = w.page(b, { lose: () => (on && w.mint.quotes.size > 1 && melts(w.mint) >= (how === 'after' ? 1 : 0) && pg.life.log.includes('/v1/melt/onchain') ? how : null) });
    let r = await go(pg, 100_000); assert.equal(r.state, 'going'); assert.equal(r.quiet, true);
    for (let i = 0; i < 4; i += 1) { w.time += 5000; r = await pg.step(); assert.notEqual(r.state, 'over'); }
    on = false; r = await w.see(pg);
    assert.equal(r.moved, 100_000, how); assert.equal(await sums(w, b, 300_000), 100_000);
    assert.equal(new Set(w.mint.paid.map((p) => p.q)).size, 1);
  }
});
test('no answer at all: the words, and nothing moved', async () => {
  const { w, b, pg, start } = await night(); w.mint.away = true;
  assert.deepEqual(await pg.ask(TO, 100_000), { no: 'silent', say: 'The mint isn’t answering. Try again in a minute.' });
  w.mint.away = false; const q = await pg.ask(TO, 100_000); w.mint.away = true;
  assert.equal((await pg.move(q)).no, 'silent'); w.mint.away = false; await w.see(pg);
  assert.equal(await sums(w, b, start), 0);
});
test('the mint says it’s paid, twice; and its answer is lost each time it does', async () => {
  const { w, b, start } = await night({ ppk: 100, keeps: 0.5 });
  let n = 0; const pg = w.page(b, { lose: (what) => (what === 'stage /landed' && (n += 1) < 3 ? 'after' : null) });
  await go(pg, 100_000); await w.see(pg); await pg.step();
  assert.equal(n, 3); assert.equal(w.moves().length, 1, 'told three times, on the list once'); assert.equal(await sums(w, b, start), 100_000);
});
test('Bitcoin takes hours: said after one, and it lands all the same', async () => {
  const { w, b, pg, start } = await night({ pays: 'held' });
  await go(pg, 100_000);
  w.time += 59 * 60_000; let r = await pg.step(); assert.equal(r.slow, false); assert.equal(r.say, undefined);
  w.time += 2 * 60_000; r = await pg.step(); assert.equal(r.slow, true); assert.equal(r.say, 'Still on their way. Bitcoin’s busy.');
  w.time += 5 * 3_600_000; r = await pg.step(); assert.equal(r.state, 'going'); assert.equal(melts(w.mint), 1, 'never asked again');
  w.mint.mine(); r = await w.see(pg); assert.equal(r.moved, 100_000); await sums(w, b, start);
});
test('on its way for hours, then the mint gives up: it’s here again, in new coins', async () => {
  const { w, b, pg, start } = await night({ pays: 'held', ppk: 100 });
  await go(pg, 100_000); const held = (await b.repo.proofRepository.getInflightProofs([MINT])).map((c) => c.secret);
  w.time += 3 * 3_600_000; await pg.step(); w.mint.mine('fail');
  const r = await w.see(pg);
  assert.equal(r.state, 'over'); assert.equal(r.back, 100_000); assert.equal(await sums(w, b, start), 0);
  assert.ok(held.length && held.every((s) => w.mint.isSpent(s)), 'the coins that request named can never be used');
});
test('change: given, given late, or none', async () => {
  for (const [change, keeps, most] of [['give', 0.25, 0.3], ['late', 0.25, 0.3], ['none', 0.25, 1]]) {
    const { w, b, pg, start } = await night({ change, keeps, ppk: 100 });
    const q = await pg.ask(TO, 100_000); await pg.move(q);
    let r = await w.see(pg); assert.equal(r.state, 'over', change);
    assert.ok(r.fee <= q.fee * most + 5, `${change}: ${r.fee} of ${q.fee}`); await sums(w, b, start);
  }
});
test('the mint has forgotten a number it paid long ago: counted as paid, not as back', async () => {
  const { w, b, pg, start } = await night({ pays: 'held', keeps: 1 }); const q = await pg.ask(TO, 100_000); await pg.move(q);
  w.mint.mine(); w.mint.set.forget = true; w.time += 40 * 86_400_000;
  const r = await w.see(pg, { every: 40_000 }); assert.equal(r.moved, 100_000); await sums(w, b, start);
});

// ---- 6. How much.
test('payments as big as the mint allows, none under its least', () => {
  const lim = { min: 10_000, max: 1_000_000 };
  assert.deepEqual(cut(4_595_800, lim), [1_000_000, 1_000_000, 1_000_000, 1_000_000, 595_800]);
  assert.deepEqual(cut(1_000_000, lim), [1_000_000]); assert.deepEqual(cut(1_000_001, lim), [990_001, 10_000]); assert.deepEqual(cut(10_000, lim), [10_000]);
  assert.equal(cut(9_999, lim), null); assert.equal(cut(41_000_000, lim), null); assert.equal(cut(150, { min: 100, max: 120 }), null);
});
test('one sat over what’s there, and just under and over the mint’s limits', async () => {
  const { w, b, pg, m, start } = await night({ min: 10_000, max: 200_000, ppk: 100 });
  const all = await pg.ask(TO, 'all'); assert.equal((await pg.ask(TO, all.sats)).sats, all.sats);
  const most = all.sats + Math.max(0, start - all.sats - all.fee);
  let n = most; while ((await pg.ask(TO, n)).no === 'short') n -= 1; // the very most there is
  assert.ok(n >= all.sats && n <= most + 1);
  assert.equal((await pg.ask(TO, n + 1)).no, 'short'); assert.equal((await pg.ask(TO, start)).no, 'short');
  assert.equal((await pg.ask(TO, 9_999)).no, 'little'); assert.equal((await pg.ask(TO, 9_999)).least, 10_000); assert.equal((await pg.ask(TO, 10_000)).payments, 1);
  assert.equal((await pg.ask(TO, 200_000)).payments, 1); assert.equal((await pg.ask(TO, 200_001)).payments, 2);
  for (const bad of [0, -5, 1.5, NaN, '100', null]) assert.equal((await pg.ask(TO, bad)).no, 'little', String(bad));
  m.set.onchain = false; assert.equal((await pg.ask(TO, 100_000)).no, 'little', 'a mint that doesn’t: Lightning');
  m.set.onchain = true; m.set.max = 5_000_000; assert.equal((await pg.ask(TO, 100_000)).payments, 1);
  await go(pg, n); await w.see(pg); assert.equal(await sums(w, b, start), n);
});
test('the mint’s limits change between the page and the press', async () => {
  let { w, b, pg, m, start } = await night({ max: 500_000 });
  let q = await pg.ask(TO, 200_000); m.set.max = 60_000; // four payments now, for the same press
  await pg.move(q); let r = await w.see(pg); assert.equal(r.payments, 4); assert.equal(await sums(w, b, start), 200_000);
  ({ w, b, pg, m, start } = await night()); q = await pg.ask(TO, 200_000); m.set.min = 250_000;
  r = await pg.move(q); assert.equal(r.no, 'little'); assert.equal(await sums(w, b, start), 0);
  // It says one thing and does another: a no at the quote.
  ({ w, b, pg, m, start } = await night()); q = await pg.ask(TO, 200_000);
  const real = m.fetch; m.fetch = async (u, o) => (String(u).endsWith('/v1/melt/quote/onchain') ? Response.json({ code: 11006, detail: 'Amount outside of limit range' }, { status: 400 }) : real(u, o));
  r = await pg.move(q); assert.equal(r.no, 'refused'); assert.equal(await sums(w, b, start), 0);
});
test('a mint that quotes for another address or another amount is never paid', async () => {
  for (const lie of [{ request: TO2 }, { amount: 99_999 }, { unit: 'usd' }, { fee_options: [] }, { state: 'PAID' }, { quote: 'a b' }]) {
    const { w, b, pg, m, start } = await night(); const q = await pg.ask(TO, 100_000), real = m.fetch;
    m.fetch = async (u, o) => { const r = await real(u, o); return String(u).endsWith('/v1/melt/quote/onchain') ? Response.json({ ...await r.json(), ...lie }) : r; };
    assert.equal((await pg.move(q)).no, 'silent', JSON.stringify(lie)); assert.equal(melts(m), 0); m.fetch = real; await w.see(pg); await sums(w, b, start);
  }
});

// ---- 7. The fee.
test('the fee went up between the page and the press: nothing goes, and it asks again', async () => {
  const { w, b, pg, m, start } = await night();
  const q = await pg.ask(TO, 100_000); m.set.fee = (n) => Math.ceil(n / 50) + 1;
  let r = await pg.move(q);
  assert.equal(r.no, 'dearer'); assert.equal(r.say, SAYS.dearer); assert.equal(r.again.fee, q.fee + 1); assert.equal(melts(m), 0); assert.equal(await sums(w, b, start), 0);
  r = await pg.move(r.again); assert.equal(r.state, 'going'); assert.equal(w.presses, 2); await w.see(pg); assert.equal(await sums(w, b, start), 100_000);
  // Gone down: that's fine.
  const again = await pg.ask(TO, 100_000); m.set.fee = () => 5; await pg.move(again); r = await w.see(pg); assert.equal(r.fee, 5);
});

// ---- 8. All of them or none.
test('the third of five can’t be got ready: none is sent', async () => {
  for (const how of ['no', 'before']) {
    const { w, b, pg, m, start } = await night({ max: 50_000 }); const q = await pg.ask(TO, 250_000); assert.equal(q.payments, 5);
    let n = 0; const real = m.fetch;
    m.fetch = async (u, o) => { if (String(u).endsWith('/v1/melt/quote/onchain') && (n += 1) === 3) { if (how === 'before') throw new TypeError('fetch failed'); return Response.json({ code: 20004, detail: 'no' }, { status: 400 }); } return real(u, o); };
    const r = await pg.move(q);
    assert.ok(['refused', 'silent'].includes(r.no)); assert.equal(melts(m), 0, 'none was sent'); assert.equal(await sums(w, b, start), 0);
  }
  // And when the stage can't be told what they are.
  const w = world(), b = w.browser(); await w.fund(b, 300_000); w.mint.set.max = 50_000;
  const pg = w.page(b, { lose: (what) => (what === 'stage /parts' ? 'before' : null) });
  const r = await go(pg, 250_000); assert.equal(r.no, 'stage'); assert.equal(melts(w.mint), 0); await w.see(pg); assert.equal(await sums(w, b, 300_000), 0);
});
test('the third of five fails after it’s sent: the other four land, and that one’s here again', async () => {
  for (const pays of ['soon', 'held']) {
    const { w, b, pg, m, start } = await night({ max: 50_000, ppk: 100, pays }); let n = 0; const real = m.fetch;
    m.fetch = async (u, o) => (String(u).endsWith('/v1/melt/onchain') && (n += 1) === 3 ? Response.json({ code: 20004, detail: 'Payment failed' }, { status: 400 }) : real(u, o));
    await go(pg, 250_000); m.mine(); const r = await w.see(pg);
    assert.equal(r.state, 'over'); assert.deepEqual([r.moved, r.back, r.payments], [200_000, 50_000, 5]); assert.equal(await sums(w, b, start), 200_000);
  }
});

// ---- 9. The press.
test('no press, an old one, another’s, or one for something else: the stage opens nothing', async () => {
  const w = world(), salt = randomHex(32), finger = await fingerprint(TO, salt), sats = 100_000, fee = 2000;
  const once = async () => (await w.call('GET', '/api/admin/moving')).once;
  const open = async (press, over = {}, headers) => w.call('POST', '/api/admin/moving', { id: randomHex(16), sats, fee, finger, press, ...over }, headers);
  const signed = async (over = {}, who = LONGY, how) => { const o = await once(); return { ...await pressOf(who, await moveOk({ once: o, finger, sats, fee, ...over }), how), challenge: o }; };
  const none = async (r, status, why) => { assert.equal(r.status, status, `${why}: ${JSON.stringify(r)}`); assert.equal(w.line(), undefined, why); };
  await none(await open(undefined), 400, 'no press'); await none(await open({}), 400, 'an empty one');
  await none(await open(await signed(), {}, {}), 403, 'no setup key');
  await none(await open(await signed({ sats: 99_999 })), 400, 'for another amount'); await none(await open(await signed({ fee: 1999 })), 400, 'for another fee');
  await none(await open(await signed({ finger: await fingerprint(TO2, salt) })), 400, 'for another address');
  await none(await open(await signed({ finger: await fingerprint(TO, randomHex(32)) })), 400, 'for the same address, of another move');
  await none(await open(await signed({}, JO)), 403, 'the producer’s'); await none(await open(await signed({}, AWAY)), 403, 'another artist’s');
  await none(await open(await signed({}, LONGY, { origin: 'https://q8w7e6.thenutpub.com' })), 400, 'pressed on another stage’s page');
  await none(await open(await signed({}, LONGY, { face: false })), 400, 'a touch that didn’t ask who');
  const o = await once(); await none(await open({ ...await pressOf(LONGY, o), challenge: o }), 400, 'a sign-in, not a move');
  await none(await open({ ...await signed(), challenge: await once() }), 400, 'with another number’s press');
  const old = await signed(); w.time += 5 * 60_000 + 1; await none(await open(old), 400, 'five minutes old');
  const p = await signed(); assert.equal((await open(p)).status, 200); const l = w.line();
  assert.ok(l && !JSON.stringify(l).includes(TO), 'the stage has no address');
  assert.equal((await open(await signed())).status, 409, 'one at a time');
  assert.equal((await w.call('POST', '/api/admin/moving/over', { id: l.id, back: [] })).status, 200);
  await none(await open(p), 400, 'used once already');
});
test('no press on the phone, or the address changed after it: nothing goes', async () => {
  const { w, b, m, start } = await night(); const none = w.page(b, { press: async () => null });
  const q = await none.ask(TO, 100_000); assert.equal((await none.move(q)).no, 'press'); assert.equal(m.asked['/v1/swap'], undefined); assert.equal(await sums(w, b, start), 0);
  // The page's own address changed under it, after his press: the one he pressed for is paid, and no other.
  const pg = w.page(b), real = m.fetch, mine = await pg.ask(TO, 100_000);
  m.fetch = async (u, o) => { if (b.kept.has('nutpub-moving')) mine.to = TO2; return real(u, o); };
  await pg.move(mine); await w.see(pg); assert.deepEqual(m.paid.map((p) => p.to), [TO]); m.fetch = real; assert.equal(await sums(w, b, start), 100_000);
  // And quotes got for somebody else's: nothing is sent.
  const q2 = await pg.ask(TO, 50_000), quote = pg.purse.quote; pg.purse.quote = (to, n) => quote(TO2, n);
  assert.equal((await pg.move(q2)).no, 'stage'); await w.see(pg); assert.equal(m.paid.length, 1); assert.equal(await sums(w, b, start), 100_000);
});
test('the press and the fingerprint: known answers', async () => {
  assert.deepEqual([MOVE_OK, MOVE_TO], ['refueler.nutpub.move-ok.v1', 'refueler.nutpub.move-to.v1']);
  const { createHash } = await import('node:crypto'), once = 'A'.repeat(54), salt = '11'.repeat(32), z = Buffer.alloc(1);
  const finger = createHash('sha256').update('refueler.nutpub.move-to.v1').update(z).update(Buffer.from(salt, 'hex')).update(TO).digest('hex');
  assert.equal(finger, '12879b74662c3e21eab1e7011afa45b79cb832ba9812c15224d9d15eff217c56'); assert.equal(await fingerprint(TO, salt), finger);
  const n = (x) => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(x)); return b; };
  const ok = createHash('sha256').update('refueler.nutpub.move-ok.v1').update(z).update(once).update(Buffer.from(finger, 'hex')).update(n(100_000)).update(n(2000)).digest('base64url');
  assert.equal(ok, '27vOhjDwcoqmbdFeGRXZYZoSI26XoN62Cxa3aiJ6Yf8'); assert.equal(await moveOk({ once, finger, sats: 100_000, fee: 2000 }), ok);
  for (const bad of [{ once: 'x' }, { finger: 'x' }, { sats: 1.5 }, { fee: -1 }, { sats: 2 ** 53 }]) await assert.rejects(moveOk({ once, finger, sats: 1, fee: 1, ...bad }));
});
test('the stage’s line: once and for good, for what was agreed', async () => {
  const w = world(), finger = await fingerprint(TO, randomHex(32)), id = randomHex(16), once = (await w.call('GET', '/api/admin/moving')).once;
  const press = { ...await pressOf(LONGY, await moveOk({ once, finger, sats: 100, fee: 10 })), challenge: once }, say = (path, b) => w.call('POST', `/api/admin/moving${path}`, b);
  assert.equal((await say('', { id, sats: 100, fee: 10, finger, press })).status, 200); assert.equal((await say('', { id, sats: 100, fee: 10, finger, press })).status, 200, 'told twice');
  const part = (over) => ({ id: randomHex(16), q: 'abc', sats: 100, most: 10, put: 110, extra: 0, k: '00ad268c4d1f5826', from: 5, n: 4, until: w.time + 1000, ...over });
  for (const bad of [[], [part({ sats: 99 })], [part({ most: 11 })], [part({ q: 'a b' })], [part({ put: 5 })], [part({ n: 65 })], [part({ sats: 50 }), part({ sats: 50 })], Array(41).fill(part({ sats: 1 }))]) assert.equal((await say('/parts', { id, parts: bad })).status, 400);
  const good = [part({ sats: 60, q: 'a', most: 6 }), part({ sats: 40, q: 'b', most: 4 })];
  assert.equal((await say('/parts', { id: randomHex(16), parts: good })).status, 409); assert.equal((await say('/parts', { id, parts: good })).status, 200); assert.equal((await say('/parts', { id, parts: good })).status, 200);
  assert.equal((await say('/parts', { id, parts: [part()] })).status, 409, 'never changed');
  assert.equal((await say('/over', { id, back: [good[0].id] })).status, 409, 'one isn’t accounted for');
  assert.equal((await say('/landed', { id, part: good[1].id, fee: 3, at: w.time })).status, 200); assert.equal((await say('/landed', { id, part: good[1].id, fee: 9, at: w.time })).status, 200);
  assert.equal((await say('/landed', { id, part: randomHex(16), fee: 3 })).status, 409);
  assert.deepEqual(w.moves().map((x) => [x.sats, x.fee]), [[40, 3]]); w.time += 86_400_000;
  assert.equal((await w.call('GET', '/api/admin/moving')).moving.id, id, 'a day on, still there');
  assert.equal((await say('/over', { id, back: [good[0].id] })).status, 200); assert.equal(w.line(), undefined); assert.equal((await say('/landed', { id, part: good[1].id, fee: 3 })).status, 200, 'told late');
  for (const p of ['', '/parts', '/landed', '/over']) assert.equal((await w.call('POST', `/api/admin/moving${p}`, {}, { 'X-Admin': 'x' })).status, 403);
  void SETUP;
});

// ---- 11. The logs, and what's left on the phone.
test('not one line, error or answer has an address, a coin or a key in it, and the address goes once they’ve landed', async () => {
  let night = 0; const w = world(), { lines, told } = await said(w, async () => {
    for (const set of [{}, { pays: 'no' }, { pays: 'held' }, { ppk: 100, change: 'late' }, { again: 'no', strict: true }]) for (const lose of [null, (what, n) => (n % 3 === 0 ? 'after' : null), (what, n) => (n % 4 === 1 ? 'before' : null)]) {
      w.fresh(); Object.assign(w.mint.set, { pays: 'soon', ppk: 0, change: 'give', again: 'same', strict: false }, set);
      const b = w.browser(`longy${night += 1}`); await w.fund(b, 200_000); const pg = w.page(b, { lose }), rs = [];
      const q = await pg.ask(TO, 100_000); rs.push(q.no ? q : await pg.move(q)); rs.push(await pg.step()); w.time += 5000; w.mint.mine(); rs.push(await w.see(pg));
      for (const s of w.secrets) assert.ok(!JSON.stringify(rs).includes(s) || s === TO, 'an answer to the page');
      assert.ok(![...b.kept.values()].some((v) => v.includes(TO)), 'the address has gone');
    }
    // A browser that can't store a coin says which, in its own words: the page is only told that it stopped.
    w.fresh(); Object.assign(w.mint.set, { pays: 'soon' }); const b = w.browser('longy0'); await w.fund(b, 200_000); const pg = w.page(b), q = await pg.ask(TO, 100_000);
    b.repo.proofRepository.saveProofs = async (u, list) => { throw new Error(`Proof with secret already exists: ${list[0].secret}`); };
    await assert.rejects(pg.move(q), /already exists/); pg.life.oops = null;
  });
  assert.deepEqual(told, []); assert.deepEqual(lines, [], 'nothing is said at all');
});
test('a browser with no locks moves nothing: it can’t promise one at a time', async () => {
  const was = Object.getOwnPropertyDescriptor(globalThis, 'navigator'); Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
  try { let ran = false; assert.equal(await walletLock(() => { ran = true; }), walletLock.NONE); assert.equal(ran, false); } finally { Object.defineProperty(globalThis, 'navigator', was); }
});
test('a browser that won’t keep a note moves nothing', async () => {
  const { w, b, start } = await night(); b.store.setItem = () => { throw new Error('QuotaExceededError'); };
  const pg = w.page(b), q = await pg.ask(TO, 100_000), r = await pg.move(q);
  assert.equal(r.no, 'storage'); assert.equal(melts(w.mint), 0); assert.equal(await w.figure(b), start);
});

// ---- With real coins, and the wallet itself (Coco) opened over and over while it happens, as today's pages do.
test('real coins; the wallet opened again at every turn lets go of nothing', async () => {
  const { w, b, pg, m, start } = await night({ ppk: 100, keeps: 0.5, pays: 'held', max: 50_000 }, 150_000, { quick: false });
  const real = globalThis.fetch; globalThis.fetch = (u, o) => m.fetch(u, { ...o, signal: undefined });
  const open = async () => { const off = { disabled: true }; const c = await initializeCoco({ repo: b.repo, seedGetter: async () => b.seed, watchers: { mintOperationWatcher: off, proofStateWatcher: off, meltQuoteWatcher: off }, processors: { mintOperationProcessor: off, meltSettlementProcessor: off } }); await c.mint.addMint(MINT, { trusted: true }); const n = Object.values(await c.wallet.balances.byMint())[0]?.spendable; await c.dispose(); return Number(n?.toString() ?? 0); };
  try {
    const inner = m.fetch; let opened = 0, busy = false;
    m.fetch = async (u, o) => { if (!busy && /swap|melt/.test(String(u)) && opened < 6) { busy = true; opened += 1; await open(); busy = false; } return inner(u, o); };
    let r = await go(pg, 120_000); m.fetch = inner; assert.ok(opened >= 4); assert.equal(r.going, 120_000);
    assert.equal(await open(), r.here, 'the wallet counts none of what’s on its way');
    assert.equal(m.asked['/v1/melt/onchain'], 3); m.mine(); r = await w.see(pg); assert.equal(r.moved, 120_000); assert.equal(await sums(w, b, start), 120_000);
    assert.equal(await open(), r.here);
    // And they're real: what's left goes too.
    m.set.pays = 'soon'; await go(pg, 'all'); r = await w.see(pg); assert.equal(r.state, 'over'); await sums(w, b, start);
  } finally { globalThis.fetch = real; }
});
