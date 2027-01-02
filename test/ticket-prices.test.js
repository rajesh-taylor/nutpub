// Prices on Your ticket (or01c): the room's, watching at home's, Watch again and refunds, typed there in pounds. What's asked is what the
// page says; a gig from Plan gig opens there and is left as it is; the sats follow the pounds until the show is on, and never for
// somebody halfway through paying; what people hold a ticket for stays. Asked straight from the server, past the page. The mint and
// Stripe are stand-ins (no network). The page itself: test/my-ticket-page.test.js, scripts/my-ticket.js. Run: npm test
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { kit, people, gig, day, count, PEOPLE as P } from './stage-kit.js';
import { mint, artist, MINT } from './mint-kit.js';
import { kv, run, one } from '../server/db.js';
import { ticketFrom } from '../server/blind.js';
import { currentShow } from '../server/shows.js';
import { stateOf, FIELDS, orderOf, nextOf, paidFor } from '../client/myticket/steps.js';
import { feeLines } from '../client/myticket/money.js';

let k; let m; let s; let realFetch; let n = 0;
beforeEach(async () => {
  realFetch = globalThis.fetch;
  k = kit({ FEE_PERCENT: '10', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PUBLISHABLE_KEY: 'pk_test_x' });
  m = mint(); s = { pis: {}, n: 0 };
  mock.method(console, 'log', () => {}); mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-03-10T12:00:00Z') });
  globalThis.fetch = async (u, init = {}) => {
    const url = new URL(u?.url || u);
    if (url.origin === MINT) return m.fetch(u, init);
    if (url.hostname !== 'api.stripe.com') throw new Error(`asked ${url}`);
    const form = Object.fromEntries(new URLSearchParams(init.body || '')), [, , , id, act] = url.pathname.split('/');
    if (!id) { const pi = `pi_test${String(s.n += 1).padStart(8, '0')}`; s.pis[pi] = { id: pi, client_secret: `${pi}_s`, status: 'requires_payment_method', currency: 'gbp', amount: Number(form.amount), application_fee_amount: Number(form.application_fee_amount), metadata: {}, latest_charge: {} }; return Response.json(s.pis[pi]); }
    if (act === 'cancel') s.pis[id].status = 'canceled';
    return Response.json(s.pis[id]);
  };
  await k.on(async () => { await people(); for (const t of ['shows', 'places', 'locked', 'seen', 'live_paid', 'card_tickets']) await run(`DELETE FROM ${t}`); await kv.set('stripe', { account: 'acct_kats1', on: true }); });
  await rate(50_000);
  assert.equal((await k.call('PUT', '/api/admin/artist-key', P.artist, { pubkey: artist })).status, 200);
});
afterEach(() => { globalThis.fetch = realFetch; mock.timers.reset(); mock.restoreAll(); });

