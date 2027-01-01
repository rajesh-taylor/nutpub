// Tickets by card (session 80): one Stripe payment gives one ticket, only once Stripe itself says paid, for the noted
// amount, to the browser that started it; a payment the night can't honour goes back to the card. Stripe is played
// here by a stand-in fetch (no network). Run: npm test
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { configure } from '../server/config.js';
import { useDb, kv, run, one, all } from '../server/db.js';
import { chain } from '../server/http.js';
import { blank } from '../server/shows.js';
import { cardMoney } from '../server/stripe.js';
import { cardTicketPence, paidAsNoted, cardTicketsInfo, mountCardTickets, ticketRefunded } from '../server/cardticket.js';
import { ticketFrom, unblind } from '../server/blind.js';

let db, routes, stripe, realFetch;
const meta = (r) => ({ meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } });
const gig = (over = {}) => {
  const s = blank();
  Object.assign(s, { artist: 'Longy', title: 'Longy live', date: '2027-01-15', cardTickets: true, capacity: null, ...over });
  s.ticket = { on: true, price: 30000, fiat: 30, locked: false, ...over.ticket };
  return s;
};
// Gig 3's night: £35 with a pint on the artist in it (a Bar collab, session 85c: no drink price of its own).
const drinkGig = (over = {}) => gig({ ticket: { price: 35000, fiat: 35 }, drink: { mode: 'artist' }, ...over });
const saveGig = (s) => run("INSERT OR REPLACE INTO shows (id, settings, updated) VALUES ('current', ?, ?)", JSON.stringify(s), new Date().toISOString());
const call = async (path, pass, body) => {
  const c = { req: new Request(`http://stage.test${path}`, { method: 'POST' }), url: new URL(`http://stage.test${path}`), pass, body };
  const r = await routes[`POST ${path}`](c);
  return { status: r.status, ...(await r.json()) };
};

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
  // Stripe, played here: payments made, their state set by the test, refunds noted.
  stripe = { made: 0, pis: {}, refunds: [] };
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    const form = Object.fromEntries(new URLSearchParams(init.body || ''));
    let out = {};
    if (init.method === 'POST' && u.pathname === '/v1/payment_intents') {
      const id = `pi_test${String(++stripe.made).padStart(8, '0')}`;
      stripe.pis[id] = { id, client_secret: `${id}_secret`, status: 'requires_payment_method', currency: form.currency, amount: Number(form.amount),
        application_fee_amount: Number(form.application_fee_amount), metadata: { nutpub: form['metadata[nutpub]'], kind: form['metadata[kind]'] },
        latest_charge: { balance_transaction: { fee_details: [{ type: 'stripe_fee', amount: 65 }], net: Number(form.amount) - 65 - Number(form.application_fee_amount) } } };
      out = stripe.pis[id];
    } else if (init.method === 'GET' && u.pathname.startsWith('/v1/payment_intents/')) out = stripe.pis[u.pathname.split('/').pop()];
    else if (init.method === 'POST' && u.pathname === '/v1/refunds') { stripe.refunds.push(form); out = { id: 're_1' }; }
    return new Response(JSON.stringify(out), { status: 200 });
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

test('a card ticket has a price on every gig (tp04: set once by Stripe in Cellar), a first drink in it or not', () => {
  assert.equal(cardTicketPence(gig({ cardTickets: false }), 'room'), 3000); // a gig saved with the old switch off takes cards now
  assert.equal(cardTicketPence(gig(), 'room'), 3000);
  assert.equal(cardTicketPence(gig({ drink: { mode: 'artist', price: 5000 } }), 'room'), 3000); // session 83: the drink is in the one price
  assert.equal(cardTicketPence(gig({ ticket: { fiat: null } }), 'room'), null); // no £ price
  assert.equal(cardTicketPence(gig({ ticket: { fiat: 0.5 } }), 'room'), null); // under £1
  assert.equal(cardTicketPence(gig(), 'home'), null); // no Watch online ticket
  assert.equal(cardTicketPence(gig({ stream: { mode: 'ticket' }, online: { fiat: 12.5 } }), 'home'), 1250);
});

test('the fan’s page hears of card tickets only with Stripe on', async () => {
  assert.deepEqual(await cardTicketsInfo(gig()), { room: 3000, home: null });
  assert.deepEqual(await cardTicketsInfo(drinkGig()), { room: 3500, home: null }); // the drink is a surprise (session 85c)
  await kv.set('stripe', { account: 'acct_test', on: false });
  assert.equal(await cardTicketsInfo(gig()), null);
});

