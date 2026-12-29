// Add sats on the player (session as01b): how much, which invoice is on show, and what's left after Stop. The rules alone
// (client/topping.js, client/viewer/leftover.js); the wallet's own are in sats-in.test.js. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { costOf, chargeOf, endsAt, limitOf, toTheEnd, minutesLeft, stepOf, invoices, lifeOf, lowAt } from '../client/topping.js';
import { leftover, UNDO_MS } from '../client/viewer/leftover.js';

// One the test mint gave: 1,500 sats, ten minutes.
const REAL = 'lnbc15u1p4n96nzdqqpp56sstjs7zc9fty6t80dn5jc6422zs6aaal9s5mmv2n4wv7wm2jzdssp59g4z52329g4z52329g4z52329g4z52329g4z52329g4z52329g4q9qrsgqcqzyscxucwj6vqhd96krlny5mfqzyycnt3wy95362l8gqnlunqtaxcqc94w5r02g20w39hkmzkhkyj0lux2pt2xh56tgsenua56s46fh3lqspzfs6fc';

test('a minute costs the gig’s price and the mint’s charge on top, always (Rajesh, 28 Dec)', () => {
  assert.equal(costOf(150, 1), 156); assert.equal(costOf(60, 1), 66); // paid every ten seconds: six payments, six charges
  assert.equal(costOf(150, 1, true), 151); // live video is paid once a minute
  assert.equal(costOf(150, 0), 150); // a mint that charges nothing
  assert.equal(costOf(100, 0), 102); // ten seconds are whole sats: 17, six times
});
test('the mint’s charge is the mint’s own, never a fixed one: per thousand coins, a whole sat at least', () => {
  assert.equal(chargeOf(0), 0); assert.equal(chargeOf(100), 1); assert.equal(chargeOf(200), 2); assert.equal(chargeOf(undefined), 0);
});
test('where it stops by itself leaves room for the charge: six whole minutes, and 500 sats at least', () => {
  assert.equal(limitOf(150, 1), 936); assert.equal(limitOf(150, 0), 900); assert.equal(limitOf(60, 1), 500);
});
test('to the end: whole minutes to the end time, ten at least, and never short', () => {
  const at = Date.UTC(2026, 11, 28, 20, 0);
  assert.equal(toTheEnd({ now: at, ends: at + 75 * 60_000 }), 75);
  assert.equal(toTheEnd({ now: at, ends: at + 74.2 * 60_000 }), 75);
  assert.equal(toTheEnd({ now: at, ends: at + 3 * 60_000 }), 10);
  assert.equal(toTheEnd({ now: at, ends: at - 60_000 }), 10); // running over
  assert.equal(toTheEnd({ now: at, ends: null }), 60); // no end time on Plan gig
});
test('to the end counts what’s already in the wallet, and never asks for more than that', () => {
  const now = Date.UTC(2026, 11, 28, 20, 0); assert.equal(toTheEnd({ now, ends: now + 75 * 60_000, left: 2 }), 73); assert.equal(toTheEnd({ now, ends: now + 75 * 60_000, left: 70 }), 10);
});
test('the end is Plan gig’s own, past midnight too, and a demo has just begun', () => {
  const now = Date.UTC(2026, 11, 28, 20, 0); const opensAt = Date.UTC(2026, 11, 28, 21, 0) / 1000;
  assert.equal(endsAt({ starts: '21:00', ends: '23:30', opensAt, now }), Date.UTC(2026, 11, 28, 23, 30));
  assert.equal(endsAt({ starts: '21:00', ends: '00:30', opensAt, now }), Date.UTC(2026, 11, 29, 0, 30));
  assert.equal(endsAt({ starts: '21:00', ends: '23:30', opensAt: opensAt + 21 * 86400, now, demo: true }), now + 150 * 60_000);
  assert.equal(endsAt({ starts: '21:00', ends: '', opensAt, now }), null); assert.equal(endsAt({ starts: '21:00', ends: '23:30', opensAt: null, now }), null);
});
test('what’s left, in minutes, and when it’s low', () => {
  assert.equal(minutesLeft(180, 66), 2); assert.equal(minutesLeft(131, 66), 1); assert.equal(minutesLeft(11, 66), 0);
  assert.equal(lowAt(198, 66), false); assert.equal(lowAt(197, 66), true); assert.equal(lowAt(0, 66), true);
});
test('Custom goes in tens of minutes, or thousands of sats where only tips cost', () => {
  assert.deepEqual(stepOf(true), { step: 10, least: 10, first: 30, most: 600 }); assert.deepEqual(stepOf(false), { step: 1000, least: 1000, first: 2000, most: 100_000 });
});
test('how long an invoice lasts: the mint’s end or the invoice’s own, by the mint’s clock, whatever the phone’s says', () => {
  assert.equal(lifeOf(REAL, 1798499514), 600_000); assert.equal(lifeOf(`LIGHTNING:${REAL.toUpperCase()}`, 1798499514), 600_000);
  assert.equal(lifeOf(REAL), 3600e3); assert.equal(lifeOf(REAL, 1798598914), 3600e3); // it says nothing itself: an hour, the rule for all of them
  assert.equal(lifeOf('lnbc1hello'), null); assert.equal(lifeOf(''), null);
});

