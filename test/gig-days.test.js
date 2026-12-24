// A gig's own day, and what waits for it (session fx01): End night, the door and the nightly clean-up all leave a ticket
// alone until then; no date, no tickets; an Undo doesn't start the days again. And what the Privacy page says is gone, is
// gone: the Nutzaps with Finish gig, a closed stage's photos with the stage. Random weeks of the same: plans-fuzz.test.js.
// Run: npm test
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { kit, people, gig, day, PEOPLE as P, STAGE, blindOf, count, storage } from './stage-kit.js';
import { kv, run } from '../server/db.js';
import { closeNights } from '../server/closing.js';
import { ticketFrom, unblind, signBlind, doorProof, makeGigKey } from '../server/blind.js';
import { gigKey } from '../server/tickets.js';
import { stepAt } from '../server/totp.js';
import { doorPhone } from '../client/door-phone.js';
import { answerOf } from '../client/door-words.js';
import { viewOf, dayShort } from '../client/ticketview.js';
import { whyNot } from '../client/ask.js';

const DAY = 86_400_000;
const realNow = Date.now; const log = console.log;
let k;
beforeEach(() => { k = kit(); console.log = () => {}; });
afterEach(() => { Date.now = realNow; console.log = log; });
const newPass = async () => ({ 'X-Pass': (await k.call('POST', '/api/pass')).pass });
const take = async (n) => k.call('POST', '/api/door/free', await newPass(), { blind: await blindOf(n) });
const nights = async (from, to) => { for (let d = from; d <= to; d++) await k.on(() => closeNights(Date.now() + d * DAY)); };
const tickets = () => k.on(() => count('tickets'));
// A free ticket, and its door QR at any moment.
async function fan(fill) {
  const t = await ticketFrom(new Uint8Array(32).fill(fill));
  const { sig } = await k.call('POST', '/api/door/free', await newPass(), { blind: t.B_ });
  const { pub } = await k.on(() => gigKey());
  return (at = Date.now()) => doorProof(t, unblind(t, sig, pub), stepAt(at));
}
const id = (x) => x.repeat(32);
const scan = (proof, x) => k.call('POST', '/api/door/scan', P.artist, { proof, id: id(x) });

// ---- End night.
test('End night waits for the gig’s day while people hold tickets, whoever presses it, and says which day', async () => {
  await k.on(() => people(gig({ date: day(20) })));
  await take(1); await take(2);
  for (const who of ['artist', 'producer']) {
    const no = await k.call('POST', '/api/admin/stage', P[who], { stage: 'closed' });
    assert.deepEqual([no.status, no.error], [409, 'too_soon'], who);
    assert.match(no.detail, new RegExp(dayShort(day(20))));
  }
  assert.equal(await k.on(() => kv.get('endedAt')), null);
  assert.equal((await k.call('PUT', '/api/admin/show', P.producer, gig({ date: day(30) }))).status, 200);
  assert.equal(await tickets(), 2, 'a new date keeps them');
});
test('Start show and Start stream wait for the gig’s day too while people hold tickets, and say which day', async () => {
  for (const [stage, button] of [['on', 'Start show'], ['open', 'Start stream']]) for (const who of ['artist', 'producer']) {
    await k.on(() => people(gig({ date: day(20) })));
    assert.equal((await k.call('POST', '/api/admin/stage', P[who], { stage })).status, 200, `${button}, no tickets out: a rehearsal`);
    await k.call('POST', '/api/admin/stage', P[who], { stage: 'doors' });
    await take(1);
    const no = await k.call('POST', '/api/admin/stage', P[who], { stage });
    assert.deepEqual([no.status, no.error, no.detail], [409, 'too_soon', `People have tickets for ${dayShort(day(20))}. ${button} works from that day.`]);
    assert.notEqual((await k.call('GET', '/api/stage')).stage, stage);
    for (const today of [0, -1]) { // the day itself, and past midnight on a late night
      await k.on(() => run("UPDATE shows SET settings = json_set(settings, '$.date', ?)", day(today)));
      assert.equal((await k.call('POST', '/api/admin/stage', P[who], { stage })).status, 200, `${button}, day ${today}`);
    }
  }
});
test('End night works on the gig’s day, the morning after, and any day with no tickets out', async () => {
  for (const [date, taken] of [[day(0), 1], [day(-1), 1], [day(20), 0]]) {
    await k.on(() => people(gig({ date: day(0) })));
    if (taken) await take(1);
    await k.on(() => run("UPDATE shows SET settings = json_set(settings, '$.date', ?)", date));
    assert.equal((await k.call('POST', '/api/admin/stage', P.artist, { stage: 'closed' })).stage, 'closed', `${date}, ${taken} tickets`);
  }
});
test('a gig postponed, or with its date taken off, keeps its tickets when End night is pressed', async () => {
  await k.on(() => people(gig({ date: day(21) })));
  await take(1);
  await k.call('PUT', '/api/admin/show', P.producer, gig({ date: '' }));
  assert.equal((await k.call('POST', '/api/admin/stage', P.producer, { stage: 'closed' })).error, 'too_soon');
  await k.call('PUT', '/api/admin/show', P.producer, gig({ date: day(21) }));
  await k.call('POST', '/api/admin/postpone', P.artist, { line: '' });
  const no = await k.call('POST', '/api/admin/stage', P.producer, { stage: 'closed' });
  assert.deepEqual([no.error, no.detail], ['too_soon', 'This gig is postponed. See Plan gig.']);
  await nights(1, 45);
  assert.equal(await tickets(), 1);
});

