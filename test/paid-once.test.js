// A Bitcoin payment on the server's side (session fx04): paid once, never twice, never lost, whatever the signal does. The
// last place is sold once; nobody pays for a night that has been; whoever is refused is refused before their wallet pays.
// Run: npm test
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { kit, people, gig, day, PEOPLE as P, blindOf, count } from './stage-kit.js';
import { mint, artist } from './mint-kit.js';
import { kv, run, one, all } from '../server/db.js';
import { roomFull, settlePlaces, ASKED_MS, PAYING_MS } from '../server/places.js';
import { currentShow, saveShow } from '../server/shows.js';
import { closeNights } from '../server/closing.js';
import { onStripeEvent } from '../server/stripe-events.js';

let k, m, n = 0;
const PRICE = 1000;
beforeEach(async () => {
  k = kit(); m = mint(); globalThis.fetch = m.fetch; console.log = () => {};
});
const open = async (over = {}, stage) => {
  await k.on(async () => { await people(gig({ ticket: { free: false, price: PRICE }, date: day(1), ...over })); for (const t of ['places', 'locked', 'seen', 'live_paid', 'replay_bought']) await run(`DELETE FROM ${t}`); if (stage) await kv.set('stage', stage); });
  assert.equal((await k.call('PUT', '/api/admin/artist-key', P.artist, { pubkey: artist })).status, 200);
};
// A fan's phone, a step at a time.
const phone = async (what = '') => {
  const pass = (await k.call('POST', '/api/pass')).pass, blind = await blindOf(n += 1);
  const h = { 'X-Pass': pass, ...(what ? {} : { 'X-Blind': blind }) }, url = `/api/door/ticket${what}`;
  const me = { pass, h, coins: null,
    ask: () => k.call('GET', url, h),
    name: async (sats = PRICE, not) => { me.coins = m.coins(sats); return k.call('POST', '/api/door/ticket/place', h, { coins: me.coins.map(({ B_, ...c }) => c), not }); },
    free: (not) => k.call('POST', '/api/door/ticket/place', h, { not }),
    pay: () => k.call('GET', url, { ...h, 'X-Cashu': m.token(me.coins), 'X-Kept': '1' }),
    has: () => k.call('GET', '/api/door/me', h) };
  return me;
};
const all4 = (what) => k.on(async () => { const out = {}; for (const t of what.split(' ')) out[t] = await count(t); return out; });
const later = (ms) => k.on(() => run('UPDATE places SET until = until - ?', ms));

