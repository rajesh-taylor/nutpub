// The demos a stranger finishes alone (dg01a): Pudding Lane Bakers, a free event. Its date is always weeks ahead and on its
// weekday; get the ticket, check it in at the door, one ask at the end; and a demo never counts as a real gig, nor a real
// gig as a demo. Run: npm test
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { kit, people, gig, count, SETUP, STAGE } from './stage-kit.js';
import { withStage, sqliteStage, kv, one } from '../server/db.js';
import { showOf, currentShow } from '../server/shows.js';
import { setlist, tryNow, TRY, FAN_DEMOS, ONLY, GIGS_FOR_TEST } from '../server/setlist.js';
import { ticketFrom, unblind, doorProof } from '../server/blind.js';
import { gigKey } from '../server/tickets.js';
import { stepAt } from '../server/totp.js';
import { photoInfo } from '../server/photo.js';
import { STAGE_DAYS } from '../server/stages.js';
import { nightIsOver, viewOf, isFree, ukTime } from '../client/ticketview.js';
import { demoDay, DEMO_WEEKS, DEMO_WORDS } from '../client/demo.js';
import { written, keepYours, yoursHere, putOn, picHere, dropPic, lend, MOST } from '../client/ticketpage/yours.js';

const DAY = 86_400_000;
const page = (f) => readFileSync(f, 'utf8');
// The site's own files as they are (the logo is a PNG) and the photos' KV.
const files = () => {
  const photos = new Map();
  return {
    ASSETS: { fetch: async (u) => { try { return new Response(readFileSync(`public${new URL(u.url || u).pathname}`)); } catch { return new Response('', { status: 404 }); } } },
    PHOTOS: { put: async (k, v) => { photos.set(k, v); }, delete: async (k) => { photos.delete(k); }, get: async (k, t) => { const v = photos.get(k) ?? null; return v != null && t === 'json' ? JSON.parse(v) : v; } },
  };
};
let k; let realFetch;
beforeEach(() => { realFetch = globalThis.fetch; k = kit(files()); });
afterEach(() => { globalThis.fetch = realFetch; mock.timers.reset(); });
const bakers = () => k.on(() => setlist(k.env, 'bakers'));

// ---- The date.
test('a demo’s date: its weekday, three to four weeks ahead, whichever day of whichever year it’s opened', () => {
  for (let n = 0; n < 800; n += 1) {
    const today = new Date(Date.UTC(2026, 11, 1) + n * DAY).toISOString().slice(0, 10); // two clock changes a year, a leap day (2028)
    for (let weekday = 0; weekday < 7; weekday += 1) {
      const date = demoDay(weekday, today);
      const ahead = (Date.parse(date) - Date.parse(today)) / DAY;
      assert.equal(new Date(`${date}T12:00:00Z`).getUTCDay(), weekday, `${today}, ${weekday}: ${date}`);
      assert.ok(ahead >= DEMO_WEEKS * 7 && ahead <= DEMO_WEEKS * 7 + 6, `${today}: ${ahead} days`);
    }
  }
});

test('opened late at night it goes by the UK’s day, and a demo never says Ended while its stage is open', async () => {
  // Summer, 00:30 in London, still yesterday by UTC; a minute to midnight in winter; the last night of the year; both clock changes.
  for (const at of ['2027-07-14T23:30:00Z', '2027-01-20T23:59:00Z', '2026-12-31T23:59:59Z', '2027-03-28T00:59:00Z', '2027-10-31T01:30:00Z']) {
    mock.timers.enable({ apis: ['Date'], now: Date.parse(at) });
    k = kit(files());
    await bakers();
    const show = await k.on(() => showOf({}));
    assert.equal(show.date, demoDay(4, ukTime().slice(0, 10)), at);
    assert.equal(new Date(`${show.date}T12:00:00Z`).getUTCDay(), 4); // a Thursday
    // At once, in an hour, the next day, and on the stage's last day.
    for (const later of [0, 3_600_000, DAY, STAGE_DAYS * DAY]) {
      const now = ukTime(Date.now() + later);
      assert.equal(nightIsOver(show, 'soon', now), false, `${at} + ${later / DAY} days`);
      assert.ok(Date.parse(show.date) - Date.parse(now.slice(0, 10)) >= 14 * DAY);
    }
    mock.timers.reset();
  }
});

