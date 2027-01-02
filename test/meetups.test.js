// Free meetups (/meetups, fm01): the page as it's sent, its words, its pictures, and what a shared link shows. What a press does,
// in real browsers: scripts/meetups.js. Run: npm test
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { kit } from './stage-kit.js';
import { MEETUPS, STEPS, WIDTHS, V, SIZES, picture, srcset, other } from '../client/meetups.js';
import { GIGS_FOR_TEST, TRY } from '../server/setlist.js';
import { isFree } from '../client/ticketview.js';

let k; const log = console.log;
beforeEach(() => { k = kit(); console.log = () => {}; });
afterEach(() => { console.log = log; });
const read = (f) => readFileSync(f, 'utf8');
const sent = async () => { const r = await k.raw('GET', '/meetups', {}, null, 'front'); assert.equal(r.status, 200); return r.text(); };
// What a person reads or hears: no comments, no styles, no script.
const words = (html) => html.replace(/<!--[\s\S]*?-->|<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, ' ');
const size = (webp) => { // its width and height, from the file itself
  const kind = webp.toString('latin1', 12, 16);
  if (kind === 'VP8 ') return [webp.readUInt16LE(26) & 0x3fff, webp.readUInt16LE(28) & 0x3fff];
  if (kind === 'VP8L') { const b = webp.readUInt32LE(21); return [(b & 0x3fff) + 1, ((b >> 14) & 0x3fff) + 1]; }
  return [1 + webp.readUIntLE(24, 3), 1 + webp.readUIntLE(27, 3)]; // VP8X
};

test('/meetups is on thenutpub.com, and an artist’s own stage sends it home', async () => {
  const html = await sent();
  assert.match(html, /<title>Free meetups · The NutPub<\/title>/); assert.match(html, /<h1>Free meetups\.<\/h1>/);
  const there = await k.raw('GET', '/meetups'); assert.equal(there.status, 302); assert.equal(new URL(there.headers.get('location')).pathname, '/');
});

test('four phones in the order they happen, the Late Night Ravens first, and Try demo opens theirs', async () => {
  const html = await sent();
  assert.deepEqual([...html.matchAll(/<figcaption><b>(\d)<\/b> ([^<]+)<\/figcaption>/g)].map((m) => `${m[1]} ${m[2]}`), ['1 You send a link', '2 They get a ticket', '3 A friend scans it', '4 See how many came']);
  const imgs = [...html.matchAll(/<div class="glass"><img src="([^"]+)" srcset="([^"]+)" sizes="([^"]+)"[^>]* alt="([^"]+)"/g)].map((m) => m.slice(1, 5));
  assert.deepEqual(imgs, Object.entries(STEPS).map(([step, says]) => [picture('ravens', step, WIDTHS[0]), srcset('ravens', step), SIZES, says(MEETUPS.ravens)]));
  assert.match(html, /<a class="next" id="go" href="\/try\/ravens" aria-label="Try demo: Late Night Ravens">Try demo<\/a>/);
  assert.match(html, /<span id="other-name">See Pudding Lane Bakers<\/span>/);
  assert.equal([...html.matchAll(/class="next"/g)].length, 1, 'one amber press');
  assert.doesNotMatch(html, /bakers-(page|ticket|in|came)/, 'the second meetup’s pictures aren’t in the page');
});

test('both are free meetups anybody can finish, named here as they are there', () => {
  assert.deepEqual(Object.keys(MEETUPS), ['ravens', 'bakers']); assert.deepEqual([other('ravens'), other('bakers')], ['bakers', 'ravens']);
  for (const [key, m] of Object.entries(MEETUPS)) {
    const { show, photos } = GIGS_FOR_TEST[key];
    assert.deepEqual([TRY.includes(key), isFree(show), show.meetup, show.artist], [true, true, true, m.name], key);
    assert.ok(m.came < show.capacity, key); assert.equal(m.logo.replace('.svg', '.png'), photos.logo); assert.ok(statSync(`public${m.logo}`).size < 3000);
  }
});

