// The bar (session 85c, board dk01): a Bar collab's drink, poured once, on the ticket's own door QR. Each of the drink's
// safety rules is a test here: pours ≤ room tickets sold ≤ capacity; only a ticket checked in at this gig's door tonight;
// only between Doors and the drink's end; a refunded ticket loses its QR; an old or screenshotted QR fails; two bar
// phones at once pour once; another gig's ticket fails. The clock is held at a Friday in December, 8:30pm.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { useDb, kv, run, one } from '../server/db.js';
import { chain } from '../server/http.js';
import { blank, clearGig, clean } from '../server/shows.js';
import { mountDoor } from '../server/door.js';
import { gigKey } from '../server/tickets.js';
import { ticketFrom, signBlind, unblind, doorProof, makeGigKey, shortY } from '../server/blind.js';
import { stepAt } from '../server/totp.js';

const T = Date.parse('2027-12-10T20:30:00Z'); // GMT in December: 8:30pm in London
const realNow = Date.now;
let db, routes, at;
const meta = (r) => ({ meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } });
const gig = (over = {}) => {
  const s = blank();
  Object.assign(s, { artist: 'Longy', venue: 'The Fickle Pickle, 7 West Road', date: '2027-12-10', doors: '19:30', streams: '20:00', lastOrders: '23:00', capacity: 120, ...over });
  s.stream = { ...s.stream, mode: 'off' };
  s.ticket = { on: true, price: 88900, fiat: 35, locked: false };
  s.drink = { mode: 'artist', reveal: 'door', until: '', ...over.drink };
  s.door = { on: true };
  return s;
};
const saveGig = (s) => run("INSERT OR REPLACE INTO shows (id, settings, updated) VALUES ('current', ?, ?)", JSON.stringify(s), new Date().toISOString());
const call = async (method, path, data, pass = '') => {
  const h = routes[`${method} ${path}`];
  const c = { req: new Request(`http://stage.test${path}`, { method, headers: { 'X-Pass': pass } }), url: new URL(`http://stage.test${path}`), pass, body: data, params: {} };
  const r = await h(c);
  return { status: r.status, ...(await r.json()) };
};

// A fan's venue ticket, bought (the row a payment makes) and unblinded on the phone, as client/ticket.js does.
async function buy(pass, fill, gk = null) {
  const t = await ticketFrom(new Uint8Array(32).fill(fill));
  const key = gk || (await gigKey());
  await run("INSERT INTO tickets (pass, sats, at, kind, code) VALUES (?, 88900, ?, 'room', ?)", pass, new Date().toISOString(), `code-${pass}`);
  await run('INSERT INTO blinded (pass, blind, signed) VALUES (?, ?, ?)', pass, t.B_, JSON.stringify(signBlind(t.B_, key)));
  const C = unblind(t, signBlind(t.B_, key), key.pub);
  return { t, C, pass, qr: (ms = at) => doorProof(t, C, stepAt(ms)) };
}
const atDoor = async (f) => call('POST', '/api/door/scan', { proof: f.qr() });
const atBar = async (f, ms) => call('POST', '/api/bar/scan', { proof: f.qr(ms) });
const pour = async (hold) => call('POST', '/api/bar/pour', { hold });

beforeEach(async () => {
  db = new DatabaseSync(':memory:');
  db.exec(readFileSync('schema.sql', 'utf8'));
  useDb({ batch: (list) => Promise.all(list.map((st) => st.run())), prepare: (text) => ({ bind: (...args) => {
    const st = db.prepare(text);
    return { first: async () => st.get(...args) ?? null, all: async () => ({ results: st.all(...args) }), run: async () => meta(st.run(...args)) };
  } }) });
  at = T;
  Date.now = () => at;
  await saveGig(gig());
  routes = {};
  const ok = async () => null;
  mountDoor((method, path, ...steps) => { routes[`${method} ${path}`] = chain(...steps); }, ok, ok, ok);
});
afterEach(() => { Date.now = realNow; });

