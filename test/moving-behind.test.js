// A phone that dies in the middle of a move (session ms01a, test 2): a browser writes its notes to the disk a little after it's
// told to, so the last few can be missing when it's opened again: the sats asked for, and the note says not yet; or no
// note at all. The stage has what matters. At every step, one note behind, two, five, and all of them gone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { world, sums, TO } from './move-kit.js';

const START = 600_000, SATS = 550_000; // two payments
async function died({ at, behind, how, later, set = {} }) {
  const w = world(); Object.assign(w.mint.set, { ppk: 100, keeps: 0.5, ...set });
  const b = w.browser(); await w.fund(b, START);
  const pg = w.page(b, { die: at ? { at, how } : null });
  let r = await pg.ask(TO, SATS); if (r.state !== 'closed') r = await pg.move(r);
  if (r.state !== 'closed' && !r.no && r.state !== 'over') r = await w.see(pg);
  if (r.state !== 'closed') return pg.life.steps;
  b.behind(behind); w.time += later;
  const again = w.page(b);
  r = await w.see(again, { every: 200_000, meanwhile: async (i) => { if (i === 1) await w.late(); if (i === 3) w.mint.mine(); } });
  assert.ok(['over', 'still'].includes(r.state), `it ends: ${JSON.stringify(r)}`);
  await w.late(); w.mint.mine(); w.time += 700_000; const last = w.page(b); r = await last.step();
  const out = await sums(w, b, START, { list: 'sats' });
  assert.ok(out <= SATS); assert.equal(r.here, START - out - w.mint.taken, 'the figure shown');
  return out;
}
for (const [name, set, later] of [['opened again at once', {}, 1000], ['opened again after the numbers ran out', {}, 180_000], ['opened again the next day, paid slowly', { pays: 'held' }, 86_400_000]]) {
  test(`its last notes missing, at every step; ${name}`, async () => {
    const n = await died({ at: 0, set: { ...set, pays: 'soon' } }), seen = { none: 0, all: 0, some: 0 };
    for (let at = 1; at <= n; at += 1) for (const how of ['after', 'late']) for (const behind of [1, 2, 5, 999]) {
      const out = await died({ at, behind, how, later, set }).catch((e) => { e.message = `died ${how} step ${at} of ${n}, ${behind} behind: ${e.message}`; throw e; });
      seen[out === 0 ? 'none' : out === SATS ? 'all' : 'some'] += 1;
    }
    assert.ok(seen.none && seen.all, JSON.stringify(seen));
  });
}
