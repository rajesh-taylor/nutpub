// Your ticket shows the guest's own page in a phone (up01b): the live page in a frame on /my-ticket, filled in with what's
// typed. The two pages speak on their own address only; nothing in the frame can be pressed as a guest; the code on it opens
// no door. In real browsers, with a page of somebody else's trying: scripts/my-ticket-frame.js. Run: npm test
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
const { kit, people, day, count, SETUP, PEOPLE: P } = await import('./stage-kit.js');
const { run, one, kv } = await import('../server/db.js');
const { ticketFrom, unblind, doorProof } = await import('../server/blind.js');
const { stepAt } = await import('../server/totp.js');
const { blank } = await import('../server/shows.js');
const { viewOf } = await import('../client/ticketview.js');
const { answerOf } = await import('../client/door-words.js');
const { checkAlone } = await import('../client/door-offline.js');
const { proofAt } = await import('../client/ticket.js');
const { stageLink } = await import('../server/stages.js');
const { TICKET_IN } = await import('../server/landing.js');
const { needsOf } = await import('../scripts/needs.js');
const { fromHere, tell } = await import('../client/ticket-frame.js');
const { guestOf, stageOf } = await import('../client/myticket/guest.js');
const { stateOf, today, ORDER } = await import('../client/myticket/steps.js');
const { putOn, lookTicket } = await import('../client/ticketpage/look.js');

const page = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
let k; let realFetch;
beforeEach(async () => {
  realFetch = globalThis.fetch;
  k = kit();
  k.stage.kept = true; k.stage.who = 'Kat';
  mock.method(console, 'log', () => {});
  await k.on(async () => { await people(); await run('DELETE FROM shows'); await kv.set('soldBefore', ''); });
});
afterEach(() => { globalThis.fetch = realFetch; mock.restoreAll(); });

