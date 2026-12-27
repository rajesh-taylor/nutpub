// Your ticket once it's out (or01b, the second half): what can't be taken back, the count, a new date, called off and undone,
// who's on the door, and the next one. What's typed and pressed: scripts/my-ticket.js. Run: npm test
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
const { kit, people, gig, day, count, PEOPLE: P } = await import('./stage-kit.js');
const { kv, run, one } = await import('../server/db.js');
const { ticketFrom, unblind, doorProof } = await import('../server/blind.js');
const { gigKey } = await import('../server/tickets.js');
const { stepAt } = await import('../server/totp.js');
const { joinCrew, crewCode, inviteInfo, INVITE_MS } = await import('../server/crew.js');
const { doorOf, doorSays } = await import('../client/myticket/door.js');

let k; let realFetch;
beforeEach(async () => {
  realFetch = globalThis.fetch;
  k = kit();
  k.stage.kept = true; k.stage.who = 'Kat';
  mock.method(console, 'log', () => {});
  await k.on(async () => { await people(); await run('DELETE FROM shows'); await run("DELETE FROM crew WHERE role = 'door'"); await kv.set('soldBefore', ''); });
});
afterEach(() => { globalThis.fetch = realFetch; mock.restoreAll(); });

const NIGHT = { kind: 'room', artist: 'Pudding Lane Bakers', meetup: true, date: day(9), streams: '19:00', doors: '18:30', venue: 'The Burnt Crust', capacity: 40, free: true, said: ['who', 'name', 'when', 'price', 'pic'] };
const type = (fields, who = P.artist) => k.call('PUT', '/api/admin/ticket', who, fields);
const now = () => k.call('GET', '/api/show', P.artist);
const opened = async (over = {}) => { await type({ ...NIGHT, ...over }); const r = await k.call('POST', '/api/admin/open', P.artist); assert.equal(r.status, 200, r.text); return r; };
const post = (path, data, who = P.artist) => k.call('POST', `/api/admin/${path}`, who, data);
let n = 0;
const fan = async () => { n += 1; const s = new Uint8Array(32).fill(5); new DataView(s.buffer).setUint32(0, n); const t = await ticketFrom(s); return { t, h: { 'X-Pass': (await k.call('POST', '/api/pass')).pass } }; };
const take = async (f) => { f ??= await fan(); const r = await k.call('POST', '/api/door/free', f.h, { blind: f.t.B_ }); return { ...f, ...r, pub: await k.on(async () => (await gigKey()).pub) }; }; // pub: that night's own key, as a phone keeps it
const scan = async (f, who = P.artist) => k.call('POST', '/api/door/scan', who, { proof: doorProof(f.t, unblind(f.t, f.sig, f.pub), stepAt(Date.now())) });
const sold = () => k.call('GET', '/api/admin/sold', P.artist);
const tickets = () => k.on(() => count('tickets'));

// ---- 3. A ticket is out: the room stays, and free stays free, whoever asks.
const PRICED = { ticket: { on: true, free: false, price: 900, fiat: 9 }, stream: { mode: 'off' } };
const AWAY = { ticket: { on: false, free: false }, stream: { mode: 'ticket' }, online: { price: 500, fiat: 5 } };
const BOTH = { ticket: { on: true, free: false, price: 900, fiat: 9 }, stream: { mode: 'ticket' }, online: { price: 500, fiat: 5 } };
const over = (show, more) => ({ ...show, ...more, ticket: { ...show.ticket, ...more.ticket }, stream: { ...show.stream, ...more.stream } });

test('a free ticket is out: from this page, Plan gig, a saved gig or a producer, it stays free and in the room', async () => {
  await opened({ date: day(0), doors: '00:00' });
  const mine = await take();
  for (const [name, more] of Object.entries({ PRICED, AWAY, BOTH })) {
    const { show } = await now();
    await post('templates', { name, show: over(show, more) });
    for (const who of ['artist', 'producer']) {
      await k.call('PUT', '/api/admin/show', P[who], over(show, more));
      await k.call('POST', '/api/admin/templates/load', P[who], { name });
      const s = (await now()).show;
      assert.deepEqual([s.ticket.on, s.ticket.free, s.ticket.price, s.stream.mode], [true, true, null, 'off'], `${name}, ${who}`);
    }
  }
  for (const ask of [{ kind: 'home' }, { kind: 'both' }, { free: false }, { kind: 'home', free: false }]) assert.deepEqual((({ show, draft }) => [show.ticket.on, show.ticket.free, show.stream.mode, draft])(await type(ask)), [true, true, 'off', false], JSON.stringify(ask));
  assert.equal((await take()).in, true, 'still giving tickets');
  assert.equal((await scan(mine)).result, 'in');
});

