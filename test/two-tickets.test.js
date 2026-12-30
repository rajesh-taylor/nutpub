// In the room and Watch online (dg01e2): two tickets on one gig, each with its own price and its own way in. On Longy's demo
// each opens its own thing, a visitor's words and prices stay in the browser, and a real gig loads none of the demo's parts.
// Stripe is a stand-in here (no network). Run: npm test
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { kit, people, gig, count } from './stage-kit.js';
import { kv, all, run } from '../server/db.js';
import { showOf } from '../server/shows.js';
import { setlist, cueTimes, GIGS_FOR_TEST } from '../server/setlist.js';
import { DEMO_ACCOUNT } from '../server/stripe.js';
import { ticketFrom, unblind, doorProof } from '../server/blind.js';
import { gigKey } from '../server/tickets.js';
import { STEP, stepAt } from '../server/totp.js';
import { clean } from '../server/shows.js';
import { ticketSteps, bothKinds, priceOf, pounds, satsText } from '../client/ticketview.js';
import { putOn, keepYours, written } from '../client/ticketpage/yours.js';
import { DEMO_WORDS, SHOW_STILL } from '../client/demo.js';

const page = (f) => readFileSync(f, 'utf8');
const files = () => ({
  // The photos and the clip are on the Mac that deploys, not in the repo: without one, any bytes stand in.
  ASSETS: { fetch: async (u) => { const path = new URL(u.url || u).pathname; try { return new Response(readFileSync(`public${path}`)); } catch { return /^\/(img|set-media)\//.test(path) ? new Response(readFileSync('public/logos/late-night-ravens.png')) : new Response('', { status: 404 }); } } },
  PHOTOS: { m: new Map(), async put(k2, v) { this.m.set(k2, v); }, async delete(k2) { this.m.delete(k2); }, async get(k2, t) { const v = this.m.get(k2) ?? null; return v != null && t === 'json' ? JSON.parse(v) : v; } },
  STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PUBLISHABLE_KEY: 'pk_test_x', FEE_PERCENT: '10',
});
let k; let realFetch; let made;
const play = () => {
  made = [];
  const pis = {};
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    if (u.hostname !== 'api.stripe.com') throw new Error(`nothing else is asked: ${u}`);
    if (init.method !== 'POST') return new Response(JSON.stringify(pis[u.pathname.split('/').pop()]));
    const form = Object.fromEntries(new URLSearchParams(init.body || '')); made.push(form);
    const id = `pi_test${String(made.length).padStart(8, '0')}`; const amount = Number(form.amount), fee = Number(form.application_fee_amount);
    pis[id] = { id, client_secret: `${id}_secret`, status: 'succeeded', currency: form.currency, amount, application_fee_amount: fee, metadata: { nutpub: form['metadata[nutpub]'], kind: form['metadata[kind]'] }, latest_charge: { balance_transaction: { fee_details: [{ type: 'stripe_fee', amount: 42 }], net: amount - 42 - fee } } };
    return new Response(JSON.stringify(pis[id]));
  };
};
beforeEach(() => { realFetch = globalThis.fetch; });
afterEach(() => { globalThis.fetch = realFetch; });
const start = async (name) => { k = kit(files()); play(); await k.on(async () => { await setlist(k.env, name); await kv.set('stripe', { account: DEMO_ACCOUNT, on: true }); }); };
const newPass = async () => (await k.call('POST', '/api/pass')).pass;
const press = (pass, as, pence, blind) => k.call('POST', '/api/card-ticket/demo', { 'X-Pass': pass }, { as, pence, ...(blind ? { blind } : {}) });
const clip = async (pass) => (await k.raw('GET', '/api/set/audio/0', { 'X-Pass': pass })).status;

test('Longy’s demo sells both: £60 or 156,000 sats, £10 or 26,000 sats, the demo’s own numbers, a pound the same in each', async () => {
  await start('ficklepickle');
  const show = await k.on(() => showOf({}));
  assert.equal(bothKinds(show), true);
  assert.deepEqual(['room', 'home'].map((x) => { const { pence, sats } = priceOf(show, x); return [pounds(pence), satsText(sats), sats / (pence / 100)]; }), [['£60', '156,000 sats', 2600], ['£10', '26,000 sats', 2600]]);
  assert.deepEqual([show.ticket.locked, show.online.locked, show.set], [true, true, 'longy-2']); // never today's rate; his own 90 seconds
  for (const other of ['bakers', 'ravens', 'peggysues', 'room', 'vip']) assert.equal(GIGS_FOR_TEST[other].show.stream.mode, 'off', other); // the room only
});

test('each ticket opens its own thing: the room’s the door and the show, Watch online’s the show and never the door', async () => {
  await start('ficklepickle');
  const none = await newPass();
  assert.equal(await clip(none), 403); // nothing by the minute there: a ticket, or no show
  const home = await newPass();
  const h = await press(home, 'home', 1000);
  assert.deepEqual([h.status, h.in, h.pence, h.sig], [200, true, 1000, undefined], h.text); // no signature: nothing a door could read
  assert.deepEqual([made[0].amount, made[0].payment_method, made[0]['metadata[kind]']], ['1000', 'pm_card_visa', 'home']);
  assert.equal(await clip(home), 200);
  const me = await k.call('GET', '/api/door/me?as=home', { 'X-Pass': home });
  assert.deepEqual([me.ticket, me.ticketKind, me.sig], [true, 'home', null]);

  const room = await newPass(); const t = await ticketFrom(new Uint8Array(32).fill(5));
  const r = await press(room, 'room', 6000, t.B_);
  assert.deepEqual([r.status, r.in, r.pence], [200, true, 6000], r.text);
  assert.equal(await clip(room), 200);
  const proof = doorProof(t, unblind(t, r.sig, (await k.on(gigKey)).pub), stepAt(Date.now()));
  assert.equal((await k.call('POST', '/api/door/try', {}, { proof })).result, 'in');
  assert.deepEqual([made.length, await k.on(() => count('tickets'))], [2, 2]);
});

test('the demo’s prices only, and its card on a demo only, for Watch online too', async () => {
  await start('ficklepickle');
  const pass = await newPass();
  for (const [as, pence] of [['home', 1], ['home', 999], ['room', 1000]]) assert.notEqual((await press(pass, as, pence, (await ticketFrom(new Uint8Array(32).fill(5))).B_)).in, true, `${as} ${pence}`);
  assert.equal(await k.on(() => count('tickets')), 0);
  const over = await newPass(); // asked to pay more than it is: the demo's own £10
  assert.deepEqual([(await press(over, 'home', 6000)).pence, made.pop().amount, made.length], [1000, '1000', 0]);
  // The same stage holding a judge's gig, or a real gig that sells both.
  await k.on(() => kv.set('setlist', { at: 'longy', done: [], only: true }));
  assert.equal((await press(pass, 'home', 1000)).status, 404);
  await k.on(() => people(gig({ ticket: { free: false, fiat: 60, price: 156000 }, stream: { mode: 'ticket' }, online: { fiat: 10, price: 26000 } })));
  await k.on(() => kv.set('stripe', { account: DEMO_ACCOUNT, on: true }));
  assert.equal((await press(await newPass(), 'home', 1000)).status, 404);
  assert.equal(made.length, 0);
});

test('an online ticket never shows a QR, and its Watch now opens the online one', () => {
  const bought = page('client/ticketpage/bought.js');
  assert.match(bought, /const scan = room && /);
  assert.match(bought, /const showQr = scan && !!door\.mine/);
  assert.ok(bought.includes("`${path}?live${room ? '' : '&as=home'}${NEW}`"));
  const show = clean(gig({ date: '2026-12-28', streams: '20:00', door: { on: true }, stream: { mode: 'ticket' }, online: { fiat: 10, price: 26000 } })).show;
  for (const now of ['2026-12-06T18:00', '2026-12-28T20:01']) assert.doesNotMatch(ticketSteps({ show, kind: 'home', now }).lines.join(' '), /QR|door/i);
});

test('the page: two tickets, each with its own two pays, one press each, never amber', () => {
  const html = page('public/ticket.html');
  for (const [kind, name] of [['room', 'In the room'], ['home', 'Watch online']]) {
    const card = html.slice(html.indexOf(`data-kind="${kind}"`)).split('</section>')[0];
    assert.match(card, new RegExp(`<h2[^>]*>${name}</h2>`));
    assert.deepEqual([...card.matchAll(/data-way="(\w+)"/g)].map((m) => m[1]), ['btc', 'card'], kind);
  }
  assert.doesNotMatch(html, /tp-choice|type="radio"/); // nothing to pick first
  const css = page('public/ticket.css');
  for (const rule of css.match(/^[^\n]*\.tc[ .:{-][^\n]*$/gm)) assert.doesNotMatch(rule, /var\(--amber\)|#d99539/, rule.slice(0, 80));
  const js = page('client/ticketpage/base.js');
  assert.match(js.slice(js.indexOf('async function pickKind')).split('\n}')[0], /history\.replaceState/);
  assert.doesNotMatch(js.slice(js.indexOf('async function pickKind')).split('\n}')[0], /location\.(reload|replace|assign|href =)/); // no reload
});

test('their two prices, worked out in the browser: both, the room alone, or neither', () => {
  const m = new Map();
  globalThis.sessionStorage = { getItem: (x) => m.get(x) ?? null, setItem: (x, v) => m.set(x, v), removeItem: (x) => m.delete(x) };
  globalThis.document = { body: { classList: { add() {} } } };
  const on = (demo, room, home) => {
    keepYours(written('Jazz', '', room, home));
    const info = { demo, show: structuredClone({ ...clean({ ...GIGS_FOR_TEST[demo].show }).show }), pictures: {}, colours: {} };
    putOn(info); return info.show;
  };
  try {
    const both = on('ficklepickle', '25', '6');
    assert.deepEqual([both.stream.mode, both.ticket.fiat, both.ticket.price, both.online.fiat, both.online.price, bothKinds(both)], ['ticket', 25, 65000, 6, 15600, true]);
    const room = on('ficklepickle', '25', '');
    assert.deepEqual([room.stream.mode, room.ticket.fiat, room.ticket.price, bothKinds(room)], ['off', 25, 65000, false]);
    const free = on('ficklepickle', '', '');
    assert.deepEqual([free.stream.mode, free.ticket.free, free.ticket.price], ['off', true, null]);
    for (const demo of ['ravens', 'bakers', 'peggysues', 'room', 'vip']) { const s = on(demo, '25', '6'); assert.deepEqual([s.ticket.free, s.stream.mode], [true, 'off'], demo); } // only Longy's has prices to write
  } finally { delete globalThis.sessionStorage; delete globalThis.document; }
});

test('nothing a visitor writes at the show is sent, and only a demo’s show loads that', () => {
  const chat = page('client/viewer/chat.js'); const mine = page('client/viewer/try.js');
  assert.doesNotMatch(mine, /fetch\(|sendBeacon|XMLHttpRequest|innerHTML|localStorage/);
  // Their words on a tip: none go with it. On their own: drawn, before the line that would send them.
  assert.match(chat, /function said\(\) \{\n[^\n]*\n\s*if \(TRY\) return \{\};/);
  assert.ok(chat.indexOf('if (TRY) return TRY.wrote(text);') > 0 && chat.indexOf('if (TRY) return TRY.wrote(text);') < chat.indexOf("fetch('/api/message'"));
  assert.match(page('client/viewer.js'), /const TRY = SHOW_INFO\.demo \? await import\('\.\/viewer\/try\.js'\) : null;/);
  // The two pages speak to each other alone.
  assert.match(mine, /parent\.postMessage\(\{ nutpub: what \}, location\.origin\)/);
  assert.match(page('client/ticketpage/try.js'), /if \(e\.origin !== location\.origin \|\| !frame \|\| e\.source !== frame\.contentWindow\) return;/);
});

test('the demo’s show starts afresh each time, on a demo’s stage only; its chat is made up and short', async () => {
  await start('ficklepickle');
  await k.on(() => run("INSERT INTO messages (at, pass, sats, text) VALUES ('2026-01-01', 'x', 0, 'left by somebody')"));
  assert.equal((await k.call('POST', '/api/try/show')).status, 200);
  const said = await k.on(() => all('SELECT text FROM messages ORDER BY id'));
  assert.equal(said.length, 3); assert.doesNotMatch(JSON.stringify(said), /somebody/);
  const times = await k.on(cueTimes);
  assert.ok(times.length >= 10 && times.every((s, i) => s < 90 && (!i || s > times[i - 1])), String(times));
  assert.match(await (await k.raw('GET', '/longy?live&as=home')).text(), /watch\.css/);
  assert.doesNotMatch(await (await k.raw('GET', '/longy?live&as=home')).text(), /class="test-banner"/);
  // A judge's gig, a real one, and the front: not found, and nothing goes.
  await k.on(() => kv.set('setlist', { at: 'longy', done: [], only: true }));
  assert.equal((await k.call('POST', '/api/try/show')).status, 404);
  assert.equal((await k.call('POST', '/api/try/show', {}, {}, 'front')).status, 404);
  assert.equal(await k.on(() => count('messages')), 3);
  assert.doesNotMatch(await (await k.raw('GET', '/longy?live&as=home')).text(), /watch\.css/);
});

test('how a ticket works: what the page says is what a ticket does, and only a ticket for the room has it', () => {
  assert.deepEqual(DEMO_WORDS.works.map(([w]) => w.split(' ')[0]), ['Save', 'Add', 'No', 'The']); // Rajesh's order: what matters most to a fan first
  assert.equal(STEP, 10); assert.match(DEMO_WORDS.works[3][1], /every 10 seconds/); // the QR's own clock (server/totp.js)
  const js = page('client/ticketpage/try.js');
  assert.match(js, /if \(YOURS \|\| HOME \|\| MINUTE\) phones\(YOURS\); else works\(\);/);
  assert.doesNotMatch(js.slice(js.indexOf('function works()')).split('\n}')[0], /passkey|makePass|href|pkpass/); // said, never pressed: no demo passkey left on anybody's phone
});

test('the last page’s words, and Your show’s: a still, with one of his own photos', () => {
  assert.deepEqual([DEMO_WORDS.page, DEMO_WORDS.ticket, DEMO_WORDS.show, DEMO_WORDS.doorSees].map((w) => w.join(': ')), ['Your page: one link to send', 'Fan’s ticket: no app, no wallet needed', 'Your show: chat with fans, get tips', 'Your door: if you need one']);
  assert.deepEqual([DEMO_WORDS.back, DEMO_WORDS.watch, DEMO_WORDS.change], ['‹ Go back', 'Watch now', undefined]);
  assert.equal(SHOW_STILL.chat.length, 8);
  const js = page('client/ticketpage/try.js'); const still = js.slice(js.indexOf('function showPhone(')).split('\n}\n')[0];
  assert.match(still, /url\(\/img\/longy-red-mic\.jpg\)/);
  // dg01e4: the show page's own full screen on an upright phone: the two glasses on the goal's line, the bubble and the way out.
  assert.match(still, /glass\('p1'\)/); assert.match(still, /pint\('p2'\)/); assert.deepEqual([SHOW_STILL.box, SHOW_STILL.tip, SHOW_STILL.live], ['Your comment', 'Tip', 'Live']);
});

test('Stripe too slow to answer: the fan reads a plain sentence, never the browser’s own', async () => {
  const real = globalThis.fetch; const { stripe } = await import('../server/stripe.js');
  globalThis.fetch = async () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError'); };
  try { await assert.rejects(() => stripe('GET', '/v1/payment_intents/pi_1', {}), { message: 'Stripe is slow to answer. Try again in a minute.' }); } finally { globalThis.fetch = real; }
});
