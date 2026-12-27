// The page closed at every step of a move, one after another (session ms01a, test 2): before the step, after it with the answer
// lost, and with the question left on its way to turn up later. Then it's opened again: at once, after the mint's numbers
// have run out, and the next day. Paid once, nothing lost, the figure right to the sat, whatever happens.
// The rules: client/move/moving.js. In quick coins (test/move-kit.js); real ones: test/moving.test.js and scripts/moving.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { world, sums, TO } from './move-kit.js';

const START = 1_200_000, SATS = 1_100_000; // three payments on this mint
// One night with the page closed at step `at`. later: ms before it's opened again. when: which of its steps the question turns up at.
async function closed({ at, how, later, when = 0, set = {} }) {
  const w = world();
  Object.assign(w.mint.set, { ppk: 100, keeps: 0.5, ...set });
  const b = w.browser(); await w.fund(b, START);
  const pg = w.page(b, { die: at ? { at, how } : null });
  const mined = async (i) => { if (i === 1 && w.mint.set.pays === 'held') w.mint.mine(); };
  let r = await pg.ask(TO, SATS);
  if (r.state !== 'closed') r = await pg.move(r);
  if (!['closed', 'over'].includes(r.state) && !r.no) r = await w.see(pg, { meanwhile: mined });
  if (r.state !== 'closed') return { w, b, r, steps: pg.life.steps, log: pg.life.log };
  w.time += later;
  if (when === 0) await w.late();
  const again = w.page(b);
  r = await w.see(again, { meanwhile: async (i) => { if (i + 1 === when) await w.late(); await mined(i); } });
  assert.ok(['over', 'still'].includes(r.state), `it ends: ${JSON.stringify(r)}`);
  await w.late(); w.mint.mine(); // the last moment anything old could turn up
  const out = await sums(w, b, START);
  assert.ok(out <= SATS, `never more than was agreed: ${out}`);
  assert.equal(r.here, START - out - w.mint.taken, 'the figure shown');
  if (later < 60_000) assert.ok(out === 0 || out === SATS, `all of them or none: ${out}`);
  // Nothing moved: pressed again, it does, once.
  if (!out) {
    const q = await again.ask(TO, SATS); assert.ok(!q.no, JSON.stringify(q));
    r = await again.move(q); if (r.state !== 'over') r = await w.see(again, { meanwhile: mined });
    assert.equal(r.moved, SATS); assert.equal(await sums(w, b, START), SATS);
  }
  return { w, b, r, out };
}

const whole = await closed({ at: 0 });
test('a night with nothing going wrong: every step it takes', async () => {
  assert.equal(whole.r.state, 'over'); assert.equal(await sums(whole.w, whole.b, START), SATS);
  assert.ok(whole.steps > 60, `${whole.steps} steps`);
});
const every = async (set, laters, only = () => true) => {
  const n = (await closed({ at: 0, set })).steps, seen = { none: 0, all: 0, some: 0 };
  for (let at = 1; at <= n; at += 1) for (const how of ['before', 'after', 'late']) for (const later of laters) for (const when of how === 'late' ? [0, 1, 2] : [0]) {
    if (!only(at)) continue;
    const { out } = await closed({ at, how, later, when, set }).catch((e) => { e.message = `closed ${how} step ${at} of ${n} (${whole.log[at - 1]}), opened ${later / 1000} s later, late at ${when}: ${e.message}`; throw e; });
    seen[out === 0 ? 'none' : out === SATS || out === undefined ? 'all' : 'some'] += 1;
  }
  assert.ok(seen.none > 0 && seen.all > 0, JSON.stringify(seen));
  return seen;
};
test('closed at every step, opened again at once', async () => { const s = await every({}, [1000]); assert.equal(s.some, 0); });
test('closed at every step, opened again after the numbers ran out (this mint would still pay them)', async () => { await every({}, [180_000]); });
test('closed at every step, opened again the next day, with a mint that pays slowly', async () => { await every({ pays: 'held' }, [86_400_000]); });
test('closed at every step, with a mint that says no to the same request twice', async () => { await every({ again: 'no', pays: 'now', change: 'late' }, [1000]); });