test('a paid room ticket is out: the room can’t be taken away, by the artist, a producer or a saved gig; the rest still changes', async () => {
  k.stage.kept = false; // a gig sold for real: nobody's Demo
  const paid = gig({ date: day(9), ticket: { free: false, price: 900, fiat: 9 }, stream: { mode: 'ticket' }, online: { price: 500, fiat: 5, locked: false }, streams: '19:00', lastOrders: '22:00' });
  const save = (more, who = P.artist) => k.call('PUT', '/api/admin/show', who, over(paid, more));
  assert.equal((await save(AWAY)).show.ticket.on, false, 'nobody has one yet: it may go');
  await save({});
  await k.on(() => run("INSERT INTO tickets (pass, sats, at, kind) VALUES ('paid1', 900, 'x', 'room')"));
  await post('templates', { name: 'At home', show: over(paid, AWAY) });
  for (const who of ['artist', 'producer']) {
    const r = await save({ ...AWAY, venue: 'The Last Perch' }, P[who]);
    assert.deepEqual([r.show.ticket.on, r.show.ticket.price, r.show.ticket.fiat, r.show.stream.mode, r.show.venue], [true, 900, 9, 'ticket', 'The Last Perch'], who);
    await k.call('POST', '/api/admin/templates/load', P[who], { name: 'At home' });
    assert.deepEqual([(await now()).show.ticket.on, (await now()).show.ticket.price], [true, 900], `a saved gig, ${who}`);
  }
  assert.equal((await save({ stream: { mode: 'off' } })).show.ticket.on, true);
  // Only a Watch online ticket is out: nobody holds the room.
  await k.on(() => run("UPDATE tickets SET kind = 'home'"));
  assert.equal((await save(AWAY)).show.ticket.on, false);
});

// Something landing between a request's look and its write: `then` runs as the stage's database is asked for `what`, once.
const justBefore = (what, then) => { const { sql } = k.store, exec = sql.exec; sql.exec = (text, ...args) => { if (text.trim().startsWith(what)) { sql.exec = exec; then((t, ...a) => exec(t, ...a)); } return exec(text, ...args); }; };
test('a price saved at the moment somebody takes the first free ticket: one or the other, never both', async () => {
  await opened();
  const { show } = await now();
  justBefore('INSERT INTO shows', (sql) => sql("INSERT INTO tickets (pass, sats, at, kind) VALUES ('just', 0, 'x', 'room')"));
  await k.call('PUT', '/api/admin/show', P.artist, over(show, PRICED));
  assert.deepEqual([(await now()).show.ticket.free, await tickets()], [true, 1], 'the ticket was first: it stays free');
  await k.on(() => run('DELETE FROM tickets'));
  for (const more of [PRICED, AWAY]) {
    justBefore('INSERT OR IGNORE INTO tickets', (sql) => sql("UPDATE shows SET settings = ? WHERE id = 'current'", JSON.stringify(over(show, more))));
    const got = await take();
    assert.deepEqual([got.status, got.in, await tickets()], [409, undefined, 0], 'the price was first: no free ticket');
    await k.on(() => run("UPDATE shows SET settings = ? WHERE id = 'current'", JSON.stringify(show)));
  }
  assert.equal((await take()).in, true);
});

// ---- 4. The number is tickets taken.
test('the number is tickets taken: not somebody looking, and not who came', async () => {
  await opened({ capacity: 3, date: day(0), doors: '00:00' });
  const f = await fan(); await k.call('GET', '/api/door/me', f.h);
  assert.deepEqual((({ room = 0, came }) => [room, came])(await sold()), [0, 0]);
  const [a] = [await take(f), await take()];
  await scan(a); await scan(a);
  assert.deepEqual((({ room, came, closed, over: o }) => [room, came, closed, o])(await sold()), [2, 1, false, false]);
  const last = await Promise.all([take(), take()]);
  assert.deepEqual(last.map((r) => r.in === true).sort(), [false, true], 'the last place goes to one');
  assert.equal((await type({ capacity: 5 })).tickets, 3);
  assert.equal((await take()).in, true, 'more places: open again');
});

