// The ticket page (session 85, board tp01) and Bar collab (dk01): the gig's one link opens the ticket page until the
// show is live, then the player page; a fan who holds a ticket sees their ticket, not the buy page; a Bar collab is a
// drink in the one price, with no price of its own. Stripe is played here by a stand-in fetch (no network). Run: npm test
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { configure } from '../server/config.js';
import { useDb, kv, run, one } from '../server/db.js';
import { chain } from '../server/http.js';
import { blank, clean, barCollab } from '../server/shows.js';
import { mountCardTickets, cardTicketsInfo } from '../server/cardticket.js';
import { mountDoor } from '../server/door.js';
import { ticketFrom } from '../server/blind.js';
import { ticketFirst, serve } from '../server/app.js';
import { placeOf, clock, whenShort, timesLine, dayBefore, kindOf, priceOf, inTicket, homeLine, viewOf, waysOf, walletsFor, passkeyName, mapLink, feeLine, btcRefusal, SHOW_AT, posterPhoto, DEFAULT_PHOTO, btcLine, ticketSteps, chatPress, icsOf } from '../client/ticketview.js';

// The ticket page's script and its parts (se27), read as one.
const ticketPage = ['client/ticketpage.js', ...readdirSync('client/ticketpage').map((f) => `client/ticketpage/${f}`)].map((f) => readFileSync(f, 'utf8')).join('\n');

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
  assert.equal(viewOf({ show: clean(gig({ bitcoin: false })).show, kind: 'room', cardOk: false }), 'buy'); // tp04: Bitcoin always, the old switch ignored
  assert.equal(viewOf({ show, kind: null }), 'none');
  assert.deepEqual(waysOf({ show, kind: 'room', cardOk: true }), { bitcoin: true, card: true });
  assert.deepEqual(waysOf({ show, kind: 'room', cardOk: true, door: { refunded: 'Your ticket was refunded.' } }), { bitcoin: true, card: false });
  assert.deepEqual(waysOf({ show: clean(gig({ bitcoin: false })).show, kind: 'room', cardOk: true }), { bitcoin: true, card: true });
});