// ---- The invoice on show.
const turn = () => new Promise((ok) => setImmediate(ok));
function counter({ life = 600_000, fail = () => false } = {}) {
  const c = { t: 0, asked: [], paid: new Set(), landed: [], shown: [], n: 0, due: [], looks: 0 };
  c.wallet = { topup: async (sats) => { if (fail(c)) throw new Error('Failed to fetch'); const id = `i${c.n += 1}`; c.asked.push([id, sats, c.t]); return { id, request: `lnbc-${id}`, until: c.t + life }; }, topupDone: async (id) => { c.looks += 1; return c.paid.has(id); } };
  c.wait = (ms) => new Promise((ok) => c.due.push({ at: c.t + ms, ok }));
  c.keep = invoices({ wallet: c.wallet, now: () => c.t, wait: c.wait, away: () => !!c.away, show: (x) => c.shown.push(x && x.request), landed: (sats, id) => c.landed.push([sats, id]) });
  c.until = async (ms) => { for (;;) { for (let i = 0; i < 6; i += 1) await turn(); const d = c.due.sort((a, b) => a.at - b.at)[0]; if (!d || d.at > ms) { c.t = ms; return; } c.due.shift(); c.t = d.at; d.ok(); } };
  return c;
}
test('an invoice of ten minutes: another before it runs out, never a dead one on show', async () => {
  const c = counter(); c.keep.ask(1500); await c.until(35 * 60_000); c.keep.close();
  assert.ok(c.asked.length >= 4 && c.asked.length <= 5, `${c.asked.length}`);
  c.asked.slice(1).forEach(([, , at], i) => assert.ok(at - c.asked[i][2] < 600_000 - 30_000, 'too late'));
  assert.equal(c.landed.length, 0);
});
test('an hour’s invoice is left alone for most of it', async () => {
  const c = counter({ life: 3600e3 }); c.keep.ask(1500); await c.until(50 * 60_000); c.keep.close(); assert.equal(c.asked.length, 1);
});
test('the old one paid just as the new one comes: it still lands, once', async () => {
  const c = counter(); c.keep.ask(1500); await c.until(9.5 * 60_000); assert.equal(c.asked.length, 2);
  c.paid.add('i1'); await c.until(12 * 60_000); assert.deepEqual(c.landed, [[1500, 'i1']]); c.keep.close();
});
test('both paid: both land, each once', async () => {
  const c = counter(); c.keep.ask(1500); await c.until(9.5 * 60_000); c.paid.add('i1'); c.paid.add('i2');
  await c.until(15 * 60_000); assert.deepEqual(c.landed.map((x) => x[1]).sort(), ['i1', 'i2']); c.keep.close();
});
test('the amount changed: the last one pressed is on show, back again is the same invoice, and one paid before still lands', async () => {
  const c = counter(); c.keep.ask(1500); await c.until(10_000); c.keep.ask(600); await c.until(20_000); c.keep.ask(1500); await c.until(30_000);
  assert.deepEqual(c.asked.map((x) => x[1]), [1500, 600]); assert.equal(c.shown.at(-1), 'lnbc-i1');
  c.paid.add('i2'); await c.until(40_000); assert.deepEqual(c.landed, [[600, 'i2']]); c.keep.close();
});
test('plus pressed ten times in a second asks the mint once or twice, not ten times', async () => {
  const c = counter(); for (let i = 1; i <= 10; i += 1) c.keep.ask(i * 660); await c.until(20_000);
  assert.ok(c.asked.length <= 2, `${c.asked.length}`); assert.equal(c.asked.at(-1)[1], 6600); assert.equal(c.shown.at(-1), `lnbc-${c.asked.at(-1)[0]}`); c.keep.close();
});
test('no signal: said, and asked again by itself until there is one', async () => {
  const c = counter({ fail: (x) => x.t < 20_000 }); c.keep.ask(1500); await c.until(5000); assert.equal(c.shown.at(-1), null);
  await c.until(40_000); assert.equal(c.shown.at(-1), 'lnbc-i1'); c.keep.close();
});
test('closed: nothing more is asked, and nothing more is said to have landed', async () => {
  const c = counter(); c.keep.ask(1500); await c.until(5000); c.keep.close(); c.paid.add('i1'); const n = c.asked.length;
  await c.until(30 * 60_000); assert.equal(c.asked.length, n); assert.equal(c.landed.length, 0); // the wallet lands it (sats-in.test.js)
});

