// What's kept with each Bitcoin payment, and about the night (session kp01): its pounds, the price and when that was read,
// room or home, and which gig it was for, so a receipt adds up a year on. A payment never waits for a price and is never
// refused for want of one. Numbers only: no name, no ticket. And a gig is over at 6am, or at End night. Run: npm test
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { getDecodedToken } from '@cashu/cashu-ts';
import { kit, people, gig, day, d1, storage, PEOPLE as P, STAGE, SETUP, blindOf, count } from './stage-kit.js';
import { mint, artist, KEYSET } from './mint-kit.js';
import { kv, run, one, all, addColumns, useDb, sqliteStage, withStage, d1Stage, ADDED_COLUMNS } from '../server/db.js';
import { settlePlaces, PAYING_MS } from '../server/places.js';
import { currentShow, saveShow, nextGig, gigOver } from '../server/shows.js';
import { closeNights } from '../server/closing.js';
import { gigKey } from '../server/tickets.js';
import { midnightAfter } from '../server/rules.js';

let k, m, n = 500;
const PRICE = 1000, GBP = 57_321;
beforeEach(() => { k = kit(); m = mint(); globalThis.fetch = m.fetch; console.log = () => {}; });
const open = async (over = {}, stage) => {
  await k.on(async () => { await people(gig({ ticket: { free: false, price: PRICE }, date: day(1), ...over })); for (const t of ['places', 'locked', 'seen', 'live_paid', 'replay_bought']) await run(`DELETE FROM ${t}`); if (stage) await kv.set('stage', stage); });
  assert.equal((await k.call('PUT', '/api/admin/artist-key', P.artist, { pubkey: artist })).status, 200);
};
const readAt = Date.now() - 12 * 60_000; // the price was read 12 minutes ago
const priced = (gbp = GBP, at = readAt) => k.on(() => kv.set('rate', { gbp, usd: 76_000, at, source: 'coingecko' }));
const phone = async (what = '') => {
  const pass = (await k.call('POST', '/api/pass')).pass, blind = await blindOf(n += 1);
  const h = { 'X-Pass': pass, ...(what ? {} : { 'X-Blind': blind }) }, url = `/api/door/ticket${what}`;
  const me = { pass, h, coins: null,
    ask: () => k.call('GET', url, h),
    name: async (sats) => { me.coins = m.coins(sats); return k.call('POST', '/api/door/ticket/place', h, { coins: me.coins.map(({ B_, ...c }) => c) }); },
    pay: () => k.call('GET', url, { ...h, 'X-Cashu': m.token(me.coins), 'X-Kept': '1' }),
    buy: async (sats = PRICE) => { assert.equal((await me.ask()).status, 402); assert.equal((await me.name(sats)).status, 200); assert.equal((await me.pay()).in, true); return me; },
    tip: (sats) => k.call('GET', `/api/tip/${sats}`, { 'X-Pass': pass, 'X-Cashu': m.pay(sats) }) };
  return me;
};
const rows = (what = '*') => k.on(() => all(`SELECT ${what} FROM locked ORDER BY id`));
const KEPT = 'kind, sats, pence, price, price_at, place, gift, gig';
const PIECE = { stream: { mode: 'pay', perMinute: 60 }, date: day(0), tip: { label: '', price: 21 } };

// First, as a price that couldn't be had isn't asked for again for a minute.
test('a price asked by one stage is kept by every stage that waited for it', async () => {
  const { getRate } = await import('../server/rate.js');
  const other = kit(); const both = [k, other];
  globalThis.fetch = async (u) => { if (!/coingecko/.test(String(u))) throw new Error('no'); await new Promise((ok) => setTimeout(ok, 20)); return Response.json({ bitcoin: { gbp: 61_000, usd: 80_000, eur: 70_000 } }); };
  await Promise.all(both.map((x) => x.on(() => getRate())));
  for (const x of both) assert.equal((await x.on(() => kv.get('rate')))?.gbp, 61_000);
});