test('the last place is sold once, however many pay at the same moment, and nobody else’s wallet pays', async () => {
  await open({ capacity: 1 });
  m.slow = 20;
  const phones = []; for (let i = 0; i < 6; i += 1) phones.push(await phone());
  const out = await Promise.all(phones.map(async (f) => { // side by side, step for step
    const a = await f.ask();
    if (a.status !== 402) return a.error;
    assert.equal((await f.name()).status, 200);
    return (await f.pay()).in === true ? 'in' : 'paid and refused';
  }));
  assert.deepEqual(out.sort(), ['in', ...Array(5).fill('sold_out')].sort());
  assert.deepEqual(await all4('tickets locked places'), { tickets: 1, locked: 1, places: 0 });
});
test('a page from before today, whose wallet pays without a word first: the last place is still sold once', async () => {
  await open({ capacity: 1 });
  const [a, b] = [await phone(), await phone()];
  assert.equal((await a.ask()).status, 402);
  assert.equal((await b.ask()).error, 'sold_out');
  for (const f of [a, b]) f.coins = m.coins(PRICE);
  const [x, y] = await Promise.all([a.pay(), b.pay()]);
  assert.equal(x.in, true); assert.equal(y.error, 'sold_out');
  assert.deepEqual(await all4('tickets locked'), { tickets: 1, locked: 1 }, 'the one refused was taken nothing from');
});
test('a place is kept for whoever was asked for the price: two minutes, and no longer', async () => {
  await open({ capacity: 1 });
  const [a, b] = [await phone(), await phone()];
  assert.equal((await a.ask()).status, 402);
  assert.equal((await b.ask()).error, 'sold_out');
  assert.equal((await k.call('GET', '/api/show/sold-out')).soldOut, true);
  await later(ASKED_MS + 1);
  assert.equal((await b.ask()).status, 402);
  assert.equal((await a.name()).error, 'ask_again', 'too late: its wallet isn’t asked to pay');
  assert.equal((await a.ask()).error, 'sold_out');
});
test('once its coins are named the place goes to nobody else until the mint has said', async () => {
  await open({ capacity: 1 });
  const [a, b] = [await phone(), await phone()];
  await a.ask(); assert.equal((await a.name()).until, PAYING_MS);
  await later(PAYING_MS + 1);
  m.away = true;
  assert.equal((await b.ask()).error, 'sold_out', 'the mint can’t say: still kept');
  m.away = false; await later(60_000);
  assert.equal((await b.ask()).status, 402, 'the mint never made them: free again');
  assert.equal((await a.has()).ticket, false);
});
test('paid, and the phone never heard of again: its ticket is made all the same, once, and is there when it comes back', async () => {
  await open({ capacity: 1 });
  const [a, b] = [await phone(), await phone()];
  await a.ask(); await a.name(); m.sign(a.coins); // the mint made them; the signal went
  await later(PAYING_MS + 1);
  assert.equal((await b.ask()).error, 'sold_out');
  assert.equal((await a.has()).ticket, true);
  const back = await a.pay();
  assert.equal(back.in, true); assert.ok(back.sig, 'with its signature');
  assert.deepEqual(await all4('tickets locked blinded places'), { tickets: 1, locked: 1, blinded: 1, places: 0 });
});
test('back sooner, before the NutPub has asked the mint: the same payment, one ticket', async () => {
  await open({ capacity: 1 });
  const a = await phone();
  await a.ask(); await a.name(); m.sign(a.coins);
  assert.equal((await a.ask()).in, true, 'asked for the price again, it’s told it’s in: nothing to pay');
  assert.equal((await a.pay()).in, true);
  assert.equal((await a.pay()).in, true);
  assert.deepEqual(await all4('tickets locked'), { tickets: 1, locked: 1 });
});
test('the same payment ten times at once: taken once', async () => {
  await open({ capacity: 5 });
  const a = await phone(); await a.ask(); await a.name();
  const out = await Promise.all(Array.from({ length: 10 }, () => a.pay()));
  assert.ok(out.every((o) => o.in === true || o.error === 'reused'), JSON.stringify(out.map((o) => o.error || 'in')));
  assert.deepEqual(await all4('tickets locked'), { tickets: 1, locked: 1 });
});
test('a phone that never paid gives its place back at once, and may buy again', async () => {
  await open({ capacity: 1 });
  const [a, b] = [await phone(), await phone()];
  await a.ask(); await a.name(); const first = a.coins[0].secret;
  assert.equal((await b.ask()).error, 'sold_out');
  assert.equal((await a.name()).error, 'paying', 'other coins, and not a word about the first ones: one payment at a time');
  assert.equal((await a.name(PRICE, first)).status, 200, 'the first were never made: these instead');
  assert.equal((await a.free(a.coins[0].secret)).status, 200);
  assert.equal((await b.ask()).status, 402);
});
test('only a payment for this ticket is named: its price, locked to the artist, this mint’s, each coin once', async () => {
  await open({ capacity: 3 });
  const a = await phone(); await a.ask();
  const say = (coins) => k.call('POST', '/api/door/ticket/place', a.h, { coins });
  const good = () => m.coins(PRICE).map(({ B_, ...c }) => c);
  const other = m.coins(PRICE, '02'.padEnd(66, 'a')).map(({ B_, ...c }) => c);
  for (const [why, coins] of Object.entries({ less: good().slice(1), more: [...good(), ...good()], other, twice: [...good(), good()[0]].map((c, i, l) => (i === l.length - 1 ? l[0] : c)), mint: good().map((c) => ({ ...c, id: '00ffffffffffffff' })), r: good().map((c) => ({ ...c, r: '0'.repeat(64) })), junk: [{}], text: 'x' })) assert.equal((await say(coins)).error, 'bad_coins', why);
  assert.equal((await say(good())).status, 200);
});
test('nobody pays for a ticket once the night has ended, its date has gone, or it was called off', async () => {
  for (const what of ['', '?as=home']) {
    const sale = { capacity: 5, stream: { mode: 'ticket' }, online: { price: 500, fiat: null, locked: false } };
    await open({ ...sale, date: day(-3) });
    assert.equal((await (await phone(what)).ask()).error, 'over', `date gone${what}`);
    await open({ ...sale, date: day(0) }, 'closed');
    assert.equal((await (await phone(what)).ask()).error, 'over', `ended${what}`);
    await open(sale); await k.on(() => kv.set('called', { state: 'cancelled', at: Date.now(), was: {} }));
    assert.equal((await (await phone(what)).ask()).error, 'called', `cancelled${what}`);
  }
});
test('paid just before the night ended, heard of just after: the ticket is given, never the sats kept for nothing', async () => {
  await open({ capacity: 5, date: day(0) });
  const a = await phone(); await a.ask(); await a.name(); m.sign(a.coins);
  await k.on(() => kv.set('stage', 'closed'));
  assert.equal((await a.pay()).in, true);
});
test('Finish gig in the middle of a payment: the sats are the artist’s, and no ticket is left on the next gig', async () => {
  await open({ capacity: 5, date: day(-1) }, 'closed');
  const a = await phone();
  await k.on(async () => { await kv.set('stage', 'doors'); await saveShow({ ...(await currentShow()).show, date: day(0) }); });
  await a.ask(); await a.name(); m.sign(a.coins);
  await k.on(() => kv.set('stage', 'closed'));
  m.away = true;
  assert.equal((await k.call('POST', '/api/admin/next-gig', P.artist, {})).status, 200);
  m.away = false;
  assert.deepEqual(await all4('tickets places locked'), { tickets: 0, places: 1, locked: 0 }, 'the mint was away: it waits');
  await k.on(() => settlePlaces({ all: true }));
  assert.deepEqual(await all4('tickets places locked'), { tickets: 0, places: 0, locked: 1 });
  assert.equal((await a.has()).ticket, false);
});
test('the daily tidying settles whoever went quiet, and drops places nobody paid for', async () => {
  await open({ capacity: 5 });
  const [a, b] = [await phone(), await phone()];
  await a.ask(); await a.name(); m.sign(a.coins); await b.ask();
  await later(PAYING_MS + 1);
  await k.on(() => closeNights());
  assert.deepEqual(await all4('tickets places locked'), { tickets: 1, places: 0, locked: 1 });
});