// £50,000 a bitcoin: £50 is 100,000 sats.
const later = (ms) => mock.timers.tick(ms);
const rate = (gbp) => { later(1000); return k.on(() => kv.set('rate', { gbp, usd: gbp, at: Date.now(), source: 'coingecko' })); };
const MIN = 60_000;
const SAID = ['who', 'name', 'when', 'price', 'home', 'pic'];
const ROOM = { kind: 'room', artist: 'Longy', date: '2027-03-19', streams: '20:00', lastOrders: '23:00', venue: 'The Fickle Pickle', capacity: 50, free: false, pounds: '50', said: SAID };
const AT_HOME = { pay: 'paid', whole: true, pounds: '10', minutes: false, each: '', again: true };
const BOTH = { ...ROOM, kind: 'both', watch: AT_HOME };
const type = (fields, who = P.artist) => k.call('PUT', '/api/admin/ticket', who, fields);
const open = (who = P.artist) => k.call('POST', '/api/admin/open', who);
const out = async (fields = ROOM) => { const t = await type(fields); assert.equal(t.status, 200, t.text); const r = await open(); assert.equal(r.status, 200, r.text); return r; };
const info = (who = P.artist) => k.call('GET', '/api/show', who);
const show = () => k.on(async () => (await currentShow()).show);
const planGig = async (change, who = P.artist) => { const it = structuredClone((await info(who)).show); return k.call('PUT', '/api/admin/show', who, change(it) || it); };
const stage = (v) => k.on(() => kv.set('stage', v));
const tickets = () => k.on(() => count('tickets'));
const fan = async () => {
  n += 1; const seed = new Uint8Array(32).fill(4); new DataView(seed.buffer).setUint32(0, n);
  const h = { 'X-Pass': (await k.call('POST', '/api/pass')).pass }, { B_ } = await ticketFrom(seed);
  const at = (as) => [`/api/door/ticket${as === 'home' ? '?as=home' : ''}`, { ...h, ...(as === 'home' ? {} : { 'X-Blind': B_ }) }];
  const me = { h, B_,
    ask: (as = 'room') => { const [u, x] = at(as); return k.call('GET', u, x); },
    send: (sats, as = 'room') => { const [u, x] = at(as); return k.call('GET', u, { ...x, 'X-Cashu': m.pay(sats) }); },
    buy: async (as) => { const a = await me.ask(as); return a.status === 402 ? { ...(await me.send(a.amount, as)), cost: a.amount } : a; },
    card: (pence, as = 'room') => k.call('POST', '/api/card-ticket', h, { as, blind: B_, pence }) };
  return me;
};

// ---- 1. Plan gig's gigs, opened here.
const DRINK = { drink: { mode: 'artist', reveal: 'stage', until: '22:00' } };
const THEIRS = {
  'free, in the room': { ticket: { on: true, free: true } },
  'a price': { ticket: { on: true, free: false, price: 90_000, fiat: 50 } },
  'its own sats, and a drink': { ticket: { on: true, free: false, price: 81_234, fiat: 50, locked: true }, ...DRINK },
  'sats, and no pounds': { ticket: { on: true, free: false, price: 777 } },
  'the room, and one price at home': { ticket: { on: true, free: false, price: 90_000, fiat: 50 }, stream: { mode: 'ticket' }, online: { price: 9001, fiat: 5, locked: false }, replay: { mode: 'on', price: 5000, fiat: 3, locked: true } },
  'both ways at home, free minutes': { ticket: { on: false, free: false }, stream: { mode: 'pay', whole: true, perMinute: 61, freeMinutes: 10 }, online: { price: 9001, fiat: 5, locked: true }, replay: { mode: 'on', price: null, fiat: null, locked: false } },
  'by the minute': { ticket: { on: true, free: false, price: 90_000, fiat: 50 }, stream: { mode: 'pay', perMinute: 61, freeMinutes: 3 }, online: { price: 9001, fiat: 5 } },
  'free at home': { ticket: { on: true, free: false, price: 90_000, fiat: 50 }, stream: { mode: 'free', perMinute: 20 }, online: { price: 44, fiat: null } },
};
const kept = () => k.on(async () => (await one("SELECT settings FROM shows WHERE id = 'current'")).settings);
test('1. a gig made on Plan gig opens here, on sale as it was, and saved again is the same to the letter', async () => {
  for (const [name, over] of Object.entries(THEIRS)) {
    await k.on(async () => { for (const t of ['shows', 'tickets', 'places']) await run(`DELETE FROM ${t}`); });
    const made = await k.call('PUT', '/api/admin/show', P.artist, gig({ date: day(5), goals: [{ label: 'Taxi fare', at: 5000 }, { label: '', at: null }], ...over }));
    assert.deepEqual(made.problems, [], name);
    const was = await kept();
    await rate(40_000); // and Bitcoin has moved since: these sats are Plan gig's
    const it = await info();
    assert.equal(it.draft, false, `${name}: on sale`);
    const S = stateOf(it);
    assert.equal(nextOf(S), nextOf({ ...S, said: [...S.said, 'pic'] }) === 'made' ? (S.said.includes('pic') ? 'made' : 'pic') : 'x', `${name}: every price is known here`);
    for (const f of Object.keys(FIELDS)) { const r = await type(FIELDS[f](S)); assert.equal(r.status, 200, `${name}, ${f}: ${r.text}`); assert.equal(await kept(), was, `${name}, ${f}`); }
    const all = await type(Object.assign({}, ...Object.values(FIELDS).map((f) => f(S))));
    assert.deepEqual([all.draft, all.making ?? null], [false, null], name);
    assert.equal(await kept(), was, `${name}, all at once`);
    const f = await fan();
    if (it.show.ticket.free) assert.equal((await k.call('POST', '/api/door/free', f.h, { blind: f.B_ })).in, true);
    else if (it.show.ticket.on) assert.equal((await f.ask()).amount, it.show.ticket.price, name);
  }
});

