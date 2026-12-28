// Open the doors, Close door entry, Open it again (dr01): each press kept in the door's log with who and when it was pressed,
// so the last press, by its own time, is what the door is. Never a ticket used up by a closed door, never two lines for one
// closing, and a night where nobody pressed anything scans as it always did. Run: npm test
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { kit, people, gig, PEOPLE, KEY, sha } from './stage-kit.js';
import { kv, run, one, addColumns } from '../server/db.js';
import { gigKey } from '../server/tickets.js';
import { ticketFrom, signBlind, unblind, doorProof, makeGigKey } from '../server/blind.js';
import { stepAt } from '../server/totp.js';
import { nightNumbers } from '../server/closing.js';
import { currentShow } from '../server/shows.js';
import { doorLines, doorIs } from '../server/rules.js';

const RealDate = Date;
const realNow = () => RealDate.now();
const log = console.log;
let k; let clock;
const ANN = 'd'.repeat(64); // a second door helper
const id = (n) => n.toString(16).padStart(32, '0');
const noon = () => Date.parse(`${new Date(realNow()).toLocaleDateString('en-CA', { timeZone: 'Europe/London' })}T12:00:00Z`); // never near midnight
const at = (min) => { clock = noon() + min * 60_000; };
async function ready(over = {}) {
  await k.on(async () => {
    await people(gig(over));
    await run("INSERT INTO crew (id, role, name, who, created) VALUES (9, 'door', 'Ann', 'pk-9', ?)", new Date(clock).toISOString());
    await kv.set(`door:${await sha(KEY.helper)}`, { crew: 2, at: clock });
    await kv.set(`door:${await sha(ANN)}`, { crew: 9, at: clock });
  });
}
// Every clock in here is ours: new Date() too, which the server stamps a scan with.
const TestDate = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(clock); } static now() { return clock; } };
beforeEach(async () => { console.log = () => {}; at(0); globalThis.Date = TestDate; k = kit(); await ready(); });
afterEach(() => { globalThis.Date = RealDate; console.log = log; });
const sam = PEOPLE.helper, ann = { 'X-Door': ANN };
// Hours pass between presses here: each phone has been in use all along (its own idle lock is door.test.js's).
const used = async (...a) => { await k.on(() => run("UPDATE kv SET value = json_set(value, '$.at', ?) WHERE key LIKE 'door:%'", clock)); return k.call(...a); };
const press = (who, to, n) => used('POST', '/api/door/doors', who, { to, ...(n ? { id: id(n) } : {}) });
const count = (who, q = '') => used('GET', `/api/door/count${q}`, who);
const front = () => k.call('GET', '/api/door/front', {});
const scan = (who, t, n) => used('POST', '/api/door/scan', who, { proof: t.qr(), ...(n ? { id: id(n) } : {}) });
const late = (who, items) => used('POST', '/api/door/late', who, { items });
const lines = async () => (await k.call('GET', '/api/admin/door', PEOPLE.artist)).lines;
const ticket = (n, by = null) => k.on(async () => {
  const t = await ticketFrom(new Uint8Array(32).fill(n));
  const key = by || await gigKey();
  await run("INSERT INTO tickets (pass, sats, at, kind) VALUES (?, 0, ?, 'room')", `p${n}`, new Date(clock).toISOString());
  const C = unblind(t, signBlind(t.B_, key), key.pub);
  return { qr: () => doorProof(t, C, stepAt(Date.now())) };
});

test('the rule: the last press by its own time, the same press again left out, and none at all is an open door', () => {
  const p = (kind, at, who = '', n = at) => ({ id: String(n), kind, at: `2026-12-28T20:0${at}:00.000Z`, who });
  assert.deepEqual(doorLines([]), []);
  assert.equal(doorIs([]), '');
  const got = doorLines([p('shut', 5, 'Ann'), p('open', 1, 'Jo'), p('open', 2, 'Tom'), p('shut', 4, 'Tom')]); // sent in any order
  assert.deepEqual(got.map((l) => [l.kind, l.who]), [['open', 'Jo'], ['shut', 'Tom']]);
  assert.equal(doorIs(got), 'shut');
  assert.equal(doorIs(got, '2026-12-28T20:03:00.000Z'), 'open');
  assert.equal(doorIs(got, '2026-12-28T20:00:00.000Z'), '');
  assert.equal(doorIs(got, '2026-12-28T20:04:00.000Z'), 'open'); // let in as it was pressed: before
  assert.equal(doorIs(doorLines([p('open', 6, '', 'a'), p('shut', 6, '', 'b')])), 'open'); // the same moment: nobody kept outside
});