test('no price to be had: the payment lands just as fast, its box empty, and the fixed price is never kept', async () => {
  await open(PIECE, 'on');
  let asked = 0; const giveUp = []; // no answer until it's told to give up, as the 4 seconds would
  globalThis.fetch = (u, o) => (/coingecko|mempool/.test(String(u?.url || u)) ? (asked += 1, new Promise((_, no) => { giveUp.push(no); })) : m.fetch(u, o)); // never answers
  const f = await phone();
  const t0 = performance.now();
  assert.equal((await k.call('GET', '/api/tip/21', { 'X-Pass': f.pass })).status, 402);
  assert.equal((await f.tip(21)).tipped, 21);
  assert.ok(performance.now() - t0 < 1500, 'nobody waited for it');
  const [r] = await rows(KEPT);
  assert.deepEqual([r.sats, r.pence, r.price, r.price_at, r.place], [21, null, null, null, 'home']);
  assert.ok(asked >= 1, 'but it was asked for, for the next one');
  for (let i = 0; i < 2; i += 1) { giveUp.splice(0).forEach((no) => no(new Error('timed out'))); await new Promise((ok) => setTimeout(ok, 5)); }
  await k.on(() => kv.set('rate', { gbp: 57_000, usd: 76_000, at: null, source: 'fixed' }));
  await f.tip(21);
  assert.equal((await rows('price'))[1].price, null, 'the fixed one');
});

test('every kind of payment keeps its pounds, the price, when that was read, room or home, and its gig', async () => {
  await open({ ...PIECE, capacity: 5, replay: { mode: 'on', price: 500, fiat: null, locked: false }, lastOrders: '23:59', streams: '00:00' }, 'on');
  await priced();
  const id = await k.on(async () => (await gigKey()).id);
  const inRoom = await (await phone()).buy(), atHome = await phone();
  assert.equal((await inRoom.tip(210)).tipped, 210);
  assert.equal((await atHome.tip(21)).tipped, 21);
  await k.call('GET', '/api/set/audio/0', { 'X-Pass': atHome.pass, 'X-Cashu': m.pay(10) }); // ten seconds
  // A Nutzap: the same tip, signed.
  const fan = generateSecretKey(), host = getPublicKey(generateSecretKey());
  await k.on(async () => {
    await kv.set('nutzapInfo', JSON.stringify({ pubkey: host, tags: [['pubkey', artist], ['relay', 'wss://relay.test'], ['mint', 'https://mint.test']] }));
    await run("INSERT INTO nostr (pass, pubkey, name, at) VALUES (?, ?, 'Fan', 'x')", inRoom.pass, getPublicKey(fan));
  });
  const token = m.pay(42);
  const event = finalizeEvent({ kind: 9321, created_at: Math.floor(Date.now() / 1000), content: 'cheers', tags: [['p', host], ['u', 'https://mint.test'], ...getDecodedToken(token, [KEYSET]).proofs.map((p) => ['proof', JSON.stringify({ secret: p.secret, C: p.C, amount: Number(p.amount) })])] }, fan);
  assert.equal((await k.call('POST', '/api/nutzap/42', { 'X-Pass': inRoom.pass, 'X-Cashu': token }, { event })).tipped, 42);
  // One whose phone went quiet: finished by the NutPub, later.
  const quiet = await phone(); await quiet.ask(); await quiet.name(PRICE); m.sign(quiet.coins);
  await k.on(() => run('UPDATE places SET until = until - ?', PAYING_MS + 1));
  await k.on(() => settlePlaces());
  // Watch again, after End night.
  assert.equal((await k.call('POST', '/api/admin/stage', P.artist, { stage: 'closed' })).status, 200);
  const later = await k.call('GET', '/api/replay/buy', { 'X-Pass': atHome.pass });
  assert.equal(later.status, 402);
  assert.equal((await k.call('GET', '/api/replay/buy', { 'X-Pass': atHome.pass, 'X-Cashu': m.pay(later.amount) })).bought, true);
  const got = await rows(KEPT);
  assert.deepEqual(got.map((r) => [r.kind, r.sats, r.place]), [['ticket', PRICE, 'room'], ['tip', 210, 'room'], ['tip', 21, 'home'], ['piece', 10, 'home'], ['tip', 42, 'room'], ['ticket', PRICE, 'room'], ['replay', later.amount, 'home']]);
  for (const r of got) {
    assert.ok(Math.abs(r.pence - (r.sats * GBP) / 1e6) < 0.001, `${r.kind}: ${r.pence}p`);
    assert.deepEqual([r.price, r.price_at, r.gift, r.gig], [GBP, new Date(readAt).toISOString(), null, id], r.kind);
  }
  assert.ok((await rows('at')).every((r) => Date.now() - Date.parse(r.at) < 60_000), 'and its own time');
});