test('the page out of sight: the mint isn’t asked; back again, it’s asked at once', async () => {
  const c = counter(); c.keep.ask(1500); await c.until(5000); c.away = true; await c.until(8000); const was = c.looks; await c.until(60_000); assert.equal(c.looks, was);
  c.away = false; c.paid.add('i1'); c.keep.poke(); await c.until(60_100); assert.deepEqual(c.landed, [[1500, 'i1']]); c.keep.close();
});
test('the signal goes while a good one is on show: it stays there', async () => {
  const c = counter({ fail: (x) => x.t > 5 * 60_000 && x.t < 9.5 * 60_000 }); c.keep.ask(1500); await c.until(9.4 * 60_000); assert.deepEqual(c.shown, ['lnbc-i1']);
  await c.until(10 * 60_000); assert.equal(c.shown.at(-1), 'lnbc-i2'); c.keep.close();
});

// ---- What's left.
function rest({ slow = false } = {}) {
  const r = { have: 1140, gave: [], out: 0, timers: [], said: [] };
  const pause = () => new Promise((ok) => setTimeout(ok, slow ? 15 : 0));
  r.is = leftover({ most: async () => r.have, give: async (n) => { await pause(); if (n > r.have) return false; r.have -= n; r.gave.push(n); return true; }, out: async () => { await pause(); if (!r.have) return null; r.out += r.have; r.have = 0; return { amount: r.out }; },
    later: (fn, ms) => { r.timers.push([fn, ms]); return r.timers.length - 1; }, never: (i) => { r.timers[i] = null; }, says: (s) => r.said.push(s) });
  r.tick = async () => { for (const t of r.timers.splice(0)) await t?.[0](); };
  return r;
}
test('Give the rest: five seconds to change your mind, then all of it, once', async () => {
  const r = rest(); await r.is.give(); assert.equal(r.timers[0][1], UNDO_MS); assert.equal(r.is.state, 'giving'); assert.deepEqual(r.gave, []);
  await r.tick(); assert.deepEqual(r.gave, [1140]); assert.equal(r.have, 0); assert.equal(r.is.state, 'given');
});
test('Keep them: nothing goes', async () => {
  const r = rest(); await r.is.give(); r.is.keep(); await r.tick(); assert.deepEqual(r.gave, []); assert.equal(r.have, 1140); assert.equal(r.is.state, 'idle');
});
test('Give the rest and Move sats out pressed together, either first: emptied once', async () => {
  for (const first of ['give', 'move']) for (const slow of [false, true]) {
    const r = rest({ slow }); const jobs = first === 'give' ? [r.is.give(), r.is.move()] : [r.is.move(), r.is.give()];
    await Promise.all(jobs); await r.tick(); await new Promise((ok) => setTimeout(ok, 30));
    assert.equal(r.gave.reduce((a, b) => a + b, 0) + r.out, 1140); assert.equal((r.gave.length > 0) + (r.out > 0), 1, `${first} ${slow}`);
  }
});
test('Give pressed again and again: one gift', async () => {
  const r = rest({ slow: true }); await r.is.give(); await r.is.give(); await r.is.give(); assert.equal(r.timers.filter(Boolean).length, 1); await Promise.all([r.tick(), r.is.give()]); assert.deepEqual(r.gave, [1140]);
});
test('no signal while giving: nothing gone, and both choices are back', async () => {
  const r = rest(); r.is = leftover({ most: async () => 1140, give: async () => false, out: async () => null, later: (fn) => { r.timers.push([fn]); return 0; }, never: () => {}, says: () => {} });
  await r.is.give(); await r.tick(); assert.equal(r.is.state, 'idle');
});
