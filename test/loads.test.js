// How long the pages take (scripts/loads.js): what's kept of each run, what a page usually is, and when it's called slow. The
// times themselves are taken in real browsers: npm run loads. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { PAGES, readRuns, usualOf, slowOf, slowLine } from '../scripts/loads.js';

const run = (ms, more = {}) => ({ engine: 'webkit', line: '60 ms', pages: { Home: ms }, ...more });
const home = { name: 'Home', engine: 'webkit', line: '60 ms' };

test('what’s usual: the middle of the last five, on the same engine and the same line, the slow ones left out', () => {
  assert.equal(usualOf([], home), null);
  const five = [100, 900, 110, 120, 130, 140].map((x) => run([x, x + 1, x + 2, x + 3]));
  assert.deepEqual(usualOf(five, home), [130, 131, 132, 133, null, null], 'the oldest has gone');
  assert.equal(usualOf([run([1, 1, 1, 1], { engine: 'chromium' }), run([1, 1, 1, 1], { line: 'live' })], home), null, 'another engine’s, or live');
  assert.deepEqual(usualOf([run([100, 100, 100, 100]), ...Array.from({ length: 6 }, () => run([900, 900, 900, 900], { slow: ['Home'] }))], home), [100, 100, 100, 100, null, null], 'slow never becomes usual');
  assert.deepEqual(usualOf([run([null, null, 50, 60, null, 5])], home), [null, null, 50, 60, null, 5], 'a page with no first time');
});
test('slow: over its limit, or half as long again as usual and by enough to see', () => {
  const limit = [1000, 2000, 500, 900];
  assert.equal(slowOf([400, 800, 300, 500], limit, null), '');
  assert.match(slowOf([400, 2001, 300, 500], limit, null), /^all of it, the first time: 2001 ms, over its 2000$/);
  assert.match(slowOf([400, 800, 300, 851], limit, [400, 800, 300, 500]), /^all of it, again: 851 ms, usually 500$/);
  assert.equal(slowOf([160, 200, 160, 200], limit, [100, 120, 100, 120]), '', 'a blink more isn’t slow');
  assert.equal(slowOf([null, null, 300, 500], limit, [null, null, 300, 500]), '');
  assert.equal(slowOf([400, 800, 300, 500, 0, 40], [...limit, 60, 60], null), '');
  assert.match(slowOf([400, 800, 300, 500, 0, 90], [...limit, 60, 60], null), /^an empty page before the words, again: 90 ms, over its 60$/);
});
test('a kept file with a broken line in it is still read', () => {
  assert.deepEqual(readRuns(`${JSON.stringify(run([1, 2, 3, 4]))}\n{"at":\n\n${JSON.stringify(run([5, 6, 7, 8]))}\n`).map((r) => r.pages.Home[0]), [1, 5]);
});
test('every page has a name of its own and its limits, again never slower than the first time', () => {
  assert.equal(new Set(PAGES.map((p) => p.name)).size, PAGES.length);
  for (const { name, limit: [a, b, c, d] } of PAGES) assert.ok(a <= b && c <= d && c <= a && d <= b, name);
  for (const name of ['Signing in', 'Your ticket', 'Your ticket, on the night']) assert.deepEqual(PAGES.find((p) => p.name === name).limit.slice(4), [150, 60], `${name}: no empty page first that anybody would see`);
});
test('the slow line holds each answer back, and the site sees its own address', async () => {
  const seen = []; const site = http.createServer((q, r) => { seen.push([q.headers.host, q.headers.origin]); r.end('here'); });
  await new Promise((ok) => site.listen(0, '127.0.0.1', ok)); const there = site.address().port;
  const near = await slowLine(new URL(`http://127.0.0.1:${there}`), 80);
  try {
    const from = Date.now();
    const text = await new Promise((ok, no) => http.get({ host: '127.0.0.1', port: near.port, path: '/x', headers: { Host: `kat.localhost:${near.port}`, Origin: `http://kat.localhost:${near.port}` } }, (r) => { let t = ''; r.on('data', (d) => { t += d; }); r.on('end', () => ok(t)); }).on('error', no));
    assert.equal(text, 'here'); assert.ok(Date.now() - from >= 75, 'held');
    assert.deepEqual(seen, [[`kat.localhost:${there}`, `http://kat.localhost:${there}`]]);
  } finally { near.close(); site.closeAllConnections(); site.close(); }
});
