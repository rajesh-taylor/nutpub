// Stripe's notes (session 81): only a note Stripe signed, within five minutes, is heard; it lands a card ticket or tip
// from a closed tab once, on the stage it names, after asking Stripe itself; a refund the artist gives in Stripe comes
// off Takings, gives the NutPub's 5% back in the same share and stops a ticket refunded in full. Stripe is played here
// by a stand-in fetch (no network). Run: npm test
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { configure } from '../server/config.js';
import { useDb, kv, run, one, all } from '../server/db.js';
import { chain } from '../server/http.js';
import { blank } from '../server/shows.js';
import { cardMoney, landTip } from '../server/stripe.js';
import { mountCardTickets } from '../server/cardticket.js';
import { ticketFrom } from '../server/blind.js';
import { stripeSigned, parseSignature, stripeWebhook } from '../server/webhook.js';
import { onStripeEvent, feeBackFor } from '../server/stripe-events.js';

// The known answer: worked out apart from this code, with openssl:
//   printf '%s' '1764763200.<BODY>' | openssl dgst -sha256 -hmac 'whsec_nutpub_known_answer_test' -hex
const KAT = {
  secret: 'whsec_nutpub_known_answer_test', t: 1764763200,
  body: '{"id":"evt_kat","object":"event","type":"payment_intent.succeeded"}',
  sig: 'b5a0cc1244658a64b6189c01534e621ea9fe414b68dbd25fc5c8e37e8fb40d8f',
};
const SECRET = 'whsec_local_test_only';
const hmac = async (secret, text) => {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return Buffer.from(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text))).toString('hex');
};
const signedReq = async (ev, { secret = SECRET, t = Math.floor(Date.now() / 1000) } = {}) => {
  const raw = JSON.stringify(ev);
  return new Request('http://localhost/api/stripe/webhook', { method: 'POST', body: raw, headers: { 'Stripe-Signature': `t=${t},v1=${await hmac(secret, `${t}.${raw}`)}` } });
};

test('the known answer: Stripe’s signature checks, and nothing else does', async () => {
  const header = `t=${KAT.t},v1=${KAT.sig}`;
  assert.equal(await stripeSigned(KAT.secret, header, KAT.body, KAT.t), true);
  assert.equal(await stripeSigned(KAT.secret, header, KAT.body, KAT.t + 300), true); // five minutes on: still heard
  assert.equal(await stripeSigned(KAT.secret, header, KAT.body, KAT.t + 301), false); // later: an old note, refused
  assert.equal(await stripeSigned(KAT.secret, header, KAT.body, KAT.t - 301), false); // from the future
  assert.equal(await stripeSigned('whsec_another', header, KAT.body, KAT.t), false); // another secret
  assert.equal(await stripeSigned(KAT.secret, header, KAT.body.replace('evt_kat', 'evt_kau'), KAT.t), false); // the note changed
  assert.equal(await stripeSigned(KAT.secret, `t=${KAT.t + 1},v1=${KAT.sig}`, KAT.body, KAT.t), false); // the time changed
  assert.equal(await stripeSigned(KAT.secret, `t=${KAT.t},v1=${'0'.repeat(64)},v1=${KAT.sig}`, KAT.body, KAT.t), true); // a secret being rolled
  assert.equal(await stripeSigned(KAT.secret, `t=${KAT.t},v0=${KAT.sig}`, KAT.body, KAT.t), false); // only v1 counts
  assert.equal(await stripeSigned(KAT.secret, '', KAT.body, KAT.t), false);
  assert.equal(await stripeSigned('', header, KAT.body, KAT.t), false);
  assert.deepEqual(parseSignature(` t=5 , v1=${'a'.repeat(64)},v1=short,x=1`), { t: 5, v1: ['a'.repeat(64)] });
});

