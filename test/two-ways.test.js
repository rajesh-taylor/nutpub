// Two ways to watch online on one gig (session ww01): the whole show at one price, or by the minute. Whoever has the whole show never
// pays by the minute; the minutes count towards it and stop at its price; one bought halfway costs what's left; nothing is paid twice;
// neither way comes off sale once somebody has it. A gig already on sale is as it was. Cloudflare's Stream, Stripe and the mint are
// stand-ins here (no network). The pages: test/two-ways-pages.test.js, and in real browsers scripts/two-tabs.js. Run: npm test
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { getDecodedToken, getEncodedToken, decodePaymentRequest } from '@cashu/cashu-ts';
import { kit, people, gig, day, count, PEOPLE as P, STAGE, SETUP } from './stage-kit.js';
import { mint, artist, MINT, KEYSET } from './mint-kit.js';
import { kv, run, one } from '../server/db.js';
import { clean, clearGig, currentShow } from '../server/shows.js';
import { payments, oneAtATime } from '../client/paying.js';
import { dearer } from '../server/rules.js';
import { cardTicketPence } from '../server/cardticket.js';
import { staysHere } from '../server/standing.js';
import { sellsWhole, sellsMinutes, sellsBoth, wholeLeft, nextPrice, penceLeft, sumWords, thousands } from '../client/ways.js';

const REAL = 'https://real.test/Bitcoin'; const UID = 'e'.repeat(32);
const { privateKey } = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const JWK = btoa(JSON.stringify(await crypto.subtle.exportKey('jwk', privateKey)));
const film = { fetch: async (u) => { const path = new URL(u.url || u).pathname; if (path.endsWith('/set.json')) return Response.json({ segments: 3, segmentMs: 10_000 }); if (path.startsWith('/set-media/')) return new Response('film', { headers: { 'Content-Type': 'audio/wav' } }); return new Response('', { status: 404 }); } };

let k; let m; let air; let s; let realFetch; let page = 0; let practice; let n = 0;
beforeEach(async () => {
  realFetch = globalThis.fetch; practice = false;
  k = kit({ ASSETS: film, STREAM_ACCOUNT: 'acc', STREAM_TOKEN: 'tok', STREAM_KEY_ID: 'kid', STREAM_KEY_JWK: JWK, FEE_PERCENT: '10', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PUBLISHABLE_KEY: 'pk_test_x' }); // a test key takes no card where an artist sells for real, so the card's tests are on a practice stage; Stripe is played below
  k.stage.kept = true; k.stage.mint = REAL; k.stage.who = 'Kat'; k.env.PAID_STAGES = STAGE;
  m = mint(); air = { on: true }; s = { pis: {}, refunds: [], cancelled: [], n: 0, down: false };
  mock.method(console, 'log', () => {}); mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-03-10T12:00:00Z') }); // midday, so an hour on is still the night's
  globalThis.fetch = async (u, init = {}) => {
    const url = new URL(u?.url || u);
    if (url.origin === MINT) return m.fetch(u, init);
    if (url.href.startsWith(REAL)) return m.fetch(url.href.replace(REAL, MINT), init);
    if (url.hostname === 'api.stripe.com') {
      if (s.down) throw new TypeError('fetch failed');
      const form = Object.fromEntries(new URLSearchParams(init.body || '')), [, , , id, act] = url.pathname.split('/');
      if (url.pathname === '/v1/refunds') { s.refunds.push(form); return Response.json({ id: 're_1' }); }
      if (!id) { const pi = `pi_test${String(s.n += 1).padStart(8, '0')}`; s.pis[pi] = { id: pi, client_secret: `${pi}_s`, status: 'requires_payment_method', currency: 'gbp', amount: Number(form.amount), metadata: { nutpub: 'ticket', kind: form['metadata[kind]'], stage: form['metadata[stage]'] }, latest_charge: {} }; return Response.json(s.pis[pi]); }
      if (act === 'cancel') { if (s.pis[id].status === 'succeeded') return Response.json({ error: { message: 'paid' } }, { status: 400 }); s.pis[id].status = 'canceled'; s.cancelled.push(id); }
      return Response.json(s.pis[id]);
    }
    if (url.hostname !== 'api.cloudflare.com') throw new Error(`asked ${url}`);
    return Response.json({ success: true, result: url.pathname.endsWith('/videos') ? [] : { uid: UID, enabled: true, status: { current: { state: air.on ? 'connected' : 'disconnected' } } } });
  };
});
afterEach(() => { globalThis.fetch = realFetch; mock.timers.reset(); mock.restoreAll(); });