test('1. closed: every phone hears it at its next question, a ticket shown isn’t used up, and Open it again lets it in', async () => {
  const [a, b] = [await ticket(1), await ticket(2)];
  assert.equal((await press(sam, 'open')).doors.is, 'open');
  assert.equal((await scan(sam, a)).result, 'in');
  at(97);
  const shut = await press(sam, 'shut');
  assert.deepEqual([shut.status, shut.doors.is, shut.doors.who, shut.came], [200, 'shut', 'Sam', 1]);
  for (const who of [sam, ann, PEOPLE.artist, PEOPLE.producer]) assert.deepEqual((await count(who)).doors, { is: 'shut', at: new Date(clock).toISOString(), who: 'Sam' });
  assert.deepEqual((await front()).doors, { is: 'shut' }); // anyone may ask that one: no name on it
  const no = await scan(ann, b);
  assert.deepEqual([no.result, no.came, no.doors.is], ['shut', 1, 'shut']);
  assert.equal((await k.on(() => one('SELECT COUNT(*) AS n FROM door_in'))).n, 1);
  assert.equal((await used('POST', '/api/door/back', ann, {})).result, 'shut');
  assert.equal((await k.call('POST', '/api/door/word', {}, { proof: b.qr() })).result, 'shut');
  assert.equal((await k.call('POST', '/api/door/out', ann, {})).inside, 0); // out is always a way out
  assert.equal((await press(ann, 'open')).doors.is, 'open');
  assert.equal((await scan(ann, b)).result, 'in');
  assert.deepEqual((await lines()).map((l) => [l.kind, l.who]), [['open', 'Sam'], ['shut', 'Sam'], ['open', 'Ann']]);
});

test('a scan let in just before the door closed says Come in, not Door closed, when its answer is asked for again', async () => {
  const t = await ticket(1);
  assert.equal((await scan(sam, t, 1)).result, 'in');
  await press(ann, 'shut');
  assert.equal((await scan(sam, t, 1)).result, 'in');
  assert.equal((await scan(sam, await ticket(2, makeGigKey()))).result, 'unknown'); // a wrong ticket is a wrong ticket still
});

test('a door word waiting when the door closes isn’t let in by hand until it’s open again', async () => {
  const t = await ticket(1);
  const { word } = await k.call('POST', '/api/door/word', {}, { proof: t.qr() });
  await press(PEOPLE.artist, 'shut');
  const letIn = () => k.call('POST', '/api/admin/door/let-in', PEOPLE.artist, { word });
  assert.equal((await letIn()).result, 'shut');
  await press(PEOPLE.artist, 'open');
  assert.equal((await letIn()).result, 'in');
});

test('2. closed while a phone has no signal: what it let in before then counts, after is shown to the organiser, nobody twice', async () => {
  const [a, b, c] = [await ticket(1), await ticket(2), await ticket(3)];
  at(10); const before = { id: id(1), kind: 'scan', proof: a.qr(), at: clock };
  at(20); await press(sam, 'shut');
  at(21); const after = { id: id(2), kind: 'scan', proof: b.qr(), at: clock };
  const again = { id: id(3), kind: 'scan', proof: a.qr(), at: clock };
  at(30);
  const out = await late(ann, [before, after, again]);
  assert.deepEqual([out.done.length, out.flagged, out.came, out.inside, out.doors.is], [3, 2, 1, 1, 'shut']);
  assert.deepEqual((await k.call('GET', '/api/admin/door', PEOPLE.artist)).flags.map((f) => [f.kind, f.who]).sort(), [['after-shut', 'Ann'], ['twice', 'Ann']]);
  assert.equal((await late(ann, [before, after, again])).flagged, 0); // sent twice
  await press(sam, 'open');
  at(31);
  assert.equal((await late(ann, [{ id: id(4), kind: 'scan', proof: c.qr(), at: clock }])).came, 2); // open again by then
  assert.equal((await scan(ann, b)).came, 3); // the one shown to the organiser wasn't used up
});