// ---- The gig.
test('Pudding Lane Bakers: a free event, a logo and no photo, room only, ready to take', async () => {
  await bakers();
  await k.on(async () => {
    const { show, problems } = await currentShow();
    assert.deepEqual(problems, []);
    assert.equal(isFree(show), true);
    assert.deepEqual([show.artist, show.meetup, show.stream.mode, show.door.on, show.ticket.on, show.streams, show.lastOrders], ['Pudding Lane Bakers', true, 'off', true, true, '19:00', '21:30']);
    assert.ok(show.capacity > 0);
    const { photo, pictures } = await photoInfo(show);
    assert.ok(pictures.logo, 'the logo');
    assert.ok(!photo, 'no photo');
    assert.equal(await count('tickets'), 0);
  });
  const s = await k.call('GET', '/api/show');
  assert.equal(s.demo, 'bakers');
  assert.equal(s.judge, false); // no Judges' list
  assert.equal(viewOf({ show: s.show, kind: 'room', stage: s.stage, now: ukTime(), soldOut: false, ticket: null }), 'buy');
});

test('get the ticket, check it in at the door, once; nothing outside is asked and nothing is taken', async () => {
  await bakers();
  const { pass } = await k.call('POST', '/api/pass');
  const t = await ticketFrom(new Uint8Array(32).fill(5));
  const free = await k.call('POST', '/api/door/free', { 'X-Pass': pass }, { blind: t.B_ });
  assert.equal(free.status, 200, free.text);
  const qr = async () => doorProof(t, unblind(t, free.sig, (await k.on(gigKey)).pub), stepAt(Date.now()));
  // The real door, on the artist's side: weeks early, it says which night, and the ticket isn't used up.
  const early = await k.call('POST', '/api/door/scan', { 'X-Admin': SETUP }, { proof: await qr() });
  assert.deepEqual([early.result, early.date], ['night', demoDay(4)]);
  assert.equal(await k.on(() => count('door_in')), 0);
  // The demo's own door.
  assert.equal((await k.call('POST', '/api/door/try', {}, { proof: await qr() })).result, 'in');
  assert.equal((await k.call('POST', '/api/door/try', {}, { proof: await qr() })).result, 'already');
  assert.equal(await k.on(() => count('door_in')), 1);
  // Not a ticket of this gig, not a ticket at all: nobody in.
  const other = await ticketFrom(new Uint8Array(32).fill(6));
  for (const proof of [doorProof(other, unblind(t, free.sig, (await k.on(gigKey)).pub), stepAt(Date.now())), '', 'x', undefined]) {
    const r = await k.call('POST', '/api/door/try', {}, { proof });
    assert.ok(r.status < 500 && r.result !== 'in', r.text);
  }
  assert.equal(await k.on(() => count('door_in')), 1);
  assert.equal((await k.on(() => one('SELECT COALESCE(SUM(sats), 0) AS n FROM tickets'))).n, 0);
});

// ---- Never a real gig, and a real gig never a demo.
test('the demo’s door is on a demo’s stage only: never an artist’s own, a judge’s gig, or thenutpub.com', async () => {
  const shut = async (what) => {
    assert.equal((await k.call('POST', '/api/door/try', {}, { proof: 'x' })).status, 404, what);
    assert.equal((await k.call('GET', '/api/show')).demo, null, what);
  };
  await k.on(() => people(gig()));
  await shut('a gig with no setlist');
  for (const at of ONLY.filter((x) => !TRY.includes(x))) { await k.on(() => kv.set('setlist', { at, done: [], only: true })); await shut(at); }
  await k.on(() => kv.set('setlist', { at: 'bakers', done: [] })); // not a stage of its one gig
  await shut('bakers, not only');
  // An invited artist's stage, whatever its setlist says.
  const kept = sqliteStage(k.store, { id: STAGE, adminKey: SETUP, kept: true });
  await withStage(kept, async () => { await kv.set('setlist', { at: 'bakers', done: [], only: true }); assert.equal(await tryNow(), null); });
  assert.equal((await k.call('POST', '/api/door/try', {}, { proof: 'x' }, 'front')).status, 404);
});