test('watching at home with a Watch online ticket: home, for the ticket and the tip; one gig’s Watch again stays its own', async () => {
  await open({ ...PIECE, stream: { mode: 'ticket' }, online: { price: 500, fiat: null, locked: false }, replay: { mode: 'on', price: 500, fiat: null, locked: false }, streams: '00:00' }, 'on');
  await priced();
  const f = await (await phone('?as=home')).buy(500);
  await f.tip(21);
  assert.deepEqual((await rows('kind, place')).map((r) => [r.kind, r.place]), [['ticket', 'home'], ['tip', 'home']]);
  const first = (await rows('gig'))[0].gig;
  await k.call('POST', '/api/admin/stage', P.artist, { stage: 'closed' });
  assert.equal((await k.call('POST', '/api/admin/next-gig', P.artist, {})).status, 200); // the next gig is on sale; the last one still plays
  const g = await phone(), ask = await k.call('GET', '/api/replay/buy', { 'X-Pass': g.pass });
  assert.equal(ask.status, 402);
  await k.call('GET', '/api/replay/buy', { 'X-Pass': g.pass, 'X-Cashu': m.pay(ask.amount) });
  await g.tip(21);
  const now = await k.on(async () => (await gigKey()).id);
  assert.notEqual(now, first);
  assert.deepEqual((await rows('kind, gig')).slice(2).map((r) => [r.kind, r.gig]), [['replay', first], ['tip', now]]);
});

test('a payment finished after Finish gig is its own gig’s, and says so', async () => {
  await open({ capacity: 5, date: day(0) });
  await priced();
  const id = await k.on(async () => (await gigKey()).id);
  const a = await phone(); await a.ask(); await a.name(PRICE); m.sign(a.coins);
  await k.on(() => kv.set('stage', 'closed'));
  m.away = true;
  assert.equal((await k.call('POST', '/api/admin/next-gig', P.artist, {})).status, 200);
  m.away = false;
  await k.on(() => settlePlaces({ all: true }));
  assert.deepEqual((await rows('kind, place, gig')).map((r) => ({ ...r })), [{ kind: 'ticket', place: 'room', gig: id }]);
});

test('an old price keeps its own time', async () => {
  await open(PIECE, 'on');
  const at = Date.now() - 5 * 3_600_000;
  await priced(60_000, at);
  await (await phone()).tip(21);
  const [r] = await rows(KEPT);
  assert.deepEqual([r.price, r.price_at], [60_000, new Date(at).toISOString()]);
});

test('360 payments of 10 sats come to the same pounds as one of 3,600', async () => {
  const { kept } = await import('../server/gate.js');
  for (const gbp of [57_000, 57_321, 61_999.37, 74_113]) {
    const rate = { gbp, at: readAt };
    let sum = 0; for (let i = 0; i < 360; i += 1) sum += kept({ sats: 10, rate }).pence;
    assert.ok(Math.abs(sum - kept({ sats: 3600, rate }).pence) < 0.001, `${sum}p at £${gbp}`);
    assert.equal(Math.round(sum * 1000), Math.round(kept({ sats: 3600, rate }).pence * 1000));
  }
  assert.deepEqual(kept({ sats: 10, rate: null }), { pence: null, price: null, price_at: null, place: null, gift: null, gig: null });
  for (const gbp of [NaN, 0, '57000x', undefined]) assert.equal(kept({ sats: 10, rate: { gbp, at: readAt } }).price, null);
});

test('a paid one is never refused for a box that isn’t there, or a word that can’t be read', async () => {
  await open(PIECE, 'on');
  await priced();
  await k.on(() => run('ALTER TABLE locked DROP COLUMN pence'));
  const f = await phone();
  assert.equal((await f.tip(21)).tipped, 21);
  assert.equal((await rows()).length, 1);
  await k.on(() => run("UPDATE kv SET value = '{broken' WHERE key = 'rate'"));
  assert.equal((await f.tip(42)).tipped, 42);
  assert.deepEqual([(await rows()).length, await k.on(() => count('messages'))], [2, 2], 'and what it bought came with it');
});