// ---- 5. A new date, Postpone, Cancel and Undo, from this page.
test('a new date from here keeps every ticket and says what it was', async () => {
  await opened();
  const mine = await take();
  const r = await type({ date: day(0), doors: '00:00', streams: '23:58' });
  assert.deepEqual([r.show.date, r.draft, r.tickets, r.called.state, r.called.was], [day(0), false, 1, 'moved', day(9)]);
  assert.equal((await scan(mine)).result, 'in');
});

test('postponed from here: a new date is this page’s to give, tickets and all; an old tab’s isn’t', async () => {
  await opened();
  const mine = await take();
  const off = await post('postpone', { line: 'The oven <b>broke</b>. 🔥' });
  assert.deepEqual([off.called.state, off.called.line, off.show.date], ['postponed', 'The oven <b>broke</b>. 🔥', '']);
  assert.equal((await take()).status, 409);
  assert.equal((await type({ date: day(12) })).show.date, '', 'a page that didn’t know');
  assert.equal((await type({ venue: 'The Last Perch' })).draft, false, 'other changes are kept, and it’s still out');
  const back = await type({ date: day(0), doors: '00:00', streams: '23:58', newDate: off.called.at });
  assert.deepEqual([back.show.date, back.called.state, back.called.was, back.draft], [day(0), 'moved', day(9), false]);
  assert.equal((await scan(mine)).result, 'in');
});

test('undone, either way: as it was, and still out', async () => {
  await opened();
  await take();
  await post('postpone', {});
  assert.equal((await post('undo-postpone', {})).show.date, day(9));
  await post('cancel', { line: 'Sorry.' });
  assert.equal((await take()).status, 409);
  assert.equal((await type({ date: day(20) })).show.date, day(9), 'a cancelled night’s date never moves');
  const r = await post('undo-cancel', {});
  assert.equal(r.called, null);
  assert.equal((await now()).draft, false);
  assert.equal((await take()).in, true);
  assert.equal(await tickets(), 2);
});

test('its date gone and nobody said: asked, never guessed; it didn’t happen: every ticket moves', async () => {
  await opened();
  const mine = await take();
  await k.on(() => run("UPDATE shows SET settings = json_set(settings, '$.date', ?)", day(-1)));
  const ask = await type({ date: day(3) });
  assert.deepEqual([ask.status, ask.happened], [400, { was: day(-1), sold: 1 }]);
  assert.equal((await now()).show.date, day(-1));
  const moved = await type({ date: day(0), doors: '00:00', streams: '23:58', happened: 'no' });
  assert.deepEqual([moved.show.date, moved.draft, moved.tickets], [day(0), false, 1]);
  assert.equal((await scan(mine)).result, 'in');
});

// ---- The next one: the same ticket, the date empty.
test('plan the next one: the same ticket with no date, held until it’s opened; the last one’s tickets are over', async () => {
  await opened({ date: day(0), doors: '00:00', description: 'Bring a loaf.', reentry: 'stamp' });
  const helper = await post('crew', { role: 'door', name: 'Sam' });
  const mine = await take();
  const early = await post('next-ticket', {});
  assert.equal(early.status, 409, 'not while it’s on');
  assert.equal(await tickets(), 1);
  await k.on(() => kv.set('stage', 'closed'));
  const r = await post('next-ticket', {});
  assert.equal(r.status, 200, r.text);
  const at = await now();
  assert.deepEqual([at.show.date, at.draft, at.making.said, at.called], ['', true, ['who', 'name', 'price', 'pic'], null]);
  assert.deepEqual([at.show.artist, at.show.venue, at.show.doors, at.show.streams, at.show.capacity, at.show.description, at.show.meetup, at.show.door.reentry, at.path], ['Pudding Lane Bakers', 'The Burnt Crust', '00:00', '19:00', 40, 'Bring a loaf.', true, 'stamp', '/pudding-lane-bakers']);
  assert.equal(await tickets(), 0);
  assert.equal((await k.call('GET', '/api/admin/crew', P.artist)).crew.find((c) => c.id === helper.id).name, 'Sam', 'the door’s helper stays');
  await type({ date: day(0) });
  assert.equal((await take()).status, 409);
  await post('open', {});
  assert.notEqual((await scan(mine)).result, 'in', 'last night’s ticket');
  assert.equal((await take()).in, true);
});