// ---- 2. What the page says it costs is what's taken.
test('2. the words about the fee are what the card and Bitcoin really take, to the penny, over many prices', async () => {
  const words = (x) => feeLines({ fee: 10, card: true, sats: true, ...x });
  assert.deepEqual(words(), ['The NutPub: 10%', 'Stripe, by card: from 1.5% + 20p', 'During the alpha tests, no NutPub fee on Bitcoin payments.']);
  assert.deepEqual(words({ card: false }), ['The NutPub: 10%', 'During the alpha tests, no NutPub fee on Bitcoin payments.'], 'by the minute is only ever Bitcoin');
  await type(ROOM);
  assert.equal((await info()).fee, 10, 'the page reads the 10 from the server');
  for (const pounds of ['1', '4.99', '7.50', '12.34', '15', '49.99', '50', '123.45', '499.99', '500']) {
    await k.on(async () => { for (const t of ['places', 'tickets', 'locked', 'seen']) await run(`DELETE FROM ${t}`); });
    await out({ ...ROOM, pounds });
    const pence = Math.round(Number(pounds) * 100), f = await fan();
    const c = await f.card(pence);
    assert.equal(c.pence, pence, `${pounds}: ${c.text}`);
    const pi = s.pis[c.id];
    assert.deepEqual([pi.amount, pi.application_fee_amount], [pence, Math.round(pence * 0.1)], `£${pounds} by card`);
    const g = await fan(), paid = await g.buy();
    assert.equal(paid.in, true, paid.text); assert.equal(paid.cost, pence * 20, `£${pounds} in sats`);
    assert.equal(await k.on(async () => (await one('SELECT SUM(sats) AS n FROM locked')).n), pence * 20, 'every sat is locked to the artist');
  }
});

