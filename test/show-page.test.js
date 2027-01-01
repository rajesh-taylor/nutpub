// The new show page on every gig (session sp01): who it's for, who pays by the minute, and what it says before there's anything to
// play. In a real browser: scripts/pages.js and scripts/two-tabs.js. Run: npm test
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { kit, people, gig, day, PEOPLE as P } from './stage-kit.js';
import { kv, run, stageDb } from '../server/db.js';
import { standing } from '../server/standing.js';
import { byTheMinute, otherCounts, whereTo, waitingWords, countParts, replayWords } from '../client/viewer/who.js';

const MODES = { free: { mode: 'free' }, pay: { mode: 'pay', perMinute: 60 }, ticket: { mode: 'ticket' }, off: { mode: 'off' } };
const PAID = { on: true, free: false, price: 13000 };
const NONE = { on: false, free: false };
const night = (mode, ticket = PAID, more = {}) => ({ ...gig({ stream: MODES[mode], ticket }), ...more });
let k; const log = console.log;
const files = { ASSETS: { fetch: async (u) => { try { return new Response(readFileSync(`public${new URL(u.url || u).pathname}`)); } catch { return new Response('', { status: 404 }); } } } };
beforeEach(() => { k = kit(files); console.log = () => {}; });
afterEach(() => { console.log = log; });