// ---- Who may speak
test('only this address, and only the window it should be: anybody else’s message is nothing', () => {
  const here = 'https://kat.thenutpub.com'; const frame = {}; const other = {};
  const e = (over = {}) => ({ origin: here, source: frame, data: { nutpub: 'ticket', says: 'press', part: 'name' }, ...over });
  assert.equal(fromHere(e(), frame, here), true);
  for (const origin of ['https://evil.example', 'https://sam.thenutpub.com', 'https://thenutpub.com', 'http://kat.thenutpub.com', 'https://kat.thenutpub.com.evil.example', 'null', '', undefined]) assert.equal(fromHere(e({ origin }), frame, here), false, String(origin));
  assert.equal(fromHere(e({ source: other }), frame, here), false, 'the right address, another window');
  assert.equal(fromHere(e({ source: null }), null, here), false, 'no window at all');
  for (const data of [null, undefined, 'ticket', 7, {}, { nutpub: 'done' }, { says: 'press' }]) assert.equal(fromHere(e({ data }), frame, here), false, JSON.stringify(data));
});
test('and only this address is told: never "whoever’s listening"', () => {
  const sent = [];
  tell({ postMessage: (...a) => sent.push(a) }, { says: 'ready' }, 'https://kat.thenutpub.com');
  assert.deepEqual(sent, [[{ says: 'ready', nutpub: 'ticket' }, 'https://kat.thenutpub.com']]);
  const files = (dir) => readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(`${dir}/${d.name}`) : d.name.endsWith('.js') ? [`${dir}/${d.name}`] : []));
  for (const f of files('client')) assert.doesNotMatch(page(f), /postMessage\([^;]*['"]\*['"]/, f);
});
test('a guest’s own page has none of it: only in a frame, only when it’s asked for, never a demo’s', async () => {
  assert.match(page('client/ticketpage/base.js'), /const LOOK = PREVIEW && !info\.demo && new URLSearchParams\(location\.search\)\.has\('mine'\) \? await import\('\.\/look\.js'\)/);
  for (const f of ['client/ticketpage.js', 'client/ticketpage/bought.js', 'client/ticketpage/free.js', 'client/ticketpage/gig.js']) assert.doesNotMatch(page(f), /from '\.\/(ticketpage\/)?look\.js'/, f);
  const look = page('client/ticketpage/look.js');
  assert.doesNotMatch(look, /fetch\(|sendBeacon|XMLHttpRequest|innerHTML|localStorage|sessionStorage|document\.cookie/, 'what’s typed is shown, never kept or sent');
  assert.doesNotMatch(page('client/myticket/guest.js') + page('client/myticket/glass.js') + page('client/ticket-frame.js'), /fetch\(|sendBeacon|XMLHttpRequest|localStorage|sessionStorage/);
  await k.call('PUT', '/api/admin/ticket', P.artist, { kind: 'room', artist: 'Kat', date: day(9), streams: '20:00', venue: 'The Burnt Crust', free: true });
  assert.doesNotMatch(await (await k.raw('GET', '/ticket')).text(), /look\.css/);
  const mine = await k.raw('GET', '/ticket?mine');
  assert.match(mine.headers.get('content-security-policy'), /frame-ancestors 'self'/);
  assert.equal(mine.headers.get('x-frame-options'), 'SAMEORIGIN');
  const text = await mine.text(); assert.match(text, /look\.css/); assert.doesNotMatch(text, /longy/i, 'no picture yet: nobody else’s is asked for');
});

// ---- The code on it
const NIGHT = { kind: 'room', artist: 'Pudding Lane Bakers', meetup: true, date: day(0), streams: '00:01', venue: 'The Burnt Crust', capacity: 40, free: true, said: ORDER };
test('the code on it opens no door: with a signal, without, or sent later; and it counts nobody', async () => {
  assert.equal((await k.call('PUT', '/api/admin/ticket', P.artist, NIGHT)).status, 200);
  const out = await k.call('POST', '/api/admin/open', P.artist); assert.equal(out.status, 200, out.text);
  const mine = await lookTicket(); const at = () => proofAt(mine, stepAt(Date.now()));
  const scan = await k.call('POST', '/api/door/scan', P.helper, { proof: at() });
  assert.equal(scan.result, 'unknown', scan.text); assert.equal(answerOf(scan.result), 'nope'); // red, on the door phone
  assert.equal(checkAlone(at(), Date.now()), 'demo', 'no signal: the phone says so by itself');
  const late = await k.call('POST', '/api/door/late', P.helper, { items: [{ id: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', kind: 'scan', at: Date.now(), proof: at() }] });
  assert.equal(late.status, 200, late.text); assert.equal(late.came, 0, late.text);
  assert.equal(await k.on(() => count('door_in')), 0); assert.equal(await k.on(() => count('tickets')), 0);
  // A real one, the same way, so this test isn't passing on a door that takes nothing.
  const pass = (await k.call('POST', '/api/pass')).pass; const t = await ticketFrom(new Uint8Array(32).fill(9));
  await k.call('POST', '/api/door/free', { 'X-Pass': pass }, { blind: t.B_ });
  const me = await k.call('GET', '/api/door/me', { 'X-Pass': pass });
  const { pub } = await k.call('GET', '/api/door/gig');
  const proof = doorProof(t, unblind(t, me.sig, pub), stepAt(Date.now()));
  assert.equal((await k.call('POST', '/api/door/scan', P.helper, { proof })).result, 'in');
});
test('each one is its own: two looks never share a code, and this browser’s own ticket is never on it', async () => {
  const [a, b] = await Promise.all([lookTicket(), lookTicket()]);
  assert.notEqual(proofAt(a, 1), proofAt(b, 1));
  assert.match(page('client/ticketpage/base.js'), /let pass = LOOK \|\| \(PREVIEW && !SAVED\) \? null : passHere\(KEEP\)/);
});

// ---- What it's given to show
const far = day(60);
const night = (over = {}, info = {}) => ({ show: { ...blank(), artist: 'Pudding Lane Bakers', date: far, streams: '19:00', venue: 'The Burnt Crust', capacity: 40, ...over, ticket: { ...blank().ticket, on: true, free: true, ...over.ticket }, stream: { ...blank().stream, mode: 'off', ...over.stream } }, updated: 'x', making: null, pictures: {}, bare: true, draft: true, called: null, ...info });
const typed = (over = {}, info = night(), more = {}) => guestOf({ S: { ...stateOf(info), ...over }, info, view: 'q', draft: true, ...more });
const seenAs = (g, info = {}) => { const i = { ...night(), ...info }; putOn(i, g); return i; };

test('what’s typed shows before it’s saved, and nothing saved is changed by it', () => {
  const info = night(); const before = JSON.stringify(info);
  const g = typed({ name: 'Pudding Lane Bakers 2', place: 'The Last Perch', town: 'Leeds', post: 'LS1 1AA', what: 'event', time: '14:00', doors: '13:30', ends: '16:00', expect: 'Bring bread', over18: true, cap: '12' }, info);
  const i = seenAs(g);
  assert.deepEqual([i.show.artist, i.show.venue, i.show.town, i.show.postcode, i.show.meetup, i.show.streams, i.show.doors, i.show.lastOrders, i.show.description, i.show.age, i.show.capacity], ['Pudding Lane Bakers 2', 'The Last Perch', 'Leeds', 'LS1 1AA', true, '14:00', '13:30', '16:00', 'Bring bread', 18, 12]);
  assert.equal(JSON.stringify(info), before);
  assert.deepEqual(g.blank, []);
  assert.equal(viewOf({ show: i.show, kind: 'room', draft: i.draft, anyNumber: i.anyNumber, preview: true }), 'buy');
});
test('nothing answered yet: a guest’s page all the same, each part said faintly', () => {
  const S = stateOf({ show: { ...blank(), artist: 'Kat' }, updated: null, making: null });
  const g = guestOf({ S: { ...S, name: '' }, info: night({ artist: '', date: '', venue: '' }), view: 'q', draft: true });
  assert.deepEqual(g.blank.sort(), ['date', 'name', 'place', 'price', 'who']);
  assert.equal(g.v, 'before'); assert.equal(g.hole, true, 'where the picture goes');
  const i = seenAs(g, { show: blank() });
  assert.equal(viewOf({ show: i.show, kind: 'room', draft: i.draft, anyNumber: i.anyNumber, preview: true }), 'buy');
});
test('the room and people at home, or only home, before its price: the page for that, and no price made up', () => {
  const both = typed({ kind: 'both', free: null, whole: true, said: ['who'] }); const home = typed({ kind: 'home', free: null, whole: true, said: ['who'] });
  assert.deepEqual([both.show.ticket.on, both.show.stream.mode, both.blank.includes('price'), both.blank.includes('home')], [true, 'ticket', true, true]);
  assert.deepEqual([home.show.ticket.on, home.show.stream.mode, home.blank.includes('home'), home.blank.includes('price')], [false, 'ticket', true, false]);
  assert.equal(home.blank.includes('place'), false, 'nowhere to go');
  // Demo is on a night with a price, on test money, and never on a free one or before anybody's said which.
  const test_ = night({}, { mint: { test: true } }); const marked = (over) => typed({ said: ['who'], ...over }, test_).testMoney;
  assert.deepEqual([marked({ kind: 'both', free: null }), marked({ kind: 'home', free: null }), marked({ free: null }), marked({ free: true })], [true, true, false, false]);
});
test('it follows the night: what the link opens, what they show at the door from the day before, and after, torn', () => {
  const sale = (n, over = {}) => guestOf({ S: { ...stateOf(night({ date: day(n) })), said: ORDER }, info: night({ date: day(n) }), view: 'sale', draft: false, taken: 33, came: 31, ...over });
  assert.deepEqual([9, 2, 1, 0].map((n) => sale(n).v), ['before', 'before', 'after', 'after']);
  assert.equal(sale(0, { view: 'after' }).v, 'torn'); assert.deepEqual([sale(0, { view: 'after' }).came, sale(0, { view: 'after' }).taken], [31, 33]);
  assert.equal(stageOf({ view: 'sale', S: { date: day(1) } }), 'eve'); assert.equal(stageOf({ view: 'sale', S: { date: day(0) } }), 'day'); assert.equal(stageOf({ view: 'sale', S: { date: day(2) } }), 'open');
  assert.equal(sale(1, { view: 'door' }).v, 'after', 'a job of its own: the ticket beside it stays as it was');
  assert.equal(guestOf({ S: stateOf(night({ date: day(1) })), info: night({ date: day(1) }), view: 'q', draft: false }).v, 'before', 'being changed: the whole page, where every part is');
  for (const [view, live] of [['made', true], ['sale', true], ['q', false], ['start', false], ['after', false], ['plans', false]]) assert.equal(sale(9, { view }).live, live, view);
  assert.deepEqual([sale(9).hole, sale(9, { view: 'made', draft: true }).hole], [false, false], 'what the link opens has no empty box on it');
});
test('called off: what the link opens says so', () => {
  const called = { state: 'cancelled', at: 'x', line: 'Sorry' };
  const g = guestOf({ S: { ...stateOf(night({ date: day(1) })), said: ORDER }, info: night({ date: day(1) }, { called }), view: 'off', draft: false });
  assert.equal(g.v, 'before'); assert.deepEqual(g.called, called);
  assert.equal(guestOf({ S: stateOf(night()), info: night({}, { called }), view: 'q', draft: false }).called, null, 'a new date being typed: not the old news');
});
test('only what the page shows is put on it, whatever else is sent', () => {
  const i = night({}, { artistKey: 'k', demo: null, role: 'artist' });
  putOn(i, { ...typed(), info: { demo: { id: 'x' } }, demo: { id: 'x' }, artistKey: 'evil', role: 'x', walletCards: { apple: true } });
  assert.deepEqual([i.demo, i.artistKey, i.role, i.walletCards], [null, 'k', 'artist', undefined]);
  assert.equal(i.draft, false);
});
test('Your ticket has no paper ticket of its own any more, and the demos keep theirs', () => {
  for (const f of ['client/myticket.js', 'client/myticket/guest.js', 'client/myticket/glass.js']) assert.doesNotMatch(page(f), /paper\.css|myticket\/ticket\.js|pt-deck|See it on a phone|See the whole page/, f);
  assert.doesNotMatch(page('public/my-ticket.html') + page('public/my-ticket.css'), /paper\.css|pt-|class="fan"|\.fan\b|class="[^"]*\bsee\b/);
  assert.match(page('client/ticketpage/try.js') + page('client/ticketpage/sofa.js'), /paper\.js/);
  void today;
});
test('a price as it’s typed is the one on the page, its sats by today’s Bitcoin; one that’s saved keeps its own', () => {
  const at = (over, info = night()) => typed({ free: false, ...over }, info, { gbp: 50_000 });
  const fifty = at({ room: '50' }); assert.deepEqual([fifty.show.ticket.fiat, fifty.show.ticket.price, fifty.blank], [50, 100_000, []]);
  const both = at({ kind: 'both', room: '12.50', pay: 'paid', whole: true, home: '10', minutes: true, each: '300', ends: '22:00' });
  assert.deepEqual([both.show.ticket.fiat, both.show.online.price, both.show.stream.mode, both.show.stream.whole, both.show.stream.perMinute, both.blank], [12.5, 20_000, 'pay', true, 300, []]);
  assert.equal(at({ kind: 'home', pay: 'free' }).show.stream.mode, 'free');
  const theirs = night({ ticket: { free: false, price: 81_234, fiat: 50 } });
  assert.equal(typed({}, theirs, { gbp: 50_000 }).show.ticket.price, 81_234); assert.equal(typed({ room: '51' }, theirs, { gbp: 50_000 }).show.ticket.price, 102_000);
  const inSats = night({ ticket: { free: false, price: 777, fiat: null } });
  assert.deepEqual([typed({}, inSats).show.ticket.price, typed({}, inSats).show.ticket.fiat, typed({}, inSats).blank], [777, null, []]);
  assert.deepEqual(typed({ refunds: '3' }, theirs).refunds, { mode: 'until', days: 3 });
  assert.doesNotMatch(page('client/myticket.js'), /goes with you|Demo for now|free tickets close|Sell tickets or stream it|You get £/);
});
test('the way in to Your ticket is plain and brown: an artist’s own stage says so before anything’s painted, a demo’s doesn’t', async () => {
  const top = async () => (await (await k.raw('GET', '/')).text()).match(/<html[^>]*>/)[0];
  assert.equal(await top(), '<html lang="en" class="own">');
  k.stage.kept = false; assert.equal(await top(), '<html lang="en">');
  const brown = page('public/my-ticket.css').match(/background: (radial-gradient\(.*?\) #1c1611);/)[1];
  const stage = page('public/stage.html');
  assert.ok(stage.includes(`.quiet body.stage { background: ${brown};`), 'the very same brown as Your ticket');
  assert.ok(stage.indexOf("classList.add('quiet')") < stage.indexOf('<link rel="stylesheet"'), 'before the page has any looks at all');
});
// ---- And quick (his, 29 Dec: a short wait, then brown with nothing on it). One question on the way, and the rest asked at once.
test('the way in is one question: the key and where to come back together, wherever the night is', async () => {
  const code = async () => (await k.call('POST', '/api/admin/handoff', { 'X-Admin': SETUP }, {})).code;
  const arrive = async () => { const { key, to, keyed } = await k.call('POST', '/api/handoff', {}, { code: await code() }); assert.equal(key, SETUP); const back = await k.call('GET', '/api/admin/setlist', { 'X-Admin': SETUP }); assert.deepEqual([back.to, back.keyed], [to, keyed], 'signed in already: the same answer'); return [to, keyed]; };
  await k.on(() => kv.set('artistKey', null));
  assert.deepEqual(await arrive(), ['/my-ticket', false], 'the first time, before there’s a key');
  await k.on(() => kv.set('artistKey', `02${'ab'.repeat(32)}`));
  assert.deepEqual(await arrive(), ['/my-ticket', true]);
  assert.equal((await k.call('PUT', '/api/admin/ticket', { 'X-Admin': SETUP }, { kind: 'room', free: true, artist: 'Kat', date: day(3), streams: '19:30', venue: 'The Burnt Crust', said: ORDER })).error, undefined);
  for (const [stage, to] of [['doors', '/my-ticket'], ['open', '/my-ticket'], ['on', '/show'], ['closed', '/my-ticket']]) { await k.on(() => kv.set('stage', stage)); assert.equal((await arrive())[0], to, `free, ${stage}`); }
  await k.on(async () => { const s = JSON.parse((await one("SELECT settings FROM shows WHERE id = 'current'")).settings); s.ticket = { ...s.ticket, free: false, price: 1000 }; await run("UPDATE shows SET settings = ? WHERE id = 'current'", JSON.stringify(s)); });
  for (const [stage, to] of [['doors', '/my-ticket'], ['on', '/show'], ['closed', '/takings']]) { await k.on(() => kv.set('stage', stage)); assert.equal((await arrive())[0], to, `priced, ${stage}`); }
});
test('a wrong code, a helper and a demo’s stage are told nothing of where to', async () => {
  const wrong = await k.call('POST', '/api/handoff', {}, { code: '0'.repeat(32) }); assert.deepEqual([wrong.status, wrong.key, wrong.to], [403, undefined, undefined]);
  const helper = await k.call('GET', '/api/admin/setlist', P.producer); assert.deepEqual([helper.role, helper.to, helper.keyed], ['producer', undefined, undefined]);
  k.stage.kept = false; const { code } = await k.call('POST', '/api/admin/handoff', { 'X-Admin': SETUP }, {});
  assert.deepEqual(Object.keys(await k.call('POST', '/api/handoff', {}, { code })).filter((x) => ['key', 'to', 'keyed'].includes(x)), ['key']);
});
test('Your ticket itself, signing in: what it starts from comes with the key, just as it would be told if it asked; nobody else is told', async () => {
  const code = async () => (await k.call('POST', '/api/admin/handoff', { 'X-Admin': SETUP }, {})).code; const PATHS = ['/api/show', '/api/admin/sold', '/api/admin/crew'];
  const got = await k.call('POST', '/api/handoff', {}, { code: await code(), first: true });
  assert.deepEqual([got.key, got.to, Object.keys(got.first)], [SETUP, '/my-ticket', PATHS]);
  for (const path of PATHS) { const { status, text, ...data } = await k.call('GET', path, { 'X-Admin': SETUP }); assert.deepEqual([got.first[path].ok, got.first[path].status], [true, 200]); assert.deepEqual(Object.keys(got.first[path].data).sort(), Object.keys(data).sort(), path); }
  assert.equal(got.first['/api/show'].data.role, 'artist');
  for (const first of [undefined, 'yes', 1]) assert.equal((await k.call('POST', '/api/handoff', {}, { code: await code(), first })).first, undefined, 'only when it’s asked for');
  const wrong = await k.call('POST', '/api/handoff', {}, { code: '0'.repeat(32), first: true }); assert.deepEqual([wrong.status, wrong.key, wrong.first], [403, undefined, undefined]);
  const once = await code(); await k.call('POST', '/api/handoff', {}, { code: once }); assert.equal((await k.call('POST', '/api/handoff', {}, { code: once, first: true })).first, undefined, 'spent');
  await k.on(() => kv.set('stage', 'on')); const on = await k.call('POST', '/api/handoff', {}, { code: await code(), first: true }); assert.deepEqual([on.to, on.first], ['/show', undefined], 'the show’s on: that’s where to');
});
test('the link that signs an artist in goes straight to Your ticket, when that’s where they’d land', async () => {
  const c = { url: new URL('https://thenutpub.com/x'), req: new Request('https://thenutpub.com/x') }; const at = (path) => stageLink(c, 'sam', 'c1', 'h', path);
  assert.equal(at(TICKET_IN), 'https://sam.thenutpub.com/my-ticket?in#h=c1'); assert.equal(at(undefined), 'https://sam.thenutpub.com/#h=c1', 'a demo’s, or a night that’s on: its own page, as before');
  assert.match(page('server/stage.js'), /db\.kept && !list && \(await landsOn\(show\)\)\.to === '\/my-ticket' \? \{ path: TICKET_IN \}/);
  assert.match(page('server/stages.js'), /stageLink\(c, id, w\.crew, 'c'[^)]*\) : stageLink\(c, id, w\.code, 'h', w\.path\)/, 'a helper’s link is still their own');
});
test('a page names every piece of its script, so they’re asked for at once: the ones it can’t start without, no more', async () => {
  const out = (imports = [], more = {}) => ({ imports: imports.map(([path, kind = 'import-statement']) => ({ path: `public/js/${path}`, kind })), ...more });
  const needs = needsOf({ outputs: { 'public/js/a.js': out([['chunks/one.js'], ['chunks/late.js', 'dynamic-import']]), 'public/js/a.js.map': out(), 'public/js/b.js': out(), 'public/js/chunks/one.js': out([['chunks/two.js']]), 'public/js/chunks/two.js': out([['chunks/one.js']]), 'public/js/chunks/late.js': out([['chunks/two.js']], { entryPoint: 'client/ticketpage/look.js' }) } });
  assert.deepEqual(needs, { 'a.js': ['chunks/one.js', 'chunks/two.js'], 'b.js': [], look: ['chunks/late.js', 'chunks/two.js', 'chunks/one.js'] });
  const head = async (path) => { const html = await (await k.raw('GET', path)).text(); return [...html.slice(0, html.indexOf('</head>')).matchAll(/<link rel="modulepreload" href="\/js\/([^"]+)">/g)].map((m) => m[1]); };
  const real = existsSync(new URL('../public/js/needs.json', import.meta.url)) ? JSON.parse(page('public/js/needs.json')) : {}; // a fresh copy has none till it's built: the pages are as before
  assert.deepEqual(await head('/my-ticket'), real['myticket.js'] || []);
  assert.deepEqual(await head('/ticket'), real['ticketpage.js'] || []); assert.deepEqual(await head('/ticket?mine'), [...new Set([...(real['ticketpage.js'] || []), ...(real.look || [])])], 'in Your ticket’s phone: that part too');
});
test('Your ticket asks for all it needs in its head, and its phone’s first page with it; the code comes with the ticket', () => {
  const html = page('public/my-ticket.html'); const head = html.slice(0, html.indexOf('<link rel="stylesheet"'));
  for (const path of ['/api/show', '/api/admin/sold', '/api/admin/crew']) assert.ok(head.includes(`'${path}'`), path);
  assert.match(html, /<head>[^]*<script type="module" src="\/js\/myticket\.js" blocking="render"><\/script>\n<\/head>/, 'nothing painted before it has run: no empty page');
  assert.doesNotMatch(page('public/my-ticket.css'), /\.tkt iframe[^{]*\{[^}]*transition/, 'the ticket’s there at once, it doesn’t fade in');
  assert.match(html, /<div class="tkt" id="tkt"><iframe class="wait first" src="\/ticket\?mine" tabindex="-1" aria-hidden="true"><\/iframe><\/div>/);
  assert.match(page('client/ticketpage.js'), /setView\('bought'\); return doorQr\(\);/, 'not at the next tick of a clock');
});
test('two browsers opening Your ticket at once, the first time: one makes the artist’s key, and the other’s never takes its place', async () => {
  const put = (c, more) => k.call('PUT', '/api/admin/artist-key', { 'X-Admin': SETUP }, { pubkey: `02${c.repeat(64)}`, ...more });
  await k.on(() => run("DELETE FROM kv WHERE key = 'artistKey'"));
  const both = await Promise.all([put('a', { first: true }), put('b', { first: true })]);
  assert.deepEqual(both.map((r) => [r.status, r.pubkey]), [[200, `02${'a'.repeat(64)}`], [200, `02${'a'.repeat(64)}`]], 'both are told whose it is');
  assert.equal(await k.on(() => kv.get('artistKey')), `02${'a'.repeat(64)}`, 'the 12 words kept with it are that one’s too');
  assert.equal((await put('c')).pubkey, `02${'c'.repeat(64)}`, 'Takings, opened on purpose on another browser: still its own');
  assert.match(page('client/artist-key.js'), /pubkey: publicKeyHex, first: true/); assert.match(page('client/artist-key.js'), /\.pubkey === publicKeyHex \? publicKeyHex : null/, 'and the other browser keeps no words for it');
});