// ---- 3. While the show's on.
test('3. no price goes up and nothing comes off sale while the show is on, from here or from Plan gig; down is fine', async () => {
  const WAYS = { ...BOTH, date: day(0), streams: '00:01', lastOrders: '23:59', watch: { ...AT_HOME, minutes: true, each: '300' } };
  const up = { room: { pounds: '51' }, whole: { watch: { ...WAYS.watch, pounds: '11' } }, minutes: { watch: { ...WAYS.watch, each: '301' } } };
  const off = { whole: { watch: { ...WAYS.watch, whole: false } }, minutes: { watch: { ...WAYS.watch, minutes: false } } };
  for (const at of ['open', 'on']) {
    await k.on(async () => { await run('DELETE FROM shows'); await run("DELETE FROM kv WHERE key IN ('making', 'pricesOn')"); });
    await stage('doors'); await rate(50_000); await out({ ...WAYS, streams: '20:00' }); await type({ streams: '00:01' }); await stage(at);
    const was = await kept();
    await rate(40_000); await info();
    assert.equal(await kept(), was, 'Bitcoin moves, and the show’s on: nothing does');
    for (const [name, x] of [...Object.entries(up), ...Object.entries(off)]) { const r = await type(x); assert.ok(r.status >= 400, `${at}, ${name}: ${r.text}`); assert.match(r.detail, /while the show is on/); assert.ok(r.dearer); assert.equal(await kept(), was); }
    for (const [path, v] of [['ticket.fiat', 51], ['ticket.price', 100_001], ['online.fiat', 11], ['stream.perMinute', 301]]) { const [a, b] = path.split('.'); const r = await planGig((x) => { x[a][b] = v; x[a].locked = true; }); assert.ok(r.status >= 400, `Plan gig ${path}: ${r.text}`); assert.equal(await kept(), was); }
    assert.equal((await type({ pounds: '40' })).status, 200);
    assert.deepEqual((({ price, fiat }) => [price, fiat])((await show()).ticket), [80_000, 40], 'down by as much as the pounds, at the show’s own price of a bitcoin');
    assert.equal((await type({ pounds: '50' })).status, 200, 'typed by mistake, and straight back');
    assert.equal((await show()).ticket.price, 100_000);
    await type({ pounds: '33.33' }); await type({ watch: { ...WAYS.watch, pounds: '9' } });
    later(3 * MIN);
    assert.ok((await type({ pounds: '34' })).status >= 400, 'it stays down');
    assert.deepEqual((({ price, fiat }) => [price, fiat])((await show()).replay), [18_000, 9], 'Watch again comes down with it');
    assert.equal((await type({ lastOrders: '23:58' })).status, 200);
  }
  // By the minute alone, Watch again is all its minutes: a later end never makes it dearer on the night.
  await k.on(async () => { await run('DELETE FROM shows'); await run("DELETE FROM kv WHERE key IN ('making', 'pricesOn')"); }); await stage('doors');
  await out({ ...WAYS, streams: '20:00', lastOrders: '22:00', watch: { ...WAYS.watch, whole: false } });
  assert.equal((await show()).replay.price, 36_000);
  await type({ streams: '00:01', lastOrders: '02:01' }); assert.equal((await show()).replay.price, 36_000);
  await stage('on');
  assert.equal((await type({ lastOrders: '03:01' })).status, 200); assert.equal((await show()).replay.price, 36_000);
  // One that isn't on sale yet has no show: its start may have gone by while it's typed.
  await k.on(async () => { await run('DELETE FROM shows'); await run("DELETE FROM kv WHERE key IN ('making', 'pricesOn')"); }); await stage('doors'); await rate(50_000);
  await type({ ...ROOM, date: day(0), streams: '00:01', pounds: '5' }); later(3 * MIN);
  assert.equal((await type({ pounds: '50' })).status, 200); assert.equal((await show()).ticket.price, 100_000);
});