// 60 sats a minute, 500 for the whole show (£5), the room £15.
const BOTH = { stream: { mode: 'pay', perMinute: 60, whole: true }, online: { price: 500, fiat: 5, locked: true } };
const MINUTES = { stream: { mode: 'pay', perMinute: 60 }, online: { price: 500, fiat: 5, locked: true } }; // an older gig's: a price left there, never on sale
const WHOLE = { stream: { mode: 'ticket', perMinute: 60 }, online: { price: 500, fiat: 5, locked: true } };
const night = async (over = BOTH, { stage = 'on', more = {} } = {}) => {
  page += 1;
  await k.on(async () => {
    await people(gig({ artist: 'Kat', page: `kat-${page}`, date: day(), streams: '00:01', lastOrders: '23:59', ticket: { free: false, price: 1000, fiat: 15 }, replay: { mode: 'on', price: 700, fiat: null, locked: true },
      live: { server: 'rtmps://stream.example/live', key: 'K', playback: `https://customer.example/${UID}/manifest/video.m3u8` }, ...over, ...more }));
    for (const t of ['places', 'locked', 'seen', 'live_paid', 'watchers', 'replay_bought', 'replay_free', 'card_tickets']) await run(`DELETE FROM ${t}`);
    await kv.set('soldBefore', ''); await kv.set(`live:kat-${page}`, UID); await kv.set('stage', stage); await kv.set('stripe', { account: 'acct_kats1', on: true });
  });
  assert.equal((await k.call('PUT', '/api/admin/artist-key', P.artist, { pubkey: artist })).status, 200);
};
// A practice stage: the film stands in for a stream, on the test mint.
const practiceNight = async (over = BOTH, o) => { practice = true; k.stage.kept = false; delete k.stage.mint; k.env.PAID_STAGES = ''; await night(over, o); };
const token = (sats, t = m.pay(sats)) => (practice ? t : getEncodedToken({ mint: REAL, unit: 'sat', proofs: getDecodedToken(t, [KEYSET]).proofs }));
const later = (ms) => mock.timers.tick(ms);
const rows = (t) => k.on(() => count(t));
const says = (r) => [r.status, r.error];
// A fan's browser. minute(): the next one, asked for and paid as its page does; its answer, with what it cost (0: nothing).
const fan = async () => {
  n += 1; const pass = (await k.call('POST', '/api/pass')).pass; const h = { 'X-Pass': pass, 'X-Screen': `screen-${n}` };
  const me = { pass, h,
    live: (x = {}) => k.call('GET', '/api/live/token', { ...h, ...x }),
    minute: async () => { const a = await me.live(); if (a.status !== 402) return { ...a, cost: 0 }; const b = await me.live({ 'X-Cashu': token(a.amount) }); return { ...b, cost: a.amount }; },
    piece: async (i) => { const a = await k.call('GET', `/api/set/audio/${i}`, h); if (a.status !== 402) return { ...a, cost: 0 }; const b = await k.call('GET', `/api/set/audio/${i}`, { ...h, 'X-Cashu': token(a.amount) }); return { ...b, cost: a.amount }; },
    ask: (x = {}) => k.call('GET', '/api/door/ticket?as=home', { ...h, ...x }),
    name: (sats, not) => { me.coins = m.coins(sats); return k.call('POST', '/api/door/ticket/place', h, { coins: me.coins.map(({ B_, ...c }) => c), not }); },
    buy: async () => { const a = await me.ask(); if (a.status !== 402) return a; return { ...(await me.ask({ 'X-Cashu': token(a.amount) })), cost: a.amount }; },
    card: (pence = 500) => k.call('POST', '/api/card-ticket', h, { as: 'home', pence }),
    check: (id) => k.call('POST', '/api/card-ticket/check', h, { id }),
    door: () => k.call('GET', '/api/door/me', h) };
  return me;
};
const paidBy = (f) => k.on(async () => (await one('SELECT COALESCE(SUM(sats), 0) AS n FROM live_paid WHERE pass = ?', f.pass)).n + (await one('SELECT COALESCE(SUM(sats), 0) AS n FROM paid WHERE pass = ?', f.pass)).n);
const taken = () => k.on(async () => (await one('SELECT COALESCE(SUM(sats), 0) AS n FROM locked')).n);
const show = () => k.on(async () => (await currentShow()).show);
const save = async (change, who = P.artist) => k.call('PUT', '/api/admin/show', who, change(structuredClone(await show())));