test('what a payment buys and the payment are kept together, or neither: ticket, tip, minute, replay', async () => {
  await open({ capacity: 5, stream: { mode: 'off' }, tip: { label: '', price: 21 } }, 'on');
  const f = await phone();
  for (const [table, url, sats] of [['messages', '/api/tip/21', 21], ['tips', '/api/tip/21', 21], ['tickets', '/api/door/ticket', PRICE]]) {
    if (table === 'tickets') { await f.ask(); await f.name(); }
    await k.on(() => run(`CREATE TRIGGER broken BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT, 'disk'); END`));
    const coins = table === 'tickets' ? f.coins : m.coins(sats), h = { ...f.h, 'X-Cashu': m.token(coins) };
    const before = await all4('locked seen tips messages tickets');
    const no = await k.call('GET', url, h);
    assert.ok(no.status >= 400, `${table}: ${no.status}`);
    assert.deepEqual(await all4('locked seen tips messages tickets'), before, `${table}: something was kept`);
    await k.on(() => run('DROP TRIGGER broken'));
    assert.equal((await k.call('GET', url, h)).status, 200, `${table}: the same payment is good afterwards`);
    assert.equal((await all4('locked')).locked, before.locked + 1);
  }
});
test('the phone is told its payment was taken, and only then', async () => {
  await open({ capacity: 5, tip: { label: '', price: 21 } });
  const f = await phone(), h = { ...f.h, 'X-Cashu': m.pay(21) };
  const ok = await k.raw('GET', '/api/tip/21', h); assert.equal(ok.headers.get('X-Paid'), '1');
  const twice = await k.raw('GET', '/api/tip/21', h); assert.equal(twice.headers.get('X-Paid'), null); assert.equal((await twice.json()).error, 'reused');
  assert.equal((await k.raw('GET', '/api/tip/21', f.h)).headers.get('X-Paid'), null);
});
test('a kept payment is still good when the price has come down since; a new one is never more than the price', async () => {
  await open({ tip: { label: '', price: 100 } });
  const f = await phone(), h = { ...f.h, 'X-Cashu': m.pay(100) };
  await k.on(async () => saveShow({ ...(await currentShow()).show, tip: { label: '', price: 50 } }));
  assert.equal((await k.call('GET', '/api/tip', h)).error, 'too_much');
  assert.equal((await k.call('GET', '/api/tip', { ...h, 'X-Kept': '1' })).tipped, 100);
});
test('paid, and what it was for has gone since: the artist has the sats, once, and the phone is told', async () => {
  await open();
  const h = { 'X-Cashu': m.pay(10) };
  assert.deepEqual(((o) => [o.late, o.sats])(await k.call('POST', '/api/late?what=minute', h)), [true, 10]);
  assert.equal((await k.call('POST', '/api/late?what=minute', h)).error, 'reused');
  assert.deepEqual((await k.on(() => all('SELECT sats, kind, pubkey FROM locked'))).map((r) => ({ ...r })), [{ sats: 10, kind: 'piece', pubkey: artist }]);
  assert.equal((await k.call('POST', '/api/late?what=drink', { 'X-Cashu': m.pay(10) })).error, 'bad_payment');
  assert.equal((await k.call('POST', '/api/late?what=tip', {})).error, 'bad_payment');
  assert.equal((await k.call('POST', '/api/late?what=tip', { 'X-Cashu': m.pay(10, '02'.padEnd(66, 'a')) })).status, 400, 'locked to somebody else');
});