// ---- 4. What stays, once somebody has a ticket.
const state = async () => { const x = await info(); return { room: x.show.ticket.on, mode: x.show.stream.mode, whole: x.show.online.fiat, again: x.show.replay.mode, refunds: x.refunds }; };
const AWAY = {
  'the room only': { kind: 'room' }, 'the room only, free': { kind: 'room', free: true }, 'Watch again off': { watch: { ...AT_HOME, again: false } },
  'free at home, so no Watch again': { watch: { ...AT_HOME, pay: 'free' } },
};
test('4. once a ticket is out, watching at home and Watch again stay, whoever asks and however', async () => {
  for (const as of ['room', 'home']) {
    await k.on(async () => { for (const t of ['shows', 'tickets', 'places', 'locked', 'seen', 'blinded']) await run(`DELETE FROM ${t}`); await run("DELETE FROM kv WHERE key IN ('making', 'gigKey', 'refunds')"); });
    await out(BOTH); const was = await state(); assert.deepEqual([was.room, was.mode, was.again], [true, 'ticket', 'on']);
    assert.equal((await (await fan()).buy(as)).in, true);
    for (const [name, x] of Object.entries(AWAY)) { await type(x); assert.deepEqual(await state(), was, `${as}: ${name}`); }
    for (const who of [P.artist, P.producer]) {
      await planGig((x) => { x.stream.mode = 'off'; }, who); assert.deepEqual(await state(), was, `${as}: Plan gig, no stream`);
      await planGig((x) => { x.stream.mode = 'free'; }, who); assert.deepEqual(await state(), was, `${as}: Plan gig, a free stream`);
      await planGig((x) => { x.replay.mode = 'off'; }, who); assert.deepEqual(await state(), was, `${as}: Plan gig, no replay`);
    }
    assert.equal((await type({ kind: 'home' })).show.ticket.on, as === 'room', 'the room goes only when nobody has a ticket for it');
    // More may be added, and a price is the next ticket's.
    if (as === 'home') { assert.equal((await type({ kind: 'both' })).show.ticket.on, true); }
    const more = await type({ pounds: '60', watch: { ...AT_HOME, minutes: true, each: '300' } });
    assert.deepEqual([more.show.ticket.fiat, more.show.stream.mode, more.show.stream.whole, more.show.stream.freeMinutes], [60, 'pay', true, null], more.text);
  }
});
test('4. and when it’s changed in the same moment somebody is buying', async () => {
  for (const as of ['room', 'home']) for (const [name, x] of Object.entries(AWAY)) for (const first of [0, 1]) {
    await k.on(async () => { for (const t of ['shows', 'tickets', 'places', 'locked', 'seen', 'blinded']) await run(`DELETE FROM ${t}`); await run("DELETE FROM kv WHERE key IN ('making', 'gigKey')"); });
    await out(BOTH); const was = await state(); const f = await fan(); const { amount } = await f.ask(as);
    const both = [() => type(x), () => f.send(amount, as)]; await Promise.all((first ? both.reverse() : both).map((go) => go()));
    if (await tickets()) assert.deepEqual(await state(), was, `${as}, ${name}: a ticket was sold`);
    else assert.fail(`${as}, ${name}: somebody who had been told the price was turned away`);
  }
});
test('4. refunds only get kinder than what the tickets were sold with, here and in Cellar', async () => {
  const set = (days) => type({ refunds: days ? { mode: 'until', days } : { mode: 'none' } });
  const cellar = (days) => k.call('POST', '/api/admin/refunds', P.artist, days ? { mode: 'until', days } : { mode: 'none' });
  const now = async () => { const { refunds: r } = await info(); return r.mode === 'none' ? 0 : r.days; };
  await out(ROOM); await set(7); await set(0); await set(3); assert.equal(await now(), 3, 'nobody has one: as the artist likes');
  await (await fan()).buy();
  for (const harsher of [0, 7]) { for (const go of [set, cellar]) { const r = await go(harsher); assert.ok(r.status >= 400, r.text); assert.match(r.detail, /kinder/); assert.equal(await now(), 3); } }
  assert.equal((await set(1)).status, 200); assert.equal(await now(), 1);
  assert.equal((await set(2)).status, 200, 'pressed by mistake, and nobody bought meanwhile'); assert.equal(await now(), 2);
  await (await fan()).buy();
  assert.ok((await cellar(3)).status >= 400, 'somebody bought with 2 days'); assert.equal(await now(), 2);
  await k.on(async () => { await run('DELETE FROM tickets'); await run('DELETE FROM places'); });
  // In the same moment as somebody buying.
  for (const first of [0, 1]) { await k.on(async () => { await run('DELETE FROM tickets'); await run('DELETE FROM places'); }); await set(1); const f = await fan(), { amount } = await f.ask(); const both = [() => set(0), () => f.send(amount)]; await Promise.all((first ? both.reverse() : both).map((go) => go())); if (await tickets()) assert.equal(await now(), 1); }
});