// ---- The rules alone.
test('which way a gig sells: one price, by the minute, or both; an older gig’s left-over price is never on sale', () => {
  const as = (x) => [sellsWhole(x), sellsMinutes(x), sellsBoth(x)];
  assert.deepEqual(as(WHOLE), [true, false, false]); assert.deepEqual(as(MINUTES), [false, true, false]); assert.deepEqual(as(BOTH), [true, true, true]);
  for (const mode of ['free', 'off', undefined]) assert.deepEqual(as({ stream: { mode, whole: true } }), [false, false, false]);
  assert.deepEqual(as(undefined), [false, false, false]);
});
test('what’s left, in sats and pounds, and the next minute’s price: never past the whole show’s', () => {
  assert.deepEqual([0, 60, 440, 480, 500, 540].map((p) => [wholeLeft(BOTH, p), nextPrice(BOTH, 60, p)]), [[500, 60], [440, 60], [60, 60], [20, 20], [0, 0], [0, 0]]);
  assert.deepEqual([wholeLeft(WHOLE, 60), nextPrice(MINUTES, 60, 9000)], [500, 60], 'one way only: nothing comes off, nothing stops');
  assert.equal(nextPrice({ ...BOTH, online: { price: null } }, 60, 9000), 60, 'no price for the whole show yet');
  assert.deepEqual([0, 60, 250, 499, 500].map((p) => penceLeft(BOTH, 500, p)), [500, 440, 250, 1, 0]);
  assert.deepEqual([penceLeft(WHOLE, 500, 60), penceLeft(BOTH, null, 60)], [500, null]);
});
test('the sum on Plan gig, true to the minute', () => {
  const at = (x) => sumWords({ perMinute: 150, minutes: 180, ...x }).replaceAll('\u00a0', ' ');
  assert.equal(at({}), '3 hours: 27,000 sats.');
  assert.equal(at({ whole: 26000 }), 'After 2 h 53 min they’ve paid for the whole show, and pay no more.');
  assert.equal(at({ whole: 27000 }), '3 hours: 27,000 sats. The same as the whole show.');
  assert.equal(at({ whole: 30000 }), '3 hours: 27,000 sats. The whole show costs more.');
  assert.equal(at({ whole: 26000, free: 10 }), '3 hours: 25,500 sats. The whole show costs more.');
  assert.equal(at({ whole: 6000 }), 'After 40 minutes they’ve paid for the whole show, and pay no more.');
  assert.equal(at({ minutes: 60 }), '1 hour: 9,000 sats.'); assert.equal(at({ minutes: 90 }), '1 h 30 min: 13,500 sats.'); assert.equal(at({ whole: 9000, minutes: 120 }), 'After 1 h they’ve paid for the whole show, and pay no more.');
  for (const none of [{ perMinute: null }, { minutes: 0 }, { minutes: 10, free: 30 }]) assert.equal(at(none), '');
});
test('a button’s thousands never say less than what’s paid', () => {
  assert.deepEqual([500, 9999, 10000, 26000, 25815, 26001, 52000, 156000].map(thousands), ['500', '9,999', '10K', '26K', '25.9K', '26.1K', '52K', '156K']);
  for (let v = 10_000; v < 300_000; v += 37) assert.ok(Math.round(Number(thousands(v).replace(/[,K]/g, '')) * 1000) >= v, String(v));
});

// ---- The whole show, bought: never a minute.
test('a whole-show ticket is never charged by the minute: on any tab, after a reload, minutes on, live or the film', async () => {
  for (const live of [true, false]) {
    await (live ? night() : practiceNight()); const f = await fan();
    const got = await f.buy(); assert.deepEqual([got.in, got.cost], [true, 500]);
    for (let i = 0; i < 4; i += 1) {
      if (live) for (const screen of ['this tab', 'another', 'after a reload']) { const t = await k.call('GET', '/api/live/token?start=1', { ...f.h, 'X-Screen': screen }); assert.ok(t.url, `${screen} ${i} ${t.text}`); assert.equal(t.paid, undefined); }
      else assert.equal((await f.piece(i)).cost, 0);
      later((live ? 4 : 20) * 60_000); // a practice stream stops after twenty minutes (live.js practiceCap)
    }
    assert.deepEqual([await taken(), await paidBy(f), await rows('tickets')], [500, 0, 1]);
  }
});
test('nor is a room ticket, on a gig that sells all three', async () => {
  await night(); const f = await fan();
  await k.on(() => run("INSERT INTO tickets (pass, sats, at, kind) VALUES (?, 1000, 'x', 'room')", f.pass));
  assert.ok((await f.live()).url); assert.equal(await taken(), 0);
});
test('sats sent for a minute by a page that hasn’t heard about its ticket are never taken', async () => {
  await night(); const f = await fan(); await f.buy();
  const t = await f.live({ 'X-Cashu': token(60) }); assert.ok(t.url); assert.equal(t.paid, undefined); assert.equal(await taken(), 500);
});