test('a paid gig planned before Cellar is ever opened offers no Bitcoin button that could only fail; its card still sells', () => {
  const show = clean(gig()).show;
  assert.equal(viewOf({ show, kind: 'room', payable: false }), 'notyet');
  assert.equal(viewOf({ show, kind: 'room', payable: false, cardOk: true }), 'buy');
  assert.deepEqual(waysOf({ show, kind: 'room', payable: false, cardOk: true }), { bitcoin: false, card: true });
  assert.match(ticketPage, /const payable = PREVIEW \|\| !!info\.artistKey;/);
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
  assert.ok(!('cardTickets' in old) && !('bitcoin' in old)); // tp04: how fans pay is set once, by Stripe in Cellar
  assert.deepEqual(old.poster, { photo: '', x: 50, y: 24, tx: 50, ty: 24 }); // tp09: a face for each photo; tp03 part 3: the first wide photo, the old fixed point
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
  assert.equal(homeLine(free, 'room', 'qr'), ''); // tp04: nothing about watching online beside a room ticket on sale
  assert.equal(homeLine(free, 'room', 'page'), '');
  assert.equal(homeLine(free, 'room', 'bought'), 'Includes watching online, on this page.'); // tp04: on the ticket, not a parting line
  assert.equal(homeLine(clean(gig({ stream: { mode: 'pay' } })).show, 'room', 'qr'), '');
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
  // the picture asked for at once: the phone's or the laptop's, never both on one screen (tp09); the same one, asked once
  const early = html.match(/<link rel="preload" as="image"[^>]*>/g);
  assert.ok(early.length === 1 || (early.length === 2 && early.every((l) => /media="/.test(l)) && new Set(early).size === 2), early.join());
  for (const l of early) assert.match(l, /href="[^"]+"[^>]* fetchpriority="high">/);
  assert.doesNotMatch(html.split('id="tp-first">')[1].split('</script>')[0], /</); // nothing in it can end the script early
  await run("INSERT INTO tickets (pass, kind, sats, at) VALUES ('p1', 'room', 88900, ?)", new Date().toISOString());
  ({ first } = await firstOf('/ticket'));
  assert.equal(first.soldOut, true);
  assert.equal(viewOf({ show: first.info.show, door: { soldOut: first.soldOut }, kind: 'room', cardOk: true }), 'soldout'); // no pass yet
  // The artist adds tickets (Max. capacity, in Plan gig): an open sold-out page hears it, yes or no only (no counts).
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
  // tp09 (Rajesh 23 Dec): no line under the QR; its own frame says where to show it, four words.
  assert.deepEqual(SHOW_AT, { door: 'Show at the door', bar: 'Show at the bar' });
});

// ---- tp03 part 2: the ticket page in palette C, to Rajesh's 13 calls.
test('one photo per gig: the landscape one everywhere, cropped round one focus point', () => {
  const photos = { wide1: '/w1.jpg', wide2: '/w2.jpg', tall1: '/t1.jpg' };
  assert.equal(posterPhoto({ poster: { wide: 1, tall: 1 } }, photos), '/w1.jpg');
  assert.equal(posterPhoto({ poster: { wide: 2, tall: 1 } }, photos), '/w2.jpg'); // the artist's pick of the two
  assert.equal(posterPhoto({ poster: { wide: 2 } }, { wide1: '/w1.jpg' }), '/w1.jpg');
  assert.equal(posterPhoto({}, { tall1: '/t1.jpg' }), '/t1.jpg'); // only a portrait: that one
  assert.equal(posterPhoto({}, {}, '/old.jpg'), '/old.jpg');
  assert.equal(posterPhoto({}, {}), DEFAULT_PHOTO);
  // The page uses it for the hero, the small header while paying and the ticket's thumbnail: never a second shot.
  const js = ticketPage;
  assert.match(js, /\['tp-photo', SHOT\.url\], \['tp-mini-photo', SHOT\.small\], \['tk-photo', SHOT\.small\]/); // part 3: the artist's pick (test/photos.test.js)
  assert.doesNotMatch(js, /pick\('tall'\)|PHONE\.matches \? 'tall'/);
});

test('the tries are gone: no ?look= switch, no tries stylesheet, Stripe in the warm panel', () => {
  const js = ticketPage;
  assert.doesNotMatch(js, /TRY|look=|ticket-try|tryStripeLook/);
  assert.doesNotMatch(readFileSync('client/cardtip.js', 'utf8'), /tryStripeLook/);
  assert.throws(() => readFileSync('public/ticket-try.css'));
  assert.match(js, /stripeFields\(stripeInfo, \{ express: true, look: WARM \}\)/);
  const css = readFileSync('public/ticket.css', 'utf8');
  assert.doesNotMatch(css, /data-look/);
  // palette C, before (and after for Payment received and Saved), as named colours
  for (const v of ['--brown: #1c1611', '--panel: #2a2119', '--raised: #352a20', '--paper: #f2e5ca', '--smoke: #b8b0a1', '--gold: #cfa765', '--after: #17241d']) assert.ok(css.includes(v), v);
  // no navy left on the ticket page, but for the one line over it that's about last time (ty01b)
  assert.doesNotMatch(css.replace(/^\.ty-left \{.*$/m, ''), /var\(--navy|#050914|#111c33|#1a2848/);
  // the button set: 52px, two-line pays 64px, radius 10; Stripe's reserve 152px on a laptop
  assert.match(css, /--btn: 52px; --btn-tall: 64px; --r: 10px;/);
  assert.match(css, /@media \(min-width: 761px\) \{ \.tp-card-spot \{ min-height: 152px; \} \}/);
});

test('the ticket page’s words after tp03: Cashu or Lightning wallet, one amount, the footer, the white badge', () => {
  const html = readFileSync('public/ticket.html', 'utf8');
  assert.match(html, /Pay in Bitcoin<small>Cashu or Lightning wallet<\/small>/); // "Any" dropped: one line at 412px
  assert.doesNotMatch(html, /Any Cashu/);
  assert.equal(btcLine(88904), 'Pay 88,904 sats from your Cashu or Lightning wallet.');
  assert.match(html, /powered-by-stripe-white\.svg/);
  assert.match(html, /id="keep">Save my ticket<\/button>/); // the passkey saves the whole ticket (tp03); Rajesh's words, tp04
  assert.doesNotMatch(readFileSync('public/badges/powered-by-stripe-white.svg', 'utf8'), /#635bff/);
  // the QR always in the right-hand stub: Pay in Bitcoin and the bought ticket both
  assert.match(html, /class="tp-stub btc-stub">\s*<div class="tp-invoice" id="btc-qr-box">/);
  assert.match(html, /<div class="tk-bottom tp-stub">/);
  // the invoice's QR is the NutPub's own, as on the show's Add sats, and another comes before it runs out (as01b)
  const btc = readFileSync('client/ticketpage/bitcoin.js', 'utf8');
  assert.match(btc, /qrArtSrc\(`LIGHTNING:\$\{request\.toUpperCase\(\)\}`, \{ eye: COLOURS\.eye, peanut: true/);
  assert.match(btc, /invoices\(\{ wallet,/); assert.doesNotMatch(btc, /qrSvg/);
  // the footer: the project, Support, Privacy (capitals come from the page's style, the words stay plain)
  assert.match(html, /<footer class="tp-foot"><a [^>]+>A Refueler Labs Project<\/a><a href="\/support">Support<\/a><a href="\/privacy">Privacy<\/a><\/footer>/);
  assert.match(readFileSync('public/ticket.css', 'utf8'), /\.tp-foot \{[^}]*letter-spacing: \.18em; text-transform: uppercase;/);
});

// sp01: somebody in the room can still write and tip, from their ticket.
test('a room ticket leads to the chat once they’re let in, or from the doors where nobody checks', () => {
  const show = clean(gig({ date: '2026-12-28', doors: '19:00', streams: '20:00', door: { on: true }, stream: { mode: 'free' } })).show; const at = (more) => chatPress({ show, now: '2026-12-28T21:00', ...more });
  assert.deepEqual([at({}), at({ inside: true })], ['', 'Chat and tip']);
  assert.equal(at({ inside: true, show: { ...show, comments: false } }), `Tip ${show.artist}`); // no comments tonight: tips still go
  const loose = { ...show, door: { on: false } };
  assert.deepEqual(['2026-12-27T21:00', '2026-12-28T18:59', '2026-12-28T19:00'].map((now) => at({ show: loose, now })), ['', '', 'Chat and tip']);
  assert.deepEqual([at({ inside: true, stage: 'closed' }), at({ inside: true, show: { ...show, ticket: { on: true, free: true } } })], ['', '']); // the night over; a free meetup
});

test('a bought ticket shows its door QR at once and says what to do next', () => {
  const show = clean(gig({ date: '2026-12-28', streams: '20:00', door: { on: true } })).show;
  // The door QR from the moment of buying, weeks ahead too (Rajesh, tp03: no QR read as "wait for an email").
  for (const now of ['2026-12-06T18:00', '2026-12-27T19:59', '2026-12-28T20:00']) assert.deepEqual(ticketSteps({ show, kind: 'room', now }), { lines: [] });
  assert.deepEqual(ticketSteps({ show, kind: 'room', now: '2026-12-06T18:00', saved: true }).lines, []); // tp09: nothing under it, saved or not
  assert.deepEqual(ticketSteps({ show, kind: 'room', now: '2026-12-06T18:00', sealed: true }).lines, ['Open it with your passkey to show your door QR.']);
  assert.deepEqual(ticketSteps({ show: { ...show, door: { on: false } }, kind: 'room', now: '2026-12-06T18:00' }).lines, ['Save your ticket with a passkey.']);
  assert.deepEqual(ticketSteps({ show: { ...show, door: { on: false } }, kind: 'room', now: '2026-12-06T18:00', saved: true }).lines, ['Your ticket is saved in your passkey.']);
  const js = ticketPage;
  assert.match(js, /const showQr = scan && !!door\.mine/); // no day-before wait on this page
  assert.doesNotMatch(js, /qrFrom|qrOpen/);
  // Watch online: when and where, then Watch now once it has started.
  assert.deepEqual(ticketSteps({ show, kind: 'home', now: '2026-12-06T18:00' }).lines, ['You’re in.', 'The whole show plays on this page from 8pm \u{1F1EC}\u{1F1E7} on Mon 28 Dec.']);
  assert.deepEqual(ticketSteps({ show, kind: 'home', now: '2026-12-28T12:00' }).lines, ['You’re in.', 'The show starts on this page at 8pm \u{1F1EC}\u{1F1E7} today.']);
  assert.deepEqual(ticketSteps({ show, kind: 'home', now: '2026-12-28T20:01' }), { lines: ['It’s on now.'], watch: true });
  // Payment received: above the ticket on a phone; top right on a laptop, as on the gig page (dg01d).
  assert.match(js, /if \(view === 'bought' && PHONE\.matches\) \$\('tp-bought'\)\.prepend\(r\);/);
  const css = readFileSync('public/ticket.css', 'utf8');
  assert.match(css, /@media \(min-width: 761px\) \{ \.tp > \.received \{ left: auto; right: 20px; top: 20px; bottom: auto;/);
  // Save my ticket never falls below the ticket on a laptop: in a narrower window it's on the ticket itself (dg01d).
  assert.match(js, /const NARROW = matchMedia\('\(min-width: 761px\) and \(max-width: 1240px\)'\);/);
  assert.match(js, /\(NARROW\.matches && !SIDEWAYS\.matches \? document\.querySelector\('\.tk-top'\) : \$\('tp-bought'\)\)\.append\(\$\('tp-keep'\)\)/);
});

test('How fans pay is set once, not per gig: no switches in Plan gig; Cellar’s Stripe line says it (tp04, board tp06)', () => {
  const html = readFileSync('public/setup.html', 'utf8');
  assert.doesNotMatch(html, /How fans pay<\/h2>|Fans pay by|pay-bitcoin|card-tickets-on|Card goes to your Stripe/);
  assert.equal((html.match(/<section class="panel wide step[" ]/g) || []).length, 4); // tp09: When and where, Tickets, Pictures, The door
  const stripe = readFileSync('public/setup-stripe.js', 'utf8');
  assert.match(stripe, /'Not connected\. Fans pay in Bitcoin only\.'/);
  assert.match(stripe, /'Connected\. Fans can pay by card too\.'/);
  assert.doesNotMatch(stripe, /tip by card/);
  const s = clean(gig({ bitcoin: false, cardTickets: false })).show;
  assert.ok(!('bitcoin' in s) && !('cardTickets' in s), 'the old switches are not kept');
});

test('Comments: Off, On, With a tip (tp04: a tip always, mods or not); the mod page says so', () => {
  const html = readFileSync('public/setup.html', 'utf8');
  assert.match(html, /<span>Off<\/span>[\s\S]*<span>On<\/span>[\s\S]*<span>With a tip<\/span>/);
  assert.doesNotMatch(html, /Tip while no mod/);
  assert.match(readFileSync('public/mod.html', 'utf8'), />Fans comment with a tip\. Yours are free\.</);
});

test('Cellar opens the next card to do on phones and on a first visit; Card payments never opens by itself (tp04)', () => {
  const js = readFileSync('public/setup/shelf.js', 'utf8');
  assert.doesNotMatch(js, /LAPTOP|first-run'\)\) return/);
  assert.match(js, /'stripe-card': \(\) => \(.*'Optional'\)/);
  assert.match(js, /c\.state\.textContent === 'Not yet'/);
});

test('the bought ticket’s right column in Rajesh’s order, and its words (tp04)', () => {
  const html = readFileSync('public/ticket.html', 'utf8');
  const col = html.slice(html.indexOf('<div class="tp-keep" id="tp-keep">'), html.indexOf('<!-- The page as a QR on a laptop'));
  const at = (s) => col.indexOf(s);
  assert.ok(at('id="keep"') < at('id="tp-wallets"'), 'Save my ticket before the wallets');
  assert.doesNotMatch(col, /So you can open it on any of your devices|Save it now|→|←/);
  assert.match(col, /id="keep-note">In case you lose your phone\.</);
  assert.match(col, /Ticket saved<\/p>\s*<p class="tp-small" id="saved-note" hidden>Open this page on any of your phones and your ticket is here\.</);
  assert.match(col, /<p class="tp-small tp-remind" id="wallet-note">Keep a reminder\.<\/p>/);
  const js = ticketPage;
  assert.match(js, /line\.replace\(\/ \(Your ticket is\|Both are\) below\\\.\$\/, ''\)/); // beside it on a laptop, not below
  const show = clean(gig({ date: '2026-12-28', doors: '19:30', streams: '20:00', lastOrders: '23:00', door: { on: true } })).show;
  const ics = icsOf({ show, kind: 'room', url: 'https://abc123.thenutpub.com/longy' });
  assert.match(ics, /DESCRIPTION:Your ticket: tap here at the door\.\\nhttps:\/\/abc123\.thenutpub\.com\/longy/);
  assert.doesNotMatch(icsOf({ show: { ...show, door: { on: false } }, kind: 'room', url: 'x' }), /DESCRIPTION/);
  assert.equal([SHOW_AT.door, 'Save my ticket', 'In case you lose your phone.', 'Keep a reminder.'].join(' ').split(/\s+/).length, 16); // 32 before tp09, 19 before up01b
});

test('the door QR’s frame (tp04; tp09): where to show it and THE NUTPU₿ in Bebas at the foot, no name above, the 10 s round the edge in the picture’s colour', () => {
  const html = readFileSync('public/ticket.html', 'utf8');
  const css = readFileSync('public/ticket.css', 'utf8');
  const app = readFileSync('public/app.css', 'utf8');
  const js = ticketPage;
  const frame = readFileSync('client/qframe.js', 'utf8');
  const FRAME = /<div class="qf[^"]*"[^>]*>\s*<div class="qf-code"><img [^>]*><\/div>\s*<span class="qf-foot"><b class="qf-say">Show at the door<\/b><span class="qf-sign">THE NUTPU<i>₿<\/i><\/span><\/span>\s*<svg class="qf-ring" aria-hidden="true"><rect class="qf-track"\/><rect class="qf-run"\/><\/svg>\s*<\/div>/g;
  assert.equal(html.match(FRAME)?.length, 1);
  assert.match(html, /<div class="qf-code"><img id="tk-qr-img"/);
  // bt01: the gig page's door QR in the same frame, on the Ticket tab and full screen; one set of styles, one script
  const fan = readFileSync('public/index.html', 'utf8');
  assert.equal(fan.match(FRAME)?.length, 2);
  assert.match(fan, /<div class="qf door-qf-tab" id="door-qf-tab">[\s\S]*?<img class="door-qr-tab" id="door-qr-tab"/);
  assert.match(fan, /<div class="qf door-qf" id="door-qf">[\s\S]*?<img id="door-qr"/);
  assert.doesNotMatch(fan + app, /door-bar|door-mark|class="door-artist"|Do not screenshot|Don’t screenshot/);
  assert.doesNotMatch(html + fan, /It changes every 10 seconds|This is your ticket|This QR is your ticket/); // tp09: the room goes to the code
  assert.doesNotMatch(css, /\.qf/); // the frame's styles live in app.css, shared
  assert.doesNotMatch(html + css + js + frame, /tk-bar|frametry|look=|qf-mark|Georgia/);
  assert.match(app, /\.qf-foot \{[^}]*var\(--poster\)/); // the same Bebas as the name
  assert.match(app, /\.qf-run \{ stroke: var\(--qf-edge, var\(--qf-ink\)\);/); // the picture's colour; not amber: it isn't a press
  assert.match(app, /--qf-paper: #f2e5ca; --qf-ink: #1c1611;/); // the ticket page's paper and brown, on both pages
  assert.match(app, /animation: qf-shine 1\.6s \.6s ease-in-out 1 both/); // shines once, then rests
  assert.match(js, /frameSay\(QF, /);
  assert.match(frame, /getTotalLength\(\)/); // measured, not set
  const viewer = readFileSync('client/viewer/ticket.js', 'utf8');
  assert.match(viewer, /frameSay\(\$\(id\), /);
  assert.match(viewer, /frameRun\(\$\(id\), part\)/);
  // bt01: a venue ticket's link opened on the gig page keeps its seed (it was read after the # was cleared)
  const gigPage = readFileSync('client/viewer.js', 'utf8');
  assert.ok(gigPage.indexOf('const linked = linkOf(location.hash)') > 0 && gigPage.indexOf('const linked = linkOf(location.hash)') < gigPage.indexOf("if (/^#ticket=/.test(location.hash)) history.replaceState")); // fx03: both read by two-tickets.js; in real browsers, scripts/links.js
  assert.match(js, /requestAnimationFrame\(barLoop\)/); // smooth, every frame
  // only the buttons are centred: the words under the QR and the notes read left to right
  assert.match(css, /\.tp-keep \.tp-small \{ text-align: left; \}/);
  assert.doesNotMatch(css, /\.tk-say \{[^}]*text-align: center/);
});

test('the door QR is digits at level M on both ticket pages, so its squares are bigger (wn14c-test: 57 a side, not 77)', () => {
  for (const f of ['client/ticketpage/bought.js', 'client/viewer/ticket.js']) assert.match(readFileSync(f, 'utf8'), /qrArtSrc\(doorLink\(door\.mine, step\), \{[^}]*peanut: true[^}]*\}\)/); // level M is qrArt's own (test/qr-art.test.js)
});

test('the photo is measured only once the page’s looks are in, so a slow signal never leaves a strip', () => {
  // Safari runs the script before a late style file has come (26 Dec: 140 px, for good). scripts/try.js opens it that way too.
  const main = readFileSync('client/ticketpage.js', 'utf8');
  assert.match(main, /if \(!looksIn\(\)\) addEventListener\('load', \(\) => fitHero\(\), \{ once: true \}\);/);
  assert.match(main, /\|\| !looksIn\(\)\) return;\n  const full = hero\.offsetHeight;/);
});
