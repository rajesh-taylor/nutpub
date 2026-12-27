// A thousand random nights of moving sats out (session ms01a, test 10): phones closed at any step or dying with their notes behind, answers lost or turning up late,
// two phones with one key, a browser wiped, a mint that's slow, dear, silent, that changes its limits or says no. Whatever
// happens: sats in, less sats out, less fees, is what's left, to the sat; and nothing is paid that wasn't agreed.
// SEED=n: one night again. NIGHTS=n FROM=n: others.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { world, sums, TO, TO2 } from './move-kit.js';

const dice = (s) => { let a = s >>> 0; const next = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; const d = { of: (n) => Math.floor(next() * n), odds: (p) => next() < p, pick: (l) => l[Math.floor(next() * l.length)] }; return d; };
const seen = { moved: 0, none: 0, closed: 0, behind: 0, lost: 0, late: 0, wiped: 0, phones: 0, failed: 0, slow: 0, dearer: 0, short: 0, coins: 0 };

async function night(seed) {
  const d = dice(seed), w = world(), m = w.mint; const was = seen.behind; let start = 0, wiped = false;
  const mood = () => Object.assign(m.set, { max: d.pick([30_000, 100_000, 500_000]), min: d.pick([1, 1000]), keeps: d.pick([0, 0.3, 1]), fee: d.pick([(n) => Math.ceil(n / 50), (n) => Math.ceil(n / 500) + 40, () => 0]),
    pays: d.pick(['now', 'soon', 'soon', 'held', 'held', 'no']), change: d.pick(['give', 'give', 'late', 'none']), again: d.pick(['same', 'no']), strict: d.odds(0.4), life: d.pick([20_000, 120_000, 3_600_000]) });
  mood(); m.set.ppk = d.pick([0, 0, 100, 250, 1000]);
  let phones = [w.browser()];
  start += await w.fund(phones[0], 2000 + d.of(d.pick([20_000, 300_000])));
  if (d.odds(0.3)) { const b = w.browser(); phones.push(b); await w.page(b).purse.look(); seen.phones += 1; }
  const page = (b) => {
    const die = d.odds(0.35) ? { at: 1 + d.of(110), how: d.pick(['before', 'after', 'late']) } : null, bad = d.odds(0.4) ? 0.02 + d.of(20) / 100 : 0;
    const p = w.page(b, { die, lose: (what, n, path) => { if (what !== 'mint' && !d.odds(0.5)) return null; if (!d.odds(bad && path.endsWith('/v1/melt/onchain') ? 0.4 : bad)) return null; // the one that matters, more often
      const how = d.pick(['before', 'after', 'late']); seen.lost += 1; if (how === 'late') seen.late += 1; return how; } });
    return p;
  };
  const pages = phones.map(page);
  for (let turn = 0, turns = 4 + d.of(14); turn < turns; turn += 1) {
    const i = d.of(phones.length); if (pages[i].life.dead) { seen.closed += 1; if (d.odds(0.3)) { phones[i].behind(1 + d.of(6)); seen.behind += 1; } pages[i] = page(phones[i]); }
    const pg = pages[i], what = d.of(10);
    if (what < 3) {
      const q = await pg.ask(d.pick([TO, TO2]), d.pick(['all', 1000 + d.of(60_000), 1000 + d.of(300_000)]));
      if (q.once) {
        if (d.odds(0.1)) mood();
        const both = phones.length > 1 && d.odds(0.3) ? pages[1 - i].ask(TO, 1000 + d.of(50_000)) : null;
        const rs = await Promise.all([pg.move(q), both?.then((x) => (x.once ? pages[1 - i].move(x) : x))]);
        for (const r of rs) if (r?.no === 'dearer' || r?.no === 'short') seen[r.no] += 1;
      }
    } else if (what < 7) { const r = await pg.step(); if (r.slow) seen.slow += 1; } else if (what === 7) { if (d.odds(0.25)) { m.mine('fail'); seen.failed += 1; } else m.mine(); }
    else if (what === 8) await w.late();
    else if (d.odds(0.12)) { phones[i] = w.browser(); wiped = true; seen.wiped += 1; pages[i] = page(phones[i]); await w.page(phones[i]).purse.look(); } // the passkey brings the key back
    // More comes in, collected on one of the phones: never while another is moving some (their numbers would meet; ms01b sees to it).
    if (d.odds(0.15) && !w.line()) { await w.page(phones[0]).purse.look(); start += await w.fund(phones[0], 500 + d.of(5000)); seen.coins += 1; }
    w.time += d.pick([1000, 5000, 5000, 30_000, 130_000, 700_000, 4_000_000]);
  }
  // Morning: every page opened again, everything that was on its way turns up, and Bitcoin gets on with it.
  m.set.pays = d.pick(['soon', 'now']); m.set.change = m.set.change === 'late' ? 'give' : m.set.change;
  for (let round = 0; round < 2; round += 1) {
    await w.late(); m.mine();
    for (const b of phones) { const r = await w.see(w.page(b), { every: 200_000, most: 80 }); assert.ok(['over', 'still'].includes(r.state), `it ends: ${JSON.stringify(r)}`); }
  }
  await w.late(); w.time += 700_000; let out;
  for (const b of phones) { const p = w.page(b); await p.purse.look(); out = await sums(w, b, start, { list: wiped || seen.behind > was || phones.length > 1 ? 'sats' : true }); }
  seen[out ? 'moved' : 'none'] += 1;
}

const NIGHTS = Number(process.env.NIGHTS) || 1000, from = Number(process.env.SEED || process.env.FROM) || 1, many = process.env.SEED ? 1 : NIGHTS;
test(`${many} random nights: sats in, less sats out, less fees, is what's left`, async (t) => {
  for (let s = from; s < from + many; s += 1) await night(s).catch((e) => { e.message = `night ${s} (SEED=${s} node --test test/moving-nights.test.js): ${e.message}`; throw e; });
  t.diagnostic(JSON.stringify(seen));
  if (many >= 1000) for (const k of ['moved', 'none', 'closed', 'behind', 'lost', 'late', 'wiped', 'phones', 'failed', 'slow', 'dearer', 'short']) assert.ok(seen[k] > 5, `it did happen: ${k} ${seen[k]}`);
});
