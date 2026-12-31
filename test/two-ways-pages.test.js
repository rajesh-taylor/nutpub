// The pages where both ways to watch online are on sale (ww01): who goes where, the count that stops by itself at the whole show's price,
// Add sats that never asks for more than what's left, and Plan gig's two ticks. The payments: test/two-ways.test.js. Real browsers, several
// tabs: scripts/two-tabs.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { whereTo, otherCounts, byTheMinute } from '../client/viewer/who.js';
import { countWords, YOURS } from '../client/viewer/count.js';
import { restOf, costOf } from '../client/topping.js';
import { thousands } from '../client/ways.js';
import { cardsOf, bothKinds, chipsOf } from '../client/ticketview.js';
import { staysHere } from '../server/standing.js';

const day = '2027-03-10';
const night = (stream, room = true) => ({ date: day, ticket: { on: room }, stream, online: { price: 26_000 } });
const BOTH = { mode: 'pay', whole: true, perMinute: 150 }, MINUTES = { mode: 'pay', whole: false, perMinute: 150 }, WHOLE = { mode: 'ticket', whole: false };
const at = (stream, over = {}, room = true) => whereTo({ as: 'room', show: night(stream, room), stage: 'on', live: false, today: day, ticket: false, other: false, mod: null, framed: false, ...over });

test('both on sale: the gig’s link is its prices, before the night and on it; By the minute’s own address plays once it’s on', () => {
  for (const room of [true, false]) for (const stage of ['doors', 'open', 'on']) assert.equal(at(BOTH, { stage }, room), 'ticket', `${room} ${stage}`);
  assert.equal(at(BOTH, { as: 'home', stage: 'doors' }), 'ticket'); for (const stage of ['open', 'on']) assert.equal(at(BOTH, { as: 'home', stage }), '');
  // Bought, either way: the show, and never the prices again. A mod, and everybody once it's over: here.
  assert.equal(at(BOTH, { other: true }), 'home'); assert.equal(at(BOTH, { as: 'home', other: true }), 'room'); assert.equal(at(BOTH, { as: 'home', ticket: true }), '');
  for (const as of ['room', 'home']) { assert.equal(at(BOTH, { as, mod: { name: 'Mo' } }), ''); assert.equal(at(BOTH, { as, stage: 'closed' }), ''); }
  assert.deepEqual([BOTH, MINUTES, WHOLE].map((s) => otherCounts({ as: 'room', show: night(s), ticket: false, mod: null })), [true, false, true]); // a Watch online ticket in this browser is looked for
  assert.deepEqual([true, false].map((ticket) => byTheMinute({ show: night(BOTH), ticket, mod: null })), [false, true]);
});
test('one way on sale: everybody goes where they went before', () => {
  assert.equal(at(MINUTES), 'home'); assert.equal(at(MINUTES, { stage: 'doors' }), 'ticket'); assert.equal(at(MINUTES, { as: 'home', stage: 'doors' }), ''); assert.equal(at(MINUTES, { as: 'home' }), '');
  assert.equal(at(WHOLE), 'ticket'); assert.equal(at(WHOLE, { as: 'home' }), 'ticket');
});
test('the server draws the show page at once only for somebody who’ll stay on it', () => {
  const stays = (stream, as, stage) => staysHere({ info: { show: night(stream) }, stage, as, query: new URLSearchParams() });
  assert.deepEqual([stays(BOTH, 'room', 'on'), stays(BOTH, 'home', 'on'), stays(BOTH, 'home', 'doors')], [false, true, false]);
  assert.deepEqual([stays(MINUTES, 'room', 'on'), stays(MINUTES, 'home', 'doors')], [true, true]);
});
test('the two tickets, and the tags they stand in for', () => {
  assert.deepEqual([cardsOf(night(BOTH)), cardsOf(night(BOTH, false)), cardsOf(night(WHOLE)), cardsOf(night(WHOLE, false)), cardsOf(night(MINUTES))], [['room', 'home'], ['home'], ['room', 'home'], [], []]);
  assert.equal(bothKinds(night(BOTH)), true); assert.deepEqual(chipsOf({ ...night(BOTH), age: 18 }), ['18+']); assert.deepEqual(chipsOf(night(WHOLE, false)), ['Online']);
});
test('the count: never more than the whole show, the mint’s charge said as on top, in sats and in pounds; the fan’s own lower limit as ever', () => {
  const say = (x) => { const w = countWords({ perMinute: 150, spent: 9_061, fees: 61, limit: 26_000, ...x }); return [w.far, w.stops]; };
  assert.deepEqual(say({ most: 26_000, charge: 1 }), ['9,061 so far with fees', 'Never more than 26,000 + fees']); assert.deepEqual(say({ most: 26_000, fees: 0, spent: 9_000 }), ['9,000 so far', 'Never more than 26,000']);
  assert.equal(countWords({ perMinute: 150, spent: 0, fees: 0, limit: 26_000, most: 26_000, read: (n) => `£${(n / 2600).toFixed(2)}`, sats: false }).stops, 'Never more than £10.00');
  assert.equal(say({ limit: 5_000 })[1], 'Stops by itself at 5,000'); assert.deepEqual(YOURS, { rate: 'Nothing more to pay', stops: 'The whole show is yours.' });
});
test('Add sats: to the end is what’s left to the whole show, with the mint’s charge on each payment, and never a sat short', () => {
  assert.equal(restOf(26_000, 150, 1), 26_000 + 174); assert.equal(restOf(26_000, 25, 1), 26_000 + 1040); assert.equal(restOf(80, 150, 1), 81); assert.equal(restOf(0, 150, 1), 0); assert.equal(restOf(26_000, 150), 26_000);
  for (const [left, price, charge] of [[26_000, 150, 1], [499, 60, 2], [7, 10, 1], [1000, 25, 3]]) { let have = restOf(left, price, charge); for (let to = left; to > 0;) { const p = Math.min(price, to); have -= p + charge; to -= p; assert.ok(have >= 0); } assert.equal(have, 0, 'and none over'); }
  assert.ok(restOf(150 * 60, 150, 1) <= 60 * costOf(150, 1, true));
});
test('sats in thousands on a button: up to the next hundred, never less than what’s paid, whole under 10,000', () => {
  assert.deepEqual([26_000, 25_815, 52_000, 9_999, 10_000, 10_001, 130_000, 2_600].map(thousands), ['26K', '25.9K', '52K', '9,999', '10K', '10.1K', '130K', '2,600']);
});
// Plan gig, as a browser would see it: the ticks' ids, and the settings they set.
test('Plan gig: Paid or Free, two ticks, and every saved setting still in the form', () => {
  const html = readFileSync(new URL('../public/setup.html', import.meta.url), 'utf8');
  for (const id of ['sell-whole', 'sell-minutes', 'whole-in', 'minutes-in', 'ways-paid', 'ways-sum']) assert.equal(html.split(`id="${id}"`).length, 2, id);
  for (const path of ['stream.whole', 'stream.perMinute', 'stream.freeMinutes', 'online.price', 'online.fiat', 'online.locked']) assert.equal(html.split(`data-path="${path}"`).length, 2, path);
  assert.deepEqual([...html.matchAll(/data-path="stream\.mode" value="(\w+)"/g)].map((x) => x[1]), ['ticket', 'pay', 'free', 'off']);
});
