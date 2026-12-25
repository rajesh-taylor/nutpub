// tp09 (Rajesh 23 Dec): Plan gig in four steps, its words counted; a new gig's defaults; three pictures and their colours;
// If plans change once a gig is scheduled; the door in solid colours, today at a meetup. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { coloursOf, contrast, doorEdge } from '../client/colour.js';
import { EXPECT_MAX, shotOf, todayWord, timeFrom, dateFrom, DEFAULT_PHOTO, DEFAULT_TALL } from '../client/ticketview.js';
import { ANSWERS, REENTRY, SAY, answersFor, sayFor } from '../client/door-words.js';
import { blank, clean } from '../server/shows.js';

const read = (f) => readFileSync(f, 'utf8');
const html = read('public/setup.html');
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const PAPER = [0xf2, 0xe5, 0xca];

// ---- The page.
test('four steps, in order: The door comes before Pictures', () => { // rh01b, Rajesh 24 Dec
  const steps = [...html.matchAll(/<section class="panel wide step"[^>]*>\s*<h2>([^<]+)<\/h2>/g)].map((m) => m[1]);
  assert.deepEqual(steps, ['When and where', 'Tickets', 'The door', 'Pictures']);
  const at = (s) => { const i = html.indexOf(s); assert.ok(i > 0, s); return i; };
  assert.ok(at('id="plan-head"') < at('id="plans-card"') && at('id="plans-card"') < at('<h2>When and where</h2>')); // Gig or Meetup, then If plans change, on top
  assert.ok(at('<h2>Tickets</h2>') < at('name="night"') && at('name="night"') < at('<h2>Pictures</h2>')); // what kind of night is in Tickets
  assert.doesNotMatch(html, /What kind of night|<h2>The photo<\/h2>|<h2>The ticket<\/h2>/);
});

test('one switch makes a ticket free, beside Max. capacity, on a room only night', () => {
  const row = html.slice(html.indexOf('id="free-row"'), html.indexOf('id="free-ticket-note"'));
  assert.match(row, /data-night="room"><b>Free ticket<\/b><input type="checkbox" role="switch" data-path="ticket\.free"/);
  assert.match(row, /id="cap-field">Max\. capacity</);
  assert.equal((html.match(/data-path="ticket\.free"/g) || []).length, 1);
});

test('What to expect sits under Free ticket, with a count and the same 120 letters as the server', () => {
  const half = html.slice(html.indexOf('id="free-row"'), html.indexOf('data-price="ticket"'));
  assert.match(half, new RegExp(`<textarea [^>]*data-path="description"[^>]*maxlength="${EXPECT_MAX}"`));
  assert.match(half, /What to expect[\s\S]*id="expect-count"/);
  assert.equal((html.match(/data-path="description"/g) || []).length, 1);
});

test('Gig or Meetup is one press at the top, not a box at the foot of a step', () => {
  const head = html.slice(html.indexOf('id="plan-head"'), html.indexOf('<h2>When and where</h2>'));
  assert.equal((head.match(/type="radio" name="what"/g) || []).length, 2);
  assert.match(head, />Gig<[\s\S]*>Meetup</);
  assert.doesNotMatch(html, />\s*This is a meetup\s*</);
});

