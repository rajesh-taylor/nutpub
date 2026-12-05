// The ticket page (session 85, board tp01) and Bar collab (dk01): the gig's one link opens the ticket page until the
// show is live, then the player page; a fan who holds a ticket sees their ticket, not the buy page; a Bar collab is a
// drink in the one price, with no price of its own. Stripe is played here by a stand-in fetch (no network). Run: npm test
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { configure } from '../server/config.js';
import { useDb, kv, run, one } from '../server/db.js';
import { chain } from '../server/http.js';
import { blank, clean, barCollab } from '../server/shows.js';
import { mountCardTickets, cardTicketsInfo } from '../server/cardticket.js';
import { mountDoor } from '../server/door.js';
import { ticketFrom } from '../server/blind.js';
import { ticketFirst, serve } from '../server/app.js';
import { placeOf, clock, whenShort, timesLine, dayBefore, kindOf, priceOf, inTicket, homeLine, viewOf, waysOf, walletsFor, passkeyName, mapLink, feeLine, btcRefusal, doorQrLines } from '../client/ticketview.js';

let db, routes, stripe, realFetch;
const meta = (r) => ({ meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } });
const ahead = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
// The drawing's gig: Longy at the Fickle Pickle, £35 with a Bar collab, the door on.
const gig = (over = {}) => {
  const s = blank();
  Object.assign(s, { artist: 'Longy', page: 'longy', venue: 'The Fickle Pickle, 7 West Road', town: 'Westcliff-on-Sea', date: ahead(7), doors: '19:30', streams: '20:00', lastOrders: '23:00', cardTickets: true, ...over });
  s.stream = { ...s.stream, mode: 'off', ...over.stream };
  s.ticket = { on: true, price: 88900, fiat: 35, locked: false, ...over.ticket };
  s.drink = { mode: 'artist', price: null, fiat: null, locked: false, at: '', ...over.drink };
  s.door = { on: true, ...over.door };
  return s;
};
const saveGig = (s) => run("INSERT OR REPLACE INTO shows (id, settings, updated) VALUES ('current', ?, ?)", JSON.stringify(s), new Date().toISOString());
const call = async (path, pass, body) => {
  const c = { req: new Request(`http://stage.test${path}`, { method: 'POST' }), url: new URL(`http://stage.test${path}`), pass, body };
  const r = await routes[`POST ${path}`](c);
  return { status: r.status, ...(await r.json()) };
};
const doorMe = async (pass) => {
  let route;
  mountDoor((method, path, ...steps) => { if (method === 'GET' && path === '/api/door/me') route = chain(...steps); }, async () => null, async () => null, async () => null);
  const c = { req: new Request('http://stage.test/api/door/me', { headers: { 'X-Pass': pass } }), url: new URL('http://stage.test/api/door/me'), pass, params: {} };
  return (await route(c)).json();
};
const linkAt = (q = '') => ({ url: new URL(`http://stage.test/longy${q}`), req: new Request(`http://stage.test/longy${q}`) });