test('3. opened or closed with no signal: kept, and it counts from when it was pressed', async () => {
  const [a, b, c] = [await ticket(1), await ticket(2), await ticket(3)];
  at(0); const open = { id: id(1), kind: 'open', at: clock };
  at(5); const one_ = { id: id(2), kind: 'scan', proof: a.qr(), at: clock };
  at(90); const shut = { id: id(3), kind: 'shut', at: clock };
  at(100); const reopen = { id: id(4), kind: 'open', at: clock };
  at(101); const two = { id: id(5), kind: 'scan', proof: b.qr(), at: clock };
  at(110); const shutAgain = { id: id(6), kind: 'shut', at: clock };
  at(120);
  const out = await late(sam, [open, one_, shut, reopen, two, shutAgain]);
  assert.deepEqual([out.flagged, out.came, out.doors.is, out.doors.at], [0, 2, 'shut', new Date(noon() + 110 * 60_000).toISOString()]);
  assert.deepEqual((await lines()).map((l) => [l.kind, (Date.parse(l.at) - noon()) / 60_000]), [['open', 0], ['shut', 90], ['open', 100], ['shut', 110]]);
  // Pressed at 8.10 and sent at 8.40: Ann had opened it again at 8.30, so it stays open.
  at(130); await press(ann, 'open');
  at(140); assert.equal((await late(sam, [{ id: id(7), kind: 'shut', at: noon() + 125 * 60_000 }])).doors.is, 'open');
  assert.equal((await scan(ann, c)).result, 'in');
  // Its live press got through and only the answer was lost: the same id, one press.
  at(150); await press(sam, 'shut', 8);
  at(160); await late(sam, [{ id: id(8), kind: 'shut', at: noon() + 150 * 60_000 }]);
  assert.equal((await lines()).length, 6);
});

test('4. nobody presses Open the doors: tickets scan all the same', async () => {
  assert.deepEqual((await count(sam)).doors, { is: '' });
  assert.equal((await scan(sam, await ticket(1))).result, 'in');
  assert.equal((await late(sam, [{ id: id(1), kind: 'scan', proof: (await ticket(2)).qr(), at: clock }])).came, 2);
  assert.deepEqual(await lines(), []);
});

test('opened before the time on the ticket: the door says Doors open from then', async () => {
  await ready({ doors: '19:00', streams: '20:00' });
  assert.equal((await front()).state, 'before');
  await press(sam, 'open');
  assert.equal((await front()).state, 'doors');
  assert.equal((await count(ann)).state, 'doors');
});

test('5. a helper opens and closes the door and nothing else; a removed helper and a mod do neither', async () => {
  for (const to of ['open', 'shut']) {
    for (const who of ['stranger', 'fan', 'mod', 'mainMod', 'nostrMod', 'bar', 'otherArtist', 'removed']) assert.equal((await press(PEOPLE[who], to)).status, 403, `${who} ${to}`);
    for (const who of ['helper', 'producer', 'artist']) assert.equal((await press(PEOPLE[who], to)).status, 200, `${who} ${to}`);
  }
  assert.equal((await press(sam, 'half')).status, 400);
  for (const [path, data] of [['/api/admin/stage', { stage: 'on' }], ['/api/admin/door/seen', { ids: [] }], ['/api/admin/crew', { role: 'door', name: 'X' }]]) assert.equal((await k.call('POST', path, sam, data)).status, 403, path);
  const n = (await lines()).length;
  assert.equal((await k.call('DELETE', '/api/admin/crew/2', PEOPLE.artist)).ok, true);
  assert.equal((await press(sam, 'open')).status, 403);
  await late(sam, [{ id: id(1), kind: 'open', at: clock }, { id: id(2), kind: 'shut', at: clock }]); // nor by the list a removed phone may still send
  assert.equal((await lines()).length, n);
});

test('not before the gig’s day, nor once it’s called off', async () => {
  await ready({ date: new Date(noon() + 3 * 86_400_000).toISOString().slice(0, 10) });
  const no = await press(PEOPLE.artist, 'open');
  assert.deepEqual([no.status, no.error], [409, 'not_today']);
  await late(sam, [{ id: id(1), kind: 'shut', at: clock }]);
  assert.deepEqual(await lines(), []);
  await ready();
  assert.equal((await k.call('POST', '/api/admin/postpone', PEOPLE.artist, {})).status, 200);
  assert.equal((await press(PEOPLE.artist, 'open')).status, 409);
});

test('6. two people close it at once: one line, one name, and Open it again is one press', async () => {
  await press(PEOPLE.artist, 'open');
  at(60);
  const [x, y] = await Promise.all([press(sam, 'shut'), press(ann, 'shut')]);
  assert.equal(x.doors.is + y.doors.is, 'shutshut');
  at(61); await press(PEOPLE.producer, 'shut');
  const got = await lines();
  assert.deepEqual(got.map((l) => l.kind), ['open', 'shut']);
  assert.ok(['Sam', 'Ann'].includes(got[1].who));
  assert.deepEqual([(await count(sam)).doors.who, (await count(ann)).doors.who], [got[1].who, got[1].who]);
  assert.equal((await press(PEOPLE.producer, 'open')).doors.who, 'Pru');
});