// ---- By the minute: never a ticket, until it's all paid.
test('by the minute never opens as a ticket: the next minute is asked for, the replay isn’t theirs, the page says no ticket', async () => {
  await night(); const f = await fan();
  assert.deepEqual([(await f.minute()).cost, (await f.live()).status], [60, 200]); // the minute they've paid for
  later(61_000); assert.deepEqual([(await f.live()).status, (await f.live()).amount], [402, 60]);
  assert.equal((await f.door()).ticket, false); assert.equal(await rows('tickets'), 0);
  assert.equal((await k.call('POST', '/api/admin/stage', P.artist, { stage: 'closed' })).status, 200);
  assert.equal(await rows('replay_free'), 0);
});
test('the minutes stop at the whole show’s price, to the sat, and then it’s theirs: a ticket, and the replay with it', async () => {
  await night(); const f = await fan(); const cost = []; let last;
  for (let i = 0; i < 14; i += 1) { last = await f.minute(); cost.push(last.cost); if (i === 8) assert.equal(last.whole, true, 'the page is told as it’s paid'); else if (i < 8) assert.ok(!last.whole); later(61_000); }
  assert.deepEqual(cost, [60, 60, 60, 60, 60, 60, 60, 60, 20, 0, 0, 0, 0, 0]);
  assert.deepEqual([await taken(), await paidBy(f)], [500, 500]);
  const mine = await f.door(); assert.deepEqual([mine.ticket, mine.ticketKind, mine.ticketSats], [true, 'home', 0]);
  assert.equal((await f.ask()).in, true, 'asked to buy it now: it’s theirs, nothing to pay');
  assert.equal((await f.card()).error, 'have_one');
  await k.call('POST', '/api/admin/stage', P.artist, { stage: 'closed' }); assert.equal(await rows('replay_free'), 1);
});
// The page's own payment rules (client/paying.js), several tabs of one browser on one wallet, against this server: the notes and the lock are
// shared, as localStorage and the browser's locks are.
// slow: a minute's payment held for so many ms, where it says. sent: it has left the page. lost: the signal goes there.
const tabs = (f, count, { slow = null, lost = '' } = {}) => {
  const notes = new Map(); const store = { get length() { return notes.size; }, key: (i) => [...notes.keys()][i] ?? null, getItem: (x) => notes.get(x) ?? null, setItem: (x, v) => { notes.set(x, String(v)); }, removeItem: (x) => { notes.delete(x); } };
  const lock = oneAtATime(`tabs-${f.pass.slice(0, 8)}`); const ops = new Map(); const w = { made: 0, notes };
  const wallet = async () => ({ prepare: async (creq) => { const sats = decodePaymentRequest(creq).amount; const op = `op${ops.size + 1}`; const coins = m.coins(Number(sats)); ops.set(op, { sats: Number(sats), coins }); return { op, sats: Number(sats), fee: 0, coins: coins.map(({ B_, ...c }) => c), first: coins[0].secret }; }, cancel: async (op) => { ops.delete(op); },
    make: async (op) => { const { sats, coins } = ops.get(op); w.made += sats; return token(sats, m.token(coins)); }, made: async () => null, done: async () => {} });
  let gone; w.sent = new Promise((ok) => { gone = ok; }); const nap = () => new Promise((ok) => setTimeout(ok, slow.ms));
  const ask = async (url, o) => {
    if (lost === 'all' ? o.headers['X-Cashu'] : lost && o.headers['X-Cashu'] && url.startsWith('/api/live/')) { if (lost === 'the answer') await k.raw(o.method || 'GET', url, o.headers, o.body); throw new TypeError('no signal'); }
    if (!slow || !o.headers['X-Cashu'] || !url.startsWith('/api/live/')) return k.raw(o.method || 'GET', url, o.headers, o.body);
    gone(); if (slow.where === 'on its way there') await nap();
    if (slow.where === 'being checked there') { m.slow = slow.ms; setTimeout(() => { m.slow = 0; }, slow.ms); }
    const res = await k.raw(o.method || 'GET', url, o.headers, o.body); if (slow.where === 'its answer on the way back') await nap(); return res;
  };
  w.tabs = Array.from({ length: count }, () => payments({ name: 'nutpub-home', wallet, pass: () => f.pass, headers: () => ({ 'X-Screen': f.h['X-Screen'] }), live: () => true, store, ask, lock, wait: (ms) => (ms > 10_000 ? new Promise(() => {}) : Promise.resolve()) })); return w;
};
test('several tabs pay for the last sats at the same moment: never a sat past the whole show’s price, and nothing is left on its way', async () => {
  for (const [count, paidFor] of [[2, 8], [3, 7], [4, 6]]) { // 20, 80 and 140 sats left
    await night(); const f = await fan(); for (let i = 0; i < paidFor; i += 1) { await f.minute(); later(61_000); } const w = tabs(f, count); let last = [];
    for (let turn = 0; turn < 4; turn += 1) { last = await Promise.all(w.tabs.map((t) => t.pay({ what: 'minute', url: '/api/live/token' }).then((r) => r.json()))); later(61_000); }
    assert.deepEqual([await taken(), await paidBy(f), await rows('tickets'), w.notes.size], [500, 500, 1, 0], `${count} tabs`); assert.equal(w.made, 500 - paidFor * 60, `${count} tabs: no more left the wallet`); assert.ok(last.every((r) => r.url && r.whole));
  }
});
test('and so does the film, ten seconds at a time', async () => {
  await practiceNight({ ...BOTH, online: { price: 45, fiat: 5, locked: true } }); const f = await fan(); const cost = [];
  for (let i = 0; i < 8; i += 1) cost.push((await f.piece(i)).cost);
  assert.deepEqual(cost, [10, 10, 10, 10, 5, 0, 0, 0]); assert.equal(await taken(), 45); assert.equal((await f.door()).ticket, true);
});
test('its price comes down under what’s been paid: nothing more, from the next minute', async () => {
  await night(); const f = await fan();
  for (let i = 0; i < 3; i += 1) { await f.minute(); later(61_000); }
  assert.equal((await save((x) => { x.online.price = 150; return x; })).status, 200);
  const t = await f.live(); assert.ok(t.url); assert.equal(t.whole, true); assert.equal((await f.door()).ticket, true); assert.equal(await taken(), 180);
});
test('last gig’s minutes never count towards this one’s', async () => {
  await practiceNight(); const f = await fan(); for (let i = 0; i < 3; i += 1) await f.piece(i);
  assert.equal((await f.ask()).amount, 470);
  later(1000); await k.on(async () => { await clearGig(); await kv.set('stage', 'on'); }); later(1000);
  assert.equal((await f.ask()).amount, 500);
});