beforeEach(async () => {
  db = new DatabaseSync(':memory:');
  db.exec(readFileSync('schema.sql', 'utf8'));
  useDb({ batch: (list) => Promise.all(list.map((st) => st.run())), prepare: (text) => ({ bind: (...args) => {
    const st = db.prepare(text);
    return { first: async () => st.get(...args) ?? null, all: async () => ({ results: st.all(...args) }), run: async () => meta(st.run(...args)) };
  } }) });
  configure({ MINT_URL: 'https://mint.test', MINT_TEST: '1', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PUBLISHABLE_KEY: 'pk_test_x', FEE_PERCENT: '5' });
  await kv.set('stripe', { account: 'acct_test', on: true });
  await saveGig(gig());
  routes = {};
  mountCardTickets((method, path, ...steps) => { routes[`${method} ${path}`] = chain(...steps); }, async () => null);
  stripe = { made: 0, pis: {} };
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    const form = Object.fromEntries(new URLSearchParams(init.body || ''));
    let out = {};
    if (init.method === 'POST' && u.pathname === '/v1/payment_intents') {
      const id = `pi_test${String(++stripe.made).padStart(8, '0')}`;
      stripe.pis[id] = { id, client_secret: `${id}_secret`, status: 'requires_payment_method', currency: form.currency, amount: Number(form.amount),
        application_fee_amount: Number(form.application_fee_amount), metadata: { nutpub: form['metadata[nutpub]'], kind: form['metadata[kind]'], drink: form['metadata[drink]'] },
        latest_charge: { balance_transaction: { fee_details: [{ type: 'stripe_fee', amount: 65 }], net: Number(form.amount) - 65 - Number(form.application_fee_amount) } } };
      out = stripe.pis[id];
    } else if (init.method === 'GET' && u.pathname.startsWith('/v1/payment_intents/')) out = stripe.pis[u.pathname.split('/').pop()];
    return new Response(JSON.stringify(out), { status: 200 });
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

// ---- The gig's one link: the ticket page until the show is live, then the player page.
test('the gig’s link opens the ticket page weeks before, the player page once the show is live', async () => {
  assert.equal(await ticketFirst(linkAt()), true); // a week ahead, the stage waiting at doors
  assert.equal(await ticketFirst(linkAt('?live')), false); // a mod's link, and the ticket page's own way on
  assert.equal(await ticketFirst(linkAt('?view=ticket')), false); // the player page's own ticket tab
  await kv.set('stage', 'on');
  assert.equal(await ticketFirst(linkAt()), false); // the show has started
  await kv.set('stage', 'closed');
  assert.equal(await ticketFirst(linkAt()), false); // the night is over: the player page says Cheers
});

test('a demo gig goes live at once, so the judges still land on the player page', async () => {
  // Demo gigs start now (setlist.js): the stage is still 'doors', but its start time has passed, so it's open.
  const now = new Date(Date.now() - 60000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' });
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
  await saveGig(gig({ date: today, doors: '', streams: now, lastOrders: '' }));
  assert.equal(await ticketFirst(linkAt()), false);
  // A gig whose date has gone opens the player page too (it says the night is over), never a ticket to buy.
  await saveGig(gig({ date: ahead(-3) }));
  assert.equal(await ticketFirst(linkAt()), false);
});

// ---- A fan who holds a ticket sees their ticket there, not the buy page.
test('a ticket holder sees their ticket: the page knows it, and its wallet card’s code', async () => {
  const t = await ticketFrom(new Uint8Array(32).fill(5));
  const made = await call('/api/card-ticket', 'p1', { as: 'room', blind: t.B_ });
  assert.equal(made.pence, 3500); // the one price, the drink in it
  stripe.pis[made.id].status = 'succeeded';
  assert.equal((await call('/api/card-ticket/check', 'p1', { id: made.id })).in, true);
  const show = clean(gig()).show;
  const mine = await doorMe('p1');
  assert.equal(mine.ticket, true);
  assert.equal(mine.ticketKind, 'room');
  assert.match(mine.code, /^[0-9a-f]+$/); // for Add to Apple Wallet and Add to Google Wallet
  assert.equal(viewOf({ show, door: mine, kind: 'room', cardOk: true }), 'bought');
  // Another browser, with nothing bought, sees the buy page; Plan gig's phone always does.
  const theirs = await doorMe('p2');
  assert.equal(theirs.ticket, false);
  assert.equal(theirs.code, undefined);
  assert.equal(viewOf({ show, door: theirs, kind: 'room', cardOk: true }), 'buy');
  assert.equal(viewOf({ show, door: mine, kind: 'room', cardOk: true, preview: true }), 'buy');
  // A room ticket isn't a Watch online ticket.
  assert.equal(viewOf({ show: clean(gig({ stream: { mode: 'ticket' }, online: { price: 10000, fiat: 4 } })).show, door: mine, kind: 'home', cardOk: true }), 'buy');
});

test('sold out, not on sale yet, or nothing to buy: the page says so', () => {
  const show = clean(gig()).show;
  assert.equal(viewOf({ show, door: { soldOut: true }, kind: 'room', cardOk: true }), 'soldout');
  assert.equal(viewOf({ show: clean(gig({ ticket: { price: 0, fiat: null } })).show, kind: 'room', cardOk: true }), 'notyet');
  assert.equal(viewOf({ show: clean(gig({ bitcoin: false })).show, kind: 'room', cardOk: false }), 'notyet'); // card only, Stripe gone
  assert.equal(viewOf({ show, kind: null }), 'none');
  assert.deepEqual(waysOf({ show, kind: 'room', cardOk: true }), { bitcoin: true, card: true });
  assert.deepEqual(waysOf({ show, kind: 'room', cardOk: true, door: { refunded: 'Your ticket was refunded.' } }), { bitcoin: true, card: false });
  assert.deepEqual(waysOf({ show: clean(gig({ bitcoin: false })).show, kind: 'room', cardOk: true }), { bitcoin: false, card: true });
});

// ---- Bar collab (dk01): the drink in the one price, no price of its own, a surprise until the door scan.
test('a Bar collab has no drink price, and a card ticket says nothing of the drink', async () => {
  const { show, problems } = clean(gig());
  assert.equal(barCollab(show), true);
  assert.equal(problems.includes('drink.price'), false); // no drink £ box to fill in
  assert.equal(problems.includes('drink.times'), false);
  assert.deepEqual(clean(gig({ drink: { mode: 'artist', price: 5000, fiat: 5, at: '21:00' } })).show.drink, { mode: 'artist', reveal: 'door', until: '' }); // gig 3's old priced drink: a Bar collab now
  assert.equal(barCollab(clean(gig({ drink: { mode: 'off' } })).show), false);
  assert.deepEqual(await cardTicketsInfo(show), { room: 3500, home: null });
  const made = await call('/api/card-ticket', 'p1', { as: 'room', blind: (await ticketFrom(new Uint8Array(32).fill(6))).B_ });
  assert.equal(stripe.pis[made.id].amount, 3500);
  stripe.pis[made.id].status = 'succeeded';
  const out = await call('/api/card-ticket/check', 'p1', { id: made.id });
  assert.equal('drink' in out, false);
  const me = await doorMe('p1');
  assert.equal('drink' in me, false);
  assert.deepEqual(me.bar, { poured: [], said: null }); // the phone finds its own pour here, once it's in
});

test('Doors before Starts; a gig saved before session 85 still reads', () => {
  assert.ok(clean(gig({ doors: '20:30' })).problems.includes('doors.late'));
  assert.equal(clean(gig({ doors: '19:30' })).problems.includes('doors.late'), false);
  const old = clean({ artist: 'Longy', venue: 'The Bell, 1 High Street, Bath' }).show;
  assert.equal(old.town, '');
  assert.equal(old.doors, '');
  assert.equal(old.cardTickets, true); // card on by default once Stripe is connected
  assert.equal(old.bitcoin, true);
  assert.deepEqual(old.poster, { tall: 1, wide: 1 });
  assert.deepEqual(placeOf(old), { name: 'The Bell', street: '1 High Street', town: 'Bath', postcode: '', full: '1 High Street, Bath' });
});

// ---- The ticket page's words, as drawn in session 84.
test('the ticket page’s words', () => {
  const show = clean(gig({ date: '2026-12-11', postcode: 'ss0 7aa' })).show;
  // The address in full, the postcode in capitals (Rajesh: fans going may get nothing else).
  assert.deepEqual(placeOf(show), { name: 'The Fickle Pickle', street: '7 West Road', town: 'Westcliff-on-Sea', postcode: 'SS0 7AA', full: '7 West Road, Westcliff-on-Sea SS0 7AA' });
  // Times as people say them, not the 24-hour clock.
  assert.deepEqual(['19:30', '20:00', '23:00', '00:00', '12:00', '09:05', ''].map(clock), ['7:30pm', '8pm', '11pm', '12am', '12pm', '9:05am', '']);
  assert.equal(whenShort(show), 'Fri 11 Dec · Doors 7:30pm');
  assert.equal(timesLine(show), 'Doors 7:30pm · Starts 8pm · Ends 11pm \u{1F1EC}\u{1F1E7}');
  assert.equal(dayBefore(show.date), 'Thu 10 Dec');
  assert.equal(kindOf(show), 'room');
  assert.deepEqual(priceOf(show, 'room'), { pence: 3500, sats: 88900 });
  assert.deepEqual(inTicket(show, 'room'), []); // entry goes without saying; the drink is a surprise
  assert.deepEqual(inTicket(show, 'home'), ['The whole show, live']);
  assert.equal(homeLine(show, 'room'), ''); // no stream: no Can't come line
  const free = clean(gig({ stream: { mode: 'free' } })).show;
  assert.equal(homeLine(free, 'room', 'qr'), 'Or watch online from 8pm \u{1F1EC}\u{1F1E7} with this QR.'); // a laptop, the QR beside
  assert.equal(homeLine(free, 'room', 'page'), 'Or watch online from 8pm \u{1F1EC}\u{1F1E7} on this page.'); // a phone
  assert.equal(homeLine(free, 'room', 'bought'), 'Can’t come? Watch online from 8pm \u{1F1EC}\u{1F1E7} on this page.');
  assert.equal(homeLine(clean(gig({ stream: { mode: 'pay' } })).show, 'room', 'qr'), 'Or watch online from 8pm \u{1F1EC}\u{1F1E7} by the minute, with this QR.');
  assert.equal(passkeyName(show, 'room'), 'Longy · The Fickle Pickle · ticket · 11 Dec');
  const both = clean(gig({ stream: { mode: 'ticket' }, online: { price: 10000, fiat: 4 } })).show;
  assert.equal(kindOf(both, 'home'), 'home');
  assert.equal(kindOf(clean(gig({ ticket: { on: false }, stream: { mode: 'free' } })).show), null); // free stream: nothing to buy
  assert.deepEqual(walletsFor('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'), ['apple']);
  assert.deepEqual(walletsFor('Mozilla/5.0 (Linux; Android 15; Pixel 9)'), ['google']);
  assert.deepEqual(walletsFor('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), ['apple', 'google']);
  // The address opens the phone's own map; nothing without an address.
  const pickle = placeOf({ venue: 'The Fickle Pickle, 7 West Road', town: 'Westcliff-on-Sea', postcode: 'SS0 7AA' });
  assert.equal(mapLink(pickle, 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'), 'https://maps.apple.com/?q=The%20Fickle%20Pickle%2C%207%20West%20Road%2C%20Westcliff-on-Sea%20SS0%207AA');
  assert.equal(mapLink(pickle, 'Mozilla/5.0 (Linux; Android 15; Pixel 9)'), 'geo:0,0?q=The%20Fickle%20Pickle%2C%207%20West%20Road%2C%20Westcliff-on-Sea%20SS0%207AA');
  assert.equal(mapLink(pickle, 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), 'https://www.openstreetmap.org/search?query=7%20West%20Road%2C%20Westcliff-on-Sea%20SS0%207AA');
  assert.equal(mapLink(placeOf({ venue: '' }), 'iPhone'), '');
});

// ---- Session 85b (tp02): the phone screens redone.
// The page arrives filled in: the gig's public details and sold out inside it, so nothing waits and a fan with no pass
// yet is told Sold out before paying. Never the artist's Lightning address, the splits or the stream's key.
const env = () => ({ MINT_URL: 'https://mint.test', MINT_TEST: '1', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PUBLISHABLE_KEY: 'pk_test_x', FEE_PERCENT: '5',
  ASSETS: { fetch: async (u) => new Response(readFileSync(`public${new URL(u).pathname}`, 'utf8')) } });
const firstOf = async (path) => {
  const html = await (await serve(new Request(`http://stage.test${path}`), env())).text();
  const m = /<script type="application\/json" id="tp-first">(.*?)<\/script>/s.exec(html);
  return { html, first: m && JSON.parse(m[1]) };
};
test('the ticket page arrives filled in, sold out said before anyone pays', async () => {
  await saveGig(gig({ capacity: 1, lightning: 'longy@example.com', splits: [{ to: 'x@example.com', pct: 10 }] }));
  await kv.set('stage', 'doors');
  let { html, first } = await firstOf('/longy');
  assert.equal(first.info.show.artist, 'Longy');
  assert.equal(first.stage.stage, 'doors');
  assert.equal(first.soldOut, false);
  assert.equal(first.info.show.lightning, undefined); // the public answer only
  assert.equal(first.info.show.splits, undefined);
  assert.match(html, /<link rel="preload" as="image" href="[^"]+" media="\(max-width: 760px\)"/); // the photo asked for at once
  assert.doesNotMatch(html.split('id="tp-first">')[1].split('</script>')[0], /</); // nothing in it can end the script early
  await run("INSERT INTO tickets (pass, kind, sats, at) VALUES ('p1', 'room', 88900, ?)", new Date().toISOString());
  ({ first } = await firstOf('/ticket'));
  assert.equal(first.soldOut, true);
  assert.equal(viewOf({ show: first.info.show, door: { soldOut: first.soldOut }, kind: 'room', cardOk: true }), 'soldout'); // no pass yet
  // The artist adds tickets (How many fit, in Plan gig): an open sold-out page hears it, yes or no only (no counts).
  const ask = async () => (await serve(new Request('http://stage.test/api/show/sold-out'), env())).json();
  assert.deepEqual(await ask(), { soldOut: true });
  await saveGig(gig({ capacity: 2 }));
  assert.deepEqual(await ask(), { soldOut: false });
});

test('Pay in Bitcoin and the bought ticket: the words', () => {
  assert.equal(feeLine(88900, 8), '88,900 for the ticket, up to 8 for the mint.');
  assert.equal(feeLine(88900, 0), ''); // this browser already holds the mint's few sats: the price alone
  assert.equal(btcRefusal({ code: 'sold_out', message: 'Sold out.' }), 'Sold out just now.');
  assert.equal(btcRefusal({ code: 'sold_out' }, { kept: true }), 'Sold out just now. Any sats you sent stay in this browser’s wallet.');
  // The gate's words are for the artist ("Open Longy's takings page once first."): a fan never sees them.
  assert.equal(btcRefusal({ code: 'not_ready', message: 'Open Longy’s takings page once first.' }), 'Tickets can’t be bought just yet. Try again later.');
  assert.equal(btcRefusal({ code: 'not_ready', message: 'This gig takes cards only.' }), 'This gig takes cards only.');
  assert.equal(btcRefusal({ message: 'insufficient balance' }), 'Not enough came through. Try again.');
  assert.equal(btcRefusal({}), 'That didn’t work. Try again.');
  // Sold out: watching online is the way in, not an "or".
  const free = clean(gig({ stream: { mode: 'free' } })).show;
  assert.equal(homeLine(free, 'room', 'qr', true), 'Watch online from 8pm \u{1F1EC}\u{1F1E7} with this QR.');
  assert.equal(homeLine(free, 'room', 'page', true), 'Watch online from 8pm \u{1F1EC}\u{1F1E7} on this page.');
  assert.deepEqual(doorQrLines(), ['Show QR at the door.', 'It updates every 15 seconds,', 'so screenshots won’t work.']);
  // Each line short enough for a phone beside nothing, a laptop beside the QR; 14 words in all.
  assert.equal(doorQrLines().join(' ').split(/\s+/).length, 14);
});