// ---- Databases from before.
const OLD = readFileSync('schema.sql', 'utf8').replace(/CREATE TABLE IF NOT EXISTS locked \([\s\S]*?\n\);/, `CREATE TABLE IF NOT EXISTS locked (id INTEGER PRIMARY KEY, token TEXT NOT NULL, sats INTEGER NOT NULL,
  kind TEXT NOT NULL, pubkey TEXT NOT NULL, at TEXT NOT NULL, collected_at TEXT, collected_by TEXT);`).replace(/CREATE TABLE IF NOT EXISTS moves [\s\S]*?;/, '').replace(/CREATE TABLE IF NOT EXISTS moving [\s\S]*?;/, '');
test('an older stage and Longy’s own both take the new columns; older rows stay empty, and Takings opens', async () => {
  const SIX = ['pence', 'price', 'price_at', 'place', 'gift', 'gig'];
  assert.doesNotMatch(OLD, /price_at|CREATE TABLE IF NOT EXISTS mov(es|ing)/);
  // Longy's: D1, at the Worker's start.
  const db = new DatabaseSync(':memory:'); db.exec(OLD);
  db.exec("INSERT INTO locked (token, sats, kind, pubkey, at) VALUES ('t', 5, 'tip', 'a', '2026-12-01T00:00:00.000Z')");
  await addColumns(d1Stage(d1(db))); await addColumns(d1Stage(d1(db)));
  const has = (x) => x.prepare('PRAGMA table_info(locked)').all().map((r) => r.name);
  for (const c of SIX) assert.ok(has(db).includes(c), c);
  for (const t of ['moves', 'moving']) assert.ok(db.prepare(`PRAGMA table_info(${t})`).all().length, t);
  assert.deepEqual(SIX.map((c) => db.prepare(`SELECT ${c} AS v FROM locked`).get().v), Array(6).fill(null));
  // A stage: as stage.js wakes it.
  const st = storage(); st.sql.exec(OLD);
  st.db.exec("INSERT INTO locked (token, sats, kind, pubkey, at) VALUES ('t', 5, 'tip', 'a', '2026-12-01T00:00:00.000Z')");
  st.sql.exec(readFileSync('schema.sql', 'utf8'));
  for (const [table, column, type] of ADDED_COLUMNS) if (!st.db.prepare(`PRAGMA table_info(${table})`).all().some((r) => r.name === column)) st.sql.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  for (const c of SIX) assert.ok(has(st.db).includes(c), c);
  const stage = sqliteStage(st, { id: STAGE, adminKey: SETUP });
  await withStage(stage, async () => { await kv.set('nightStart', '2026-11-01T00:00:00.000Z'); await people(gig()); });
  for (const url of ['takings', 'locked', 'gigs', 'sold']) {
    const { serve } = await import('../server/app.js');
    const res = await withStage(stage, () => serve(new Request(`https://${STAGE}.thenutpub.com/api/admin/${url}`, { headers: P.artist }), k.env));
    assert.equal(res.status, 200, url);
  }
});