test('Stripe’s word must match the note: paid, in pounds, the amount, a ticket of that kind', () => {
  const note = { pence: 3000, kind: 'room' };
  const pi = { status: 'succeeded', currency: 'gbp', amount: 3000, metadata: { nutpub: 'ticket', kind: 'room' } };
  assert.ok(paidAsNoted(pi, note));
  for (const bad of [{ status: 'processing' }, { currency: 'eur' }, { amount: 100 }, { metadata: { nutpub: 'tip', kind: 'room' } }, { metadata: { nutpub: 'ticket', kind: 'home' } }])
    assert.equal(paidAsNoted({ ...pi, ...bad }, note), false);
});

test('one payment gives one ticket, only once Stripe says paid, to the browser that paid', async () => {
  const t = await ticketFrom(new Uint8Array(32).fill(7));
  const made = await call('/api/card-ticket', 'p1', { as: 'room', blind: t.B_ });
  assert.equal(made.status, 200);
  assert.equal(made.pence, 3000);
  assert.equal(stripe.pis[made.id].application_fee_amount, 150); // the NutPub's 5%
  // Not paid yet: no ticket, and the note waits.
  assert.equal((await call('/api/card-ticket/check', 'p1', { id: made.id })).status, 'requires_payment_method');
  assert.equal((await one('SELECT COUNT(*) AS n FROM tickets')).n, 0);
  stripe.pis[made.id].status = 'succeeded';
  assert.equal((await call('/api/card-ticket/check', 'p2', { id: made.id })).status, 403); // another browser
  // Two checks at once (the page and a reload): one ticket.
  const [a, b] = await Promise.all([call('/api/card-ticket/check', 'p1', { id: made.id }), call('/api/card-ticket/check', 'p1', { id: made.id })]);
  const got = [a, b].find((x) => x.in);
  assert.ok(got);
  assert.ok(unblind(t, got.sig, (await kv.get('gigKey')).pub)); // the gig signed this phone's blinded ticket
  const again = await call('/api/card-ticket/check', 'p1', { id: made.id });
  assert.equal(again.in, true);
  assert.deepEqual(again.sig, got.sig); // the same ticket back, never a second one
  assert.equal((await one('SELECT COUNT(*) AS n FROM tickets')).n, 1);
  assert.deepEqual({ ...(await one('SELECT kind, sats FROM tickets')) }, { kind: 'room', sats: 0 });
  assert.equal((await one('SELECT COUNT(*) AS n FROM card_tickets')).n, 1);
  assert.equal(stripe.refunds.length, 0);
});

test('sold out while the card was paying: the card is refunded, the 5% with it, and no ticket', async () => {
  await saveGig(gig({ capacity: 1 }));
  const t = await ticketFrom(new Uint8Array(32).fill(9));
  const made = await call('/api/card-ticket', 'p1', { as: 'room', blind: t.B_ });
  await run("INSERT INTO tickets (pass, sats, at, kind, code) VALUES ('p9', 30000, ?, 'room', 'c9')", new Date().toISOString()); // the last place, in sats
  stripe.pis[made.id].status = 'succeeded';
  const out = await call('/api/card-ticket/check', 'p1', { id: made.id });
  assert.equal(out.status, 'refunded');
  assert.match(out.detail, /refunded/);
  assert.deepEqual(stripe.refunds, [{ payment_intent: made.id, refund_application_fee: 'true', 'metadata[nutpub]': 'sold_out' }]);
  assert.equal(await one("SELECT 1 AS x FROM tickets WHERE pass = 'p1'"), null);
  // Refused before paying, once sold out.
  assert.equal((await call('/api/card-ticket', 'p2', { as: 'room', blind: t.B_ })).error, 'sold_out');
});

test('a gig with no date sells no ticket by card, and no payment is started', async () => {
  await saveGig(gig({ date: '' }));
  const r = await call('/api/card-ticket', 'p1', { as: 'room', blind: '02'.repeat(33) });
  assert.deepEqual([r.status, r.error, stripe.made], [409, 'not_ready', 0]);
});

test('a venue ticket by card needs its blinded copy, and nobody buys two', async () => {
  assert.equal((await call('/api/card-ticket', 'p1', { as: 'room', blind: 'nonsense' })).error, 'no_blind');
  await run("INSERT INTO tickets (pass, sats, at, kind, code) VALUES ('p1', 30000, ?, 'room', 'c1')", new Date().toISOString());
  assert.equal((await call('/api/card-ticket', 'p1', { as: 'room', blind: (await ticketFrom(new Uint8Array(32).fill(3))).B_ })).error, 'have_one');
  await saveGig(gig({ ticket: { on: false } }));
  assert.equal((await call('/api/card-ticket', 'p2', { as: 'room', blind: (await ticketFrom(new Uint8Array(32).fill(4))).B_ })).error, 'not_ready');
});