test('a good ticket: in at the door, then Pour one at the bar, once', async () => {
  const f = await buy('p1', 1);
  assert.equal((await atDoor(f)).result, 'in');
  const s = await atBar(f);
  assert.equal(s.result, 'ok');
  assert.deepEqual([s.poured, s.sold], [0, 1]);
  const p = await pour(s.hold);
  assert.equal(p.result, 'poured');
  assert.deepEqual([p.poured, p.sold], [1, 1]);
  const again = await atBar(f);
  assert.equal(again.result, 'already');
  assert.equal(again.at, p.at);
  assert.equal((await pour(s.hold)).result, 'expired'); // a hold pours once
  // The fan's phone finds its own pour in the list, by its short fingerprint: never told whose is whose.
  const me = await call('GET', '/api/door/me', null, 'p1');
  assert.deepEqual(me.bar.poured, [[shortY(f.t.y), p.at]]);
});

test('only a ticket checked in at this gig’s door tonight', async () => {
  const f = await buy('p1', 2);
  assert.equal((await atBar(f)).result, 'door'); // Door first
  await atDoor(f);
  assert.equal((await atBar(f)).result, 'ok');
  // New night: a new gig key, the door's list wiped; last night's ticket is no longer tonight's gig.
  await clearGig();
  await saveGig(gig());
  assert.equal((await atBar(f)).result, 'unknown');
});

test('another gig’s ticket fails', async () => {
  const other = await buy('p2', 3, makeGigKey());
  assert.equal((await atBar(other)).result, 'unknown');
  assert.equal((await call('POST', '/api/bar/scan', { proof: 'not-a-ticket' })).result, 'unknown');
});

test('an old or screenshotted QR fails, and so does a hold left too long', async () => {
  const f = await buy('p1', 4);
  await atDoor(f);
  assert.equal((await atBar(f, at - 45_000)).result, 'stale'); // a screenshot from 45 seconds ago
  const s = await atBar(f);
  at += 3 * 60 * 1000; // the bartender walked off
  assert.equal((await pour(s.hold)).result, 'expired');
  assert.equal((await one('SELECT COUNT(*) AS n FROM pours')).n, 0);
});

test('two bar phones at once pour once', async () => {
  const f = await buy('p1', 5);
  await atDoor(f);
  const [a, b] = [await atBar(f), await atBar(f)];
  const both = await Promise.all([pour(a.hold), pour(b.hold)]);
  assert.deepEqual(both.map((x) => x.result).sort(), ['already', 'poured']);
  assert.equal((await one('SELECT COUNT(*) AS n FROM pours')).n, 1);
});

test('only between Doors and the drink’s end', async () => {
  const f = await buy('p1', 6);
  await atDoor(f);
  at = Date.parse('2027-12-10T19:00:00Z');
  assert.deepEqual(await atBar(f), { status: 200, result: 'early', opens: '19:30' });
  at = Date.parse('2027-12-10T23:00:00Z');
  assert.deepEqual(await atBar(f), { status: 200, result: 'closed', ends: '23:00' });
  // The drink's own end (the last song, say): before Ends.
  await saveGig(gig({ drink: { until: '22:15' } }));
  at = Date.parse('2027-12-10T22:20:00Z');
  assert.deepEqual(await atBar(f), { status: 200, result: 'closed', ends: '22:15' });
  // Past midnight: Ends at 00:30 is the next morning.
  await saveGig(gig({ lastOrders: '00:30' }));
  at = Date.parse('2027-12-11T00:10:00Z');
  assert.equal((await atBar(f, at)).result, 'ok');
  // No Bar collab on this gig: the bar's scanner says so.
  await saveGig(gig({ drink: { mode: 'off' } }));
  at = T;
  assert.equal((await atBar(f)).result, 'off');
});

test('said on stage: the bar waits for the artist, then pours; the phones hear it', async () => {
  await saveGig(gig({ drink: { reveal: 'stage' } }));
  const f = await buy('p1', 7);
  await atDoor(f);
  assert.equal((await atBar(f)).result, 'wait');
  assert.equal((await call('GET', '/api/door/me', null, 'p1')).bar.said, null);
  const said = (await call('POST', '/api/admin/bar/say')).said;
  assert.ok(said);
  assert.equal((await call('POST', '/api/admin/bar/say')).said, said); // once
  assert.equal((await call('GET', '/api/door/me', null, 'p1')).bar.said, said);
  assert.equal((await atBar(f)).result, 'ok');
});