// ---- Bought halfway.
test('bought while it plays by the minute: what’s left is asked, the charge stops at once, and nothing is paid twice', async () => {
  await night(); const f = await fan();
  for (let i = 0; i < 3; i += 1) { await f.minute(); later(61_000); }
  assert.equal((await f.door()).paid, 180, 'the ticket page can say what’s left');
  const got = await f.buy(); assert.deepEqual([got.in, got.cost], [true, 320]);
  for (let i = 0; i < 5; i += 1) { assert.equal((await f.minute()).cost, 0); later(61_000); }
  assert.deepEqual([await taken(), (await f.door()).ticketSats], [500, 320]);
});
test('a minute that lands between the price and the payment: the price is asked again, and it’s less', async () => {
  await night(); const f = await fan(); await f.minute(); later(61_000);
  assert.equal((await f.ask()).amount, 440); await f.minute();
  assert.equal((await f.name(440)).error, 'ask_again'); assert.equal((await f.ask()).amount, 380);
  assert.equal((await f.name(380)).status, 200);
  assert.equal((await f.ask({ 'X-Cashu': token(380) })).in, true); assert.equal(await taken(), 500);
});
// Found by two-tabs on 1 Jan, 510 sats for a 500 show (fz01a): the minute's sats are the artist's the moment the mint makes them, so the whole
// show's price has to wait for a minute on its way, or it's asked as if that minute had never been paid.
const WHOLE_TICKET = { what: 'ticket', url: '/api/door/ticket?as=home' };
test('the whole show bought while a minute is on its way to the NutPub: the minute comes off first, and 500 is all that’s paid', async () => {
  for (const where of ['on its way there', 'being checked there', 'its answer on the way back']) for (const ms of [50, 400]) {
    await night(); const f = await fan(); await f.minute(); later(61_000); const w = tabs(f, 2, { slow: { where, ms } });
    const minute = w.tabs[0].pay({ what: 'minute', url: '/api/live/token' }); await w.sent; // made, and sent
    const got = await (await w.tabs[1].pay(WHOLE_TICKET)).json(); assert.equal(got.in, true, where); await minute;
    assert.deepEqual([await taken(), w.made, w.notes.size], [500, 440, 0], `${where}, ${ms} ms`);
  }
});
test('a minute whose signal went, then the whole show bought: the minute is sent first, and comes off', async () => {
  for (const lost of ['the payment', 'the answer']) {
    await night(); const f = await fan(); await f.minute(); later(61_000); const w = tabs(f, 2, { lost });
    await assert.rejects(w.tabs[0].pay({ what: 'minute', url: '/api/live/token' }), { code: 'waiting' }); assert.equal(w.notes.size, 1);
    assert.equal((await (await w.tabs[1].pay(WHOLE_TICKET)).json()).in, true); assert.deepEqual([await taken(), w.made, w.notes.size], [500, 440, 0], lost);
  }
  await night(); const f = await fan(); await f.minute(); later(61_000); const w = tabs(f, 2, { lost: 'all' }); // no signal at all: nothing more is paid for
  await assert.rejects(w.tabs[0].pay({ what: 'minute', url: '/api/live/token' }), { code: 'waiting' }); await assert.rejects(w.tabs[1].pay(WHOLE_TICKET), { code: 'nothing' }); assert.equal(w.made, 60);
});
test('a page from before today, and a wallet of its own: the server waits for the minute by itself, before the price and before the coins', async () => {
  for (const at of ['price', 'coins']) {
    await night(); const f = await fan(); await f.minute(); later(61_000); let price;
    if (at === 'coins') price = (await f.ask()).amount; // asked before the minute was
    assert.equal((await f.live()).amount, 60); const minute = new Promise((ok) => setTimeout(ok, 300)).then(() => f.live({ 'X-Cashu': token(60) }));
    if (at === 'price') price = (await f.ask()).amount; else { assert.equal((await f.name(price)).error, 'ask_again'); price = (await f.ask()).amount; }
    await minute; assert.equal(price, 380, at); assert.equal((await f.name(price)).status, 200); assert.equal((await f.ask({ 'X-Cashu': token(price) })).in, true); assert.equal(await taken(), 500, at);
  }
});
test('a minute asked for and never paid holds nobody up for long, and by card the minute on its way comes off too', async () => {
  await night(); const f = await fan(); await f.minute(); later(61_000); await f.live(); later(11_000); const t = performance.now(); assert.equal((await f.ask()).amount, 440); assert.ok(performance.now() - t < 1000);
  await practiceNight(); const g = await fan(); await g.minute(); later(61_000); await g.live(); const minute = new Promise((ok) => setTimeout(ok, 300)).then(() => g.live({ 'X-Cashu': token(60) }));
  const dear = await g.card(440); await minute; assert.equal(dear.error, 'cheaper'); const pi = await g.card(380); assert.equal(pi.pence, 380);
});
test('a minute asked for while Stripe is making the card payment: that payment is stopped, and the price asked again is less', async () => {
  await practiceNight(); const f = await fan(); await f.minute(); later(61_000); const was = globalThis.fetch; let minute;
  globalThis.fetch = async (u, o) => { const url = String(u?.url || u); if (/payment_intents$/.test(url) && !minute) { const a = await f.live(); assert.equal(a.amount, 60); minute = new Promise((ok) => setTimeout(ok, 250)).then(() => f.live({ 'X-Cashu': token(60) })); } return was(u, o); };
  const dear = await f.card(440); assert.equal((await minute).cost ?? 60, 60); assert.deepEqual(says(dear), [409, 'cheaper']); assert.equal(s.cancelled.length, 1);
  const pi = await f.card(380); assert.equal(pi.pence, 380); assert.equal(await taken(), 120); assert.equal(await k.on(async () => (await one("SELECT COUNT(*) AS n FROM kv WHERE key LIKE 'cardTicket:%'")).n), 1);
});
test('while the whole show is being paid for in Bitcoin no minute is charged; never made, the minutes go on; made, it’s theirs', async () => {
  await night(); const f = await fan(); await f.minute();
  await f.ask(); await f.name(440);
  assert.ok((await f.live()).url, 'the minute they’ve paid for plays on'); later(61_000);
  assert.deepEqual(says(await f.live()), [409, 'paying']);
  assert.deepEqual(says(await f.live({ 'X-Cashu': token(60) })), [409, 'paying'], 'sats sent all the same are not taken'); assert.equal(await taken(), 60);
  later(5 * 60_000); assert.deepEqual([(await f.live()).status, (await f.live()).amount], [402, 60]); // the mint never made them
  later(9000); // asked for twice and never paid: the whole show waits no longer for it
  await f.ask(); await f.name(440); m.sign(f.coins); // it did, and the tab closed
  const t = await f.live(); assert.ok(t.url); assert.equal(t.whole, true); assert.deepEqual([await taken(), await rows('tickets')], [500, 1]);
});
test('only asking the price never stops the picture', async () => {
  await night(); const f = await fan(); await f.ask(); assert.equal((await f.minute()).cost, 60);
});
test('halfway by card: the same share of the pounds, no minute while it’s being paid, and never both', async () => {
  await practiceNight(); const f = await fan(); for (let i = 0; i < 3; i += 1) { await f.minute(); later(61_000); }
  assert.equal(cardTicketPence(await show(), 'home', 180), 320);
  const dear = await f.card(500); assert.equal(dear.error, 'cheaper', 'more than what’s left: asked again'); assert.match(dear.detail, /£3\.20 now/); assert.equal(Object.keys(s.pis).length, 0);
  const pi = await f.card(320); assert.equal(pi.pence, 320); assert.equal(s.pis[pi.id].amount, 320);
  assert.deepEqual(says(await f.live()), [409, 'paying']);
  s.pis[pi.id].status = 'succeeded'; assert.equal((await f.check(pi.id)).in, true);
  assert.equal((await f.minute()).cost, 0); assert.equal(await taken(), 180);
  // Never finished: after two minutes Stripe is asked, that payment is stopped, and the minutes go on.
  const g = await fan(); await g.minute(); const no = await g.card(440); later(61_000); assert.equal((await g.live()).error, 'paying');
  later(61_000); assert.equal((await g.minute()).cost, 60); assert.deepEqual(s.cancelled, [no.id]);
  // Finished, and this browser never heard: it's theirs.
  const j = await fan(); const yes = await j.card(500); s.pis[yes.id].status = 'succeeded'; later(121_000);
  s.down = true; assert.equal((await j.live()).error, 'paying', 'Stripe can’t say: nothing is charged'); s.down = false;
  const t = await j.live(); assert.ok(t.url); assert.equal(t.whole, true);
});
test('under a pound left: no card for it, and Bitcoin still does', async () => {
  await practiceNight(); const f = await fan(); for (let i = 0; i < 7; i += 1) { await f.minute(); later(61_000); }
  assert.equal((await f.card()).error, 'not_ready'); assert.equal((await f.buy()).cost, 80); assert.equal(await taken(), 500);
});