// ---- The nightly clean-up.
test('the clean-up never takes a ticket before the gig’s day, even on a night already ended', async () => {
  await k.on(() => people(gig({ date: day(21) })));
  await take(1);
  await k.on(async () => { await kv.set('stage', 'closed'); await kv.set('endedAt', new Date().toISOString()); }); // however it came to be
  await nights(1, 21);
  assert.equal(await tickets(), 1);
  await nights(22, 28);
  assert.equal(await tickets(), 1, 'and then its 7 days, from the gig');
  await nights(29, 30);
  assert.equal(await tickets(), 0);
});
test('cancelled, End night, Undo: every ticket is still there on the day', async () => {
  await k.on(() => people(gig({ date: day(21) })));
  await take(1);
  await k.call('POST', '/api/admin/cancel', P.artist, { line: '' });
  assert.equal((await k.call('POST', '/api/admin/stage', P.artist, { stage: 'closed' })).status, 409);
  assert.equal((await k.call('POST', '/api/admin/undo-cancel', P.artist, {})).status, 200);
  await nights(1, 21);
  assert.equal(await tickets(), 1);
});
test('Undo cancel doesn’t start the days again: they count from the gig’s date', async () => {
  await k.on(() => people(gig({ date: day(0) })));
  await take(1);
  const today = Date.now();
  const gone = `${day(1)}T00:00:00.000Z`;
  Date.now = () => today + 5 * DAY;
  await nights(0, 0);
  assert.equal(await k.on(() => kv.get('endedAt')), gone);
  Date.now = () => today + 20 * DAY; // nobody said whether it happened; then cancelled, and undone
  assert.equal((await k.call('POST', '/api/admin/cancel', P.artist, { line: '' })).status, 200);
  await nights(0, 0);
  assert.equal((await k.call('POST', '/api/admin/undo-cancel', P.artist, {})).status, 200);
  await nights(0, 0);
  assert.equal(await k.on(() => kv.get('endedAt')), gone);
  await nights(1, 9);
  assert.equal(await tickets(), 1);
  await nights(10, 12); // 30 days after the gig, not 30 after the Undo
  assert.equal(await tickets(), 0);
});

