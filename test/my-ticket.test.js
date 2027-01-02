// Your ticket (or01b, drawn in ap01): the page an invite opens on. A gig made there is open because it was pressed, never
// because its boxes are full: until then no ticket is given, however it's asked for. A gig made on Plan gig gives them as it
// always has. Only a free night in a room opens there; no price is ever set there. Run: npm test
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
const { kit, people, gig, day, count, PEOPLE: P } = await import('./stage-kit.js');
const { kv, run } = await import('../server/db.js');
const { ticketFrom } = await import('../server/blind.js');
const { pageName } = await import('../server/shows.js');
const { viewOf } = await import('../client/ticketview.js');

let k; let realFetch;
beforeEach(async () => {
  realFetch = globalThis.fetch;
  k = kit({ STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PUBLISHABLE_KEY: 'pk_test_x' });
  k.stage.kept = true; k.stage.who = 'Kat'; // an invited stage, on its first day
  mock.method(console, 'log', () => {});
  await k.on(async () => { await people(); await run('DELETE FROM shows'); await kv.set('soldBefore', ''); });
});
afterEach(() => { globalThis.fetch = realFetch; mock.restoreAll(); });

const NIGHT = { kind: 'room', artist: 'Pudding Lane Bakers', meetup: true, date: day(9), streams: '19:00', venue: 'The Burnt Crust', capacity: 40, free: true, said: ['who', 'name', 'when', 'price', 'pic'] };
const type = (fields, who = P.artist) => k.call('PUT', '/api/admin/ticket', who, fields);
const open = (who = P.artist) => k.call('POST', '/api/admin/open', who);
const plan = async (over = {}) => { const { show } = await k.call('GET', '/api/show', P.artist); return k.call('PUT', '/api/admin/show', P.artist, { ...show, ...over, ticket: { ...show.ticket, ...over.ticket }, stream: { ...show.stream, ...over.stream } }); };
let n = 0;
const fan = async () => { n += 1; const s = new Uint8Array(32).fill(6); new DataView(s.buffer).setUint32(0, n); return { h: { 'X-Pass': (await k.call('POST', '/api/pass')).pass }, blind: (await ticketFrom(s)).B_ }; };
const take = async (f) => { f ??= await fan(); return k.call('POST', '/api/door/free', f.h, { blind: f.blind }); };
const tickets = () => k.on(() => count('tickets'));
const seen = async (path = '/ticket') => JSON.parse(/id="tp-first">(.*?)<\/script>/s.exec((await k.raw('GET', path)).text ? await (await k.raw('GET', path)).text() : '')?.[1] || 'null');

test('the name the invite was made for is on the ticket already', async () => {
  const { show, path } = await k.call('GET', '/api/show', P.artist);
  assert.equal(show.artist, 'Kat');
  assert.equal(path, '/kat');
});

test('not opened yet: no ticket, on the page or by asking the server; one press, and they’re out', async () => {
  assert.equal((await type(NIGHT)).status, 200);
  const asked = await take();
  assert.equal(asked.status, 409, asked.text);
  assert.equal(asked.in, undefined);
  assert.equal(await tickets(), 0);
  const page = await seen('/pudding-lane-bakers');
  assert.equal(page.info.draft, true, 'the ticket page is told');
  assert.equal(page.info.making, undefined, 'and nothing of how far it’s got');
  assert.equal(viewOf({ show: page.info.show, kind: 'room', draft: true, anyNumber: true }), 'notyet');
  assert.equal(viewOf({ show: page.info.show, kind: 'room', draft: true, anyNumber: true, preview: true }), 'buy', 'the organiser’s own look at it shows it as it will be');
  const pressed = await open();
  assert.equal(pressed.status, 200, pressed.text);
  assert.equal((await take()).in, true);
  assert.equal((await seen()).info.draft, false);
  assert.equal((await open()).status, 200, 'a second press changes nothing');
  assert.equal(await tickets(), 1);
});