// ---- Gigs already on sale.
test('gigs already on sale are as they were: by the minute sells no ticket and stops nowhere, one price sells no minutes', async () => {
  await night(MINUTES); let f = await fan();
  assert.deepEqual(says(await f.ask()), [409, 'not_ready']); assert.equal((await f.card()).error, 'not_ready');
  for (let i = 0; i < 10; i += 1) { assert.equal((await f.minute()).cost, 60); later(61_000); }
  assert.equal((await f.door()).ticket, false); assert.equal((await f.door()).paid, undefined);
  await night(WHOLE); f = await fan();
  assert.deepEqual(says(await f.live()), [403, 'no_ticket']); assert.equal((await f.buy()).cost, 500);
  const old = clean({ stream: { mode: 'pay', perMinute: 60 }, online: { price: 500 } }).show; assert.equal(sellsWhole(old), false);
  for (const v of ['true', 1, 'yes']) assert.equal(clean({ stream: { mode: 'pay', whole: v } }).show.stream.whole, false);
});
test('both, with a price missing: Plan gig says which', () => {
  const want = (x) => clean({ ...gig(), ...x }).problems.filter((p) => /online|perMinute/.test(p));
  assert.deepEqual(want({ stream: { mode: 'pay', perMinute: 60, whole: true }, online: {} }), ['online.price']);
  assert.deepEqual(want({ stream: { mode: 'pay', whole: true }, online: { price: 5 } }), ['stream.perMinute']);
  assert.deepEqual(want({ stream: { mode: 'pay', perMinute: 60 }, online: {} }), []);
});