// ---- 5. Bitcoin's price moves.
test('5. the sats follow the pounds before the show; a small move changes nothing; Plan gig’s own sats never move', async () => {
  await out(BOTH);
  assert.deepEqual((({ ticket, online, replay }) => [ticket.price, online.price, replay.price, replay.fiat])(await show()), [100_000, 20_000, 20_000, 10]);
  await rate(40_000);
  assert.equal((await (await fan()).ask()).amount, 125_000, 'asked straight, with no page looked at first');
  assert.deepEqual((({ ticket, online, replay }) => [ticket.price, online.price, replay.price])((await info(P.stranger)).show), [125_000, 25_000, 25_000]);
  const at = (await info()).updated;
  await rate(40_200); await info(); assert.equal((await show()).ticket.price, 125_000, 'half a percent: not worth a new price on every page');
  assert.equal((await info()).updated, at);
  await rate(45_000); assert.notEqual((await info()).updated, at, 'an open page hears of a new one');
  // Saved again with the same pounds, or something else changed, here or on Plan gig: it goes on following.
  const old = (await info()).show;
  await type({ venue: 'The Last Perch' }); await type({ pounds: '50' }); await rate(50_000); await k.call('PUT', '/api/admin/show', P.artist, { ...old, town: 'Leeds' });
  assert.equal((await show()).ticket.price, 111_111); await info(); assert.equal((await show()).ticket.price, 100_000);
  // The artist's own sats, typed on Plan gig: theirs.
  await planGig((x) => { x.ticket.price = 70_000; x.ticket.locked = true; }); await rate(40_000); await info(); assert.equal((await show()).ticket.price, 70_000);
  assert.equal((await type({ pounds: '55' })).show.ticket.price, 137_500, 'a new price in pounds here follows again');
});
test('5. never while the show is on, by hand or by the clock, nor after it', async () => {
  for (const [at, more] of [['open', {}], ['on', {}], ['closed', {}], ['doors', { date: day(0), streams: '12:30' }]]) {
    await k.on(async () => { await run('DELETE FROM shows'); await run("DELETE FROM kv WHERE key = 'making'"); }); await stage('doors'); await rate(50_000);
    await out({ ...BOTH, ...more }); if (at === 'doors') later(31 * MIN); await stage(at);
    await rate(25_000); await info(); await (await fan()).ask();
    assert.deepEqual((({ ticket, online, replay }) => [ticket.price, online.price, replay.price])(await show()), [100_000, 20_000, 20_000], at);
  }
});
test('5. nor for somebody halfway through paying: the price they were told is the price they pay', async () => {
  for (const [as, old, dear] of [['room', 100_000, 125_000], ['home', 20_000, 25_000]]) {
    await k.on(async () => { for (const t of ['shows', 'tickets', 'places', 'locked', 'seen', 'blinded']) await run(`DELETE FROM ${t}`); await run("DELETE FROM kv WHERE key IN ('making', 'gigKey')"); });
    await rate(50_000); await out(BOTH);
    const f = await fan(), slow = await fan();
    assert.equal((await f.ask(as)).amount, old); assert.equal((await slow.ask(as)).amount, old);
    await rate(40_000); await info();
    assert.equal((await f.send(old, as)).in, true, 'told, then paid');
    later(20 * MIN); await rate(40_000);
    assert.equal((await (await fan()).ask(as)).amount, dear, 'somebody new');
    assert.equal((await slow.ask(as)).amount, old, 'their own wallet took 20 minutes: the same price');
    assert.equal((await slow.send(old, as)).in, true);
    const g = await fan(); await rate(50_000); await g.ask(as); await rate(40_000); later(61 * MIN); await rate(40_000);
    assert.equal((await g.ask(as)).amount, dear, 'an hour on, they’ve gone and come back');
    const h = await fan(); await h.ask(as); await rate(80_000); assert.equal((await h.ask(as)).amount, as === 'room' ? 62_500 : 12_500, 'less is always fine');
    const i = await fan(); await i.ask(as); await type(as === 'room' ? { pounds: '100' } : { watch: { ...AT_HOME, pounds: '20' } });
    assert.equal((await i.ask(as)).amount, as === 'room' ? 125_000 : 25_000, 'the artist’s own new price is the price');
  }
});
test('5. with no price for Bitcoin at all, nothing is made up: it can’t go on sale, and does once there is one', async () => {
  await k.on(() => run("DELETE FROM kv WHERE key = 'rate'"));
  const t = await type(ROOM); assert.deepEqual([t.status, t.show.ticket.fiat, t.show.ticket.price], [200, 50, null]);
  const r = await open(); assert.equal(r.status, 409); assert.equal(r.error, 'no_rate'); assert.match(r.detail, /again/);
  await rate(50_000); assert.equal((await open()).status, 200); assert.equal((await (await fan()).ask()).amount, 100_000);
  // On sale already: a new price waits, and it stays on sale at the one it has.
  await k.on(() => run("DELETE FROM kv WHERE key = 'rate'")); const was = await kept();
  const no = await type({ pounds: '60' }); assert.deepEqual([no.status, no.error], [409, 'no_rate']); assert.equal(await kept(), was); assert.equal((await info()).draft, false);
  assert.equal((await type({ venue: 'The Last Perch' })).status, 200); assert.equal((await (await fan()).ask()).amount, 100_000);
});