test('Pictures: one for phones, one for laptops, one logo; one is enough', () => {
  assert.deepEqual([...html.matchAll(/data-pic="(\w+)"/g)].map((m) => m[1]), ['phone', 'laptop', 'logo']);
  assert.match(html, /<p class="pic-say"><span id="pic-say">One is enough\.<\/span><br>Just the picture, no words\. Your ticket says the rest\.<\/p>/); // dg01d: posters with words on them get covered in ours
  const box = (n) => html.slice(html.indexOf(`data-pic="${n}"`), html.indexOf('</figure>', html.indexOf(`data-pic="${n}"`)));
  for (const n of ['phone', 'laptop']) assert.match(box(n), /class="pic-ring"/);
  assert.doesNotMatch(box('logo'), /pic-ring/); // a logo has no face to tap: never cropped
  assert.match(read('public/setup.css'), /\.pic-logo[^{]*img[^{]*\{[^}]*object-fit: contain/);
  assert.doesNotMatch(html, /images-card|photos: <a href="\/cellar|film strip/i);
});

test('a room only night has no comments, on the page or on the server; they come back with a stream', () => {
  assert.match(html, /id="comments-card" data-night="both stream"/);
  const show = (mode) => clean({ ...blank(), comments: true, stream: { ...blank().stream, mode } }).show.comments;
  assert.deepEqual(['off', 'free', 'ticket', 'pay'].map(show), [false, true, true, true]);
});

// ---- A new gig.
test('a new gig starts on Room only and No re-entry; a gig saved with a stamp keeps it', () => {
  const b = blank();
  assert.deepEqual([b.stream.mode, b.ticket.on, b.door.reentry, b.meetup], ['off', true, 'none', false]);
  assert.equal(clean({ ...b, door: { on: true, reentry: 'stamp' } }).show.door.reentry, 'stamp');
  assert.equal(clean({ artist: 'Longy', door: { on: true } }).show.door.reentry, 'stamp'); // saved before there was a choice
});

// ---- Which picture where.
test('each page shows the picture that fits it best, and never crops a logo', () => {
  const p = (id) => ({ id, url: `/${id}`, small: `/${id}/small` });
  const show = { poster: { x: 10, y: 20, tx: 30, ty: 40 } };
  const on = (names, where) => { const s = shotOf(show, { pictures: Object.fromEntries(names.map((n) => [n, p(n)])) }, where); return [s.id, s.focus, s.logo]; };
  assert.deepEqual(on(['phone', 'laptop', 'logo'], 'phone'), ['phone', '30% 40%', false]);
  assert.deepEqual(on(['phone', 'laptop', 'logo'], 'laptop'), ['laptop', '10% 20%', false]);
  assert.deepEqual(on(['laptop', 'logo'], 'phone'), ['laptop', '10% 20%', false]);
  assert.deepEqual(on(['phone', 'logo'], 'laptop'), ['logo', '50% 50%', true]); // a tall photo across a laptop would be soft
  assert.deepEqual(on(['phone'], 'laptop'), ['phone', '30% 40%', false]);
  assert.deepEqual(on(['logo'], 'phone'), ['logo', '50% 50%', true]);
  const none = { pictures: { phone: null, laptop: null, logo: null } }; // no picture yet: a tall one on a phone, a wide one on a laptop
  assert.deepEqual(['phone', 'laptop'].map((w) => shotOf(show, none, w).url), [DEFAULT_TALL, DEFAULT_PHOTO]);
});

// ---- The date and time boxes, as an artist types them.
test('a time reads as people type it, and says pm unless it follows an earlier one closely', () => {
  const is = (list, after) => { for (const [said, want] of Object.entries(list)) assert.equal(timeFrom(said, after), want, `"${said}" after "${after || ''}"`); };
  is({ '7:30pm': '19:30', '7.30 PM': '19:30', '730': '19:30', '1930': '19:30', '19:30': '19:30', '8': '20:00', '8pm': '20:00', '10am': '10:00', '07:30': '07:30', '12': '12:00', '12am': '00:00', '0:15': '00:15', '18:00pm': '18:00' });
  is({ 8: '20:00', '6:30': '18:30', 12: '00:00' }, '19:00');
  is({ 11: '23:00', 12: '00:00', 1: '01:00', '10:45': '22:45' }, '20:00');
  is({ 11: '11:00', 12: '12:00', 5: '17:00' }, '10:00');
  is({ '': '', late: '', '25:00': '', '7:75': '', 193: '', '13am': '', '0pm': '' });
});

test('a date reads day first, and is always a whole one: the next from today until the year is in', () => {
  const is = (said, want) => assert.equal(dateFrom(said, '2026-12-23'), want, said);
  is('2', '2027-01-02'); is('23', '2026-12-23'); is('27', '2026-12-27'); is('2101', '2027-01-21'); is('21/1', '2027-01-21'); is('21/01/2027', '2027-01-21'); is('21012028', '2028-01-21');
  is('31', '2026-12-31'); is('2902', '2028-02-29'); is('31/4', ''); is('', ''); is('0', '');
});

test('nothing half-typed can stop Plan gig saving, and a save’s answer never undoes newer typing', () => {
  assert.match(html, /<form id="form"[^>]* novalidate>/); // a browser's own check blocks the save without a word
  assert.match(read('public/setup/prices.js'), /const at = edits;[\s\S]*saved\(res, edits !== at\)/);
  assert.match(read('public/setup/main.js'), /if \(!typing\) \{ fill\(res\.show\)/);
});

// ---- The picture's colours.
const flat = (w, h, at) => { const px = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = at(x, y); px.set([c[0], c[1], c[2], c[3] ?? 255], (y * w + x) * 4); } return px; };
test('the edge is the picture’s own strongest colour; the QR’s corners always dark enough to scan', () => {
  const stage = coloursOf(flat(40, 40, (x, y) => (x > 15 && x < 25 && y > 10 ? [220, 30, 50] : [6, 8, 30])), 40, 40);
  assert.ok(rgb(stage.edge)[0] > 180 && rgb(stage.edge)[1] < 110, stage.edge); // the red shirt, not the dark room
  assert.equal(stage.ground, '');
  for (const c of [[255, 240, 0], [0, 255, 255], [255, 120, 200], [40, 220, 90], [250, 160, 40]]) {
    const got = coloursOf(flat(20, 20, () => c), 20, 20);
    assert.ok(contrast(rgb(got.eye), PAPER) >= 5.4, `${c} → ${got.eye}`);
  }
  assert.deepEqual(coloursOf(flat(20, 20, () => [90, 90, 90]), 20, 20), { edge: '', eye: '', ground: '' }); // black and white: cream line, dark corners
});

test('a logo sits on its own ground; a see-through one on whichever shows it best', () => {
  const ring = (ink, ground) => flat(40, 40, (x, y) => (Math.abs(Math.hypot(x - 20, y - 20) - 14) < 3 ? ink : ground));
  const yellow = coloursOf(ring([44, 51, 65], [243, 182, 50]), 40, 40, { logo: true });
  assert.deepEqual([yellow.ground, yellow.edge, yellow.eye], ['#f3b632', '#f3b632', '#2c3341']);
  assert.equal(coloursOf(ring([20, 20, 20], [0, 0, 0, 0]), 40, 40, { logo: true }).ground, '#f2e5ca'); // dark: on the ticket's paper
  assert.equal(coloursOf(ring([250, 250, 250], [0, 0, 0, 0]), 40, 40, { logo: true }).ground, '#2a2119'); // light: on its brown
});

// ---- The door.
test('the door’s answers are one solid colour each, the same at every gig; no pour', () => {
  const css = read('public/door.css');
  assert.match(css, /\.dkf\.ans \{[^}]*background: #236b41;/);
  assert.match(css, /\.dkf\.ans\.check \{[^}]*background: #efe3c8; color: #1c1611;/);
  assert.match(css, /\.dkf\.ans\.no \{ background: #a8381b; \}/);
  assert.ok(contrast(rgb('#efe3c8'), rgb('#236b41')) > 4.5 && contrast(rgb('#efe3c8'), rgb('#a8381b')) > 4.5 && contrast(rgb('#1c1611'), rgb('#efe3c8')) > 10);
  // The picture's own colour: a thin edge on the first screen and the scanner, never on an answer or Sell a ticket.
  assert.match(css, /\.dkf:not\(\.ans, \.sell\)::after \{[^}]*box-shadow: inset 0 0 0 9px var\(--edge, #efe3c8\)/);
  assert.doesNotMatch(css + read('client/door.js'), /pour-bed|pour\.js|startPour/);
});

test('the door’s edge is never red, orange, yellow or green: cream instead, so it can’t be read as an answer', () => {
  for (const c of ['#db4355', '#db5643', '#db437b', '#d65230', '#a8381b', '#236b41', '#f3b632', '#dba143', '#43db6b', '#f2e5ca', '#808080', '', undefined, 'red']) assert.equal(doorEdge(c), '', String(c));
  for (const c of ['#5643db', '#4378db', '#9b43db', '#43b8db']) assert.equal(doorEdge(c), c); // blue, purple: the picture's own
  assert.match(read('client/door.js'), /\['--edge', doorEdge\(edge\)\]/);
});

test('Already in says a stamp or a wristband only where there is one', () => {
  assert.deepEqual(REENTRY, { stamp: 'Check their stamp.', wrist: 'Check their wristband.', none: '' });
  assert.match(read('client/door.js'), /if \(a\.next && fill\(a\.next\)\) body\.append/);
});

test('a meetup’s door says today, never tonight and never a gig; a gig’s is as it was', () => {
  assert.equal(answersFor(false), ANSWERS);
  assert.equal(sayFor(false), SAY);
  for (const free of [false, true]) {
    const all = [...Object.values(sayFor(free, true)), ...Object.values(answersFor(free, true)).flatMap((a) => [a.word, a.line, a.next])];
    for (const t of all) assert.doesNotMatch(t, /tonight|this (gig|night)/i, t);
    assert.deepEqual(Object.keys(sayFor(free, true)).sort(), Object.keys(SAY).sort());
  }
  assert.equal(answersFor(true, true).night.word, 'Not today');
  assert.deepEqual([todayWord({ meetup: true }), todayWord({})], ['Today', 'Tonight']);
  assert.match(html, />Door pass for today</);
  assert.doesNotMatch(html, /pass for tonight/i);
});

// ---- The feet.
test('an artist’s stage page has Support and Privacy at its foot, as the other pages do', () => {
  assert.match(read('public/stage.html'), /<footer class="foot">.*<a href="\/support">Support<\/a><a href="\/privacy">Privacy<\/a><\/footer>/);
});