// ---- Over at 6am, or at End night.
const at = (t, iso) => t.mock.timers.setTime(Date.parse(iso));
const lateGig = { date: '2027-01-30', doors: '22:30', streams: '23:00', lastOrders: '03:00', capacity: 60 };
for (const [when, date, sunday] of [['winter', '2027-01-30', (h) => `2027-01-31T${h}:00Z`], ['summer', '2027-07-31', (h) => new Date(Date.parse(`2027-08-01T${h}:00Z`) - 3_600_000).toISOString()]]) {
  test(`11pm to 3am, in ${when}: not over at 00:10, 03:00 or 05:59, and the 4am clean-up leaves it alone; over at 6`, async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse(sunday('00:10')) });
    await k.on(async () => {
      await people(gig({ ...lateGig, date }));
      for (let i = 0; i < 5; i += 1) await run("INSERT INTO tickets (pass, sats, at, kind, code) VALUES (?, 0, 'x', 'room', ?)", `t${i}`, `c${i}`.padEnd(24, '0'));
    });
    const finish = () => k.call('POST', '/api/admin/next-gig', P.artist, {});
    for (const h of ['00:10', '03:00', '05:59']) {
      at(t, sunday(h));
      assert.equal((await finish()).status, 400, h);
      assert.equal((await k.call('GET', '/api/admin/sold', P.artist)).over, false, h);
      assert.equal((await k.call('GET', '/api/admin/takings', P.artist)).over, false, h);
      assert.equal(await k.on(async () => gigOver(await currentShow())), false, h); // the wallet card asks this
      assert.equal(await k.on(() => count('tickets')), 5, h);
    }
    const four = Date.parse(`${date === '2027-01-30' ? '2027-01-31' : '2027-08-01'}T04:00:00Z`); // the cron's own time, UTC
    t.mock.timers.setTime(four);
    await k.on(() => closeNights(four));
    assert.deepEqual([await k.on(() => count('tickets')), await k.on(() => kv.get('endedAt'))], [5, null]);
    t.mock.timers.setTime(four + 86_400_000);
    await k.on(() => closeNights(four + 86_400_000));
    assert.equal(await k.on(() => kv.get('endedAt')), midnightAfter(date), 'its days count from the same midnight as ever');
    at(t, sunday('06:00'));
    assert.equal((await finish()).status, 200);
    assert.equal(await k.on(() => count('tickets')), 0);
  });
}
test('End night at 1am: over there and then', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-31T01:00:00Z') });
  await k.on(async () => { await people(gig(lateGig)); await kv.set('stage', 'closed'); });
  assert.equal((await k.call('POST', '/api/admin/next-gig', P.artist, {})).status, 200);
});
test('a new date typed at 00:30 still asks whether the last gig happened, and moves nothing until it’s told', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-31T00:30:00Z') });
  await k.on(async () => { await people(gig(lateGig)); await run("INSERT INTO tickets (pass, sats, at, kind) VALUES ('t', 0, 'x', 'room')"); });
  const save = (more = {}) => k.on(() => saveShow({ ...gig(lateGig), date: '2027-02-27', ...more }));
  await assert.rejects(save(), (e) => { assert.deepEqual(e.extra, { happened: { was: '2027-01-30', sold: 1 } }); return true; });
  assert.deepEqual(await k.on(async () => [(await currentShow()).show.date, await count('tickets'), await kv.get('called', null)]), ['2027-01-30', 1, null]);
  await save({ happened: 'no' });
  assert.deepEqual(await k.on(async () => [(await currentShow()).show.date, await count('tickets')]), ['2027-02-27', 1]);
});