// ---- 6. A producer.
test('6. a producer sees the price and no other money, and can’t set one here, open it, or change who’s paid', async () => {
  await type(ROOM);
  await planGig((x) => { x.lightning = 'longy@example.com'; x.splits = [{ name: 'Drummer', percent: 10, lightning: 'd@example.com' }]; });
  for (const x of [{ pounds: '1' }, { watch: AT_HOME }, { refunds: { mode: 'until', days: 1 } }, { free: true }]) assert.equal((await type(x, P.producer)).status, 403);
  assert.equal((await open(P.producer)).status, 403);
  await open(); await (await fan()).buy();
  const r = await info(P.producer);
  assert.deepEqual([r.show.ticket.fiat, r.show.lightning, r.show.splits, r.making], [50, '', [], undefined]);
  assert.doesNotMatch(r.text, /longy@example|Drummer|d@example/);
  for (const path of ['/api/admin/takings', '/api/admin/refunds', '/api/admin/splits']) assert.ok([403, 404].includes((await k.call('GET', path, P.producer)).status), path);
  assert.equal((await k.call('POST', '/api/admin/refunds', P.producer, { mode: 'until', days: 1 })).status, 403);
  const mine = (await show());
  await k.call('PUT', '/api/admin/show', P.producer, { ...mine, lightning: 'pru@example.com', splits: [{ name: 'Pru', percent: 80, lightning: 'pru@example.com' }], town: 'Leeds' });
  const now = await show();
  assert.deepEqual([now.lightning, now.splits[0].name, now.town], ['longy@example.com', 'Drummer', 'Leeds']);
});