// ---- Off sale.
const way = (mode, whole = false) => (x) => { x.stream.mode = mode; x.stream.whole = whole; return x; };
const sold = async () => { const x = await show(); return [sellsWhole(x), sellsMinutes(x)]; };
test('neither way is taken off sale once somebody has it; another may be added', async () => {
  for (const [over, get, tries, stays] of [
    [BOTH, (f) => f.buy(), [way('pay'), way('free'), way('off')], [true, null]],
    [WHOLE, (f) => f.buy(), [way('pay'), way('free'), way('off')], [true, null]],
    [BOTH, (f) => f.minute(), [way('ticket'), way('free'), way('off')], [null, true]],
    [MINUTES, (f) => f.minute(), [way('ticket'), way('free'), way('off')], [null, true]],
  ]) for (const change of tries) for (const who of [P.artist, P.producer]) {
    await night(over); await get(await fan()); await k.on(() => kv.set('stage', 'doors')); // no price rule in the way: only this one
    await save(change, who); const now = await sold();
    stays.forEach((v, i) => v !== null && assert.equal(now[i], v, `${JSON.stringify(over.stream)} ${change({ stream: {} }).stream.mode}`));
  }
  for (const [over, get] of [[WHOLE, (f) => f.buy()], [MINUTES, (f) => f.minute()]]) {
    await night(over); await get(await fan()); await k.on(() => kv.set('stage', 'doors')); assert.equal((await save(way('pay', true))).status, 200); assert.deepEqual(await sold(), [true, true]);
  }
});
test('nobody has it yet: either comes off sale, as ever; and a Demo’s may always change', async () => {
  for (const change of [way('pay'), way('ticket'), way('free'), way('off')]) { await night(BOTH, { stage: 'doors', more: { streams: '23:58' } }); await save(change); assert.equal((await show()).stream.mode, change({ stream: {} }).stream.mode); assert.equal((await show()).stream.whole, false); }
  await night(); await (await fan()).buy(); k.env.PAID_STAGES = ''; await k.on(async () => { await kv.set('stage', 'doors'); await run("DELETE FROM kv WHERE key = 'soldBefore'"); });
  if (await k.on(async () => (await import('../server/onsale.js')).demoGig(await (await currentShow()).show))) { await save(way('free')); assert.equal((await show()).stream.mode, 'free'); }
});
test('taken off sale in the same moment somebody is paying: it stays, and the ticket is theirs', async () => {
  await night(BOTH, { stage: 'doors', more: { streams: '23:58' } }); const f = await fan(); assert.equal((await f.ask()).amount, 500); await f.name(500);
  await save(way('pay')); assert.deepEqual(await sold(), [true, true]);
  assert.equal((await f.ask({ 'X-Cashu': m.token(f.coins).length ? token(500) : '' })).in, true);
  await night(BOTH, { stage: 'doors', more: { streams: '23:58' } }); const g = await fan(); await g.ask();
  await Promise.all([save(way('pay')), g.ask({ 'X-Cashu': token(500) })]);
  assert.equal(await rows('tickets') === 1 ? (await sold())[0] : true, true);
});
test('on the night: a way may be added, never taken away or made dearer', () => {
  const g = (over) => ({ ...clean(gig()).show, ...structuredClone(over), tip: {}, replay: {} });
  assert.equal(dearer(g(MINUTES), g(BOTH)), false); assert.equal(dearer(g(WHOLE), g(BOTH)), false); assert.equal(dearer(g(BOTH), g(BOTH)), false);
  assert.equal(dearer(g(BOTH), g(MINUTES)), 'stream.whole'); assert.equal(dearer(g(BOTH), g(WHOLE)), 'stream.mode'); assert.equal(dearer(g(WHOLE), g(MINUTES)), 'stream.mode'); assert.equal(dearer(g(MINUTES), g(WHOLE)), 'stream.mode');
  assert.equal(dearer(g(BOTH), { ...g(BOTH), online: { price: 501, fiat: 5 } }), 'online.price');
  assert.equal(dearer(g(MINUTES), { ...g(BOTH), online: { price: 9000, fiat: 50 } }), false, 'it wasn’t on sale before');
  for (const mode of ['free', 'off']) assert.equal(dearer(g(BOTH), g({ stream: { mode } })), false);
});