test('Bitcoin and card are refused too, before a sat or a penny moves', async () => {
  await type({ ...NIGHT, kind: 'both' });
  await k.on(async () => { await run("UPDATE shows SET settings = json_set(settings, '$.ticket.price', 500, '$.ticket.fiat', 5)"); await kv.set('artistKey', `02${'ab'.repeat(32)}`); });
  const f = await fan();
  const sats = await k.call('GET', '/api/door/ticket', { ...f.h, 'X-Blind': f.blind });
  assert.equal(sats.status, 409, sats.text);
  for (const path of ['/api/card-ticket', '/api/card-ticket/demo']) { const r = await k.call('POST', path, f.h, { as: 'room', blind: f.blind, pence: 500 }); assert.equal(r.status, 409, `${path} ${r.text}`); assert.equal(r.secret, undefined); }
  assert.equal(await tickets(), 0);
});

test('a gig already out today still gives tickets, with nothing pressed, and stays out when it’s changed here', async () => {
  await k.on(() => run("INSERT OR REPLACE INTO shows (id, settings, updated) VALUES ('current', ?, ?)", JSON.stringify(gig({ date: day(5) })), new Date().toISOString()));
  assert.equal((await take()).in, true);
  assert.equal((await k.call('GET', '/api/show')).draft, false);
  assert.equal((await type({ venue: 'The Last Perch' })).status, 200);
  assert.equal((await take()).in, true);
  assert.equal((await k.call('GET', '/api/show')).show.venue, 'The Last Perch');
});

test('Open for tickets: only a whole free night in a room, still to come, and only by the artist', async () => {
  await type(NIGHT);
  for (const who of ['stranger', 'fan', 'helper', 'mod', 'producer', 'otherArtist']) { assert.equal((await open(P[who])).status, 403, who); assert.equal((await type({ artist: 'X' }, P[who])).status, 403, who); }
  const no = async (over, why) => { await type({ ...NIGHT, ...over }); const r = await open(); assert.equal(r.status, 409, why); assert.equal((await take()).status, 409, why); return r; };
  assert.deepEqual((await no({ venue: '' }, 'no place')).problems, ['venue']);
  assert.deepEqual((await no({ date: '' }, 'no date')).problems, ['date']);
  assert.deepEqual((await no({ date: day(-1) }, 'a date that has gone')).problems, ['date.past']);
  await no({ free: false }, 'a price');
  await no({ kind: 'both' }, 'the room and at home');
  await no({ kind: 'home' }, 'at home');
  await type(NIGHT);
  assert.equal((await open()).status, 200);
});

test('a price is only ever pounds here, and a priced gig from Plan gig keeps its own sats when something else is changed', async () => {
  await type({ ...NIGHT, free: false, ticket: { on: true, price: 900, fiat: 9 }, online: { price: 500 }, stream: { mode: 'free' }, price: 900, fiat: 9 });
  let { show } = await k.call('GET', '/api/show', P.artist);
  assert.deepEqual([show.ticket.price, show.ticket.fiat, show.online.price, show.stream.mode], [null, null, null, 'off']);
  await k.on(async () => { await run('DELETE FROM shows'); await run("DELETE FROM kv WHERE key = 'making'"); });
  await plan({ artist: 'Pudding Lane Bakers', date: day(9), streams: '19:00', venue: 'The Burnt Crust', capacity: 40, ticket: { on: true, free: false, price: 900, fiat: 9 }, stream: { mode: 'off' } });
  assert.equal((await type({ venue: 'The Last Perch' })).status, 200);
  ({ show } = await k.call('GET', '/api/show', P.artist));
  assert.deepEqual([show.venue, show.ticket.price, show.ticket.fiat], ['The Last Perch', 900, 9]);
});

test('Plan gig: a night begun here stays held until it’s pressed, free or at a price', async () => {
  await type(NIGHT);
  const kept = await plan({ town: 'London' });
  assert.equal(kept.draft, true);
  assert.equal((await take()).status, 409, 'saved on Plan gig, still not opened');
  await type({ kind: 'both' });
  const theirs = await plan({ ticket: { price: 500, fiat: 5 }, online: { price: 300, fiat: 3 }, streams: '19:00', lastOrders: '22:00' });
  assert.equal(theirs.draft, true);
  assert.equal(theirs.show.venue, 'The Burnt Crust', 'what was typed went with it');
  const f = await fan(); assert.equal((await k.call('GET', '/api/door/ticket', { ...f.h, 'X-Blind': f.blind })).status, 409);
});

