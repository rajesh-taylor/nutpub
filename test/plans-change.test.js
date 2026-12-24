// Postpone and Cancel (mo36a, Rajesh 21 Dec): a free gig only; the artist only, with the passkey pressed again; tickets
// kept while a gig is postponed; 90 days, then it cancels itself; a cancel undone for 24 hours; the day counts (7 after it
// happened, 90 postponed, 30 cancelled or nobody said). The days are a test clock's (closeNights(at)). Run: npm test
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { configure } from '../server/config.js';
import { useDb, withStage, kv, run, one } from '../server/db.js';
import { blank, clean, saveShow, currentShow, nextGig, loadTemplate, saveTemplate } from '../server/shows.js';
import { postpone, cancel, undoCancel, undoPostpone, plansFor } from '../server/plans.js';
import { mountPlans } from '../server/plans.js';
import { closeNights } from '../server/closing.js';
import { serve } from '../server/app.js';
import { makeChallenge, b64u } from '../server/passkey.js';
import { ticketFrom, unblind, doorProof } from '../server/blind.js';
import { gigKey } from '../server/tickets.js';
import { stepAt } from '../server/totp.js';
import { calledNotice, insideWords, newsText, viewOf, chipsOf } from '../client/ticketview.js';
import { ANSWERS, answerOf, STATE_WORDS } from '../client/door-words.js';

const DAY = 86_400_000;
const ADMIN = 'test-admin-key';
const day = (d) => new Date(Date.now() + d * DAY).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const env = () => ({ MINT_URL: 'https://mint.test', MINT_TEST: '1', ADMIN_KEY: ADMIN, SITE_URL: 'http://stage.test',
  ASSETS: { fetch: async (u) => new Response(readFileSync(`public${new URL(u.url || u).pathname}`, 'utf8')) } });
const fake = (sqlite) => {
  const statement = (text, args = []) => ({ text, args, bind: (...a) => statement(text, a),
    first: async () => sqlite.prepare(text).get(...args) ?? null,
    all: async () => ({ results: sqlite.prepare(text).all(...args) }),
    run: async () => { const r = sqlite.prepare(text).run(...args); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; } });
  return { prepare: (text) => statement(text), batch: async (list) => { const out = []; for (const s of list) out.push(await s.run()); return out; } };
};
const fresh = () => { const db = new DatabaseSync(':memory:'); db.exec(readFileSync('schema.sql', 'utf8')); return db; };
let realFetch;
beforeEach(() => { useDb(fake(fresh())); configure(env()); realFetch = globalThis.fetch; globalThis.fetch = async () => { throw new Error('nothing outside is asked'); }; });
afterEach(() => { globalThis.fetch = realFetch; });

const gig = (over = {}) => ({ ...blank(), artist: 'Longy', page: 'longy', venue: 'The Fickle Pickle, 7 West Road', town: 'Westcliff-on-Sea', date: day(2),
  doors: '19:00', streams: '20:00', lastOrders: '23:00', capacity: 10, ...over, stream: { mode: 'off', ...over.stream }, ticket: { on: true, free: true, ...over.ticket } });