test('pours ≤ room tickets sold ≤ capacity; a refunded ticket loses its QR', async () => {
  // Sold ≤ capacity: a full room is refused before any payment.
  await saveGig(gig({ capacity: 2 }));
  const [f1, f2] = [await buy('p1', 8), await buy('p2', 9)];
  const full = await call('GET', '/api/door/ticket', null, 'p3');
  assert.equal(full.status, 400); // no blinded ticket sent: checked first
  const t3 = await ticketFrom(new Uint8Array(32).fill(10));
  const h = routes['GET /api/door/ticket'];
  const r = await h({ req: new Request('http://stage.test/api/door/ticket', { headers: { 'X-Blind': t3.B_, 'X-Pass': 'p3' } }), url: new URL('http://stage.test/api/door/ticket'), pass: 'p3', params: {} });
  assert.equal((await r.json()).error, 'sold_out');
  // Both in; then one refunded in full (its ticket row goes, as cardticket.js does): one ticket sold, so one pour.
  await atDoor(f1); await atDoor(f2);
  await run("DELETE FROM tickets WHERE pass = 'p2'"); await run("DELETE FROM blinded WHERE pass = 'p2'");
  const me2 = await call('GET', '/api/door/me', null, 'p2');
  assert.equal(me2.ticket, false);
  assert.equal(me2.sig, null); // the phone has nothing to draw its QR from
  assert.equal((await pour((await atBar(f2)).hold)).result, 'poured');
  assert.equal((await pour((await atBar(f1)).hold)).result, 'full'); // never more pours than room tickets sold
  assert.equal((await one('SELECT COUNT(*) AS n FROM pours')).n, 1);
});

test('Pour by hand: the fan’s door word, once they’re in, once', async () => {
  const f = await buy('p1', 11);
  const w = await call('POST', '/api/door/word', { proof: f.qr() });
  assert.equal(w.result, 'word');
  assert.equal((await call('POST', '/api/admin/bar/pour-word', { word: w.word })).result, 'door');
  assert.equal((await call('POST', '/api/admin/door/let-in', { word: w.word })).result, 'in');
  const bar = await call('GET', '/api/admin/bar');
  assert.deepEqual(bar.words.map((x) => [x.word, !!x.in_at, x.poured_at]), [[w.word, true, null]]);
  assert.equal((await call('POST', '/api/admin/bar/pour-word', { word: w.word.toLowerCase() })).result, 'poured');
  assert.equal((await call('POST', '/api/admin/bar/pour-word', { word: w.word })).result, 'already');
  assert.equal((await call('POST', '/api/admin/bar/pour-word', { word: 'NOPE-11' })).result, 'unknown');
});

test('the passes name the gig, and a new pass cancels the old', async () => {
  const c = await call('GET', '/api/bar/count');
  assert.deepEqual(c.gig, { artist: 'Longy', venue: 'The Fickle Pickle', date: '2027-12-10', doors: '19:30', ends: '23:00', reveal: 'door', collab: true });
  const { key } = await call('POST', '/api/admin/bar-link');
  assert.match(key, /^[0-9a-f]{32}$/);
  assert.notEqual(await kv.get('barPass'), key); // only its SHA-256 is kept
  assert.equal((await call('GET', '/api/admin/door-link')).bar, true);
});

test('once in, the same door word pours by hand; a screenshot gets no word', async () => {
  const f = await buy('p1', 12);
  await atDoor(f);
  assert.equal((await call('POST', '/api/door/word', { proof: f.qr(at - 45_000) })).result, 'already'); // stale: no word
  const w = await call('POST', '/api/door/word', { proof: f.qr() });
  assert.equal(w.result, 'word');
  assert.equal((await call('POST', '/api/door/word', { proof: f.qr() })).word, w.word); // the same word again
  assert.equal((await call('POST', '/api/admin/bar/pour-word', { word: w.word })).result, 'poured');
  await saveGig(gig({ drink: { mode: 'off' } }));
  assert.equal((await call('POST', '/api/door/word', { proof: f.qr() })).result, 'already'); // no Bar collab: in is in
});

// 8 Dec: gig 3's door switch could sit off under a Bar collab, so the bar had no QR to scan.
test('a ticket with a Bar collab always scans at the door', () => {
  assert.equal(clean({ ...blank(), ticket: { on: true }, door: { on: false }, drink: { mode: 'artist' } }).show.door.on, true);
  assert.equal(clean({ ...blank(), ticket: { on: true }, door: { on: false }, drink: { mode: 'off' } }).show.door.on, false);
  assert.equal(clean({ ...blank(), ticket: { on: false }, door: { on: false }, drink: { mode: 'artist' } }).show.door.on, false);
});