test('no number of places typed: no limit. A number: its last place goes to one, and raising it opens it again', async () => {
  await type({ ...NIGHT, capacity: '' });
  assert.equal((await open()).status, 200);
  assert.deepEqual((await Promise.all([take(), take(), take()])).map((r) => r.in), [true, true, true]);
  await type({ capacity: 4 });
  const two = await Promise.all([take(), take()]);
  assert.deepEqual(two.map((r) => r.in === true).sort(), [false, true]);
  assert.equal(await tickets(), 4);
  assert.equal((await k.call('GET', '/api/show/sold-out')).soldOut, true);
  await type({ capacity: 6 });
  assert.equal((await take()).in, true);
  // A free night from Plan gig still needs its number: nothing there opened by itself.
  await k.on(async () => { await run('DELETE FROM tickets'); await run("DELETE FROM kv WHERE key = 'making'"); });
  await k.on(() => run("INSERT OR REPLACE INTO shows (id, settings, updated) VALUES ('current', ?, ?)", JSON.stringify(gig({ capacity: null })), new Date().toISOString()));
  assert.equal((await take()).status, 409);
});

test('the address follows the name while it’s typed, and stays once it’s open', async () => {
  await type({ artist: 'P' });
  assert.equal((await type({ artist: 'Pudding' })).path, '/pudding');
  await type(NIGHT);
  await open();
  const r = await type({ artist: 'The Bakers' });
  assert.deepEqual([r.show.artist, r.path], ['The Bakers', '/pudding-lane-bakers']);
  await take();
  assert.equal((await type({ artist: 'Late Night Ravens' })).show.artist, 'The Bakers', 'a ticket is out with this name on');
  for (const s of ['Show', 'Setup', 'My Ticket', 'Takings', 'Cellar', 'Menu', 'Privacy', 'Keys', 'Demo', 'Board', 'Join']) assert.equal(pageName(s), '', `${s} is the site’s own page`);
  assert.equal(pageName('The Show'), 'the-show');
});

test('closed halfway: what was typed and how far it got are there on the way back', async () => {
  await type({ kind: 'room', said: ['who'] });
  await type({ artist: 'Pud' });
  const { show, making, draft } = await k.call('GET', '/api/show', P.artist);
  assert.deepEqual([show.artist, making.said, draft], ['Pud', ['who'], true]);
  assert.equal((await k.call('GET', '/api/show', P.producer)).making, undefined);
  await type({ said: ['who', 'nonsense', 'name', 'name'] });
  assert.deepEqual((await k.call('GET', '/api/show', P.artist)).making.said, ['who', 'name']);
});

test('very long names, one long word, HTML, emoji and Arabic are only words', async () => {
  for (const [name, path] of [['x'.repeat(200), `/${'x'.repeat(40)}`], ['<img src=x onerror=alert(1)>', '/img-src-x-onerror-alert-1'], ['</script><script>alert(1)</script>', '/script-script-alert-1-script'], ['🥁🥁', '/gig'], ['فرقة الليل', '/gig']]) {
    const r = await type({ ...NIGHT, artist: name });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.show.artist, name.slice(0, 60));
    assert.equal(r.path, path);
    const page = await k.raw('GET', path);
    assert.equal(page.status, 200, path);
    assert.doesNotMatch(await page.text(), /<img src=x|<script>alert/);
    assert.equal((await seen(path)).info.show.artist, name.slice(0, 60));
  }
});

test('a finished gig from here: the next one has the same ticket, no date, and isn’t open', async () => {
  await type({ ...NIGHT, date: day(0) });
  await open();
  await take();
  await k.on(() => kv.set('stage', 'closed'));
  const next = await k.call('POST', '/api/admin/next-gig', P.artist);
  assert.equal(next.status, 200, next.text);
  assert.equal(next.show.date, '');
  const now = await k.call('GET', '/api/show', P.artist);
  assert.deepEqual([now.draft, now.show.artist, now.making.said], [true, 'Pudding Lane Bakers', ['who', 'name', 'price', 'pic']]);
  await type({ date: day(20) });
  assert.equal((await take()).status, 409);
  await open();
  assert.equal((await take()).in, true);
});

test('an open night given a price or a stream here closes again: nothing priced goes on sale from this page', async () => {
  await type(NIGHT);
  await open();
  const r = await type({ free: false });
  assert.equal(r.draft, true);
  assert.equal((await take()).status, 409);
  await type({ free: true });
  await open();
  await take();
  assert.equal((await type({ kind: 'both' })).show.ticket.free, true, 'a ticket is out, so it stays free and in the room');
  assert.equal((await take()).in, true);
});