test('plan the next one after a cancelled night, and after a free night from Plan gig: held too', async () => {
  await opened();
  await take();
  await post('cancel', {});
  await post('next-ticket', {});
  let at = await now();
  assert.deepEqual([at.show.date, at.draft, at.called.state, at.called.was], ['', true, 'next', day(9)]);
  await k.on(async () => { await run("DELETE FROM kv WHERE key IN ('making', 'called')"); await run("INSERT OR REPLACE INTO shows (id, settings, updated) VALUES ('current', ?, 'x')", JSON.stringify(gig({ date: day(-2) }))); });
  await post('next-ticket', {});
  at = await now();
  assert.deepEqual([at.show.date, at.draft, at.making?.said], ['', true, ['who', 'name', 'price', 'pic']]);
});

test('a finished night given a new date, from here: the next one, and not open by itself', async () => {
  await opened({ date: day(0) });
  await take();
  await k.on(() => kv.set('stage', 'closed'));
  const r = await type({ date: day(20) });
  assert.deepEqual([r.draft, r.tickets], [true, 0]);
  assert.equal((await take()).status, 409);
  await post('open', {});
  assert.equal((await take()).in, true);
});

test('a priced night is Plan gig’s and Takings’: never cleared from here', async () => {
  await k.on(async () => { await run("INSERT OR REPLACE INTO shows (id, settings, updated) VALUES ('current', ?, 'x')", JSON.stringify(gig({ date: day(-2), ticket: { free: false, price: 900, fiat: 9 } }))); });
  const r = await post('next-ticket', {});
  assert.deepEqual([r.status, r.error], [409, 'plan_gig']);
  assert.equal((await now()).show.date, day(-2));
});

// ---- 6. Who's on the door?
test('a helper’s link: once, for 7 days, and it opens the door only', async () => {
  await opened({ date: day(0), doors: '00:00' });
  const inv = await post('crew', { role: 'door', name: 'Sam' });
  assert.ok(Math.abs(inv.until - Date.now() - 7 * 86_400_000) < 5000 && INVITE_MS === 7 * 86_400_000);
  assert.equal(await k.on(() => joinCrew(inv.code, 'pk-late', inv.until + 1)), null, 'the eighth day');
  assert.equal((await k.on(() => joinCrew(inv.code, 'pk-sam'))).role, 'door');
  assert.equal(await k.on(() => joinCrew(inv.code, 'pk-else')), null, 'once');
  assert.equal(await k.on(() => inviteInfo(inv.code)), null);
  const { code } = await k.on(() => crewCode('pk-sam'));
  const { key } = await k.call('POST', '/api/door/handoff', {}, { code });
  assert.equal((await scan(await take(), { 'X-Door': key })).result, 'in');
  for (const h of [{ 'X-Door': key }, { 'X-Admin': key }]) for (const [m, path] of [['PUT', 'ticket'], ['POST', 'open'], ['POST', 'next-ticket'], ['POST', 'cancel'], ['POST', 'postpone'], ['GET', 'crew'], ['POST', 'crew'], ['PUT', 'crew/me'], ['POST', 'handoff'], ['GET', 'sold'], ['PUT', 'show']]) assert.equal((await k.call(m, `/api/admin/${path}`, h, {})).status, 403, `${m} ${path}`);
});

test('a link that ran out is said, not just gone; asked again, there’s a new one and the old one is dead', async () => {
  const inv = await post('crew', { role: 'door', name: 'Sam' });
  const crew = () => k.call('GET', '/api/admin/crew', P.artist);
  assert.deepEqual((await crew()).ranOut, []);
  await k.on(() => run('UPDATE crew SET until = ? WHERE id = ?', Date.now() - 1000, inv.id));
  const at = await crew();
  assert.equal(at.crew.some((c) => c.name === 'Sam'), false);
  assert.deepEqual(at.ranOut, [{ id: inv.id, role: 'door', name: 'Sam' }]);
  const again = await post('crew', { role: 'door', name: 'Sam' });
  assert.notEqual(again.code, inv.code);
  assert.deepEqual((await crew()).ranOut, []);
  assert.equal(await k.on(() => joinCrew(inv.code, 'pk-x')), null);
});