test('its words: few, a meetup’s own, I or the NutPub and never we, and nothing that isn’t live', async () => {
  const html = words(await sent()); const says = `${html.replace(/<[^>]+>/g, ' ')} ${[...html.matchAll(/(?:alt|aria-label|content)="([^"]*)"/g)].map((m) => m[1]).join(' ')} ${Object.values(MEETUPS).flatMap((m) => [m.name, ...Object.values(STEPS).map((f) => f(m))]).join(' ')}`;
  assert.doesNotMatch(says, /\b(gigs?|artists?|stage|tonight|stream\w*|fans?)\b/i); assert.doesNotMatch(says, /\b(we|our|us)\b/i); assert.doesNotMatch(says, /prices|coming soon/i);
  assert.ok(html.replace(/<head>[\s\S]*<\/head>|<footer[\s\S]*<\/footer>/g, '').replace(/<[^>]+>/g, ' ').trim().split(/\s+/).length <= 45, 'few words');
  assert.match(html, /Want to run one\? <a href="mailto:support@refueler\.io">support@refueler\.io<\/a>/); // Rajesh, 29 Dec: stays till he's seen the page
});

test('the menu: Sign in, which opens on signing in, and Free meetups', async () => {
  const html = await sent(); const menu = /<details class="nut-menu"[\s\S]*?<\/details>/.exec(html)[0];
  assert.deepEqual([...menu.matchAll(/<a href="([^"]+)"[^>]*><b>([^<]+)<\/b>/g)].map((m) => [m[1], m[2]]), [['/join#back', 'Sign in'], ['/meetups', 'Free meetups']]);
  assert.match(read('public/join.html'), /location\.hash === '#back'/);
});

test('its pictures: eight photographs in two sizes, the right shape, light, and kept for good', () => {
  const all = Object.keys(MEETUPS).flatMap((key) => Object.keys(STEPS).flatMap((step) => WIDTHS.map((w) => [picture(key, step, w), w])));
  assert.deepEqual(readdirSync('public/meetups').filter((f) => /^[^.]/.test(f)).sort(), [...all.map(([p]) => p.split('/').pop()), `share-${V}.jpg`].sort(), 'these and no others');
  for (const [p, w] of all) { const f = readFileSync(`public${p}`); assert.deepEqual(size(f), [w, (w / 412) * 876], p); assert.ok(f.length < (w === 618 ? 110_000 : 160_000), `${p}: ${f.length}`); }
  for (const w of WIDTHS) for (const key of Object.keys(MEETUPS)) assert.ok(Object.keys(STEPS).reduce((n, step) => n + statSync(`public${picture(key, step, w)}`).size, 0) < (w === 618 ? 260_000 : 400_000), `${key}, ${w}`);
  assert.match(read('public/_headers'), /\n\/meetups\/\*\n {2}Cache-Control: public, max-age=31536000, immutable/); // V is in each name
});

test('a shared link shows a title and a picture: whole addresses, 1200 by 630, small enough for every chat app', async () => {
  const html = await sent(); const og = (p) => new RegExp(`<meta property="og:${p}" content="([^"]+)">`).exec(html)?.[1];
  assert.deepEqual([og('title'), og('url'), og('image'), og('image:width'), og('image:height')], ['Free meetups', 'https://thenutpub.com/meetups', `https://thenutpub.com/meetups/share-${V}.jpg`, '1200', '630']);
  assert.ok(og('description').length < 100 && og('image:alt')); assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
  const jpg = readFileSync(`public/meetups/share-${V}.jpg`); assert.ok(jpg.length < 300_000, `${jpg.length}`);
  for (let i = 2; i < jpg.length;) { const n = jpg[i + 1]; if (n >= 0xc0 && n <= 0xc2) { assert.deepEqual([jpg.readUInt16BE(i + 7), jpg.readUInt16BE(i + 5)], [1200, 630]); break; } i += 2 + jpg.readUInt16BE(i + 2); }
});

test('the menu on the home page, the Kitchen and the Pub Board goes to it (Rajesh, 2 Jan)', async () => {
  const { readFile } = await import('node:fs/promises');
  for (const f of ['judge', 'kitchen', 'agents', 'menu']) {
    const menu = /<details class="nut-menu"[\s\S]*?<\/details>/.exec(await readFile(new URL(`../public/${f}.html`, import.meta.url), 'utf8'))[0];
    assert.match(menu, /<a href="\/meetups"><b>Free meetups<\/b><small>Free tickets: try the demo<\/small><\/a>/, f);
  }
});