test('the address hears only signed, test-mode notes about a payment, and passes them to the stage they name', async () => {
  const seen = [];
  const toStage = async (stage, ev) => { seen.push([stage, ev]); return { done: true }; };
  const ev = { id: 'evt_1', type: 'payment_intent.succeeded', livemode: false, account: 'acct_artist1',
    data: { object: { id: 'pi_test00000001', metadata: { nutpub: 'ticket', stage: 'ab12cd' } } } };
  assert.equal((await stripeWebhook(await signedReq(ev), toStage, { secret: '' })).status, 503); // no secret: no webhook
  assert.equal((await stripeWebhook(await signedReq(ev, { secret: 'whsec_wrong' }), toStage, { secret: SECRET })).status, 400);
  assert.equal((await stripeWebhook(await signedReq(ev, { t: Math.floor(Date.now() / 1000) - 600 }), toStage, { secret: SECRET })).status, 400);
  assert.equal(seen.length, 0);
  assert.equal((await stripeWebhook(await signedReq(ev), toStage, { secret: SECRET })).status, 200);
  assert.deepEqual(seen, [['ab12cd', { type: 'payment_intent.succeeded', pi: 'pi_test00000001', account: 'acct_artist1' }]]);
  for (const other of [{ livemode: true }, { type: 'customer.created' }, { account: undefined }])
    assert.equal((await stripeWebhook(await signedReq({ ...ev, ...other }), toStage, { secret: SECRET })).status, 200);
  assert.equal(seen.length, 1); // none of those reached a stage
  // A stage that couldn't finish: Stripe is asked to send it again.
  assert.equal((await stripeWebhook(await signedReq(ev), async () => ({ retry: true }), { secret: SECRET })).status, 500);
});

// ---- On the stage: the same stand-ins as test/card-ticket.test.js, with application fees.
let db, routes, stripe, realFetch;
const meta = (r) => ({ meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } });
const gig = (over = {}) => {
  const s = blank();
  Object.assign(s, { artist: 'Longy', title: 'Longy live', date: '2027-01-15', cardTickets: true, capacity: null, ...over });
  s.ticket = { on: true, price: 30000, fiat: 30, locked: false };
  return s;
};
const call = async (path, pass, body) => {
  const c = { req: new Request(`http://stage.test${path}`, { method: 'POST' }), url: new URL(`http://stage.test${path}`), pass, body };
  const r = await routes[`POST ${path}`](c);
  return { status: r.status, ...(await r.json()) };
};
const paid = (id) => { stripe.pis[id].status = 'succeeded'; };
const refundInStripe = (id, pence) => { stripe.pis[id].latest_charge.amount_refunded = pence; };