// ---- The door.
test('a ticket tried before the gig’s day hears which day it’s for, and still works on the night', async () => {
  await k.on(() => people(gig({ date: day(5) })));
  const qr = await fan(3);
  const no = await scan(qr(), 'a');
  assert.deepEqual([answerOf(no.result), no.date], ['night', day(5)]);
  const word = await k.call('POST', '/api/door/word', {}, { proof: qr() });
  assert.deepEqual([word.result, word.detail], ['night', `This ticket is for ${dayShort(day(5))}.`]);
  assert.deepEqual([await k.on(() => count('door_in')), await k.on(() => count('door_words'))], [0, 0]);
  const night = Date.parse(`${day(5)}T20:00:00Z`);
  Date.now = () => night;
  assert.equal((await scan(qr(), 'b')).result, 'in');
  Date.now = () => night + 60_000;
  assert.equal((await scan(qr(), 'c')).result, 'already');
});
test('the door opens for a gig’s tickets from midnight on its date, and a gig past midnight lets people in', async () => {
  const D = '2027-07-16'; // summer time: midnight in London is 23:00 UTC
  Date.now = () => Date.parse('2027-07-10T12:00:00Z');
  await k.on(() => people(gig({ date: D, doors: '22:00', streams: '23:00', lastOrders: '02:00' })));
  const [one, two, three] = [await fan(1), await fan(2), await fan(3)];
  Date.now = () => Date.parse('2027-07-15T22:59:00Z');
  assert.equal((await scan(one(), 'a')).result, 'night');
  Date.now = () => Date.parse('2027-07-15T23:01:00Z');
  assert.equal((await scan(one(), 'b')).result, 'in');
  Date.now = () => Date.parse('2027-07-16T23:30:00Z'); // half past midnight, the 17th
  assert.equal((await scan(two(), 'c')).result, 'in');
  Date.now = () => Date.parse('2027-07-17T00:45:00Z');
  assert.equal((await scan(three(), 'd')).result, 'in');
});
test('with no signal too: the door phone says the day, and a scan sent later from before it isn’t counted', async () => {
  const kept = new Map(); let clock = Date.parse('2027-01-14T19:00:00Z');
  const p = doorPhone({ host: 'k3f9x2.thenutpub.com', now: () => clock, fetch: async () => { throw new TypeError('no signal'); },
    store: { get: (x) => kept.get(x) ?? null, set: (x, v) => { if (v == null) kept.delete(x); else kept.set(x, String(v)); }, keys: () => [...kept.keys()] } });
  p.setGig('k3f9x2.thenutpub.com 2027-01-15');
  p.setOpen('a'.repeat(64));
  const t = await ticketFrom(new Uint8Array(32).fill(4)); const key = makeGigKey();
  const qr = () => doorProof(t, unblind(t, signBlind(t.B_, key), key.pub), stepAt(clock));
  assert.deepEqual(await p.scan(qr()), ['night', { date: '2027-01-15' }]);
  assert.equal(p.queue.length, 0);
  clock = Date.parse('2027-01-16T00:30:00Z'); // the gig runs past midnight
  assert.equal((await p.scan(qr()))[0], 'in');
  // A phone from before this rule sends one it let in the day before.
  await k.on(() => people(gig({ date: day(1) })));
  const early = await fan(5);
  const out = await k.call('POST', '/api/door/late', P.artist, { items: [{ id: id('e'), kind: 'scan', at: Date.now(), proof: early() }] });
  assert.deepEqual([out.done, out.came, out.flagged], [[id('e')], 0, 0]);
});

// ---- No date.
test('a gig with no date gives out no tickets, free or paid, and its page doesn’t offer one', async () => {
  await k.on(() => people(gig({ date: '' })));
  const no = await take(1);
  assert.deepEqual([no.status, no.error], [409, 'not_ready']);
  const paid = { stream: { mode: 'ticket' }, online: { price: 500 }, ticket: { free: false, price: 1000, fiat: 5 } };
  const artist = `02${'79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798'}`;
  for (const [date, status] of [[day(3), 402], ['', 409]]) { // 402: pay, please. No date: refused before anything is asked for
    await k.on(() => people(gig({ ...paid, date })));
    await k.call('PUT', '/api/admin/artist-key', P.artist, { pubkey: artist });
    for (const path of ['/api/door/ticket', '/api/door/ticket?as=home']) {
      const r = await k.call('GET', path, { ...(await newPass()), 'X-Blind': await blindOf(2) });
      assert.equal(r.status, status, `${path} ${date}: ${r.text.slice(0, 120)}`);
    }
  }
  assert.equal(await tickets(), 0);
  const show = gig({ date: '' });
  assert.equal(viewOf({ show, kind: 'room' }), 'notyet');
  assert.equal(viewOf({ show: { ...show, date: day(3) }, kind: 'room' }), 'buy');
  assert.equal(viewOf({ show, kind: 'room', door: { ticket: true, ticketKind: 'room' } }), 'bought'); // whoever has one keeps seeing it
});
test('a date taken off after tickets went out: whoever has one is still answered', async () => {
  await k.on(() => people(gig({ date: day(4) })));
  const pass = await newPass(); const blind = await blindOf(6);
  const had = await k.call('POST', '/api/door/free', pass, { blind });
  await k.call('PUT', '/api/admin/show', P.artist, gig({ date: '' }));
  const again = await k.call('POST', '/api/door/free', pass, { blind });
  assert.deepEqual([again.in, again.sig], [true, had.sig]);
});