test('both opened once: from the door phone and from the laptop, in either order, one line', async () => {
  await press(PEOPLE.artist, 'open', 1);
  await press(PEOPLE.artist, 'open', 1);
  await press(sam, 'open', 2);
  assert.deepEqual((await lines()).map((l) => [l.kind, l.who]), [['open', '']]); // '': the artist, by their own name on the page
});

test('7. I’m on it: the phone hears who, never the message, and nobody else’s phone hears anything', async () => {
  await k.call('POST', '/api/door/message', sam, { which: 'queue', id: id(1) });
  assert.equal((await count(sam, `?msg=${id(1)}`)).seen, undefined);
  assert.equal((await count(sam)).boss, 'Pru'); // the producer runs the night: the messages are theirs
  await k.call('POST', '/api/admin/door/seen', PEOPLE.producer, { ids: [id(1)] });
  const mine = await count(sam, `?msg=${id(1)}`);
  assert.deepEqual([mine.seen, mine.by], [true, 'Pru']);
  assert.doesNotMatch(JSON.stringify([mine, await count(ann), await front()]), /queue|msg|message/i);
  assert.equal((await count(ann)).by, undefined);
  await k.call('POST', '/api/door/message', sam, { which: 'help', id: id(2) });
  await k.call('POST', '/api/admin/door/seen', PEOPLE.artist, { ids: [id(2)] });
  assert.equal((await count(sam, `?msg=${id(2)}`)).by, 'Longy');
  assert.deepEqual([(await count(PEOPLE.producer)).boss, (await count(PEOPLE.artist)).boss], [null, 'Pru']); // nobody to tell on their own phone
  await k.on(() => run("DELETE FROM crew WHERE role = 'producer'"));
  assert.equal((await count(PEOPLE.artist)).boss, null);
  assert.equal((await count(sam)).boss, 'Longy');
  await k.on(async () => { const { show } = await currentShow(); await run("UPDATE shows SET settings = ? WHERE id = 'current'", JSON.stringify({ ...show, meetup: true })); });
  assert.deepEqual([(await count(sam)).boss, (await count(sam, `?msg=${id(2)}`)).by], ['', '']); // a meetup's: the organiser
});

test('two phones ask for the same thing: one line on Show Time, and one press tells them both', async () => {
  await k.call('POST', '/api/door/message', sam, { which: 'help', id: id(1) });
  at(1);
  await k.call('POST', '/api/door/message', ann, { which: 'help', id: id(2) });
  const { messages } = await k.call('GET', '/api/admin/door', PEOPLE.artist);
  assert.deepEqual(messages.map((m) => [m.kind, m.who]), [['help', 'Ann']]);
  await k.call('POST', '/api/admin/door/seen', PEOPLE.artist, { ids: [messages[0].id] });
  for (const [who, n] of [[sam, 1], [ann, 2]]) assert.equal((await count(who, `?msg=${id(n)}`)).seen, true);
  assert.equal((await k.call('GET', '/api/admin/door', PEOPLE.artist)).messages.length, 0);
});

test('Show Time knows whether anybody’s phone is on the door, and Your ticket whether the doors are open', async () => {
  const door = () => k.call('GET', '/api/admin/door', PEOPLE.artist);
  assert.equal((await door()).phone, true);
  await k.on(() => run("DELETE FROM kv WHERE key LIKE 'door:%'"));
  assert.equal((await door()).phone, false);
  await k.on(() => kv.set('doorMine', true));
  assert.equal((await door()).phone, true);
  await press(PEOPLE.artist, 'open');
  assert.deepEqual([(await door()).doors.is, (await k.call('GET', '/api/admin/sold', PEOPLE.artist)).doors.is], ['open', 'open']);
});

test('the night’s numbers: the doors opened and closed when they were pressed', async () => {
  at(5); await press(sam, 'open');
  at(9); await scan(sam, await ticket(1));
  at(60); await press(sam, 'shut');
  const night = () => k.on(async () => nightNumbers((await currentShow()).show));
  await k.on(() => kv.set('stageTimes', { closed: new Date(noon() + 90 * 60_000).toISOString() }));
  const min = ({ doors }) => [doors.opened, doors.closed].map((t) => (Date.parse(t) - noon()) / 60_000);
  assert.deepEqual(min(await night()), [5, 60]);
  await press(sam, 'open'); // and not closed again: End night's time, as before
  assert.deepEqual(min(await night()), [5, 90]);
});