// ---- Which look the server gives.
const NEW = [/\/watch\.css\?/, /<body class="viewer watch"/];
const look = async (path, h) => { const r = await k.raw('GET', path, h); return { to: r.headers.get('location'), html: await r.text() }; };
test('every kind of night opens this page, and the one before it only with ?old', async () => {
  for (const mode of Object.keys(MODES)) for (const ticket of [PAID, NONE]) for (const stage of ['doors', 'on', 'closed']) {
    if (mode === 'off' && ticket === NONE) continue;
    await k.on(() => people(night(mode, ticket)));
    await k.on(() => kv.set('stage', stage));
    for (const as of ['', '&as=home']) {
      const said = `${mode}, ${ticket === PAID ? 'tickets' : 'no tickets'}, ${stage}${as}`;
      const { html } = await look(`/longy?live${as}`);
      for (const like of NEW) assert.match(html, like, said);
      assert.doesNotMatch(html, /\/app\.css/, said);
      const before = (await look(`/longy?live&old${as}`)).html;
      assert.match(before, /\/app\.css\?/, said); assert.doesNotMatch(before, /viewer watch/, said);
    }
  }
});
test('the front page’s practice gigs keep the page before it, for the strip Show Time sends people to; ?new opens this one', async () => {
  await k.on(() => people(night('pay'))); await k.on(() => kv.set('stage', 'on'));
  for (const at of ['longy', 'frankie', 'pickle']) {
    await k.on(() => kv.set('setlist', { at, done: [], only: true }));
    for (const q of ['?live', '?live&as=home', '?as=home&view=player']) { const { html } = await look(`/longy${q}`); assert.match(html, /\/app\.css\?/, at + q); assert.doesNotMatch(html, /viewer watch|w-standing/, at + q); assert.match(html, /id="fan-line"/); }
    assert.match((await look('/longy?live&new&as=home')).html, NEW[1], at);
    assert.equal((await k.call('GET', '/api/show')).judge, true, at); // the same gigs that have the Judges' list
  }
  await k.on(() => kv.set('setlist', { at: 'byminute', done: [], only: true })); assert.match((await look('/longy?live&as=home')).html, NEW[1]); // a demo: only ever this one
  await k.on(async () => { await kv.set('setlist', { at: 'longy', done: [], only: true }); stageDb().kept = true; }); assert.match((await look('/longy?live&as=home')).html, NEW[1]); // an invited artist's own stage: always this one
  await k.on(async () => { stageDb().kept = false; await kv.set('setlist', null); }); assert.match((await look('/longy?live&as=home')).html, NEW[1]);
  assert.match(readFileSync('public/judge-line.js', 'utf8'), /follow the strip there/);
});
test('an invited artist’s gig without a picture never borrows Longy’s, wherever it was made', async () => {
  await k.on(() => people(night('free', { on: true, free: true }))); await k.on(() => kv.set('stage', 'on'));
  const longys = /\/img\/longy-(wide|tall)/;
  assert.match((await look('/longy?as=home')).html, longys); // the NutPub's own stage: his
  await k.on(() => { stageDb().kept = true; });
  assert.equal((await k.call('GET', '/api/show')).bare, true);
  for (const q of ['?as=home', '?live', '']) { const { html } = await look(`/longy${q}`); assert.doesNotMatch(html, longys, q); assert.doesNotMatch(html, /url\(''\)|href=""/, q); }
  await k.on(() => kv.set('pictures', { laptop: { id: 'laptop', w: 2000, h: 1197 } }));
});
test('a free meetup stays on its ticket page, ?old or not', async () => {
  await k.on(() => people(gig({ meetup: true })));
  for (const path of ['/longy', '/longy?old']) assert.match((await look(path)).html, /id="tp-first"/, path);
});
test('a gig not opened on Your ticket yet says so, whatever the address asks for', () => {
  assert.match(readFileSync('server/app.js', 'utf8'), /if \(isFree\(now\.show\) \|\| notOpen\(now\)\) return true;[^\n]*\n\s*if \(c\.url\.searchParams\.has\('new'\)\) return false;/);
});
test('before the doors the link is the ticket page, for every kind of night, and a ticket’s own way on is this page', async () => {
  for (const mode of ['free', 'pay', 'ticket']) for (const ticket of [PAID, NONE]) {
    await k.on(() => people(night(mode, ticket, { date: day(3) }))); await k.on(() => kv.set('stage', 'doors'));
    assert.match((await look('/longy')).html, /id="tp-first"/, mode);
    assert.match((await look('/longy?live&as=home')).html, NEW[1], mode);
  }
});
test('the Mod page’s frame is this page too, with nothing standing in it', async () => {
  await k.on(() => people(night('pay'))); await k.on(() => kv.set('stage', 'on'));
  for (const as of ['', 'as=home&']) { const { html } = await look(`/longy?${as}view=player`); assert.match(html, NEW[1]); assert.doesNotMatch(html, /id="w-standing"/); }
  assert.match(readFileSync('public/watch.css', 'utf8'), /html\.player-view :is\(body > :not\(main\)/);
});

// ---- Who pays by the minute.
test('a ticket holder and a mod are never counted by the minute', () => {
  const show = night('pay');
  assert.equal(byTheMinute({ show, ticket: false, mod: null }), true);
  assert.equal(byTheMinute({ show, ticket: true, mod: null }), false);
  assert.equal(byTheMinute({ show, ticket: false, mod: { name: 'Mo' } }), false);
  for (const mode of ['free', 'ticket', 'off']) assert.equal(byTheMinute({ show: night(mode), ticket: false, mod: null }), false, mode);
});
test('and the server gives them the sound without a price, whichever page asks', async () => {
  await k.on(() => people(night('pay')));
  await k.on(() => Promise.all([kv.set('stage', 'on'), kv.set('artistKey', `02${'11'.repeat(32)}`)]));
  const ask = async (h) => (await k.raw('GET', '/api/set/audio/0', h)).status;
  const nobody = { 'X-Pass': (await k.call('POST', '/api/pass')).pass };
  assert.equal(await ask(nobody), 402);
  await k.on(() => run('INSERT INTO tickets (pass, sats, at) VALUES (?, 13000, ?)', P.fan['X-Pass'], new Date().toISOString()));
  assert.equal(await ask(P.fan), 200); // a ticket to the room, or online: the same
  assert.equal(await ask({ ...nobody, 'X-Mod': P.mod['X-Mod'] }), 200);
});

// ---- Where somebody belongs.
const at = (over) => whereTo({ as: 'room', show: night('pay'), stage: 'on', live: false, today: day(), ticket: false, other: false, mod: null, framed: false, ...over });
test('no ticket: a paid room and a one-price night are the ticket page; free and by the minute play at once', () => {
  // The plain link, room tickets on sale: before the start it's the ticket page; then a stream with nothing to buy first plays.
  for (const mode of Object.keys(MODES)) assert.equal(at({ show: night(mode), stage: 'doors' }), 'ticket', mode);
  for (const stage of ['open', 'on']) assert.deepEqual(Object.keys(MODES).map((mode) => at({ show: night(mode), stage })), ['home', 'home', 'ticket', 'ticket'], stage);
  assert.equal(at({ as: 'home', show: night('ticket') }), 'ticket');
  assert.equal(at({ as: 'home', show: night('ticket', NONE) }), 'ticket');
  for (const mode of ['free', 'pay']) for (const t of [PAID, NONE]) assert.equal(at({ as: 'home', show: night(mode, t) }), '', mode);
});
test('a ticket in this browser’s other pass is found: watching online with a room ticket goes to the room’s page, which plays it', () => {
  for (const mode of ['pay', 'ticket']) assert.equal(at({ as: 'home', show: night(mode), other: true }), 'room', mode);
  assert.equal(at({ show: night('ticket'), other: true }), 'home');
  assert.deepEqual(['free', 'pay', 'ticket', 'off'].map((m) => otherCounts({ as: 'home', show: night(m), ticket: false, mod: null })), [false, true, true, false]);
  assert.equal(otherCounts({ as: 'home', show: night('pay'), ticket: true, mod: null }), false);
});
test('with a ticket: the ticket page until the day, then here', () => {
  const show = night('ticket', PAID, { date: day(3) });
  assert.equal(at({ show, stage: 'doors', ticket: true }), 'ticket');
  assert.equal(at({ show, stage: 'doors', ticket: true, framed: true }), '');
  assert.equal(at({ show, stage: 'doors', ticket: true, live: true }), ''); // a sound check shown early
  assert.equal(at({ show: night('ticket'), stage: 'doors', ticket: true }), '');
  assert.equal(at({ ticket: true }), '');
});
test('the night’s over, the plain link again: the side they watched on, where their sats and their replay are', () => {
  const end = (over) => at({ stage: 'closed', ...over });
  for (const mode of ['free', 'pay', 'ticket']) {
    assert.equal(end({ show: night(mode), there: 2 }), 'home', mode); // sats left from watching online
    assert.equal(end({ show: night(mode), there: 1 }), 'home', mode); // watched online, and none left
    assert.equal(end({ show: night(mode), here: 1, there: 2 }), 'home', mode); // sats come before having watched
    assert.equal(end({ show: night(mode), here: 2, there: 2 }), '', mode);
    assert.equal(end({ show: night(mode), here: 1, there: 1 }), '', mode);
    assert.equal(end({ as: 'home', show: night(mode), there: 2 }), 'room', mode);
    assert.equal(end({ show: night(mode), ticket: true, there: 2 }), '', mode); // the replay’s free here
    assert.equal(end({ show: night(mode), there: 2, framed: true }), '', mode);
    assert.equal(end({ show: night(mode), there: 2, mod: { name: 'Mo' } }), '', mode);
  }
  assert.equal(end({ show: night('ticket'), other: true }), 'home'); // they bought the whole show: never asked to pay for its replay
  assert.equal(end({ show: night('ticket'), other: true, here: 1 }), 'home');
  assert.equal(end({ show: night('ticket'), other: true, here: 2 }), ''); // but never away from their sats
  assert.equal(end({ show: night('off'), there: 2 }), ''); // nothing was online
  assert.equal(end({ as: 'home', show: night('free', NONE), there: 2 }), ''); // no room to go to: the plain link comes straight back here
});
test('it never sends anybody back and forth', () => {
  for (const mode of Object.keys(MODES)) for (const room of [PAID, NONE]) for (const stage of ['doors', 'open', 'on', 'closed']) for (let n = 0; n < 36; n += 1) {
    const [r, h, rt, ht] = [n % 3, Math.floor(n / 3) % 3, !!(Math.floor(n / 9) % 2), !!(Math.floor(n / 18) % 2)]; const show = night(mode, room);
    if (show.stream.mode === 'off' && !show.ticket.on) continue;
    const side = (as) => { const about = { as, show, ticket: as === 'room' ? rt : ht, mod: null }; return at({ ...about, stage, other: otherCounts(about) && (as === 'room' ? ht : rt), here: as === 'room' ? r : h, there: as === 'room' ? h : r }); };
    assert.ok(!(side('room') === 'home' && side('home') === 'room'), JSON.stringify([mode, room === PAID, stage, r, h, rt, ht]));
  }
});
test('a mod stays, on every kind of night; so does everybody once it’s over', () => {
  for (const mode of Object.keys(MODES)) for (const as of ['room', 'home']) {
    assert.equal(at({ as, show: night(mode), mod: { name: 'Mo' } }), '', mode);
    assert.equal(at({ as, show: night(mode), stage: 'closed' }), '', mode);
  }
});

// ---- Before there's anything to play.
const wait = (over) => waitingWords({ as: 'home', show: night('free', PAID, { doors: '19:00', streams: '20:00' }), stage: 'doors', opened: false, live: false, now: `${day()}T18:00`, opensAt: 2e9, venue: 'The Fickle Pickle', ...over });
test('at home a countdown, then the show', () => {
  assert.deepEqual(wait({}), { count: true });
  assert.deepEqual(wait({ opened: true }), { big: 'Starting now', small: '' });
  assert.deepEqual(wait({ opensAt: null }), { big: 'Starting soon', small: '' });
  assert.equal(wait({ opened: true, live: true }), null);
});
test('in the room, when it starts and whether the doors are open', () => {
  assert.deepEqual(wait({ as: 'room' }), { big: 'Starts 8pm', small: 'Doors 7pm.' });
  assert.deepEqual(wait({ as: 'room', now: `${day()}T19:20` }), { big: 'Starts 8pm', small: 'Doors are open.' });
  assert.deepEqual(wait({ as: 'room', opened: true, now: `${day()}T20:05` }), { big: 'Starting soon', small: '' });
  assert.equal(wait({ as: 'room', stage: 'on', opened: true, live: true }), null);
});
test('a night at the venue only never waits for a picture', () => {
  const show = night('off', PAID, { doors: '19:00', streams: '20:00' });
  for (const as of ['room', 'home']) {
    assert.deepEqual(wait({ as, show, stage: 'on', opened: true, live: true }), { big: 'On stage now', small: 'At The Fickle Pickle only.' });
    assert.equal(wait({ as, show }).big, 'Starts 8pm');
  }
});
test('the countdown’s figures: days, then hours, then minutes', () => {
  assert.deepEqual(countParts(3 * 86400 + 4 * 3600 + 12 * 60), [[3, 'days'], [4, 'h'], [12, 'm']]);
  assert.deepEqual(countParts(86400), [[1, 'day'], [0, 'h'], [0, 'm']]);
  assert.deepEqual(countParts(2 * 3600 + 14 * 60 + 9), [[2, 'h'], [14, 'm'], [9, 's']]);
  assert.deepEqual(countParts(59.2), [[1, 'm'], [0, 's']]);
  assert.deepEqual(countParts(-4), [[0, 'm'], [0, 's']]);
});

// ---- Nothing of the demos on a real gig.
test('the demos’ words and sats stay on the demos', () => {
  const js = readFileSync('client/viewer/watch.js', 'utf8');
  assert.match(js, /TRY \|\| testMoney \?/); // the Demo mark: a demo, or an invited stage's paid gig (fr01)
  for (const bit of ['W.on, hidden: !TRY', 'part.skip.hidden = !TRY']) assert.ok(js.includes(bit), bit);
});

// ---- Words (part 2). In a real browser, with a mod beside the fan: scripts/show-page.js ONLY=chat.
test('a real gig’s words are sent and kept; a demo visitor’s never leave the page', async () => {
  await k.on(() => people(night('free', NONE, { tipWords: false }))); const { pass } = await k.call('POST', '/api/pass'); await k.on(() => kv.set('stage', 'open'));
  const sent = await k.call('POST', '/api/message', { 'X-Pass': pass }, { text: 'Louder please' }); assert.equal(sent.status, 200, sent.text);
  const [m] = (await k.call('GET', '/api/tick?after=0', { 'X-Pass': pass })).messages; assert.deepEqual([m.text, m.mine], ['Louder please', true]);
  const js = readFileSync('client/viewer/chat.js', 'utf8'); const say = js.slice(js.indexOf('async function comment(')); 
  assert.ok(say.indexOf('TRY.wrote(') > 0 && say.indexOf('TRY.wrote(') < say.indexOf("fetch('/api/message'"), 'a demo stops before the server');
  const row = readFileSync('client/viewer/tiprow.js', 'utf8'); assert.match(row, /'\/api\/card-tip\/demo'[^\n]*JSON\.stringify\(\{ pence: p \}\)/); // a demo's card tip: how much, never the words
  assert.match(row, /if \(TRY\) \{[\s\S]*?return pay\.focus\([\s\S]*?stripeFields\(cardTipsOn\)/); // and Stripe's own form on a real gig alone
});

// ---- There from the first moment (server/standing.js; Rajesh 29 Dec: a page appears whole, never an empty background first).
const firstOf = (html) => JSON.parse(html.match(/<script type="application\/json" id="w-first">([\s\S]*?)<\/script>/)[1]);
test('the page comes with its picture, name and place in it, and the first two answers; a name is only ever words', async () => {
  await k.on(() => people(night('free', NONE, { artist: '</script><b>$& Co', venue: 'The Fickle Pickle, High St', town: 'Leigh', doors: '00:01', streams: '00:02' }))); await k.on(() => kv.set('stage', 'on'));
  const html = await (await k.raw('GET', '/longy?live&as=home')).text(); const top = html.slice(html.indexOf('<main>'), html.indexOf('id="back-link"'));
  assert.match(top, /^<main><div class="w-standing no-goal" id="w-standing" aria-hidden="true">/);
  assert.match(top, /<h1>&lt;\/script&gt;&lt;b&gt;\$&amp; Co<\/h1><p class="w-place"><span>The Fickle Pickle<\/span><span class="w-town">, Leigh<\/span><\/p>/);
  assert.match(html, /<link rel="preload" as="image" href="[^"]+" fetchpriority="high">\n<\/head>/);
  const first = firstOf(html); assert.deepEqual([first['/api/show'].show.artist, first['/api/stage'].stage], ['</script><b>$& Co', 'on']);
  for (const testMoney of [true, false]) assert.equal(/w-demo/.test(standing({ ...first['/api/show'], testMoney })), testMoney); // Demo only where the page itself says it
  assert.ok(Math.abs(first['/api/stage'].now - Date.now()) < 5000);
});
test('and nothing stands there for somebody who may belong on the ticket page, or once the night is over', async () => {
  const has = async (q) => /id="w-standing"/.test(await (await k.raw('GET', `/longy${q}`)).text());
  await k.on(() => people(night('ticket'))); await k.on(() => kv.set('stage', 'on'));
  assert.deepEqual([await has(''), await has('?as=home'), await has('?live')], [false, false, true]); // live: from their own ticket
  await k.on(() => people(night('pay'))); await k.on(() => kv.set('stage', 'on')); assert.deepEqual([await has(''), await has('?as=home')], [true, true]);
  await k.on(() => kv.set('stage', 'closed')); const html = await (await k.raw('GET', '/longy?as=home')).text();
  assert.doesNotMatch(html, /id="w-standing"/); assert.equal(firstOf(html)['/api/stage'], undefined); // the replay's answer is each fan's own
  assert.doesNotMatch(await (await k.raw('GET', '/longy?old&as=home')).text(), /w-first|w-standing/); // the page before this one: as it was
});

test('a name too long for one line gets lines of its own, from the first moment', async () => {
  const { longName } = await import('../client/viewer/who.js'); const { standing } = await import('../server/standing.js');
  assert.equal(longName('Longy'), false); assert.equal(longName('Late Night Ravens'), false); assert.equal(longName('The Wandering Minstrels of Old Leigh-on-Sea'), true);
  const info = (artist) => ({ show: { artist, venue: 'The Burnt Crust', goals: [] }, colours: {} });
  assert.match(standing(info('The Wandering Minstrels of Old Leigh-on-Sea')), /class="w-who long"/); assert.match(standing(info('Longy')), /class="w-who"/);
});

// ---- After End night, with a replay.
test('the replay: one press with its price, none for whoever has it already, and why it’s gone; its last day is the UK’s', () => {
  const r = { state: 'on', price: 10400, pence: 400, until: '2027-01-09T23:30:00.000Z' };
  assert.deepEqual(replayWords({ replay: r, mine: false }), { press: 'Watch it again', cost: ' · 10,400 sats · £4', small: 'Until 9 January. No refunds.' });
  assert.equal(replayWords({ replay: r, mine: false, seen: false }).press, 'Watch it'); // never watched the show
  assert.deepEqual(replayWords({ replay: r, mine: true }), { mine: true, press: 'Watch it again', cost: '', small: 'Until 9 January' });
  assert.equal(replayWords({ replay: { ...r, until: '2027-07-09T23:30:00.000Z' }, mine: true }).small, 'Until 10 July'); // half past midnight there
  assert.equal(replayWords({ replay: { ...r, pence: 0 }, mine: false }).cost, ' · 10,400 sats');
  assert.equal(replayWords({ replay: { ...r, pence: 450 }, mine: false }).cost, ' · 10,400 sats · £4.50');
  for (const mine of [true, false]) assert.deepEqual(replayWords({ replay: { ...r, state: 'gone' }, mine, artist: 'Longy' }), { small: 'The replay has gone.' });
  assert.equal(replayWords({ replay: { ...r, state: 'deleted' }, mine: true, artist: 'Longy' }).small, 'Longy took the replay down.');
  assert.equal(replayWords({ replay: null, mine: false }), null);
});