const call = async (method, path, { pass = '', body, admin = false } = {}) => {
  const res = await serve(new Request(`http://stage.test${path}`, { method, headers: { 'X-Pass': pass, ...(admin ? { 'X-Admin': ADMIN } : {}), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env());
  return { status: res.status, ...(await res.json().catch(() => ({}))) };
};
const seedOf = (n) => { const s = new Uint8Array(32).fill(7); new DataView(s.buffer).setUint32(0, n); return s; };
const take = async (n) => { const { pass } = await call('POST', '/api/pass'); return { pass, ...(await call('POST', '/api/door/free', { pass, body: { blind: (await ticketFrom(seedOf(n))).B_ } })) }; };
const scan = async (n, sig) => { const t = await ticketFrom(seedOf(n)); return call('POST', '/api/door/scan', { admin: true, body: { proof: doorProof(t, unblind(t, sig, (await gigKey()).pub), stepAt(Date.now())) } }); };
const count = async (t) => (await one(`SELECT COUNT(*) AS n FROM ${t}`)).n;
const called = async () => (await currentShow()).called;
const at0 = async () => Date.parse((await called()).at);

// ---- Postponed.
test('postponed: the tickets stay, the date goes, nobody new gets a ticket, and the door says so', async () => {
  await saveShow(gig());
  const mine = await take(1);
  await postpone(' The van’s broken down. ');
  const { show } = await currentShow();
  assert.equal(show.date, '');
  const c = await called();
  assert.deepEqual({ state: c.state, was: c.was, line: c.line }, { state: 'postponed', was: day(2), line: 'The van’s broken down.' });
  assert.equal(await count('tickets'), 1);
  const late = await take(2);
  assert.equal(late.status, 409); assert.equal(late.error, 'called');
  assert.equal((await scan(1, mine.sig)).result, 'postponed');
  assert.equal(await count('door_in'), 0);
  assert.equal((await call('GET', '/api/door/front')).called, 'postponed');
});

test('postponed and left 8 days, then 89: every ticket is still there', async () => {
  await saveShow(gig());
  await take(1); await take(2);
  await postpone('');
  const t = await at0();
  for (const d of [1, 3, 8, 40, 89]) await closeNights(t + d * DAY);
  assert.equal(await count('tickets'), 2);
  assert.equal((await called()).state, 'postponed');
});

test('a postpone is undone while the old date is still to come: the same date, tickets and all, no notice', async () => {
  await saveShow(gig());
  const mine = await take(1);
  await postpone('Van.');
  const c = await called(); const t = await at0();
  assert.equal(plansFor(c, t).undo, true);
  assert.equal(plansFor(c, t + 3 * DAY).undo, false);
  await assert.rejects(undoPostpone(t + 3 * DAY), /undone/);
  await undoPostpone(t + 1000);
  assert.equal((await currentShow()).show.date, day(2));
  assert.equal(await called(), null);
  const said = await scan(1, mine.sig); // two days early: the day it's for, and not used up
  assert.deepEqual([said.result, said.date, await count('door_in')], ['night', day(2), 0]);
  await assert.rejects(undoPostpone(), /undone/); // nothing to undo twice
});

test('a moved gig, postponed and undone, still says what it was before it moved', async () => {
  await saveShow(gig());
  await take(1);
  await saveShow(gig({ date: day(5) }));
  assert.equal((await called()).state, 'moved');
  await postpone('');
  await undoPostpone();
  const c = await called();
  assert.deepEqual([c.state, c.was, (await currentShow()).show.date], ['moved', day(2), day(5)]);
});

test('an open ticket page hears it: what it asks every few seconds says when the gig last changed', async () => {
  await saveShow(gig());
  const before = (await call('GET', '/api/stage')).updated;
  assert.equal(before, (await call('GET', '/api/show')).updated);
  await postpone('', Date.now() + 5000);
  const after = (await call('GET', '/api/stage')).updated;
  assert.ok(after && after !== before);
  await undoPostpone(Date.now() + 9000);
  assert.notEqual((await call('GET', '/api/stage')).updated, after);
});

test('90 days with no new date: it cancels itself, the notice goes up and the 30 days start then', async () => {
  await saveShow(gig());
  await take(1);
  await postpone('Back soon.');
  const t = await at0();
  await closeNights(t + 90 * DAY);
  const c = await called();
  assert.deepEqual({ state: c.state, auto: c.auto, was: c.was, line: c.line }, { state: 'cancelled', auto: true, was: day(2), line: '' });
  await assert.rejects(undoCancel(t + 90 * DAY + 1000), /undone/);
  await closeNights(t + 119 * DAY);
  assert.equal(await count('tickets'), 1);
  await closeNights(t + 121 * DAY);
  assert.equal(await count('tickets'), 0);
  assert.equal((await called()).state, 'cancelled'); // the notice stays for whoever looks
});

test('Plan gig: the last day for a new date, and the warning from day 60, then with 7 days left', async () => {
  await saveShow(gig());
  await postpone('');
  const t = await at0();
  const c = await called();
  assert.deepEqual([plansFor(c, t).warn, plansFor(c, t).days], [false, 90]);
  assert.equal(plansFor(c, t).by, new Date(t + 90 * DAY).toLocaleDateString('en-CA', { timeZone: 'Europe/London' }));
  assert.equal(plansFor(c, t + 59 * DAY).warn, false);
  assert.deepEqual([plansFor(c, t + 60 * DAY).warn, plansFor(c, t + 60 * DAY).days], [true, 30]);
  assert.equal(plansFor(c, t + 83 * DAY).days, 7);
});

test('a new date: the same tickets come in, and the page says what it was', async () => {
  await saveShow(gig());
  const mine = await take(1);
  await postpone('');
  await saveShow({ ...(await currentShow()).show, date: day(0), doors: '00:00', newDate: (await called()).at });
  const c = await called();
  assert.deepEqual({ state: c.state, was: c.was }, { state: 'moved', was: day(2) });
  assert.equal((await scan(1, mine.sig)).result, 'in');
});

test('an old Plan gig tab can’t put the old date back by itself', async () => {
  await saveShow(gig());
  const tab = (await currentShow()).show;
  await take(1);
  await postpone('');
  await saveShow({ ...tab, town: 'Leigh' });
  const { show } = await currentShow();
  assert.deepEqual([show.date, show.town, (await called()).state], ['', 'Leigh', 'postponed']);
  await saveTemplate('old', tab);
  await loadTemplate('old');
  assert.equal((await called()).state, 'postponed');
  await assert.rejects(saveShow({ ...tab, date: '0002-01-01', newDate: (await called()).at }), /passed/);
});

test('the same date set again: back on, with no notice', async () => {
  await saveShow(gig());
  await take(1);
  await postpone('');
  await saveShow({ ...(await currentShow()).show, date: day(2), newDate: (await called()).at });
  assert.equal(await called(), null);
});

// ---- Moved, with no Postpone pressed.
test('a date changed with tickets out: “Was …”, and typing a date leaves the first one there', async () => {
  await saveShow(gig());
  await saveShow(gig({ date: day(3) }));
  assert.equal(await called(), null); // nobody has a ticket: nothing to say
  await take(1);
  await saveShow(gig({ date: day(10) })); // 2, then 20, typed
  await saveShow(gig({ date: day(20) }));
  assert.equal((await called()).was, day(3));
  await saveShow(gig({ date: day(3) }));
  assert.equal(await called(), null);
});

test('called off with people already in, and moved the same evening: they come in again on the new night', async () => {
  await saveShow(gig({ date: day(0), doors: '00:00' }));
  const mine = await take(1);
  assert.equal((await scan(1, mine.sig)).result, 'in');
  await saveShow(gig({ date: day(20) }));
  assert.equal(await count('door_in'), 0);
  assert.equal(await count('tickets'), 1);
});

// ---- Cancelled.
test('cancelled: the ticket stops at the door, nobody new gets one, and the page and poster are told', async () => {
  await saveShow(gig({ date: day(0), doors: '00:00' }));
  const mine = await take(1);
  await cancel('I’ve lost my voice.');
  assert.equal((await scan(1, mine.sig)).result, 'cancelled');
  assert.equal((await take(2)).error, 'called');
  const seen = await call('GET', '/api/show');
  assert.deepEqual(seen.called, { state: 'cancelled', was: day(0), line: 'I’ve lost my voice.' }); // no times, no undo: the artist's
  assert.equal((await call('GET', '/api/door/front')).called, 'cancelled');
  assert.equal((await call('POST', '/api/admin/stage', { admin: true, body: { stage: 'open' } })).status, 409);
});

test('a cancel is undone for 24 hours, tickets and all; then it isn’t', async () => {
  await saveShow(gig({ date: day(0), doors: '00:00' }));
  const mine = await take(1);
  await cancel('');
  const t = await at0();
  await assert.rejects(undoCancel(t + DAY + 1), /undone/);
  await undoCancel(t + DAY - 1000);
  assert.equal(await called(), null);
  assert.equal((await scan(1, mine.sig)).result, 'in');
});

test('undone, a gig that was postponed is postponed again, its 90 days from the first day', async () => {
  await saveShow(gig());
  await postpone('Van.');
  const t = await at0();
  await cancel('');
  assert.equal((await called()).was, day(2));
  await undoCancel();
  assert.deepEqual([(await called()).state, (await called()).line, await at0()], ['postponed', 'Van.', t]);
});

test('postponed, 8 days on the test clock, then cancelled: kept 30 days from the cancel, then gone', async () => {
  await saveShow(gig());
  await take(1);
  await postpone('');
  const t = await at0();
  await closeNights(t + 8 * DAY);
  assert.equal(await count('tickets'), 1);
  await cancel('', t + 8 * DAY);
  await closeNights(t + 37 * DAY);
  assert.equal(await count('tickets'), 1);
  await closeNights(t + 39 * DAY);
  assert.equal(await count('tickets'), 0);
  assert.deepEqual(await kv.get('gigs', []), []); // not a past gig: it didn't happen
});

test('the next gig after a cancel: only when the artist says so, and the page still says the old night is off', async () => {
  await saveShow(gig());
  await take(1);
  await cancel('');
  await saveShow(gig({ date: day(30) }));
  assert.equal((await currentShow()).show.date, day(2)); // a date typed changes nothing
  assert.equal((await called()).state, 'cancelled');
  await nextGig();
  assert.equal(await count('tickets'), 0);
  assert.deepEqual([(await currentShow()).show.date, (await called()).state, (await called()).was], ['', 'next', day(2)]);
  await saveShow(gig({ date: day(30) }));
  assert.equal((await take(3)).in, true);
});

// ---- The day counts for a gig nobody postponed.
test('7 days after a gig that happened; 30 when nobody said', async () => {
  const night = async (setup) => {
    useDb(fake(fresh()));
    await saveShow(gig());
    await run("INSERT INTO tickets (pass, sats, at, kind) VALUES ('p', 0, 'x', 'room')");
    await run("UPDATE shows SET settings = json_set(settings, '$.date', ?) WHERE id = 'current'", day(-1));
    await setup();
    const t = Date.now();
    await closeNights(t);
    await closeNights(t + 8 * DAY);
    const at8 = await count('tickets');
    await closeNights(t + 31 * DAY);
    return [at8, await count('tickets')];
  };
  assert.deepEqual(await night(() => kv.set('stage', 'closed')), [0, 0]); // End night pressed
  assert.deepEqual(await night(() => run("INSERT INTO door_in (y, at) VALUES ('y', 'x')")), [0, 0]); // people came in
  assert.deepEqual(await night(() => {}), [1, 0]); // nobody said
});

// ---- Who may, and on what.
test('a free gig only, and not one that has ended', async () => {
  await saveShow(gig({ ticket: { free: false, price: 100 } }));
  await assert.rejects(postpone(''), /free/);
  await assert.rejects(cancel(''), /free/);
  await saveShow(gig());
  await kv.set('stage', 'closed');
  await assert.rejects(postpone(''), /over/);
  await assert.rejects(cancel(''), /over/);
  await kv.set('stage', 'doors');
  await postpone('');
  await saveShow({ ...gig({ ticket: { free: false, price: 100 } }) });
  assert.equal((await currentShow()).show.ticket.free, true); // free or paid is fixed while a gig is called off
});

test('the artist only, and their passkey pressed again on this very stage', async () => {
  const utf8 = new TextEncoder();
  const cat = (...p) => Uint8Array.from(p.flatMap((x) => [...x]));
  const sha = async (b) => new Uint8Array(await crypto.subtle.digest('SHA-256', b));
  const int = (b) => { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; b = b.slice(i); if (b[0] & 0x80) b = cat([0], b); return cat([2, b.length], b); };
  const made = async (id) => {
    const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    return { id, pub: b64u.enc(await crypto.subtle.exportKey('spki', k.publicKey)), press: async (challenge) => {
      const ad = cat(await sha(utf8.encode('thenutpub.com')), [0x1d], [0, 0, 0, 0]);
      const cd = b64u.enc(utf8.encode(JSON.stringify({ type: 'webauthn.get', challenge, origin: 'https://x7k2p9.thenutpub.com', crossOrigin: false })));
      const raw = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k.privateKey, cat(ad, await sha(b64u.dec(cd)))));
      const body = cat(int(raw.slice(0, 32)), int(raw.slice(32)));
      return { challenge, id, clientDataJSON: cd, authenticatorData: b64u.enc(ad), signature: b64u.enc(cat([0x30, body.length], body)) };
    } };
  };
  const mine = await made('cred-MINEmineMINEmine'); const crew = await made('cred-PRODUCERprod33');
  const front = fresh();
  for (const k of [mine, crew]) front.prepare("INSERT INTO artist_keys (id, name, pubkey, alg, synced, created, artist) VALUES (?, 'n', ?, -7, 1, '2026-12-01', ?)").run(k.id, k.pub, k.id);
  front.exec(`INSERT INTO key_stages (key, stage, role, created) VALUES ('${mine.id}', 'x7k2p9', 'artist', 'x'), ('${crew.id}', 'x7k2p9', 'producer', 'x')`);
  const stage = { id: 'x7k2p9', adminKey: 'setup-key', prefix: 'x7k2p9:', ...fake(fresh()) };
  const table = {};
  const route = (m, p, ...steps) => { table[`${m} ${p}`] = async (c) => { for (const s of steps) { const r = await s(c); if (r) return r; } }; };
  mountPlans(route, (c) => (c.req.headers.get('X-Admin') === 'setup-key' ? null : new Response('{}', { status: 403 })));
  const go = (path, body, key = 'setup-key') => withStage(stage, async () => {
    const req = new Request(`https://x7k2p9.thenutpub.com${path}`, { method: 'POST', headers: { 'X-Admin': key }, body: JSON.stringify(body) });
    const r = await table[`POST ${path}`]({ req, url: new URL(req.url), params: {}, env: { DB: fake(front) } });
    return { status: r.status, ...(await r.json()) };
  });
  const ch = () => withStage(stage, () => makeChallenge());
  await withStage(stage, () => saveShow(gig()));
  assert.equal((await go('/api/admin/postpone', { line: '' }, 'wrong')).status, 403);
  assert.equal((await go('/api/admin/postpone', { line: '' })).error, 'passkey_needed'); // the setup key alone
  const other = await ch();
  assert.equal((await go('/api/admin/cancel', { press: await crew.press(other) })).status, 403); // a producer's
  const once = await mine.press(await ch());
  const ok = await go('/api/admin/postpone', { line: 'Van.', press: once });
  assert.equal(ok.called.state, 'postponed');
  assert.equal((await go('/api/admin/cancel', { press: once })).status, 400); // the same press never twice
  assert.equal((await go('/api/admin/cancel', { press: await mine.press(await ch()) })).called.state, 'cancelled');
  assert.equal((await go('/api/admin/undo-cancel', { press: await mine.press(await ch()) })).called.state, 'postponed');
});

// ---- The words.
test('the notices: the artist’s line, what it means for the ticket, and not a word about money', () => {
  const show = { artist: 'Longy', date: '2027-01-08' };
  const c = calledNotice(show, { state: 'cancelled', was: '2026-12-22', line: 'Lost my voice.' });
  assert.deepEqual(c, { title: 'Cancelled', quote: 'Lost my voice.', line: '', small: '' });
  const p = calledNotice(show, { state: 'postponed', was: '2026-12-22', line: '' });
  assert.deepEqual([p.title, p.quote, p.line], ['Postponed', '', 'New date to follow. Keep your ticket: it will still work.']);
  const m = calledNotice(show, { state: 'moved', was: '2026-12-22' });
  assert.deepEqual([m.title, m.line], ['New date · Fri\u00a08\u00a0Jan', 'Was Tue 22 Dec. Your ticket still works.']);
  assert.match(p.small, /^No email is taken\. Check this page/);
  assert.equal(calledNotice(show, null), null);
  assert.equal(calledNotice(show, { state: 'next', was: '2026-12-22' }, { today: '2026-12-22' }).line, 'Tue 22 Dec isn’t happening.');
  assert.equal(calledNotice(show, { state: 'next', was: '2026-12-22' }, { today: '2026-12-23' }), null);
  // Nobody with a ticket: the same news, no ticket to talk about.
  assert.equal(calledNotice(show, { state: 'cancelled', was: '2026-12-22' }, { ticket: false }).line, '');
  assert.equal(calledNotice(show, { state: 'postponed', was: '2026-12-22' }, { ticket: false }).line, 'New date to follow.');
  for (const s of ['cancelled', 'postponed', 'moved']) {
    const news = newsText(show, { state: s, was: '2026-12-22', line: 'Sorry.' }, 'https://x.test/longy');
    assert.match(news, /Longy.*https:\/\/x\.test\/longy$/s);
    assert.doesNotMatch(JSON.stringify([calledNotice(show, { state: s, was: '2026-12-22', line: '' }), news]), /£|refund|money|paid|sats|\bwe\b/i);
  }
});

test('called off: no Get my ticket, whoever looks', () => {
  const show = clean(gig()).show;
  for (const state of ['postponed', 'cancelled']) {
    assert.equal(viewOf({ show, kind: 'room', called: { state } }), 'called');
    assert.equal(viewOf({ show, kind: 'room', called: { state }, door: { ticket: true, ticketKind: 'room' } }), 'bought');
  }
  assert.equal(viewOf({ show, kind: 'room', called: { state: 'moved' } }), 'buy');
});

test('the door’s own words for it', () => {
  assert.equal(answerOf('postponed'), 'postponed');
  assert.equal(answerOf('cancelled'), 'cancelled');
  assert.deepEqual([ANSWERS.postponed.word, ANSWERS.cancelled.word], ['Postponed', 'Cancelled']);
  assert.deepEqual([STATE_WORDS.postponed(), STATE_WORDS.cancelled()], ['Postponed', 'Cancelled']);
});

// ---- A meetup.
test('a meetup: its own welcome, and comments off when it’s ticked', async () => {
  assert.deepEqual(insideWords(clean(gig()).show), { big: 'Enjoy the\u00a0night.', small: '' });
  assert.deepEqual(insideWords(clean(gig({ meetup: true })).show), { big: 'Welcome in.', small: 'Say hello to someone new.' });
  const seen = (over = {}) => gig({ capacity: null, ticket: { free: false, price: 1000 }, stream: { mode: 'free' }, ...over }); // with a stream: comments have somewhere to go
  await saveShow(seen());
  assert.equal((await currentShow()).show.comments, true);
  await saveShow(seen({ meetup: true }));
  assert.deepEqual([(await currentShow()).show.meetup, (await currentShow()).show.comments], [true, false]);
  await saveShow(seen({ meetup: true, comments: true })); // turned on by the organiser: it stays
  assert.equal((await currentShow()).show.comments, true);
  await saveShow(gig({ comments: true })); // room only: no stream, no chat to comment in (tp09)
  assert.equal((await currentShow()).show.comments, false);
  assert.ok(chipsOf(clean(gig({ meetup: true })).show));
});