// ---- What the Privacy page says is gone.
test('Finish gig: nothing about a fan is left in the Nutzaps', async () => {
  await k.on(() => people(gig({ date: day(-1) })));
  await k.on(() => run("INSERT INTO nutzaps (locked, message, pubkey, name, event, at) VALUES (1, 1, ?, 'Fan', '{\"content\":\"hi\"}', ?)", 'f'.repeat(64), new Date().toISOString()));
  assert.equal((await k.call('POST', '/api/admin/next-gig', P.artist, {})).status, 200);
  assert.equal(await k.on(() => count('nutzaps')), 0);
});
test('a stage closed for good takes its own photos with it, and only its own', async () => {
  registerHooks({ resolve: (w, c, n) => (w === 'cloudflare:workers' ? { url: 'kept:cf', shortCircuit: true } : n(w, c)),
    load: (u, c, n) => (u === 'kept:cf' ? { format: 'module', shortCircuit: true, source: 'export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }' }
      : u.endsWith('.sql') ? { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify(readFileSync('schema.sql', 'utf8'))}` } : n(u, c)) });
  const { Stage } = await import('../server/stage.js');
  const st = new Stage({ storage: storage(), blockConcurrencyWhile: (f) => f() }, k.env);
  await st.setup('k3f9x3', undefined, true);
  const { adminKey } = JSON.parse(st.ctx.storage.db.prepare("SELECT value FROM kv WHERE key = 'stage-self'").get().value);
  const jpg = new Uint8Array(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]));
  for (const name of ['phone', 'logo']) {
    const up = await st.fetch(new Request(`https://k3f9x3.thenutpub.com/api/admin/picture/${name}`, { method: 'PUT', headers: { 'X-Admin': adminKey, 'Content-Type': 'image/jpeg' }, body: jpg }));
    assert.equal(up.status, 200);
  }
  const others = ['shared/abc', 'photo-phone', `${STAGE}:photo-phone`, 'k3f9x33:photo-phone']; // shared, thenutpub.com's own, two other stages'
  for (const name of [...others, 'k3f9x3:photo-left@big']) k.photos.set(name, jpg); // the last: a copy with no record
  assert.ok(k.photos.has('k3f9x3:photo-phone') && k.photos.has('k3f9x3:photo-logo'));
  await st.shut();
  assert.deepEqual([...k.photos.keys()].sort(), others.sort());
});

// ---- A button that failed says so.
test('a press that didn’t go through: no signal, or the site’s own words, never the browser’s', () => {
  assert.equal(whyNot(new TypeError('Failed to fetch')), 'No signal. Try again in a moment.');
  assert.equal(whyNot(new DOMException('The operation timed out.', 'TimeoutError')), 'No signal. Try again in a moment.');
  assert.equal(whyNot(Object.assign(new Error('Conflict'), { status: 409, error: 'called', detail: 'This gig is cancelled. See Plan gig.' })), 'This gig is cancelled. See Plan gig.');
  assert.equal(whyNot(Object.assign(new Error('Internal Server Error'), { status: 500 })), 'That didn’t work. Try again in a moment.');
});

test('End night pressed days late: the 7 days count from the midnight after the gig’s date, not from the press', async () => {
  await k.on(() => people(gig({ date: day(-3) })));
  await k.on(() => run("INSERT INTO tickets (pass, sats, at, kind, code) VALUES ('late', 0, ?, 'room', 'c')", new Date().toISOString()));
  assert.equal((await k.call('POST', '/api/admin/stage', P.artist, { stage: 'closed' })).status, 200);
  assert.equal(await k.on(() => kv.get('endedAt')), `${day(-2)}T00:00:00.000Z`);
  await k.on(() => closeNights(Date.parse(`${day(4)}T04:00:00Z`)));
  assert.equal(await k.on(() => count('tickets')), 1, 'six days on: still there');
  await k.on(() => closeNights(Date.parse(`${day(5)}T04:00:00Z`)));
  assert.equal(await k.on(() => count('tickets')), 0, 'seven days on: gone');
});
test('End night on the night itself counts from the press', async () => {
  await k.on(() => people(gig()));
  const before = Date.now();
  await k.call('POST', '/api/admin/stage', P.artist, { stage: 'closed' });
  assert.ok(Date.parse(await k.on(() => kv.get('endedAt'))) >= before - 1000);
});