// ---- For real: only with the artist's own stream; and never while it's stopped.
test('where an artist sells for real, neither way sells or plays until their own stream is there; the whole show is sold ahead', async () => {
  air.on = false; await night(); const f = await fan();
  for (const r of [await f.live(), await f.live({ 'X-Cashu': token(60) }), await f.ask(), await f.ask({ 'X-Cashu': token(500) }), await k.call('GET', '/api/set/audio/0', f.h)]) assert.deepEqual(says(r), [409, 'not_live']);
  k.env.PAID_STAGES = ''; await k.on(() => kv.set('soldBefore', '')); assert.equal(await taken(), 0); k.env.PAID_STAGES = STAGE;
  air.on = true; later(11_000); assert.equal((await f.live()).status, 402); assert.equal((await f.ask()).status, 402);
  air.on = false; await night(BOTH, { stage: 'doors', more: { streams: '23:58' } }); const g = await fan();
  assert.equal((await g.ask()).amount, 500, 'ahead of the night'); assert.equal((await g.live()).status, 409, 'a minute never is');
});
test('while the NutPub has stopped it, neither way sells or charges, and both come back with it', async () => {
  await night(); const f = await fan(); await f.minute(); later(61_000);
  await k.on(() => kv.set('houseStop', { at: 'x' }));
  for (const r of [await f.live(), await f.live({ 'X-Cashu': token(60) }), await f.ask(), await f.ask({ 'X-Cashu': token(440) })] ) assert.deepEqual(says(r), [409, 'stopped']);
  assert.equal(await taken(), 60); await k.on(() => run("DELETE FROM kv WHERE key = 'houseStop'"));
  assert.deepEqual([(await f.live()).amount, (await f.ask()).amount], [60, 440]);
  await practiceNight(); const g = await fan(); await k.on(() => kv.set('houseStop', { at: 'x' })); assert.deepEqual(says(await g.card()), [409, 'stopped']);
  await k.on(() => run("DELETE FROM kv WHERE key = 'houseStop'")); assert.equal((await g.card()).pence, 500);
});

// ---- Which page stands first (standing.js), and what the page hears.
test('on the night, a gig that sells both opens on its prices; by the minute alone still plays at once', () => {
  const at = (over, stage, as = 'room') => staysHere({ info: { show: clean(gig(over)).show }, stage, as, query: new URLSearchParams() });
  assert.deepEqual([at(MINUTES, 'on'), at(MINUTES, 'doors'), at(MINUTES, 'doors', 'home')], [true, false, true]);
  assert.deepEqual([at(BOTH, 'on'), at(BOTH, 'doors'), at(BOTH, 'doors', 'home'), at(BOTH, 'on', 'home')], [false, false, false, true]);
});
test('the fan’s page hears that both are sold, and what the whole show costs by card', async () => {
  await practiceNight(); let r = await k.call('GET', '/api/show'); assert.equal(r.show.stream.whole, true); assert.deepEqual([r.show.online.price, r.show.online.fiat], [500, 5]);
  assert.equal(r.cardTickets?.home, 500);
  await night(MINUTES); r = await k.call('GET', '/api/show'); assert.equal(r.cardTickets?.home ?? null, null);
});