beforeEach(async () => {
  db = new DatabaseSync(':memory:');
  db.exec(readFileSync('schema.sql', 'utf8'));
  useDb({ batch: (list) => Promise.all(list.map((st) => st.run())), prepare: (text) => ({ bind: (...args) => {
    const st = db.prepare(text);
    return { first: async () => st.get(...args) ?? null, all: async () => ({ results: st.all(...args) }), run: async () => meta(st.run(...args)) };
  } }) });
  configure({ MINT_URL: 'https://mint.test', MINT_TEST: '1', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PUBLISHABLE_KEY: 'pk_test_x', FEE_PERCENT: '5' });
  await kv.set('stripe', { account: 'acct_test', on: true });
  await run("INSERT OR REPLACE INTO shows (id, settings, updated) VALUES ('current', ?, ?)", JSON.stringify(gig()), new Date().toISOString());
  routes = {};
  mountCardTickets((method, path, ...steps) => { routes[`${method} ${path}`] = chain(...steps); }, async () => null);
  stripe = { made: 0, pis: {}, refunds: [], fees: {}, feeRefunds: [] };
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    const form = Object.fromEntries(new URLSearchParams(init.body || ''));
    const h = init.headers || {};
    let out = {};
    if (init.method === 'POST' && u.pathname === '/v1/payment_intents') {
      const id = `pi_test${String(++stripe.made).padStart(8, '0')}`;
      const feeId = `fee_${id}`;
      stripe.fees[feeId] = { id: feeId, amount: Number(form.application_fee_amount), amount_refunded: 0 };
      stripe.pis[id] = { id, client_secret: `${id}_secret`, status: 'requires_payment_method', currency: form.currency, amount: Number(form.amount),
        application_fee_amount: Number(form.application_fee_amount),
        metadata: { nutpub: form['metadata[nutpub]'], kind: form['metadata[kind]'], stage: form['metadata[stage]'] },
        latest_charge: { application_fee: feeId, amount_refunded: 0,
          balance_transaction: { fee_details: [{ type: 'stripe_fee', amount: 65 }], net: Number(form.amount) - 65 - Number(form.application_fee_amount) } } };
      out = stripe.pis[id];
    } else if (init.method === 'GET' && u.pathname.startsWith('/v1/payment_intents/')) {
      out = h['Stripe-Account'] === 'acct_test' ? stripe.pis[u.pathname.split('/').pop()] : {};
    } else if (init.method === 'POST' && u.pathname === '/v1/refunds') { stripe.refunds.push(form); out = { id: 're_1' }; }
    else if (u.pathname.startsWith('/v1/application_fees/')) {
      const feeId = u.pathname.split('/')[3];
      assert.equal(h['Stripe-Account'], undefined); // the NutPub's own account, not the artist's
      if (init.method === 'GET') out = stripe.fees[feeId];
      else {
        stripe.feeRefunds.push({ feeId, amount: Number(form.amount), idem: h['Idempotency-Key'] });
        stripe.fees[feeId].amount_refunded += Number(form.amount);
        out = { id: 'fr_1' };
      }
    }
    return new Response(JSON.stringify(out), { status: 200 });
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

test('a ticket from a closed tab: Stripe’s note makes it, once; the fan’s next visit finds it', async () => {
  const t = await ticketFrom(new Uint8Array(32).fill(7));
  const made = await call('/api/card-ticket', 'p1', { as: 'room', blind: t.B_ });
  assert.equal(stripe.pis[made.id].metadata.stage, 'apex'); // the stage it's for, for Stripe's notes
  // Not paid yet: the note does nothing.
  assert.deepEqual(await onStripeEvent({ type: 'payment_intent.succeeded', pi: made.id, account: 'acct_test' }), { ignored: 'status' });
  paid(made.id);
  // The tab closed. Stripe's note (sent twice, as Stripe may) makes one ticket.
  const [a, b] = await Promise.all([1, 2].map(() => onStripeEvent({ type: 'payment_intent.succeeded', pi: made.id, account: 'acct_test' })));
  assert.ok([a, b].some((x) => x.in)); // the other finds the note taken a moment ago
  assert.equal((await one('SELECT COUNT(*) AS n FROM tickets')).n, 1);
  assert.equal((await one("SELECT pass FROM card_tickets")).pass, 'p1');
  // The next visit: the page's check finds the ticket made, the gig's signature with it.
  const back = await call('/api/card-ticket/check', 'p1', { id: made.id });
  assert.equal(back.in, true);
  assert.ok(back.sig);
  assert.equal((await one('SELECT COUNT(*) AS n FROM tickets')).n, 1);
  assert.equal(stripe.refunds.length, 0);
});

test('a note for another artist’s account, or another stage on the demo account, changes nothing', async () => {
  const made = await call('/api/card-ticket', 'p1', { as: 'room', blind: (await ticketFrom(new Uint8Array(32).fill(8))).B_ });
  paid(made.id);
  assert.deepEqual(await onStripeEvent({ type: 'payment_intent.succeeded', pi: made.id, account: 'acct_someone' }), { ignored: 'account' });
  stripe.pis[made.id].metadata.stage = 'zz99zz';
  assert.deepEqual(await onStripeEvent({ type: 'payment_intent.succeeded', pi: made.id, account: 'acct_test' }), { ignored: 'stage' });
  assert.equal((await one('SELECT COUNT(*) AS n FROM tickets')).n, 0);
});

test('a card tip from a closed tab: kept once and in the chat once, whoever asks first', async () => {
  const pi = { id: 'pi_tip0000001', amount: 500, application_fee_amount: 25, status: 'succeeded', metadata: { nutpub: 'tip', stage: 'apex' },
    latest_charge: { application_fee: 'fee_tip', amount_refunded: 0, balance_transaction: { fee_details: [{ type: 'stripe_fee', amount: 36 }], net: 439 } } };
  stripe.pis[pi.id] = pi; stripe.fees.fee_tip = { id: 'fee_tip', amount: 25, amount_refunded: 0 };
  await kv.set(`cardSaid:${pi.id}`, { pass: 'p1', text: 'Great set!', mod: null, at: new Date().toISOString() });
  await Promise.all([onStripeEvent({ type: 'payment_intent.succeeded', pi: pi.id, account: 'acct_test' }), landTip(pi)]);
  await onStripeEvent({ type: 'payment_intent.succeeded', pi: pi.id, account: 'acct_test' });
  assert.equal((await one('SELECT COUNT(*) AS n FROM card_tips')).n, 1);
  assert.deepEqual((await all('SELECT text, pence FROM messages')).map((r) => ({ ...r })), [{ text: 'Great set!', pence: 500 }]);
  // The artist gives £2 of it back in Stripe: £2 off, and 2/5 of the NutPub's 25p back (10p), asked once.
  refundInStripe(pi.id, 200);
  await onStripeEvent({ type: 'charge.refunded', pi: pi.id, account: 'acct_test' });
  await onStripeEvent({ type: 'charge.refunded', pi: pi.id, account: 'acct_test' }); // Stripe's note again
  assert.deepEqual(stripe.feeRefunds, [{ feeId: 'fee_tip', amount: 10, idem: 'nutpub-fee-back-fee_tip-10' }]);
  const m = await cardMoney();
  assert.deepEqual({ pence: m.pence, refunds: m.refunds, refundPence: m.refundPence, nutpub: m.nutpub, net: m.net },
    { pence: 300, refunds: 1, refundPence: 200, nutpub: 15, net: 439 - 200 + 10 });
});

test('a ticket the artist refunds in full in Stripe stops; Takings and the fan’s page say so', async () => {
  const made = await call('/api/card-ticket', 'p1', { as: 'home' });
  await run("INSERT OR REPLACE INTO shows (id, settings, updated) VALUES ('current', ?, ?)", JSON.stringify(gig({ stream: { mode: 'ticket' }, online: { fiat: 12.5, price: 10000 } })), new Date().toISOString());
  assert.ok(made.error); // no Watch online ticket on the first gig: made again below
  const made2 = await call('/api/card-ticket', 'p1', { as: 'home' });
  paid(made2.id);
  await onStripeEvent({ type: 'payment_intent.succeeded', pi: made2.id, account: 'acct_test' });
  assert.equal((await one("SELECT kind FROM tickets WHERE pass = 'p1'")).kind, 'home');
  refundInStripe(made2.id, 1250);
  assert.deepEqual(await onStripeEvent({ type: 'charge.refunded', pi: made2.id, account: 'acct_test' }), { done: 'ticket_refund' });
  assert.equal(await one("SELECT 1 AS x FROM tickets WHERE pass = 'p1'"), null); // Watch online won't play for it
  assert.deepEqual(stripe.feeRefunds.map((f) => f.amount), [63]); // the NutPub's whole 5% back (5% of £12.50, rounded)
  const check = await call('/api/card-ticket/check', 'p1', { id: made2.id });
  assert.equal(check.status, 'refunded');
  assert.match(check.detail, /Watch online ticket was refunded/);
  const m = await cardMoney();
  assert.deepEqual({ tickets: m.tickets, ticketsBack: m.ticketsBack, pence: m.pence, nutpub: m.nutpub }, { tickets: 1, ticketsBack: 1, pence: 0, nutpub: 0 });
  // The NutPub's own refund (sold out, say) already gave the 5% back: nothing more asked.
  assert.equal(await feeBackFor({ application_fee: `fee_${made2.id}`, amount_refunded: 1250 }, 1250), 63);
  assert.equal(stripe.feeRefunds.length, 1);
});

test('a payment refunded before its ticket was made gives no ticket', async () => {
  const made = await call('/api/card-ticket', 'p1', { as: 'room', blind: (await ticketFrom(new Uint8Array(32).fill(6))).B_ });
  paid(made.id); refundInStripe(made.id, 3000);
  await onStripeEvent({ type: 'payment_intent.succeeded', pi: made.id, account: 'acct_test' });
  assert.equal((await one('SELECT COUNT(*) AS n FROM tickets')).n, 0);
});