test('a stage from before today still opens: the log gets its new column', async () => {
  await k.on(() => run('DROP TABLE door_log'));
  await k.on(() => run('CREATE TABLE door_log (id TEXT PRIMARY KEY, kind TEXT NOT NULL, at TEXT NOT NULL, who TEXT, seen INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID'));
  await addColumns(k.stage);
  await k.call('POST', '/api/door/message', sam, { which: 'queue', id: id(1) });
  await k.call('POST', '/api/admin/door/seen', PEOPLE.artist, { ids: [id(1)] });
  assert.equal((await count(sam, `?msg=${id(1)}`)).by, 'Longy');
});

test('a call for help, on the phone that sent it: sent, then who’s on it, then gone; closed and opened again, it’s still there', async () => {
  const { doorPhone } = await import('../client/door-phone.js');
  const kept = new Map(); let at = Date.parse('2026-12-20T20:00:00Z'); let seen = {}; const asked = [];
  const store = { get: (k) => kept.get(k) ?? null, set: (k, v) => (v == null ? kept.delete(k) : kept.set(k, v)), keys: () => [...kept.keys()] };
  const fetch = async (path) => { asked.push(path); return new Response(JSON.stringify(path.startsWith('/api/door/count') ? { inside: 1, came: 1, sold: 2, now: at, boss: 'Jo', doors: { is: 'open' }, ...seen } : { ok: true })); };
  const start = () => { const p = doorPhone({ store, fetch, host: 'h', now: () => at }); p.setGig('h 2026-12-20'); return p; };
  let p = start();
  assert.equal(p.said(), null);
  await p.tell('queue');
  await p.count();
  assert.deepEqual([p.said().which, p.said().by, p.counted.boss], ['queue', null, 'Jo']);
  p = start();
  assert.equal(p.said().which, 'queue');
  seen = { seen: true, by: 'Jo' };
  await p.count();
  assert.deepEqual([p.said().which, p.said().by], ['queue', 'Jo']);
  assert.match(asked.at(-1), /msg=[0-9a-f]{32}/);
  await p.count();
  assert.doesNotMatch(asked.at(-1), /msg=/); // heard: not asked again
  at += 4 * 60_000;
  assert.equal(p.said(), null);
  seen = {};
  await p.tell('help'); at += 16 * 60_000;
  assert.equal(p.said(), null, 'nobody pressed: it doesn’t stay all night');
});

test('Show Time’s line for the doors: what it says, and the one press it offers', async () => {
  const { doorsLine } = await import('../client/doorsrow.js');
  const at = Date.parse('2026-12-20T18:30:00Z');
  const show = { date: '2026-12-20', doors: '19:00', streams: '20:00', ticket: { on: true }, door: { on: true } };
  const line = (d, more = {}, opts = {}) => { const l = doorsLine({ state: 'doors', ...d }, { ...show, ...more }, { at, ...opts }); return l && [l.title, l.press, !!l.next]; };
  assert.deepEqual(line({ state: 'before', doors: { is: '' } }), ['Doors 7pm', 'Open the doors', true]);
  assert.deepEqual(line({ state: 'before' }, { doors: '' }), ['Starts 8pm', 'Open the doors', true]);
  assert.deepEqual(line({ doors: { is: 'open', at: '2026-12-20T19:02:00Z', who: 'Tom' } }), ['Tom opened the doors at 7:02pm', 'Close door entry', false]);
  assert.deepEqual(line({ doors: { is: 'open', at: '2026-12-20T19:02:00Z', who: '' } }), ['Doors opened at 7:02pm', 'Close door entry', false]);
  assert.deepEqual(line({ state: 'live', doors: { is: 'shut', at: '2026-12-20T20:37:00Z', who: 'Tom' } }), ['Tom closed the door at 8:37pm', 'Open it again', false]);
  assert.deepEqual(line({ doors: { is: 'shut', at: '2026-12-20T20:37:00Z', who: 'the door phone' } })[0], 'The door phone closed the door at 8:37pm');
  assert.equal(line({ state: 'live', doors: { is: '' } })[1], 'Close door entry'); // nobody pressed, and the show's on
  assert.equal(line({}, { date: '2026-12-21' }), null, 'the day before');
  assert.equal(doorsLine({ state: 'doors' }, show, { at: Date.parse('2026-12-21T06:00:00Z') }), null, 'the morning after');
  for (const state of ['ended', 'closed', 'postponed', 'cancelled']) assert.equal(line({ state, doors: { is: 'open', at: '2026-12-20T19:02:00Z', who: '' } }), null, state);
  assert.equal(line({}, {}, { practice: true }), null, 'a demo’s door');
  assert.equal(line({}, { door: { on: false } }), null, 'no door check');
});