test('a real gig’s ticket page loads none of it, and says nothing of a demo', async () => {
  const bought = page('client/ticketpage/bought.js');
  assert.match(bought, /if \(DEMO\) import\('\.\/try\.js'\)/);
  for (const f of ['client/ticketpage.js', 'client/ticketpage/base.js', 'client/ticketpage/free.js', 'client/ticketpage/gig.js']) assert.doesNotMatch(page(f), /try\.js'/, f);
  assert.match(page('client/ticketpage/base.js'), /const DEMO = !!info\.demo && !PREVIEW;/);
  assert.match(page('client/ticketpage/base.js'), /const SAVED = PREVIEW && !!info\.demo && /); // the ticket in a frame (dg01d): a demo's only, never a real gig's
  await k.on(() => people(gig()));
  const html = await (await k.raw('GET', '/ticket')).text();
  assert.match(html, /"demo":null/);
});

// ---- Its address, and the front page.
test('/try/bakers: looking at the link starts nothing, an unknown demo is not found, and a stage has no such page', async () => {
  const before = k.front.prepare('SELECT COUNT(*) AS n FROM stages').get().n;
  const r = await k.raw('GET', '/try/bakers', {}, null, 'front');
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /name="robots" content="noindex"/);
  assert.equal(k.front.prepare('SELECT COUNT(*) AS n FROM stages').get().n, before);
  for (const path of ['/try/nobody', '/try/longy', '/try/buy', '/try/']) assert.equal((await k.raw('GET', path, {}, null, 'front')).status, 404, path);
  const there = await k.raw('GET', '/try/bakers');
  assert.deepEqual([there.status, new URL(there.headers.get('location')).pathname], [302, '/']);
  // The page asks for the gig its address names, and each demo opens on its one page.
  assert.ok(TRY.every((d) => ONLY.includes(d) && FAN_DEMOS[d] === '/ticket' && GIGS_FOR_TEST[d].day != null));
});

test('the front page is as it was: no word of the demo on it yet', () => {
  for (const f of ['public/judge.html', 'public/home.html']) assert.doesNotMatch(page(f), /bakers|\/try\//i, f);
});

// ---- The words.
test('the demo’s words: short, no we, no money, no how; and no email address at the end', () => {
  const said = [DEMO_WORDS.asIf('2027-01-21'), ...['name', 'yours'].flatMap((w) => [DEMO_WORDS[w](true), DEMO_WORDS[w](false)]),
    ...Object.values(DEMO_WORDS).filter((w) => typeof w !== 'function').flatMap((w) => (Array.isArray(w) ? [w.join(' ')] : [w]))];
  for (const w of said) {
    assert.ok(w.split(/\s+/).length <= 10, w);
    assert.doesNotMatch(w, /\b(we|our|us)\b/i, w);
    assert.doesNotMatch(w, /£|sats|pay|price|card|cashu|bitcoin|mint|token|passkey|server/i, w);
  }
  assert.equal(DEMO_WORDS.asIf('2027-01-21'), 'Let’s say it’s Thursday 21 January.');
  // Rajesh's pick, 25 Dec: the fan is done, whoever runs one makes theirs. A meetup's own word on a meetup's demo.
  assert.deepEqual([DEMO_WORDS.going.join(' '), DEMO_WORDS.running.join(' ')], ['Going to one? That’s all you do.', 'Running one? Now make yours.']);
  assert.deepEqual([DEMO_WORDS.name(true), DEMO_WORDS.name(false), DEMO_WORDS.yours(true), DEMO_WORDS.yours(false)], ['Your meetup', 'Your night', 'That’s your meetup.', 'That’s your night.']);
  // The ending gives no email: a full room pressing it would all write to Rajesh (25 Dec). An invite is a small way in at the
  // top, never the big press: almost nobody who finishes a demo has one.
  for (const f of ['client/demo.js', 'client/paper.js', 'client/ticketpage/try.js', 'client/ticketpage/yours.js', 'public/try.html']) assert.doesNotMatch(page(f), /mailto:|@refueler|inviteMail/, f);
  assert.match(page('client/ticketpage/try.js'), /className: 'try-invite', href: `\$\{site\(\)\}\/join`, textContent: W\.code/);
});

// ---- Now make yours (dg01c): the visitor's own name and place, on a demo's ticket page, in their own tab.
const tab = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, size: () => m.size }; };
test('what they write: tidied, held to what the ticket holds, and kept in this tab only', () => {
  assert.deepEqual(written('  Thursday\n Night   Jazz ', ' The Old Cinema '), { name: 'Thursday Night Jazz', place: 'The Old Cinema' });
  assert.equal(written('x'.repeat(90), '').name.length, MOST);
  assert.deepEqual(written(undefined, 7), { name: '', place: '' });
  globalThis.sessionStorage = tab();
  try {
    assert.equal(yoursHere(), null);
    keepYours({ name: 'Jazz', place: '' });
    assert.deepEqual(yoursHere(), { name: 'Jazz', place: '' });
    for (const bad of ['{', 'null', '[]', '{"name":7}', '{"name":"   "}', '{"place":"Leigh"}']) { sessionStorage.setItem('nutpub-yours', bad); assert.equal(yoursHere(), null, bad); }
    keepYours(null);
    assert.equal(sessionStorage.size(), 0);
  } finally { delete globalThis.sessionStorage; }
  assert.equal(yoursHere(), null); // a browser that keeps nothing: the demo as it is
});

