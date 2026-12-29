// The paid demos (dg01b, fm01): Longy at The Fickle Pickle, in the room or at home, and his £50 night, the room only. Their
// prices, and the demo's own card: one press, one ticket, on a demo's stage only. And the two that turned free or are given
// (fm01): the Late Night Ravens, a meetup now, and a conference's VIP after party. Stripe is a stand-in here (no network).
// Run: npm test
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { kit, people, gig, count, SETUP, STAGE } from './stage-kit.js';
import { withStage, sqliteStage, kv, all } from '../server/db.js';
import { configure } from '../server/config.js';
import { showOf, currentShow } from '../server/shows.js';
import { setlist, TRY, ONLY, GIGS_FOR_TEST } from '../server/setlist.js';
import { DEMO_ACCOUNT, payAccount } from '../server/stripe.js';
import { demoCard } from '../server/cardticket.js';
import { ticketFrom, unblind, doorProof, isPoint, nobodysKey } from '../server/blind.js';
import { gigKey } from '../server/tickets.js';
import { stepAt } from '../server/totp.js';
import { photoInfo } from '../server/photo.js';
import { nightIsOver, isFree, ukTime, icsOf, supportLine, expectOf, pounds, satsText } from '../client/ticketview.js';
import { answersFor } from '../client/door-words.js';
import { demoDay, DEMO_PAY } from '../client/demo.js';

const PAID = { room: { pence: 5000, day: 6, date: 'Saturday' }, ficklepickle: { pence: 6000, day: 5, date: 'Friday' } };
const page = (f) => readFileSync(f, 'utf8');
const files = (more = {}) => {
  const photos = new Map();
  return {
    // The photos are on the Mac that deploys, not in the repo: without one, any picture stands in for it.
    ASSETS: { fetch: async (u) => { const path = new URL(u.url || u).pathname; try { return new Response(readFileSync(`public${path}`)); } catch { return path.startsWith('/img/') ? new Response(readFileSync('public/logos/late-night-ravens.png')) : new Response('', { status: 404 }); } } },
    PHOTOS: { put: async (k2, v) => { photos.set(k2, v); }, delete: async (k2) => { photos.delete(k2); }, get: async (k2, t) => { const v = photos.get(k2) ?? null; return v != null && t === 'json' ? JSON.parse(v) : v; } },
    STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PUBLISHABLE_KEY: 'pk_test_x', FEE_PERCENT: '10', ...more,
  };
};

let k; let realFetch; let stripe;
// Stripe, played here: a payment confirmed as it's made is paid at once, as pm_card_visa is.
const play = () => {
  stripe = { made: [], refunds: 0, slow: 0 };
  const pis = {};
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    if (u.hostname !== 'api.stripe.com') throw new Error(`nothing else is asked: ${u}`);
    const form = Object.fromEntries(new URLSearchParams(init.body || ''));
    if (u.pathname === '/v1/refunds') { stripe.refunds += 1; return new Response('{"id":"re_1"}'); }
    if (init.method !== 'POST') return new Response(JSON.stringify(pis[u.pathname.split('/').pop()]));
    stripe.made.push({ ...form, account: new Headers(init.headers).get('stripe-account') });
    if (stripe.slow) await new Promise((r) => { setTimeout(r, stripe.slow); });
    const id = `pi_test${String(stripe.made.length).padStart(8, '0')}`;
    const amount = Number(form.amount), fee = Number(form.application_fee_amount);
    pis[id] = { id, client_secret: `${id}_secret`, status: form.confirm === 'true' ? 'succeeded' : 'requires_payment_method', currency: form.currency, amount, application_fee_amount: fee,
      metadata: { nutpub: form['metadata[nutpub]'], kind: form['metadata[kind]'] }, latest_charge: { balance_transaction: { fee_details: [{ type: 'stripe_fee', amount: 42 }], net: amount - 42 - fee } } };
    return new Response(JSON.stringify(pis[id]));
  };
};
const start = async (name, more) => {
  k = kit(files(more));
  play();
  await k.on(async () => { await setlist(k.env, name); await kv.set('stripe', { account: DEMO_ACCOUNT, on: true }); });
};
const fan = async (n = 5) => ({ pass: (await k.call('POST', '/api/pass')).pass, t: await ticketFrom(new Uint8Array(32).fill(n)) });
const press = (f, pence, where) => k.call('POST', '/api/card-ticket/demo', { 'X-Pass': f.pass }, { as: 'room', blind: f.t.B_, pence }, where);
beforeEach(() => { realFetch = globalThis.fetch; });
afterEach(() => { globalThis.fetch = realFetch; mock.timers.reset(); });