// ---- The receipt, the same before and after Finish gig; and the night's numbers.
const night = async (T = Date.parse('2027-03-06T19:00:00Z')) => {
  await people(gig({ ...lateGig, date: '2027-03-06', doors: '19:00', streams: '20:00', lastOrders: '23:00', ticket: { free: false, price: PRICE }, capacity: 60 }));
  for (const t of ['locked', 'card_tickets', 'door_in', 'door_log', 'moves']) await run(`DELETE FROM ${t}`);
  const iso = (min) => new Date(T + min * 60_000).toISOString();
  for (let i = 0; i < 52; i += 1) {
    const card = i >= 13;
    await run("INSERT INTO tickets (pass, sats, at, kind) VALUES (?, ?, ?, 'room')", `p${i}`, card ? 0 : PRICE, iso(-600));
    if (card) await run("INSERT INTO card_tickets (pi, pass, kind, pence, fee, stripe_fee, net, at) VALUES (?, ?, 'room', 1500, 150, 40, 1310, ?)", `pi_${i}`, `p${i}`, iso(-600));
    else await run("INSERT INTO locked (token, sats, kind, pubkey, at) VALUES ('t', ?, 'ticket', 'a', ?)", PRICE, iso(-600));
    if (i < 49) await run('INSERT INTO door_in (y, at) VALUES (?, ?)', `y${i}`, iso(Math.floor(i / 5) * 6 + 1)); // five every six minutes
  }
  for (const [i, kind, min] of [[1, 'out', 70], [2, 'out', 71], [3, 'back', 83], [4, 'undone', 84], [5, 'msg-help', 85]]) await run('INSERT INTO door_log (id, kind, at, who) VALUES (?, ?, ?, ?)', `l${i}`, kind, iso(min), 'Tom');
  await kv.set('stage', 'closed'); await kv.set('stageTimes', { on: iso(62), closed: iso(180) }); await kv.set('endedAt', iso(180));
  return T;
};
test('13 in Bitcoin, 39 by card, 49 in: “49 of 52”, and the receipt is the same before and after Finish gig', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-03-06T22:30:00Z') });
  await k.on(() => night());
  const { slipLines } = await import('../client/night/slip.js');
  const before = (await k.call('GET', '/api/admin/takings', P.artist)).line;
  assert.equal((await k.call('POST', '/api/admin/next-gig', P.artist, {})).status, 200);
  const [after] = JSON.parse((await k.call('GET', '/api/admin/gigs', P.artist)).text);
  const said = (g) => slipLines(g).map((l) => (Array.isArray(l) ? l.slice(0, 2).join(' | ') : l));
  assert.deepEqual(said(after), said(before));
  assert.ok(said(after).includes('Let in at the door | 49 of 52'), said(after).join('\n'));
  assert.ok(said(after).includes('13 × venue ticket | 13,000'));
  assert.ok(said(after).includes('39 × ticket by card | £585.00'));
});
test('the night’s numbers: how many were in and watching at home every five minutes, the doors; no name, no ticket', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-03-06T22:30:00Z') });
  await k.on(async () => { const T = await night(); for (const [min, watching] of [[60, 4], [65, 9], [75, 7]]) await kv.set(`seats:${T / 1000 + min * 60}`, watching); });
  const line = await k.on(async () => { await nextGig(); return (await kv.get('gigs'))[0]; });
  const { every, from, inside, home, doors } = line.night;
  assert.deepEqual([every, from], [5, '2027-03-06T19:00:00.000Z']);
  assert.deepEqual(inside.slice(0, 4), [0, 5, 10, 15]); // at 7pm, 7.05, 7.10 and 7.15: five came at 1, 7 and 13 minutes past
  assert.deepEqual([inside.at(60 / 5), inside.at(75 / 5), inside.at(-1)], [49, 47, 48]); // two went out, one came back
  assert.deepEqual([home.at(60 / 5), home.at(65 / 5), home.at(70 / 5), home.at(75 / 5)], [4, 9, 0, 7]);
  assert.equal(inside.length, home.length);
  assert.deepEqual(doors, { opened: '2027-03-06T19:00:00.000Z', closed: '2027-03-06T22:00:00.000Z' });
  assert.match(JSON.stringify(line.night).replace(/"(every|from|inside|home|doors|opened|closed|stage|on|open)":/g, ''), /^[\d\-T:.Z",{}[\]]*$/);
  assert.equal(await k.on(async () => (await one("SELECT COUNT(*) AS n FROM kv WHERE key LIKE 'seats:%'")).n), 0, 'gone with the night');
});
test('a free meetup has its numbers too; a gig nobody was let in to has none', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-03-06T22:30:00Z') });
  await k.on(async () => { await people(gig({ date: '2027-03-06', doors: '19:00' })); await run("INSERT INTO tickets (pass, sats, at, kind) VALUES ('p', 0, 'x', 'room')"); await run("INSERT INTO door_in (y, at) VALUES ('y', '2027-03-06T19:12:00.000Z')"); await kv.set('stage', 'closed'); });
  assert.deepEqual(await k.on(async () => { await nextGig(); return (await kv.get('gigs'))[0].night.inside; }), [0, 1]);
  await k.on(async () => { await people(gig({ date: '2027-03-06' })); await run("INSERT INTO tickets (pass, sats, at, kind) VALUES ('p', 0, 'x', 'room')"); await kv.set('stage', 'closed'); });
  assert.equal(await k.on(async () => { await nextGig(); return (await kv.get('gigs'))[0].night; }), null);
});
test('how many are watching at home is counted once every five minutes, as they watch', async () => {
  const { countSeats } = await import('../server/live.js');
  const T = 1_800_000_000 - (1_800_000_000 % 300);
  await k.on(async () => {
    await run('DELETE FROM watchers');
    for (let i = 0; i < 3; i += 1) await run('INSERT INTO watchers (pass, screen, until) VALUES (?, ?, ?)', `w${i}`, '', T + 90);
    await countSeats(T + 5);
    await run('INSERT INTO watchers (pass, screen, until) VALUES (?, ?, ?)', 'w9', '', T + 400);
    await countSeats(T + 100); // the same five minutes: counted already
    await countSeats(T + 305); // only one still there
    assert.deepEqual([await kv.get(`seats:${T}`), await kv.get(`seats:${T + 300}`)], [3, 1]);
  });
});