test('my own phone: it’s the door phone once it has scanned the code, not when the code is shown; and it can be taken back', async () => {
  const me = async () => (await k.call('GET', '/api/admin/crew', P.artist)).me;
  const { code } = await post('handoff', { door: true });
  assert.equal(await me(), false);
  const got = await k.call('POST', '/api/handoff', {}, { code });
  assert.equal(got.key, P.artist['X-Admin']);
  assert.equal(await me(), true);
  assert.equal((await k.call('POST', '/api/handoff', {}, { code })).status, 403, 'once');
  await k.call('PUT', '/api/admin/crew/me', P.artist, { on: false });
  assert.equal(await me(), false);
  const plain = await post('handoff', {});
  await k.call('POST', '/api/handoff', {}, { code: plain.code });
  assert.equal(await me(), false, 'signing in on a phone for anything else says nothing about the door');
  await k.call('PUT', '/api/admin/crew/me', P.artist, { on: true });
  assert.equal(await me(), true, 'this phone');
});

// ---- 7 and 8.
test('names at the door, and a line for the page: very long, one long word, HTML, emoji and Arabic are only words', async () => {
  await opened();
  for (const [name, want] of [['x'.repeat(200), 'x'.repeat(24)], ['<img src=x onerror=alert(1)>', 'img src=x onerror=alert('], ['سمير 🎸', 'سمير 🎸']]) {
    const r = await post('crew', { role: 'door', name });
    assert.equal(r.name, want);
    await k.call('DELETE', `/api/admin/crew/${r.id}`, P.artist);
  }
  assert.equal((await post('crew', { role: 'door', name: ' <> ' })).status, 400);
  for (const line of ['</script><script>alert(1)</script>', 'ا'.repeat(300)]) {
    await post('cancel', { line });
    const page = await (await k.raw('GET', '/pudding-lane-bakers')).text();
    assert.doesNotMatch(page, /<script>alert/);
    assert.ok((await now()).called.line.length <= 140);
    await post('undo-cancel', {});
  }
});

test('a producer can’t open it, call it off, plan the next one or put anybody on the door', async () => {
  await type(NIGHT);
  for (const path of ['open', 'postpone', 'cancel', 'undo-postpone', 'undo-cancel', 'next-ticket', 'crew', 'handoff']) assert.equal((await post(path, { role: 'door', name: 'Sam' }, P.producer)).status, 403, path);
  assert.equal((await k.call('PUT', '/api/admin/crew/me', P.producer, { on: true })).status, 403);
  assert.equal((await now()).draft, true);
});

test('the door’s line on the page: due, asked, on, ran out, and never a row of names too long to read', () => {
  const says = (crew) => doorSays(doorOf(crew), 'Today');
  const sam = { id: 1, role: 'door', name: 'Sam' };
  assert.deepEqual(says(null), ['Today', 'now']);
  assert.deepEqual(says({ crew: [{ id: 9, role: 'mod', name: 'Jo', joined: true }] }), ['Today', 'now'], 'the chat’s helper isn’t on the door');
  assert.deepEqual(says({ crew: [sam] }), ['Sam has the link', '']);
  assert.deepEqual(says({ crew: [sam, { ...sam, id: 2, name: 'Jo' }] }), ['2 links sent', '']);
  assert.deepEqual(says({ crew: [{ ...sam, joined: true }] }), ['✓ Sam', 'ok']);
  assert.deepEqual(says({ me: true, crew: [{ ...sam, joined: true }, { ...sam, id: 2 }] }), ['✓ Yours, Sam', 'ok']);
  assert.deepEqual(says({ me: true, crew: [{ ...sam, joined: true }, { ...sam, id: 2, tonight: 5 }] }), ['✓ 3 phones', 'ok']);
  assert.deepEqual(says({ crew: [], ranOut: [sam] }), ['Sam’s link ran out', 'now']);
  assert.deepEqual([doorOf({ crew: [], ranOut: [sam] }).any, doorOf({ crew: Array(4).fill(sam) }).full], [false, true]);
});

test('a free night from Plan gig, called off and given a new date from here: still out', async () => {
  const planGig = (over_) => k.on(async () => { await run("DELETE FROM kv WHERE key = 'making'"); await run("INSERT OR REPLACE INTO shows (id, settings, updated) VALUES ('current', ?, 'x')", JSON.stringify(gig({ doors: '18:00', streams: '19:00', lastOrders: '23:00', ticket: { on: true, free: true }, stream: { mode: 'off' }, ...over_ }))); });
  await planGig({ date: day(9) });
  const mine = await take();
  assert.equal(mine.in, true, mine.text);
  const off = await post('postpone', {});
  const r = await type({ date: day(20), newDate: off.called.at });
  assert.deepEqual([r.status, r.draft, r.tickets, r.show.date, r.called.state, !!r.making], [200, false, 1, day(20), 'moved', false], r.text);
  assert.equal((await take()).in, true);
});