test('"The room is full" and the most door phones are each decided in one place', async () => {
  const src = Object.fromEntries(readdirSync('server').filter((f) => f.endsWith('.js')).map((f) => [f, readFileSync(`server/${f}`, 'utf8')]));
  const where = (re) => Object.entries(src).filter(([, t]) => re.test(t)).map(([f]) => f);
  assert.deepEqual(where(/\bMAX_DOOR\s*=/), ['crew.js']);
  assert.deepEqual(where(/(function|const) roomFull\b/), ['places.js']);
  assert.deepEqual(where(/\bisFull\(/), ['places.js'], 'the number itself is compared in one place'); // rules.js has the rule
  assert.deepEqual(where(/>= ?(show\.)?capacity|< ?(show\.)?capacity/).filter((f) => f !== 'rules.js'), []);
  await open({ capacity: 2 });
  const full = () => k.on(async () => roomFull((await currentShow()).show));
  assert.equal(await full(), false);
  await k.on(() => run("INSERT INTO tickets (pass, sats, at, kind, code) VALUES ('x', 0, '', 'room', 'x'), ('y', 0, '', 'home', 'y')"));
  assert.equal(await full(), false, 'a Watch online ticket takes no place');
  await k.on(() => run("INSERT INTO tickets (pass, sats, at, kind, code) VALUES ('z', 0, '', 'room', 'z')"));
  assert.equal(await full(), true);
});

// ---- By card, beside it. Stripe is played here.
const cards = async (over = {}, stage) => {
  k = kit({ STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PUBLISHABLE_KEY: 'pk_test_x', FEE_PERCENT: '5' }); m = mint(); globalThis.fetch = m.fetch;
  await open({ capacity: 1, date: day(1), ...over, ticket: { free: false, price: PRICE, fiat: 5, ...over.ticket } }, stage);
  await k.on(() => kv.set('stripe', { account: 'acct_test', on: true }));
  const s = { pis: {}, refunds: [], cancelled: [], keys: [], refuse: '', n: 0, down: false };
  globalThis.fetch = async (u, init = {}) => {
    const url = new URL(u); if (url.hostname !== 'api.stripe.com') return m.fetch(u, init);
    if (s.down) throw new TypeError('fetch failed');
    const form = Object.fromEntries(new URLSearchParams(init.body || '')), [, , , id, act] = url.pathname.split('/');
    if (url.pathname === '/v1/refunds') { s.keys.push(init.headers['Idempotency-Key']); if (s.refuse) return Response.json({ error: { code: s.refuse, message: 'no' } }, { status: s.refuse === 'down' ? 500 : 400 }); s.refunds.push(form); return Response.json({ id: 're_1' }); }
    if (!id) { const pi = `pi_test${String(s.n += 1).padStart(8, '0')}`; s.pis[pi] = { id: pi, client_secret: `${pi}_s`, status: 'requires_payment_method', currency: 'gbp', amount: Number(form.amount), metadata: { nutpub: 'ticket', kind: form['metadata[kind]'], stage: form['metadata[stage]'] }, latest_charge: {} }; return Response.json(s.pis[pi]); }
    if (act === 'cancel') { if (s.pis[id].status === 'succeeded') return Response.json({ error: { message: 'paid' } }, { status: 400 }); s.pis[id].status = 'canceled'; s.cancelled.push(id); }
    return Response.json(s.pis[id]);
  };
  const buyer = async () => { const f = await phone(); f.start = (more = {}) => k.call('POST', '/api/card-ticket', { 'X-Pass': f.pass }, { as: 'room', blind: f.h['X-Blind'], pence: 500, ...more }); f.check = (id) => k.call('POST', '/api/card-ticket/check', { 'X-Pass': f.pass }, { id }); return f; };
  return Object.assign(s, { buyer, paid: (id) => { s.pis[id].status = 'succeeded'; } });
};
test('the last place, by card and in Bitcoin at once: sold once, and whoever is refused is never charged', async () => {
  for (const cardFirst of [true, false]) {
    const s = await cards(); const [a, b] = [await s.buyer(), await phone()];
    if (cardFirst) {
      const { id } = await a.start(); assert.ok(id);
      assert.equal((await b.ask()).error, 'sold_out');
      s.paid(id); assert.equal((await a.check(id)).in, true);
      assert.equal((await b.ask()).error, 'sold_out');
    } else {
      assert.equal((await b.ask()).status, 402); assert.equal((await b.name()).status, 200);
      assert.equal((await a.start()).error, 'sold_out');
      assert.equal((await b.pay()).in, true);
    }
    assert.equal((await all4('tickets')).tickets, 1); assert.deepEqual(s.refunds, []);
  }
});
test('two cards for the last place, one far too slow: one ticket, and the other card gets its money back', async () => {
  const s = await cards(); const [a, b] = [await s.buyer(), await s.buyer()];
  const one_ = (await a.start()).id;
  assert.equal((await b.start()).error, 'sold_out');
  await later(ASKED_MS + 1);
  const two = (await b.start()).id; assert.ok(two);
  s.paid(one_); s.paid(two);
  const out = await Promise.all([a.check(one_), b.check(two)]);
  assert.equal(out.filter((o) => o.in).length, 1); assert.equal(out.filter((o) => o.status === 200 && o.refunded).length, 1);
  assert.equal(s.refunds.length, 1); assert.equal((await all4('tickets')).tickets, 1);
});
test('by card: nobody pays once the night has ended, its date has gone or it was called off, nor more than the price shown', async () => {
  const no = async (over, stage, prep = () => {}) => { const s = await cards(over, stage); await k.on(prep); const o = await (await s.buyer()).start(); assert.equal(s.n, 0, 'Stripe was asked'); return o.error; };
  assert.equal(await no({ date: day(-3) }), 'over');
  assert.equal(await no({ date: day(0) }, 'closed'), 'over');
  assert.equal(await no({}, 'doors', () => kv.set('called', { state: 'cancelled', at: Date.now(), was: {} })), 'called');
  assert.equal(await no({ ticket: { fiat: 6 } }), 'dearer');
});
test('End night stops the card payments not finished; one already paid gets its money back, never a ticket', async () => {
  const s = await cards({ capacity: 5, date: day(0) }, 'on'); const [a, b] = [await s.buyer(), await s.buyer()];
  const [x, y] = [(await a.start()).id, (await b.start()).id];
  s.paid(y);
  await k.call('POST', '/api/admin/stage', P.artist, { stage: 'closed' });
  assert.deepEqual(s.cancelled, [x]);
  const out = await b.check(y);
  assert.deepEqual([out.status, out.refunded, out.in, out.detail], [200, true, undefined, 'The night had just ended. Your card has been refunded.']);
  assert.deepEqual(s.refunds, [{ payment_intent: y, refund_application_fee: 'true', 'metadata[nutpub]': 'over' }]);
  // Asked again (a reload, Stripe's note): the same answer, and never a second refund.
  assert.equal((await b.check(y)).detail, out.detail);
  assert.equal((await k.on(() => onStripeEvent({ type: 'payment_intent.succeeded', pi: y, account: 'acct_test' }))).detail, out.detail);
  assert.equal(s.keys.length, 1); assert.equal(s.refunds.length, 1); assert.equal((await all4('tickets')).tickets, 0);
});
test('paid before End night and landed before it: its ticket, as ever', async () => {
  const s = await cards({ capacity: 5, date: day(0) }, 'on'); const a = await s.buyer(); const x = (await a.start()).id;
  s.paid(x); assert.equal((await a.check(x)).in, true);
  await k.call('POST', '/api/admin/stage', P.artist, { stage: 'closed' });
  assert.equal((await a.check(x)).in, true); assert.deepEqual(s.refunds, []);
});
test('a refund Stripe didn’t answer is never called refunded: it’s asked for again, the same one, until Stripe says yes', async () => {
  for (const answer of ['', 'charge_already_refunded']) {
    const s = await cards({ capacity: 5, date: day(0) }, 'on'); const a = await s.buyer(); const x = (await a.start()).id;
    s.paid(x); await k.call('POST', '/api/admin/stage', P.artist, { stage: 'closed' });
    s.refuse = 'down';
    for (let i = 0; i < 3; i += 1) { const o = await a.check(x); assert.equal(o.status, 503); assert.equal(o.refunded, undefined); assert.equal(o.detail, undefined); }
    s.refuse = answer; // back; or it had made the refund and only its answer was lost
    if (answer) s.pis[x].latest_charge.amount_refunded = 500;
    assert.equal((await a.check(x)).refunded, true);
    assert.deepEqual([...new Set(s.keys)], [`nutpub-refund-${x}`], 'one key, so Stripe makes one refund'); assert.equal(s.refunds.length, answer ? 0 : 1);
    assert.equal((await a.check(x)).refunded, true); assert.equal(s.keys.length, 4, 'then nothing more is asked');
    assert.equal((await all4('tickets')).tickets, 0);
  }
});
test('never twice, one way and then the other: a payment not heard of is settled before a second is asked for', async () => {
  // Bitcoin first, cut off; then Pay by Card.
  let s = await cards({ capacity: 5 }); let a = await s.buyer();
  await a.ask(); await a.name(); m.sign(a.coins);
  m.away = true; assert.equal((await a.start()).error, 'paying');
  m.away = false; assert.equal((await a.start()).error, 'have_one');
  assert.equal(s.n, 0); assert.equal((await a.has()).ticket, true);
  // Card first, cut off, paid; then Pay in Bitcoin.
  s = await cards({ capacity: 5 }); a = await s.buyer();
  let id = (await a.start()).id; s.paid(id);
  s.down = true; assert.equal((await a.ask()).error, 'stripe', 'nobody can say: nothing is asked for'); s.down = false;
  assert.equal((await a.ask()).in, true); assert.equal((await all4('tickets')).tickets, 1);
  // Card first, never finished: it's stopped, and Bitcoin is asked for.
  s = await cards({ capacity: 5 }); a = await s.buyer();
  id = (await a.start()).id;
  assert.equal((await a.ask()).status, 402); assert.deepEqual(s.cancelled, [id]);
  // Both, in the same moment: the card's own money goes back, as it always did.
  s = await cards({ capacity: 5 }); a = await s.buyer();
  id = (await a.start()).id;
  await k.on(() => run("DELETE FROM places")); await k.on(() => run("INSERT INTO places (pass, kind, sats, until, blind, gig, coins) SELECT ?, 'room', ?, ?, ?, json_extract(value, '$.id'), NULL FROM kv WHERE key = 'gigKey'", a.pass, PRICE, Date.now() + 60_000, a.h['X-Blind']));
  assert.equal((await a.name()).status, 200); m.sign(a.coins); s.paid(id);
  assert.equal((await a.check(id)).refunded, true); assert.equal((await a.has()).ticket, true);
  assert.deepEqual(await all4('tickets card_tickets locked'), { tickets: 1, card_tickets: 0, locked: 1 }); assert.equal(s.refunds.length, 1);
});
test('a place kept for a card can’t be had for a sat', async () => {
  const s = await cards({ capacity: 5, ticket: { free: false, price: null, fiat: 5 } }); const a = await s.buyer(); await a.start();
  const o = await k.call('GET', '/api/door/ticket', { ...a.h, 'X-Cashu': m.pay(1), 'X-Kept': '1' });
  assert.notEqual(o.in, true); assert.equal((await all4('tickets')).tickets, 0);
});
