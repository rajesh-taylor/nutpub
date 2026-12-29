// Free tickets (session wn15): a room ticket at no price, for a small free gig. The same blind-signed ticket as a paid one
// and the same door, with no mint, no card and no Stripe. Free by the artist's switch only, on a room only night with a
// max. capacity; one per browser (a speed bump, not a lock); never past the capacity; and no money words anywhere a fan
// or the door sees. Run: npm test
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { configure } from '../server/config.js';
import { useDb, kv, run, one } from '../server/db.js';
import { blank, clean, saveShow, currentShow, saveTemplate, loadTemplate, clearGig, publicShow } from '../server/shows.js';
import { serve, ticketFirst } from '../server/app.js';
import { ticketFrom, unblind, doorProof } from '../server/blind.js';
import { gigKey } from '../server/tickets.js';
import { stepAt } from '../server/totp.js';
import { keepGigLine } from '../server/closing.js';
import { cardTicketPence } from '../server/cardticket.js';
import { passJson } from '../server/wallet.js';
import { gwalletCard } from '../server/gwallet.js';
import { isFree, FREE_WORDS, EXPECT_MAX, expectOf, freeAfter, viewOf, waysOf, kindOf, chipsOf, homeLine, ticketSteps, nightIsOver, passkeyName, icsOf, SHOW_AT } from '../client/ticketview.js';
import { answersFor, sayFor, ANSWERS, SAY } from '../client/door-words.js';
import { qrArt } from '../client/qr-art.js';

const ADMIN = 'test-admin-key';
const day = (d) => new Date(Date.now() + d * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const env = () => ({ MINT_URL: 'https://mint.test', MINT_TEST: '1', ADMIN_KEY: ADMIN, SITE_URL: 'http://stage.test',
  ASSETS: { fetch: async (u) => new Response(readFileSync(`public${new URL(u.url || u).pathname}`, 'utf8')) } });
let realFetch; let outside;
beforeEach(() => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync('schema.sql', 'utf8'));
  useDb({ batch: (list) => Promise.all(list.map((st) => st.run())), prepare: (text) => ({ bind: (...args) => {
    const st = db.prepare(text);
    return { first: async () => st.get(...args) ?? null, all: async () => ({ results: st.all(...args) }), run: async () => { const r = st.run(...args); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; } };
  } }) });
  configure(env());
  realFetch = globalThis.fetch;
  outside = [];
  globalThis.fetch = async (u) => { outside.push(String(u.url || u)); throw new Error('nothing outside is asked'); };
});
afterEach(() => { globalThis.fetch = realFetch; });

// A small free gig tonight: room only, ten places, the door on by itself.
const gig = (over = {}) => ({ ...blank(), artist: 'Longy', page: 'longy', venue: 'The Fickle Pickle, 7 West Road', town: 'Westcliff-on-Sea', date: day(0),
  doors: '00:00', streams: '23:58', lastOrders: '23:59', capacity: 10, ...over,
  stream: { mode: 'off', ...over.stream }, ticket: { on: true, free: true, ...over.ticket } });