// ---- And what holds it until it's pressed.
test('priced or streamed and not put on sale yet: no ticket, no minute and no film, by any way in; pressed, it’s on sale', async () => {
  const now = { ...BOTH, date: day(0), streams: '00:01', lastOrders: '23:59', watch: { ...AT_HOME, minutes: true, each: '300' } };
  await type(now);
  const f = await fan();
  for (const as of ['room', 'home']) { assert.deepEqual((({ status, error }) => [status, error])(await f.ask(as)), [409, 'not_open']); assert.equal((await f.card(5000, as)).status, 409); }
  for (const path of ['/api/live/token', '/api/set/audio/0', '/api/set/video/0']) { const r = await k.call('GET', path, f.h); assert.ok([403, 409].includes(r.status), `${path} ${r.status} ${r.text}`); assert.equal(r.amount, undefined); }
  await type({ watch: { ...now.watch, pay: 'free' } });
  assert.equal((await k.call('GET', '/api/set/audio/0', f.h)).error, 'not_open', 'free to watch, and still not open');
  await type(now);
  assert.equal((await planGig((x) => { x.town = 'Leeds'; })).draft, true, 'saved on Plan gig: still held');
  assert.equal((await f.ask()).status, 409);
  const r = await open(); assert.equal(r.status, 200, r.text); assert.equal(r.draft, false);
  assert.equal((await f.ask()).status, 402); assert.equal((await f.ask('home')).status, 402);
});
test('it opens only whole, with the artist’s key made, and only at home needs no venue', async () => {
  await type({ ...ROOM, pounds: '' }); assert.deepEqual((await open()).problems, ['ticket.price']);
  await type({ ...BOTH, watch: { ...AT_HOME, pounds: '' } }); assert.deepEqual((await open()).problems, ['online.price']);
  await type({ ...BOTH, free: true, pounds: '' }); assert.deepEqual((await open()).problems, ['ticket.price'], 'a free room beside a stream waits for fr02');
  await type({ ...BOTH, lastOrders: '' }); assert.deepEqual((await open()).problems, ['streamEnds']);
  await k.on(() => run("DELETE FROM kv WHERE key = 'artistKey'")); await type(ROOM); const no = await open(); assert.deepEqual([no.status, no.error], [409, 'no_key']);
  await k.call('PUT', '/api/admin/artist-key', P.artist, { pubkey: artist });
  await type({ ...ROOM, kind: 'home', venue: '', watch: AT_HOME }); const home = await open(); assert.equal(home.status, 200, home.text);
  assert.deepEqual([home.show.ticket.on, home.show.stream.mode], [false, 'ticket']); assert.equal((await (await fan()).buy('home')).in, true);
  // Comments come with a stream, as on Plan gig: on for a gig, off for a meetup, and a tip first where it's free to watch.
  await k.on(async () => { await run('DELETE FROM shows'); await run('DELETE FROM tickets'); await run("DELETE FROM kv WHERE key = 'making'"); });
  await type({ ...ROOM, kind: 'room' }); assert.equal((await show()).comments, false);
  await type(BOTH); assert.deepEqual([(await show()).comments, (await show()).tipWords], [true, false]);
  await type({ watch: { ...AT_HOME, pay: 'free' } }); assert.equal((await show()).tipWords, true);
});
test('raw settings sent here are ignored: a price is pounds, and the sats are never the page’s to say', async () => {
  await type({ ...ROOM, ticket: { on: true, price: 1, fiat: 0.01 }, online: { price: 1 }, stream: { mode: 'free' }, replay: { mode: 'on' }, price: 1, fiat: 1, lightning: 'evil@example.com' });
  const x = await show(); assert.deepEqual([x.ticket.price, x.ticket.fiat, x.online.price, x.stream.mode, x.replay.mode, x.lightning], [100_000, 50, null, 'off', 'off', '']);
  for (const pounds of ['-5', 'abc', '1e3', '£5', ' ', null, {}, [5], '0', '0.001', 'NaN', 'Infinity']) { await type({ pounds: '50' }); const r = await type({ pounds }); assert.deepEqual([r.show.ticket.fiat, r.show.ticket.price], [null, null], JSON.stringify(pounds)); }
  assert.equal((await type({ pounds: '12,50' })).show.ticket.fiat, 12.5, 'a comma typed for the pence');
});
test('which questions a night asks, and when somebody pays', () => {
  const S = (x) => ({ said: [], kind: 'room', free: null, room: '', pay: '', whole: false, minutes: false, home: '', each: '', again: false, ...x });
  assert.deepEqual(orderOf(S({})), ['who', 'name', 'when', 'price', 'pic']);
  assert.deepEqual(orderOf(S({ kind: 'both' })), ['who', 'name', 'when', 'price', 'home', 'pic']);
  assert.deepEqual(orderOf(S({ kind: 'home' })), ['who', 'name', 'when', 'home', 'pic']);
  assert.deepEqual([S({ free: true }), S({ free: false, room: '5' }), S({ kind: 'home', pay: 'free' }), S({ kind: 'home', pay: 'paid' }), S({ kind: 'both', free: false, pay: 'free' })].map(paidFor), [false, true, false, true, true]);
});