test('Takings counts card tickets in the card money, apart from card tips', async () => {
  await kv.set('cardTips', [{ id: 'pi_tip', pence: 500, fee: 25, stripeFee: 36, net: 439 }]);
  const made = await call('/api/card-ticket', 'p1', { as: 'room', blind: (await ticketFrom(new Uint8Array(32).fill(5))).B_ });
  stripe.pis[made.id].status = 'succeeded';
  await call('/api/card-ticket/check', 'p1', { id: made.id });
  const m = await cardMoney();
  assert.deepEqual({ count: m.count, tipPence: m.tipPence, tickets: m.tickets, ticketPence: m.ticketPence, pence: m.pence, nutpub: m.nutpub, stripeFee: m.stripeFee, net: m.net },
    { count: 1, tipPence: 500, tickets: 1, ticketPence: 3000, pence: 3500, nutpub: 175, stripeFee: 101, net: 439 + 2785 });
  assert.deepEqual((await all('SELECT kind, pence FROM card_tickets')).map((r) => ({ ...r })), [{ kind: 'room', pence: 3000 }]);
});

// ---- Session 83, one price since 85c: a Bar collab's drink is in the card ticket's price, with no record of its own:
// the bar pours it on the ticket's door QR (test/bar.test.js).
const buyWithDrink = async (pass, fill) => {
  const made = await call('/api/card-ticket', pass, { as: 'room', blind: (await ticketFrom(new Uint8Array(32).fill(fill))).B_ });
  stripe.pis[made.id].status = 'succeeded';
  return { made, out: await call('/api/card-ticket/check', pass, { id: made.id }) };
};

test('a card ticket with a Bar collab: one payment at the one price, the 5% of all of it, no word of the drink', async () => {
  await saveGig(drinkGig());
  const { made, out } = await buyWithDrink('p1', 11);
  assert.equal(made.pence, 3500);
  assert.equal(stripe.pis[made.id].application_fee_amount, 175); // 5% of the whole £35
  assert.equal(out.in, true);
  assert.equal('drink' in out, false); // a surprise until the door scan
  assert.equal((await one('SELECT COUNT(*) AS n FROM drinks')).n, 0);
  assert.equal((await one('SELECT COUNT(*) AS n FROM locked')).n, 0);
  const m = await cardMoney();
  assert.equal('barPence' in m, false); // no bar bill: the venue is paid before the night
});

test('a browser whose card ticket was refunded isn’t sold another (it couldn’t be kept)', async () => {
  await saveGig(drinkGig());
  const a = await buyWithDrink('p1', 31);
  await ticketRefunded({ id: a.made.id, latest_charge: { amount_refunded: 3500 } }, 175);
  const again = await call('/api/card-ticket', 'p1', { as: 'room', blind: (await ticketFrom(new Uint8Array(32).fill(32))).B_ });
  assert.equal(again.error, 'refunded_here');
});

// fz01a: the card went through, the page never heard (no signal, a closed tab), and Pay by Card is pressed again.
test('paid by card and the answer lost, then Pay by Card again: no second payment, the ticket is there', async () => {
  for (const as of ['home', 'room']) {
    const b = as === 'room' ? { blind: (await ticketFrom(new Uint8Array(32).fill(5))).B_ } : {}; const made = stripe.made;
    if (as === 'home') await saveGig(gig({ stream: { mode: 'ticket' }, online: { fiat: 12.5 } }));
    const first = await call('/api/card-ticket', `twice-${as}`, { as, ...b }); assert.ok(first.id, JSON.stringify(first)); stripe.pis[first.id].status = 'succeeded';
    const again = await call('/api/card-ticket', `twice-${as}`, { as, ...b }); assert.deepEqual([again.status, again.error], [409, 'have_one'], as);
    assert.equal(stripe.made - made, 1); assert.equal(stripe.refunds.length, 0); assert.equal((await all('SELECT pi FROM card_tickets WHERE pass = ?', `twice-${as}`)).length, 1);
    assert.equal((await call('/api/card-ticket/check', `twice-${as}`, { id: first.id })).in, true, 'and the page hears of it when it asks');
  }
});
test('Pay by Card pressed again with the first not paid: another payment, and the first can still be paid in its own tab', async () => {
  await saveGig(gig({ stream: { mode: 'ticket' }, online: { fiat: 12.5 } }));
  const a = await call('/api/card-ticket', 'two-tabs', { as: 'home' }), b = await call('/api/card-ticket', 'two-tabs', { as: 'home' }); assert.ok(a.id && b.id && a.id !== b.id);
  stripe.pis[a.id].status = 'succeeded'; assert.equal((await call('/api/card-ticket/check', 'two-tabs', { id: a.id })).in, true);
});