const call = async (method, path, { pass = '', body, admin = false } = {}) => {
  const res = await serve(new Request(`http://stage.test${path}`, { method, headers: { 'X-Pass': pass, ...(admin ? { 'X-Admin': ADMIN } : {}), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env());
  return { status: res.status, ...(await res.json().catch(() => ({}))) };
};
const newPass = async () => (await call('POST', '/api/pass')).pass;
const seedOf = (n) => { const s = new Uint8Array(32).fill(7); new DataView(s.buffer).setUint32(0, n); return s; };
const take = async (pass, n) => call('POST', '/api/door/free', { pass, body: { blind: (await ticketFrom(seedOf(n))).B_ } });
// The ticket on the phone, and the QR it shows now.
const qrOf = async (n, sig) => { const t = await ticketFrom(seedOf(n)); return doorProof(t, unblind(t, sig, (await gigKey()).pub), stepAt(Date.now())); };
const scan = async (proof) => call('POST', '/api/door/scan', { admin: true, body: { proof } });
const count = async (table) => (await one(`SELECT COUNT(*) AS n FROM ${table}`)).n;

// ---- What makes a ticket free.
test('free by the artist’s switch only: an empty price, or £0, is never free', () => {
  for (const ticket of [{ free: false }, { free: false, price: 0, fiat: 0 }, { free: undefined, price: null }, { free: 'yes' }, { free: 1 }]) {
    const { show, problems } = clean(gig({ ticket }));
    assert.equal(show.ticket.free, false, JSON.stringify(ticket));
    assert.ok(problems.includes('ticket.price'));
    assert.equal(isFree(show), false);
  }
  const { show, problems } = clean(gig());
  assert.equal(show.ticket.free, true);
  assert.deepEqual(problems, []);
  assert.equal(isFree(show), true);
  assert.equal(isFree(publicShow(show)), true); // the fan's page knows it too
  assert.equal(isFree(clean(blank()).show), false);
});

test('a free ticket has no price left behind, the door on, no Bar collab, and needs a max. capacity', () => {
  const { show } = clean(gig({ ticket: { price: 88900, fiat: 35, locked: true }, door: { on: false }, drink: { mode: 'artist' } }));
  assert.deepEqual([show.ticket.price, show.ticket.fiat, show.ticket.locked], [null, null, false]);
  assert.equal(show.door.on, true);
  assert.equal(show.drink.mode, 'off');
  assert.ok(clean(gig({ capacity: null })).problems.includes('capacity'));
  assert.ok(!clean(gig({ capacity: null, ticket: { free: false, price: 100 } })).problems.includes('capacity')); // a paid one may have no limit
});

test('room only nights: with any stream the switch doesn’t hold, so a free ticket never opens a paid stream', () => {
  for (const mode of ['ticket', 'pay', 'free']) assert.equal(clean(gig({ stream: { mode } })).show.ticket.free, false, mode);
  assert.equal(clean(gig({ ticket: { on: false } })).show.ticket.free, false); // no room tickets at all
});

// ---- Taken, scanned, refused the second time.
test('a free ticket is taken, scanned in, and refused the second time, with nothing outside asked', async () => {
  await saveShow(gig());
  const pass = await newPass();
  const got = await take(pass, 1);
  assert.equal(got.status, 200, JSON.stringify(got));
  assert.equal(got.in, true);
  const qr = await qrOf(1, got.sig);
  assert.equal((await scan(qr)).result, 'in');
  await run("UPDATE door_in SET at = ?", new Date(Date.now() - 60_000).toISOString()); // past the double scan's 30 s
  assert.equal((await scan(qr)).result, 'already');
  assert.deepEqual([await count('tickets'), await count('door_in'), await count('locked'), await count('card_tickets')], [1, 1, 0, 0]);
  assert.deepEqual(outside, []); // no mint, no Stripe
  const me = await call('GET', '/api/door/me', { pass });
  assert.deepEqual([me.ticket, me.ticketKind, me.ticketSats], [true, 'room', 0]);
  assert.match(me.code, /^[0-9a-f]{24}$/); // its wallet card
});

test('one per browser: asked again it’s the same ticket back; a new browser gets another (a speed bump, not a lock)', async () => {
  await saveShow(gig());
  const pass = await newPass();
  const first = await take(pass, 1);
  const again = await take(pass, 1); // the answer lost, pressed again
  assert.deepEqual(again.sig, first.sig);
  const other = await take(pass, 2); // the same browser with another ticket made: held already, never signed twice
  assert.equal(other.in, true);
  assert.equal(other.sig, undefined);
  assert.equal(await count('tickets'), 1);
  assert.equal(await count('blinded'), 1);
  assert.equal((await take(await newPass(), 3)).in, true); // what gets round it: a private window, another browser or phone
  assert.equal(await count('tickets'), 2);
});

test('a ticket kept but not signed (cut off half way) is signed when asked again', async () => {
  await saveShow(gig());
  const pass = await newPass();
  await take(pass, 1);
  await run('DELETE FROM blinded');
  const again = await take(pass, 1);
  assert.equal((await scan(await qrOf(1, again.sig))).result, 'in');
  assert.equal(await count('tickets'), 1);
});

test('never past the max. capacity, twenty browsers pressing at once', async () => {
  await saveShow(gig({ capacity: 3 }));
  const passes = []; for (let i = 0; i < 20; i++) passes.push(await newPass());
  const out = await Promise.all(passes.map((p, i) => take(p, i + 1)));
  assert.equal(out.filter((r) => r.in).length, 3);
  assert.equal(out.filter((r) => r.status === 409 && r.error === 'full' && r.detail === FREE_WORDS.full).length, 17);
  assert.equal(await count('tickets'), 3);
  assert.deepEqual(await call('GET', '/api/show/sold-out'), { status: 200, soldOut: true });
  await saveShow(gig({ capacity: 4 })); // the artist finds room for one more
  assert.equal((await take(await newPass(), 30)).in, true);
});

test('every other way in is shut: the 402, the card, a paid gig, a bad ticket, no pass', async () => {
  await saveShow(gig());
  const pass = await newPass();
  const sats = await call('GET', '/api/door/ticket', { pass });
  assert.equal(sats.status, 409);
  assert.equal(await count('tickets'), 0);
  assert.equal(cardTicketPence((await currentShow()).show, 'room'), null);
  assert.equal((await call('POST', '/api/card-ticket', { pass, body: { as: 'room', blind: (await ticketFrom(seedOf(1))).B_ } })).status, 409);
  assert.equal((await call('POST', '/api/door/free', { pass, body: { blind: 'nonsense' } })).status, 400);
  assert.equal((await call('POST', '/api/door/free', { pass })).status, 400);
  assert.equal((await take('not-a-pass', 1)).status, 403);
  await saveShow(gig({ ticket: { free: false, price: 88900, fiat: 35 } })); // none out yet, so it may change
  assert.equal((await take(pass, 1)).status, 409);
  await saveShow(gig({ capacity: null }));
  assert.equal((await take(pass, 1)).status, 409); // no max. capacity: not ready
  assert.equal(await count('tickets'), 0);
});

test('once the night is over, no more are given', async () => {
  await saveShow(gig());
  await kv.set('stage', 'closed');
  const late = await take(await newPass(), 1);
  assert.deepEqual([late.status, late.error], [409, 'over']);
  assert.equal(nightIsOver({ date: '2026-12-18' }, 'on', '2026-12-19T00:30'), false); // past midnight, still going
  assert.equal(nightIsOver({ date: '2026-12-18' }, 'on', '2026-12-19T06:00'), true);
  assert.equal(nightIsOver({ date: '2026-12-18' }, 'closed', '2026-12-18T22:00'), true);
  assert.equal(nightIsOver({ date: '2026-12-18' }, 'doors', '2026-12-18T22:00'), false);
  assert.equal(nightIsOver({ date: '' }, 'doors', '2026-12-18T22:00'), false);
});

// ---- Free or paid is fixed once a ticket is out.
test('a ticket out: free stays free and room only, paid stays paid, until the next gig', async () => {
  await saveShow(gig());
  await take(await newPass(), 1);
  await saveShow(gig({ ticket: { free: false, price: 88900, fiat: 35 }, stream: { mode: 'ticket' }, online: { price: 1000 } }));
  let { show } = await currentShow();
  assert.deepEqual([show.ticket.free, show.ticket.price, show.ticket.fiat, show.stream.mode], [true, null, null, 'off']);
  await saveTemplate('A paid night', gig({ ticket: { free: false, price: 88900, fiat: 35 } }));
  await loadTemplate('A paid night'); // a saved gig loaded over it
  assert.equal((await currentShow()).show.ticket.free, true);
  await clearGig(); // the next gig
  await saveShow(gig({ ticket: { free: false, price: 88900, fiat: 35 } }));
  assert.equal((await currentShow()).show.ticket.free, false);
  await run("INSERT INTO tickets (pass, sats, at, kind) VALUES ('paid1', 88900, 'x', 'room')");
  await saveShow(gig());
  ({ show } = await currentShow());
  assert.equal(show.ticket.free, false); // somebody paid: it can't turn free under them
});

// ---- The gig's link and the page.
test('the gig’s link stays on the ticket page all night and after, with a free ticket', async () => {
  const at = (q = '') => ({ url: new URL(`http://stage.test/longy${q}`), req: new Request(`http://stage.test/longy${q}`) });
  await saveShow(gig());
  for (const stage of ['doors', 'open', 'on', 'closed']) { await kv.set('stage', stage); assert.equal(await ticketFirst(at()), true, stage); }
  assert.equal(await ticketFirst(at('?live')), false); // a mod's link
});

test('the page’s views: get it, yours, all taken, over, not ready', () => {
  const { show } = clean(gig());
  assert.equal(kindOf(show), 'room');
  assert.equal(viewOf({ show, kind: 'room' }), 'buy');
  assert.equal(viewOf({ show, kind: 'room', door: { ticket: true, ticketKind: 'room' } }), 'bought');
  assert.equal(viewOf({ show, kind: 'room', door: { soldOut: true } }), 'soldout');
  assert.equal(viewOf({ show, kind: 'room', door: { ticket: true, ticketKind: 'room' }, over: true }), 'over');
  assert.equal(viewOf({ show: clean(gig({ capacity: null })).show, kind: 'room' }), 'notyet');
  assert.deepEqual(waysOf({ show, kind: 'room', cardOk: true }), { bitcoin: false, card: false });
  assert.equal(viewOf({ show: clean(gig({ ticket: { free: false, price: 100 } })).show, kind: 'room', over: true }), 'over'); // a paid page too, since fx04: nobody pays for a night that has been
});

test('no test strip on any page (fr01): a paid gig’s money says Demo by its price instead, a free one’s page says nothing', async () => {
  const html = async (p) => (await serve(new Request(`http://stage.test${p}`), env())).text();
  await saveShow(gig());
  for (const p of ['/longy', '/ticket', '/door.html', '/longy/poster']) assert.doesNotMatch(await html(p), /Test mint · Test sats/, p);
  assert.doesNotMatch(await html('/takings'), /Test mint · Test sats/);
  assert.equal((await call('GET', '/api/show')).testMoney, false);
  await saveShow(gig({ ticket: { free: false, price: 88900 } }));
  for (const p of ['/ticket', '/door.html']) assert.doesNotMatch(await html(p), /Test mint · Test sats/, p);
  assert.equal((await call('GET', '/api/show')).testMoney, true);
});

// ---- One scan (tp09, Rajesh 23 Dec): on a laptop, a button first and no QR; its press shows one QR, and that gives the
// ticket on the phone with nothing to press there.
test('one scan: a free ticket page’s QR asks for the ticket; a poster’s, and a paid page’s, only opens the page', async () => {
  await saveShow(gig());
  const qr = async (q) => (await serve(new Request(`http://stage.test/api/show/qr.svg${q}`), env(), {})).text();
  const plain = (svg) => svg.replace(/#[0-9a-f]{6}/g, '');
  assert.equal(plain(await qr('?to=ticket&get=1')), plain(qrArt('http://stage.test/ticket#get')));
  assert.equal(plain(await qr('?to=ticket')), plain(qrArt('http://stage.test/ticket')));
  assert.equal(plain(await qr('')), plain(qrArt('http://stage.test/longy')));
  await saveShow(gig({ ticket: { free: false, price: 88900 } }));
  assert.equal(plain(await qr('?to=ticket&get=1')), plain(qrArt('http://stage.test/ticket')));
});
test('a free ticket page starts with one press, the same on every screen, and no word of a QR', () => {
  assert.equal(FREE_WORDS.get, 'Get my ticket');
  assert.equal(freeAfter(true), 'Your ticket shows here. No email, no account.'); // a phone: it opens right there
  assert.equal(freeAfter(false), 'No email, no account.'); // a laptop: it won't, so it doesn't say so
  assert.doesNotMatch(FREE_WORDS.get + freeAfter(true) + freeAfter(false), /scan|QR|camera/i);
  const html = readFileSync('public/ticket.html', 'utf8');
  assert.match(html, /<div class="tp-scanme" id="tp-scanme"[^>]* hidden>/); // the words for the scan wait for the press
});
test('after the press on a laptop: what to do, what happens, and a way without a phone', () => {
  assert.deepEqual([FREE_WORDS.scan, FREE_WORDS.opens, FREE_WORDS.noPhone, FREE_WORDS.here], ['Not your ticket yet', 'Scan this QR with your phone. Your ticket opens there.', 'Don’t have your phone to hand?', 'Save it here for later']);
});

// ---- No money words, anywhere a fan or the door sees.
const MONEY = /£|\$|€|₿|\bsats?\b|\bbitcoin\b|\bpa(y|ys|id|ying|yment)\b|\bpric(e|es|ed)\b|\brefund|\bmoney\b|\bbuy(ing)?\b|\bbought\b|\bs(old|ell|ale)\b|\bcosts?\b|\bcharged?\b|\bcard\b|\bfee\b/i;
test('What to expect: the organiser’s own words, 120 letters at most, on one line, on free tickets only', async () => {
  assert.equal(EXPECT_MAX, 120);
  assert.equal(clean(gig({ description: 'x'.repeat(300) })).show.description.length, 120);
  const { show } = clean(gig({ description: '  Two short talks,\n\nthen   the bar.  ' }));
  assert.equal(show.description, 'Two short talks, then the bar.');
  assert.deepEqual([expectOf(show), publicShow(show).description], [show.description, show.description]);
  const paid = clean(gig({ description: 'Two short talks.', ticket: { free: false, price: 5000, fiat: 5 } })).show;
  assert.equal(paid.description, 'Two short talks.'); // still there if Free ticket goes back on
  assert.deepEqual([expectOf(paid), publicShow(paid).description, expectOf(clean(gig()).show)], ['', '', '']); // but no fan sees it
  const card = async (s) => JSON.stringify([passJson(s, 'a'.repeat(24), 'http://stage.test', false), await gwalletCard(s, 'a'.repeat(24), 'http://stage.test', '123')]);
  assert.equal((await card(show)).split('Two short talks').length, 3); // on both wallet cards
  assert.doesNotMatch(await card(paid), /Two short talks/);
  assert.equal(FREE_WORDS.expect, 'What to expect');
});

test('no money words on a free ticket: its page, its wallet cards, the door', async () => {
  const { show } = clean(gig({ description: 'A quiet one.' }));
  const said = [...Object.values(FREE_WORDS), ...chipsOf(show), homeLine(show, 'room', 'bought'), passkeyName(show, 'room'), ...Object.values(SHOW_AT), icsOf({ show, url: 'http://stage.test/longy' }),
    ...[{}, { saved: true }, { sealed: true }].flatMap((o) => ticketSteps({ show, kind: 'room', now: `${day(0)}T19:00`, ...o }).lines)];
  for (const t of said) assert.doesNotMatch(t, MONEY, t);
  const code = 'a'.repeat(24);
  for (const open of [false, true]) assert.doesNotMatch(JSON.stringify(passJson(show, code, 'http://stage.test', open)), MONEY);
  assert.doesNotMatch(JSON.stringify(await gwalletCard(show, code, 'http://stage.test', '123')), MONEY);
  for (const meetup of [false, true]) {
    for (const t of Object.values(sayFor(true, meetup))) assert.doesNotMatch(t.replace(/camera app/i, ''), MONEY, t);
    for (const a of Object.values(answersFor(true, meetup))) assert.doesNotMatch(`${a.word} ${a.line} ${a.next}`, MONEY);
  }
  assert.equal(answersFor(false), ANSWERS); // a paid gig's door is as it was
  assert.equal(sayFor(false), SAY);
  assert.deepEqual(Object.keys(sayFor(true)).sort(), Object.keys(SAY).sort());
  assert.deepEqual(Object.keys(answersFor(true)).sort(), Object.keys(ANSWERS).sort());
});

test('the server’s own answers carry no money words either', async () => {
  await saveShow(gig({ capacity: 1 }));
  const pass = await newPass();
  const got = await take(pass, 1);
  const all = [got, await take(await newPass(), 2), await call('GET', '/api/door/ticket', { pass: await newPass() })];
  await kv.set('stage', 'closed');
  all.push(await take(await newPass(), 3));
  for (const a of all) assert.doesNotMatch(String(a.detail || ''), MONEY);
});

// ---- Takings and Past gigs.
test('Takings counts free tickets and who came, with nothing taken; the gig’s line says free', async () => {
  await saveShow(gig());
  for (let i = 1; i <= 3; i++) { const g = await take(await newPass(), i); if (i < 3) await scan(await qrOf(i, g.sig)); }
  const t = await call('GET', '/api/admin/takings', { admin: true });
  assert.deepEqual([t.sold.room.count, t.sold.room.inside, t.sold.room.sats, t.sold.room.card], [3, 2, 0, 0]);
  assert.equal(t.locked.ticket.count, 0);
  const line = await keepGigLine();
  assert.deepEqual([line.tickets.room, line.tickets.inside, line.tickets.free, line.sats], [3, 2, true, 0]);
});