test('their night on the page (dg01d): their words, free, their picture as it is, or the one that’s lent; never the demo’s own', async () => {
  globalThis.sessionStorage = tab();
  globalThis.document = { body: { classList: { add() {} } } };
  try {
    const on = async () => { const info = { show: { artist: 'Longy', venue: 'The Fickle Pickle, 228 London Road', town: 'Westcliff-on-Sea', postcode: 'SS0 7JG', support: 'x', description: 'x', capacity: 120, poster: { x: 59, y: 24, tx: 50, ty: 24 }, ticket: { on: true, price: 140000, fiat: 55, locked: true } }, pictures: { phone: { url: '/a' }, laptop: { url: '/b' } }, colours: { edge: '#fff' } }; assert.ok(await putOn(info, false)); return info; };
    keepYours({ name: 'Jazz', place: '' });
    const a = await on();
    assert.deepEqual([a.show.artist, a.show.town, a.show.postcode, a.show.support, a.show.description, isFree(a.show), a.show.ticket.price, a.show.ticket.fiat], ['Jazz', '', '', '', '', true, null, null]);
    assert.doesNotMatch(JSON.stringify([a.show, a.pictures]), /Longy|Fickle|Westcliff|SS0/);
    assert.deepEqual(a.pictures, { phone: { url: '/img/lent-mask.jpg', small: '/img/lent-mask.jpg', id: 'yours' } }); // none added: never a hole
    assert.equal(a.was.pictures.phone.url, '/a'); // the demo's own, for its torn ticket
    lend();
    assert.deepEqual(picHere(), { url: '/img/lent-mask.jpg', lent: true, tall: true });
    sessionStorage.setItem('nutpub-yours-pic', JSON.stringify({ url: 'data:image/jpeg;base64,x', logo: true, tall: false }));
    assert.deepEqual((await on()).pictures, { logo: { url: 'data:image/jpeg;base64,x', small: 'data:image/jpeg;base64,x', id: 'yours' } }); // a square one is a logo, never cropped
    dropPic();
    assert.equal(picHere(), null);
  } finally { delete globalThis.sessionStorage; delete globalThis.document; }
  assert.ok(readFileSync('public/img/lent-mask.jpg').length > 100_000);
});

test('whose photos they are: a plain link search engines follow on the front page, and each picture named as Rajesh’s', () => {
  const home = page('public/judge.html');
  const link = home.match(/<a ([^>]+)>Photography by Rajesh Taylor<\/a>/)?.[1] || '';
  assert.match(link, /href="https:\/\/www\.rajeshtaylor\.com\/"/);
  assert.doesNotMatch(link, /nofollow|noreferrer|ugc|sponsored/);
  assert.doesNotMatch(home, /name="robots"/);
  const said = JSON.parse(home.match(/<script type="application\/ld\+json">(.+?)<\/script>/)[1])['@graph'];
  const shown = [...home.matchAll(/<img src="(\/img\/card-[^"]+)"/g)].map((m) => `https://thenutpub.com${m[1]}`);
  assert.deepEqual(said.map((i) => i.contentUrl).sort(), shown.sort()); // every photo on the page, and no other
  for (const i of said) assert.deepEqual([i['@type'], i.creator.name, i.creator.url, i.creditText, i.copyrightNotice], ['ImageObject', 'Rajesh Taylor', 'https://www.rajeshtaylor.com/', 'Rajesh Taylor', '© Rajesh Taylor']);
});