// ---- Each move of sats, as it happens.
test('a move is kept as it happens, once however often it’s sent, and the receipt adds them up', async () => {
  await open(PIECE, 'on');
  const id = 'a'.repeat(32), tell = (b, who = P.artist) => k.call('POST', '/api/admin/moves', who, b);
  for (const who of ['producer', 'mod', 'mainMod', 'stranger', 'fan', 'helper']) assert.ok([401, 403].includes((await tell({ id, sats: 5, fee: 0 }, P[who])).status), who);
  for (const bad of [{}, { id: 'x', sats: 5 }, { id, sats: 0 }, { id, sats: -4 }, { id, sats: 1.5 }, { id, sats: 5, fee: -1 }, { id, sats: 'lots' }]) assert.equal((await tell(bad)).status, 400, JSON.stringify(bad));
  for (let i = 0; i < 3; i += 1) assert.equal((await tell({ id, sats: 4000, fee: 12, at: Date.now() - 60_000 })).status, 200);
  assert.equal((await tell({ id: 'b'.repeat(32), sats: 500, fee: 3, at: Date.now() + 9e9, to: 'me@wallet.test' })).status, 200);
  const kept = await k.on(() => all('SELECT * FROM moves ORDER BY at'));
  assert.deepEqual(kept.map((r) => [r.sats, r.fee]), [[4000, 12], [500, 3]]);
  assert.ok(Date.parse(kept[1].at) <= Date.now(), 'never a time to come');
  assert.doesNotMatch(JSON.stringify(kept), /wallet/);
  assert.deepEqual((await k.call('GET', '/api/admin/takings', P.artist)).line.moved, { amount: 4500, fee: 15 });
});

// ---- How long it's all kept.
test('each payment stays until 7 days after Watch again ends, then goes; what isn’t collected stays', async () => {
  const DAY = 86_400_000, T = Date.parse('2026-11-20T23:00:00Z');
  const put = (token, gigId, at, taken = true) => run('INSERT INTO locked (token, sats, kind, pubkey, at, collected_at, gig) VALUES (?, 10, ?, ?, ?, ?, ?)', token, 'ticket', 'a', at, taken ? at : null, gigId);
  await k.on(async () => {
    await people(gig({ date: '2026-11-20', ticket: { free: false, price: PRICE } }));
    await run('DELETE FROM locked');
    const { id } = await gigKey();
    await kv.set('nightStart', '2026-10-01T00:00:00.000Z');
    await kv.set('stage', 'closed'); await kv.set('endedAt', new Date(T).toISOString());
    await kv.set('replay', { start: '', ended: new Date(T).toISOString(), until: new Date(T + 7 * DAY).toISOString(), recorded: false, deleted: null, gig: id });
    await put('early', id, '2026-10-03T10:00:00.000Z'); await put('open', id, '2026-11-20T21:00:00.000Z', false); await put('before kp01', null, '2026-10-03T10:00:00.000Z');
    await run("INSERT INTO tickets (pass, sats, at, kind) VALUES ('p', 10, 'x', 'room')");
    await run("INSERT INTO moves (id, at, sats, fee, gig) VALUES ('m', '2026-11-21T01:00:00.000Z', 10, 0, ?)", id);
    const left = async () => (await all('SELECT token FROM locked ORDER BY id')).map((r) => r.token);
    await nextGig(); // Finish gig the same night: three weeks of tickets sold ahead are still on the list
    for (const d of [1, 8, 13.9]) { await closeNights(T + d * DAY); assert.deepEqual([await left(), await count('moves')], [['early', 'open'], 1], `day ${d}`); }
    await closeNights(T + 14 * DAY + 1);
    assert.deepEqual([await left(), await count('moves')], [['open'], 0]);
  });
});
test('a move whose artist never came back: the mint’s numbers go after 30 days, never sooner', async () => {
  const DAY = 86_400_000, T = Date.parse('2026-11-20T23:00:00Z');
  await k.on(async () => {
    await run("INSERT INTO moving (one, id, at, gig, sats, fee, finger, parts) VALUES (1, 'a', ?, NULL, 10, 0, 'f', '[]')", T);
    await closeNights(T + 29.9 * DAY); assert.equal((await one('SELECT COUNT(*) AS n FROM moving')).n, 1);
    await closeNights(T + 30.1 * DAY); assert.equal((await one('SELECT COUNT(*) AS n FROM moving')).n, 0);
  });
});
test('nobody presses Finish gig: the list is still there on day 8, and gone after its time', async () => {
  const DAY = 86_400_000, T = Date.parse('2026-11-20T23:00:00Z');
  await k.on(async () => {
    await people(gig({ date: '2026-11-20', ticket: { free: false, price: PRICE } }));
    await run('DELETE FROM locked');
    const { id } = await gigKey();
    await kv.set('stage', 'closed'); await kv.set('endedAt', new Date(T).toISOString());
    await kv.set('replay', { start: '', ended: new Date(T).toISOString(), until: new Date(T + 7 * DAY).toISOString(), recorded: false, deleted: null, gig: id });
    await run("INSERT INTO tickets (pass, sats, at, kind) VALUES ('p', 10, 'x', 'room')");
    await run("INSERT INTO locked (token, sats, kind, pubkey, at, collected_at, gig) VALUES ('t', 10, 'ticket', 'a', '2026-11-19T10:00:00.000Z', 'x', ?)", id);
    await closeNights(T + 8 * DAY);
    assert.deepEqual([await count('tickets'), await count('locked')], [0, 1]);
    await closeNights(T + 14 * DAY + 1);
    assert.equal(await count('locked'), 0);
  });
});

