// Apple Pay and Google Pay (session 86): each stage's own address registered on the artist's own Stripe account
// (Stripe-Account), once; never localhost, never an address the request didn't come to. Stripe is played here by a
// stand-in fetch (no network). Run: npm test
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { configure } from '../server/config.js';
import { useDb, kv } from '../server/db.js';
import { walletHost, walletDomain } from '../server/wallets.js';

let db, calls, domains, realFetch;
const meta = (r) => ({ meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } });
const at = (href) => ({ url: new URL(href) });

beforeEach(async () => {
  db = new DatabaseSync(':memory:');
  db.exec(readFileSync('schema.sql', 'utf8'));
  useDb({ batch: (list) => Promise.all(list.map((st) => st.run())), prepare: (text) => ({ bind: (...args) => {
    const st = db.prepare(text);
    return { first: async () => st.get(...args) ?? null, all: async () => ({ results: st.all(...args) }), run: async () => meta(st.run(...args)) };
  } }) });
  configure({ MINT_URL: 'https://mint.test', MINT_TEST: '1', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PUBLISHABLE_KEY: 'pk_test_x', SITE_URL: 'https://thenutpub.com' });
  await kv.set('stripe', { account: 'acct_artist', on: true });
  calls = []; domains = {};
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    const acct = init.headers?.['Stripe-Account'];
    calls.push({ method: init.method, path: u.pathname, acct });
    const form = Object.fromEntries(new URLSearchParams(init.body || ''));
    const mine = (domains[acct] ||= []);
    let out = {};
    if (init.method === 'GET' && u.pathname === '/v1/payment_method_domains') out = { data: mine.filter((d) => d.domain_name === u.searchParams.get('domain_name')) };
    else if (init.method === 'POST' && u.pathname === '/v1/payment_method_domains') {
      const d = { id: `pmd_${mine.length + 1}`, domain_name: form.domain_name, enabled: true, apple_pay: { status: 'active' }, google_pay: { status: 'active' } };
      mine.push(d); out = d;
    } else if (init.method === 'POST' && /\/validate$/.test(u.pathname)) {
      const d = mine.find((x) => u.pathname.includes(x.id)); d.apple_pay.status = 'active'; out = d;
    }
    return new Response(JSON.stringify(out), { status: 200 });
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

test('only the address the request came to, and never localhost', () => {
  assert.equal(walletHost(at('https://thenutpub.com/longy')), 'thenutpub.com');
  assert.equal(walletHost(at('http://localhost:8849/longy')), null);
  assert.equal(walletHost(at('http://qvr4j5.localhost:8849/longy')), null);
  assert.equal(walletHost(at('http://127.0.0.1:8849/')), null);
  assert.equal(walletHost(at('https://evil.example/')), null); // not the site's own address
});

test('registered on the artist’s own account, once', async () => {
  const c = at('https://thenutpub.com/longy');
  const w = await walletDomain(c, 'acct_artist');
  assert.equal(w.on, true);
  assert.equal(w.host, 'thenutpub.com');
  assert.deepEqual(domains.acct_artist.map((d) => d.domain_name), ['thenutpub.com']);
  assert.ok(calls.every((x) => x.acct === 'acct_artist'), 'every call names the artist’s account, never the NutPub’s own');
  const n = calls.length;
  await walletDomain(c, 'acct_artist'); // Cellar opened again: Stripe isn't asked
  assert.equal(calls.length, n);
  assert.equal((await kv.get('stripe')).on, true, 'the rest of the Stripe row is kept');
});

test('a local server registers nothing and says so', async () => {
  const w = await walletDomain(at('http://qvr4j5.localhost:8849/longy'), 'acct_artist');
  assert.deepEqual(w, { local: true });
  assert.equal(calls.length, 0);
});

test('an address already registered is found, not made twice; Apple’s side checked again', async () => {
  domains.acct_artist = [{ id: 'pmd_9', domain_name: 'thenutpub.com', apple_pay: { status: 'inactive' }, google_pay: { status: 'active' } }];
  const w = await walletDomain(at('https://thenutpub.com/'), 'acct_artist');
  assert.equal(domains.acct_artist.length, 1);
  assert.ok(calls.some((x) => x.path === '/v1/payment_method_domains/pmd_9/validate'));
  assert.equal(w.on, true);
});

test('a new account (the artist reconnected) is registered again', async () => {
  await walletDomain(at('https://thenutpub.com/'), 'acct_artist');
  await walletDomain(at('https://thenutpub.com/'), 'acct_other');
  assert.equal(domains.acct_other.length, 1);
});

test('Stripe away: no throw, asked again next time', async () => {
  globalThis.fetch = async () => new Response('{}', { status: 500 });
  const w = await walletDomain(at('https://thenutpub.com/'), 'acct_artist');
  assert.equal(w.error, true);
  assert.equal((await kv.get('stripe')).wallets, undefined);
});

test('the ticket page: Apple Pay / Google Pay above the card form, not the bought view’s wallet-card row', () => {
  const html = readFileSync('public/ticket.html', 'utf8');
  const card = html.slice(html.indexOf('id="tp-card"'), html.indexOf('id="card-go"'));
  assert.match(card, /class="tp-express" id="card-wallets" hidden/);
  assert.ok(card.indexOf('card-wallets') < card.indexOf('card-spot'), 'the wallet buttons come before the card form');
  assert.doesNotMatch(card, /tp-wallets/, '.tp-wallets is the bought view’s (hidden unless a wallet card shows)');
  const js = readFileSync('client/cardtip.js', 'utf8');
  assert.match(js, /wallets: \{ applePay: 'never', googlePay: 'never' \}/, 'the card form doesn’t show the wallets again');
  assert.doesNotMatch(js, /overflow: 'never'/, 'with maxRows 1 it stops Stripe’s ready');
});