test('Longy at Peggy Sue’s (dg01d): a free night in a pub, room only, ready to take, on a demo’s stage', async () => {
  await k.on(() => setlist(k.env, 'peggysues'));
  await k.on(async () => {
    const { show, problems } = await currentShow();
    assert.deepEqual(problems, []);
    assert.deepEqual([show.artist, show.venue, isFree(show), !!show.meetup, show.stream.mode, show.door.on, show.streams, show.lastOrders], ['Longy', 'Peggy Sue’s Music Bar, 1063A London Road', true, false, 'off', true, '20:00', '22:30']);
    assert.deepEqual([show.town, show.postcode], ['Leigh-on-Sea', 'SS9 3JP']); // a real bar, its whole address, as a ticket should have it
    assert.deepEqual([show.poster.x, show.poster.y], [53, 16]); // the bar's sign whole, Longy as high as that lets him
    assert.equal(show.date, demoDay(4));
    const { pictures } = await photoInfo(show);
    assert.ok(pictures.phone && pictures.laptop && !pictures.logo);
  });
  const s = await k.call('GET', '/api/show');
  assert.deepEqual([s.demo, s.judge, viewOf({ show: s.show, kind: 'room', stage: s.stage, now: ukTime(), soldOut: false, ticket: null })], ['peggysues', false, 'buy']);
});

test('the demo is as it was until they write; opened again from its own address, it starts afresh', async () => {
  globalThis.sessionStorage = tab();
  try {
    const info = () => ({ show: { artist: 'Pudding Lane Bakers', venue: 'The Burnt Crust', town: 'London', date: '2027-01-21', ticket: { free: true } }, pictures: { logo: { url: '/x' } } });
    const as = info();
    assert.equal(await putOn(as, false), null);
    assert.deepEqual([as.show, as.pictures], [info().show, info().pictures]);
    keepYours({ name: 'Jazz', place: '' });
    assert.equal(await putOn(as, true), null); // #new
    assert.equal(sessionStorage.size(), 0);
    assert.deepEqual(as.show, info().show);
  } finally { delete globalThis.sessionStorage; }
});

test('their words never go to the server, and only a demo’s page loads any of it', async () => {
  // yours.js and paper.js ask nothing of anybody; try.js asks the demo's door one thing: is this ticket good.
  for (const f of ['client/ticketpage/yours.js', 'client/paper.js']) assert.doesNotMatch(page(f), /fetch\(|post\(|sendBeacon|XMLHttpRequest|WebSocket|localStorage|innerHTML/, f);
  const js = page('client/ticketpage/try.js');
  assert.deepEqual(js.match(/\b(post|fetch|ask|sendBeacon)\(.*?\{.*?\}/g), ["post('/api/door/try', { proof: proofAt(door.mine, stepAt(Date.now() + skew)) }"]);
  assert.doesNotMatch(js, /innerHTML/);
  assert.match(page('client/ticketpage/base.js'), /const YOURS = info\.demo \? await import\('\.\/yours\.js'\)/);
  for (const f of ['client/ticketpage.js', 'client/ticketpage/bought.js', 'client/ticketpage/gig.js', 'client/ticketpage/free.js', 'client/ticketpage/card.js', 'client/ticketpage/bitcoin.js']) assert.doesNotMatch(page(f), /yours\.js|paper\.js|YOURS/, f);
  // The paper tickets' looks: on a demo's page, with this deploy's number; never on a real gig's.
  await k.on(() => people(gig()));
  assert.doesNotMatch(await (await k.raw('GET', '/ticket')).text(), /paper\.css|try\.css/);
  await bakers();
  assert.match(await (await k.raw('GET', '/ticket')).text(), /href="\/paper\.css\?v=[^"]+">\n<link rel="stylesheet" href="\/try\.css\?v=/);
});