test('no one but the artist can read any of it', async () => {
  await k.on(() => night());
  const id = await k.on(async () => (await gigKey()).id);
  for (const who of Object.keys(P).filter((w) => w !== 'artist')) for (const url of ['takings', 'locked', 'gigs']) {
    const r = await k.call('GET', `/api/admin/${url}`, P[who]);
    assert.ok([401, 403].includes(r.status), `${who} ${url}: ${r.status}`);
  }
  for (const url of ['/api/show', '/api/stage', '/api/tick', '/api/rate', '/api/health']) for (const who of ['stranger', 'producer', 'mod']) assert.doesNotMatch((await k.call('GET', url, P[who])).text, new RegExp(`"(price_at|moves|night|inside|keepUntil)":|${id}`), `${who} ${url}`);
});

// ---- Show Time keeps the phone awake.
test('Show Time asks the phone to stay awake, and again on coming back', async () => {
  const { stayAwake } = await import('../client/awake.js');
  const page = new EventTarget(); page.hidden = false; const win = new EventTarget(); const locks = [];
  let allow = false;
  const nav = { wakeLock: { request: async (what) => { assert.equal(what, 'screen'); if (!allow) throw new Error('a tap first'); const l = { released: false }; locks.push(l); return l; } } };
  const tick = () => new Promise((ok) => setTimeout(ok, 0));
  stayAwake({ page, win, nav }); await tick();
  assert.equal(locks.length, 0); // an iPhone says no until a tap
  allow = true; win.dispatchEvent(new Event('click')); await tick();
  assert.equal(locks.length, 1);
  win.dispatchEvent(new Event('click')); await tick();
  assert.equal(locks.length, 1, 'held: not asked again');
  page.hidden = true; locks[0].released = true; page.dispatchEvent(new Event('visibilitychange')); await tick();
  assert.equal(locks.length, 1, 'away: not asked');
  page.hidden = false; page.dispatchEvent(new Event('visibilitychange')); await tick();
  assert.equal(locks.length, 2, 'back: asked again');
  stayAwake({ page: new EventTarget(), win: new EventTarget(), nav: {} }); // a browser without it: nothing breaks
  assert.match(readFileSync('client/showtime.js', 'utf8'), /import \{ stayAwake \} from '\.\/awake\.js'[\s\S]*\nstayAwake\(\);/);
});

// ---- A meetup's Takings.
test('a meetup’s page has no recordings box and no noughts', async () => {
  const { freeTile, showRecordings } = await import('../client/night/slip.js');
  assert.equal(showRecordings({ stream: 'off', list: [] }), false);
  assert.equal(showRecordings({ stream: 'off', list: [{}] }), true, 'one from the last gig is still there to save');
  assert.equal(showRecordings({ stream: 'pay', list: [] }), true);
  assert.deepEqual(freeTile({ count: 31, inside: 28 }), { figure: '31', words: 'free tickets · 28 came in' });
  assert.deepEqual(freeTile({ count: 1, inside: 0 }), { figure: '1', words: 'free ticket' });
  for (const none of [undefined, {}, { count: 0, inside: 0 }]) { const t = freeTile(none); assert.doesNotMatch(`${t.figure} ${t.words}`, /0/); }
});
test('the Privacy page says what’s kept, and for how long, as the clean-up does it', () => {
  const page = readFileSync('public/privacy.html', 'utf8');
  assert.match(page, /<td>Each Bitcoin payment: how much, when and what for\. No name<\/td><td>Up to 14 days after the gig<\/td>/);
  assert.match(page, /<td>How many tickets sold, how many people were in or watching, and what the gig took, as totals<\/td><td>Kept<\/td>/);
});