// ---- The two gigs.
test('both: ready to buy, one in the room only and one online too, on their weekday weeks ahead, a photo each, and Pay in Bitcoin has a key nobody holds', async () => {
  for (const [name, is] of Object.entries(PAID)) {
    await start(name);
    await k.on(async () => {
      const { show, problems } = await currentShow();
      assert.deepEqual(problems, [], name);
      assert.equal(isFree(show), false);
      assert.deepEqual([show.date, show.stream.mode, show.door.on, show.ticket.on], [demoDay(is.day), name === 'room' ? 'off' : 'ticket', true, true]);
      assert.equal(new Date(`${show.date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' }), is.date);
      const { photo, pictures } = await photoInfo(show);
      assert.deepEqual([!!pictures.logo, !!photo], [false, true], name);
      assert.ok(isPoint(`02${await kv.get('artistKey')}`) || isPoint(await kv.get('artistKey')), name);
    });
    const s = await k.call('GET', '/api/show');
    assert.deepEqual([s.demo, s.demoCard, s.judge], [name, true, false]);
    assert.ok(s.artistKey, 'Pay in Bitcoin shows');
  }
  assert.notEqual(nobodysKey(), nobodysKey());
});

test('the prices are their own: £50 or 130,000 sats; £60 or 156,000 sats; the Bakers, the Ravens and Peggy Sue’s free', async () => {
  await start('room');
  const r = await k.on(() => showOf({}));
  assert.deepEqual([pounds(r.ticket.fiat * 100), satsText(r.ticket.price), r.ticket.locked, r.artist, r.meetup], ['£50', '130,000 sats', true, 'Longy', false]);
  await start('ficklepickle');
  const l = await k.on(() => showOf({}));
  assert.deepEqual([pounds(l.ticket.fiat * 100), satsText(l.ticket.price), l.ticket.locked], ['£60', '156,000 sats', true]);
  for (const gig of ['bakers', 'ravens', 'peggysues']) assert.equal(GIGS_FOR_TEST[gig].show.ticket.free, true, gig);
  assert.deepEqual([l.poster.x, l.poster.y, l.poster.tx, l.poster.ty], [51, 26, 48, 33]); // by his face
});

// ---- Given, not sold (fm01).
const GIVEN = { ravens: { day: 6, streams: '23:00', lastOrders: '03:00', meetup: true, warm: 'Good to see you!' }, vip: { day: 5, streams: '22:00', lastOrders: '01:00', meetup: false, warm: 'Enjoy the night!' } };
const freeTicket = async (f) => { const r = await k.call('POST', '/api/door/free', { 'X-Pass': f.pass }, { blind: f.t.B_ }); assert.equal(r.status, 200, r.text); return async () => doorProof(f.t, unblind(f.t, r.sig, (await k.on(gigKey)).pub), stepAt(Date.now())); };
test('the Ravens and the after party: free, the room only, ready to take, and the Ravens are a meetup with a logo', async () => {
  for (const [name, is] of Object.entries(GIVEN)) {
    await start(name);
    const { show, problems } = await k.on(currentShow);
    assert.deepEqual(problems, [], name);
    assert.deepEqual([isFree(show), show.ticket.on, show.ticket.price, show.ticket.fiat, show.stream.mode, show.door.on, show.support], [true, true, null, null, 'off', true, ''], name);
    assert.deepEqual([show.date, show.streams, show.lastOrders, show.meetup], [demoDay(is.day), is.streams, is.lastOrders, is.meetup], name);
    assert.equal(answersFor(true, show.meetup).in.warm, is.warm, name);
    const { photo, pictures } = await k.on(() => photoInfo(show));
    assert.deepEqual([!!pictures.logo, !!photo], [name === 'ravens', name !== 'ravens'], name);
  }
  assert.equal(expectOf(GIGS_FOR_TEST.vip.show), 'The VIP after party. £50, included with your VIP pass.');
});

test('neither takes any money: no card, no Bitcoin, nothing for Stripe to be asked, and no key made to be paid with', async () => {
  for (const name of Object.keys(GIVEN)) {
    await start(name);
    const f = await fan();
    const s = await k.call('GET', '/api/show');
    assert.deepEqual([s.demo, s.show.ticket.price, s.show.ticket.fiat, s.cardTickets, s.artistKey || null], [name, null, null, null, null], name);
    for (const pence of [0, 1, 1500, 5000]) assert.notEqual((await press(f, pence)).in, true, `${name}, ${pence}p`);
    for (const path of ['/api/card-ticket', '/api/ticket']) { const r = await k.call('POST', path, { 'X-Pass': f.pass }, { as: 'room', blind: f.t.B_, pence: 1500, sats: 39000, token: 'cashuB' }); assert.ok(r.status >= 400 && r.status < 500 && !r.in, `${name} ${path}: ${r.status} ${r.text}`); }
    assert.deepEqual([stripe.made.length, await k.on(() => count('tickets')), await k.on(() => count('card_tickets'))], [0, 0, 0], name);
  }
});

test('their tickets open their own demo’s door, once, and nobody else’s: not the Bakers’, not each other’s, not a real door', async () => {
  for (const name of Object.keys(GIVEN)) {
    await start(name);
    const mine = k; const proof = await freeTicket(await fan());
    assert.equal((await k.call('POST', '/api/door/scan', { 'X-Admin': SETUP }, { proof: await proof() })).result, 'demo', `${name}: a real door`);
    for (const other of ['bakers', ...Object.keys(GIVEN), 'room'].filter((x) => x !== name)) {
      const theirs = await proof();
      await start(other);
      await freeTicket(await fan(7)).catch(() => {}); // a key of its own is made with its first ticket
      const r = await k.call('POST', '/api/door/try', {}, { proof: theirs });
      assert.ok(r.status === 200 && r.result === 'unknown', `${name}’s ticket at ${other}: ${r.text}`);
      assert.equal(await k.on(() => count('door_in')), 0);
      k = mine;
    }
    assert.equal((await k.call('POST', '/api/door/try', {}, { proof: await proof() })).result, 'in', name);
    assert.equal((await k.call('POST', '/api/door/try', {}, { proof: await proof() })).result, 'already', name);
  }
});

test('a meetup’s words: the Ravens say nothing of a gig, an artist, a stage, tonight or a stream', () => {
  for (const name of ['ravens', 'bakers']) { const { show } = GIGS_FOR_TEST[name]; assert.doesNotMatch([show.artist, show.venue, show.town, show.description, supportLine(show)].join(' '), /\b(gig|artist|stage|tonight|stream|act)\b/i, name); }
});

// ---- 11pm to 3am.
test('a night that ends after midnight: on sale till 6 in the morning, its calendar entry ends the next day', async () => {
  await start('ravens');
  const show = await k.on(() => showOf({}));
  assert.deepEqual([show.streams, show.lastOrders], ['23:00', '03:00']);
  const next = new Date(Date.parse(`${show.date}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  for (const [at, over] of [[`${show.date}T23:30`, false], [`${next}T00:30`, false], [`${next}T03:30`, false], [`${next}T05:59`, false], [`${next}T06:00`, true]]) assert.equal(nightIsOver(show, 'on', at), over, at);
  const ics = icsOf({ show, kind: 'room', url: 'https://x.thenutpub.com/ticket' });
  assert.match(ics, new RegExp(`DTSTART[^\\r\\n]*:${show.date.replaceAll('-', '')}T230000`));
  assert.match(ics, new RegExp(`DTEND[^\\r\\n]*:${next.replaceAll('-', '')}T030000`));
  // One that ends the same evening is as it was.
  assert.match(icsOf({ show: { ...show, streams: '20:00', lastOrders: '23:00' }, kind: 'room', url: 'x' }), new RegExp(`DTEND[^\\r\\n]*:${show.date.replaceAll('-', '')}T230000`));
});

test('a support act: said by name, and a gig with none says nothing', async () => {
  await start('room');
  assert.equal(supportLine({ ...(await k.on(() => showOf({}))), support: 'Ceremony of the Keys' }), 'Support act: Ceremony of the Keys');
  for (const free of ['bakers', 'ravens']) assert.equal(supportLine(GIGS_FOR_TEST[free].show), '', `${free}: a meetup has no acts`);
  assert.equal(supportLine(gig()), '');
  assert.equal(supportLine({}), '');
  const html = page('public/ticket.html');
  assert.match(html, /id="tp-support" hidden/);
  assert.match(html, /id="tk-support" hidden/);
});

// ---- The demo card.
test('one press: Stripe’s test card by name on the demo account, one payment, one ticket, and it goes in at the door', async () => {
  for (const [name, is] of Object.entries(PAID)) {
    await start(name);
    const f = await fan();
    const r = await press(f, is.pence);
    assert.deepEqual([r.status, r.in, r.pence], [200, true, is.pence], r.text);
    assert.equal(stripe.made.length, 1);
    const [p] = stripe.made;
    assert.deepEqual([p.payment_method, p.confirm, p.amount, p.account, p['metadata[demo]']], ['pm_card_visa', 'true', String(is.pence), DEMO_ACCOUNT, 'card']);
    assert.equal(r.secret, undefined);
    assert.deepEqual([await k.on(() => count('tickets')), await k.on(() => count('card_tickets'))], [1, 1]);
    const proof = doorProof(f.t, unblind(f.t, r.sig, (await k.on(gigKey)).pub), stepAt(Date.now()));
    assert.equal((await k.call('POST', '/api/door/try', {}, { proof })).result, 'in');
    // Pressed again with the ticket in hand: the same ticket, no second payment.
    const again = await press(f, is.pence);
    assert.notEqual(again.in, true);
    assert.equal(stripe.made.length, 1);
  }
});

test('two presses at once: one payment, one ticket, nothing sent back; a press cut off half way frees itself', async () => {
  await start('room');
  stripe.slow = 30;
  const f = await fan();
  const both = await Promise.all([press(f, 5000), press(f, 5000), press(f, 5000)]);
  assert.equal(both.filter((r) => r.in).length, 1);
  assert.deepEqual(both.filter((r) => !r.in).map((r) => [r.status, r.error]), [[409, 'paying'], [409, 'paying']]);
  assert.deepEqual([stripe.made.length, stripe.refunds, await k.on(() => count('tickets'))], [1, 0, 1]);
  assert.equal((await k.on(() => all("SELECT key FROM kv WHERE key LIKE 'demoCard:%'"))).length, 0);
  // Left behind by a press that never ended.
  const g = await fan(6);
  await k.on(() => kv.set(`demoCard:${g.pass}`, Date.now() - 5_000));
  assert.equal((await press(g, 5000)).error, 'paying');
  await k.on(() => kv.set(`demoCard:${g.pass}`, Date.now() - 31_000));
  assert.equal((await press(g, 5000)).in, true);
});

test('Stripe down, or a price that isn’t the page’s: no ticket, nothing paid, and the next press works', async () => {
  await start('room');
  const f = await fan();
  const works = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('down'); };
  assert.equal((await press(f, 5000)).status, 502);
  globalThis.fetch = works;
  assert.notEqual((await press(f, 100)).in, true);
  assert.deepEqual([stripe.made.length, await k.on(() => count('tickets'))], [0, 0]);
  assert.equal((await press(f, 5000)).in, true);
});

test('the demo card is refused everywhere but a demo’s own stage', async () => {
  const shut = async (what, where) => {
    const f = { pass: (await k.call('POST', '/api/pass', {}, {}, where)).pass, t: await ticketFrom(new Uint8Array(32).fill(5)) };
    const r = await press(f, 5000, where);
    assert.equal(r.status, 404, `${what}: ${r.text}`);
    if (!where) assert.equal((await k.call('GET', '/api/show')).demoCard, false, what);
    assert.deepEqual([stripe.made.length, await k.on(() => count('tickets'))], [0, 0], what);
  };
  await start('room');
  await shut('thenutpub.com', 'front');
  // Every other gig a stage can hold, and a demo that isn't its stage's one gig.
  for (const at of ONLY.filter((x) => !TRY.includes(x))) { await k.on(() => kv.set('setlist', { at, done: [], only: true })); await shut(at); }
  await k.on(() => kv.set('setlist', { at: 'room', done: [] })); await shut('room, not only');
  await k.on(() => kv.set('setlist', { at: 'yours', done: [] })); await shut('an artist’s own gig on a stage');
  // An artist's own Stripe, or none.
  await start('room');
  await k.on(() => kv.set('stripe', { account: 'acct_someone', on: true })); await shut('another Stripe account');
  await k.on(() => kv.set('stripe', { account: DEMO_ACCOUNT, on: false })); await shut('cards off');
  await k.on(() => kv.set('stripe', null)); await shut('no Stripe');
  // A real gig with cards on.
  await start('room');
  await k.on(() => people(gig({ ticket: { free: false, fiat: 15, price: 39000 } })));
  await k.on(() => kv.set('stripe', { account: DEMO_ACCOUNT, on: true }));
  await shut('a real gig');
});

test('never with a live Stripe key; on an invited artist’s stage only while it’s held to free tickets, and never on their account (fr01)', async () => {
  for (const key of ['sk_live_x', 'rk_live_x', '', 'nonsense']) {
    await start('room');
    configure({ ...k.env, STRIPE_SECRET_KEY: key });
    assert.equal(await k.on(demoCard), false, key || 'no key');
  }
  for (const key of ['sk_test_x', 'rk_test_x']) { await start('room', { STRIPE_SECRET_KEY: key }); assert.equal(await k.on(demoCard), true, key); }
  const kept = sqliteStage(k.store, { id: STAGE, adminKey: SETUP, kept: true });
  await withStage(kept, async () => { await kv.set('stripe', { account: 'acct_theirs', on: true });
    assert.equal(await demoCard(), true); assert.equal(await payAccount(), DEMO_ACCOUNT);
    kept.mint = 'https://real.test'; configure({ ...k.env, PAID_STAGES: STAGE }); // switched on
    assert.equal(await demoCard(), false); assert.equal(await payAccount(), 'acct_theirs'); });
});

test('the page: the demo card needs the server’s word, brings no Stripe script, and says nothing is charged', () => {
  assert.match(page('client/ticketpage/base.js'), /const DEMO_CARD = !!info\.demoCard && !PREVIEW;/);
  const card = page('client/ticketpage/card.js');
  const mine = card.slice(card.indexOf('async function payDemo'), card.indexOf('export function cardStart'));
  assert.doesNotMatch(mine, /openCard|cardtip|stripeFields/);
  assert.match(card, /export function cardStart\(\) \{\n  if \(DEMO_CARD\) \{[\s\S]*?payDemo;\n    return;\n/);
  assert.equal(DEMO_PAY.card, 'Demo card, nothing is charged');
  for (const w of Object.values(DEMO_PAY)) { assert.ok(w.split(' ').length <= 9, w); assert.doesNotMatch(w, /\b(we|our|us|token|mint|server|cashu)\b/i, w); }
  // No card number anywhere the site runs from.
  for (const f of ['server/cardticket.js', 'server/stripe.js', 'client/demo.js', 'client/ticketpage/card.js']) assert.doesNotMatch(page(f), /4242/, f);
});

test('its Bitcoin side is only a demo’s: a real gig’s key is the artist’s own, and never made up for them', async () => {
  await start('bakers'); // free: none needed
  assert.equal(await k.on(() => kv.get('artistKey', null)), null);
  await start('room', { MINT_TEST: '0' }); // real sats: a key nobody holds would lose them
  assert.equal(await k.on(() => kv.get('artistKey', null)), null);
  await start('longy');
  assert.equal(await k.on(() => kv.get('artistKey', null)), null);
});

test('their addresses: /try/room, /try/vip, /try/ravens and /try/ficklepickle; /try/longy is still not one', async () => {
  await start('room');
  for (const [path, status] of [['/try/room', 200], ['/try/vip', 200], ['/try/ravens', 200], ['/try/ficklepickle', 200], ['/try/bakers', 200], ['/try/longy', 404], ['/try/Ravens', 404]]) assert.equal((await k.raw('GET', path, {}, null, 'front')).status, status, path);
  assert.equal(ukTime().length, 16);
});
