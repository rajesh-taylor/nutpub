// Send to my Lightning wallet (session 72): the server asks the artist's own Lightning address for an invoice (LUD-16,
// LUD-06) and refuses one for any other amount before the browser pays it. Amounts read from BOLT11's own examples'
// human-readable parts. Run: npm test
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { invoiceMsat, invoiceFor } from '../server/payout.js';

const DATA = 'pvjluezpp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdq5xysxxatsyp3k7enxv4js';
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

test('BOLT11: the amount from the invoice\'s human-readable part, in millisats', () => {
  assert.equal(invoiceMsat(`lnbc2500u1${DATA}`), 250_000_000n); // 2,500 µBTC: the spec's first example
  assert.equal(invoiceMsat(`lnbc20m1${DATA}`), 2_000_000_000n);
  assert.equal(invoiceMsat(`lnbc10n1${DATA}`), 1_000n); // 1 sat
  assert.equal(invoiceMsat(`lnbc9678785340p1${DATA}`), 967_878_534n); // the spec's pico example
  assert.equal(invoiceMsat(`LNBC2500U1${DATA.toUpperCase()}`), 250_000_000n);
  assert.equal(invoiceMsat(`lntb20m1${DATA}`), 2_000_000_000n);
  assert.equal(invoiceMsat(`lnbc1${DATA}`), null, 'no amount');
  assert.equal(invoiceMsat(`lnbc1p1${DATA}`), null, 'a pico amount that isn\'t whole millisats');
  assert.equal(invoiceMsat('cashuB…'), null);
  assert.equal(invoiceMsat(''), null);
});

// A Lightning address's server: its payRequest, then an invoice for whatever amount `pay` says.
function wallet({ min = 1000, max = 100_000_000_000, callback = 'https://wallet.example/cb/sam', pay = (msat) => msat, meta = {}, cb = {} } = {}) {
  const asked = [];
  globalThis.fetch = async (url) => {
    asked.push(String(url));
    const u = new URL(url);
    if (u.pathname === '/.well-known/lnurlp/sam') return Response.json({ tag: 'payRequest', callback, minSendable: min, maxSendable: max, metadata: '[["text/plain","Sam"]]', ...meta });
    if (u.pathname === '/cb/sam') { const msat = Number(u.searchParams.get('amount')); return Response.json({ pr: `lnbc${pay(msat) / 1000 * 10}n1${DATA}`, routes: [], ...cb }); }
    return new Response('no', { status: 404 });
  };
  return asked;
}

test('an invoice for exactly the amount asked, from the artist\'s own address', async () => {
  const asked = wallet();
  const out = await invoiceFor('Sam@Wallet.Example', 1234);
  assert.equal(invoiceMsat(out.invoice), 1_234_000n);
  assert.deepEqual([out.min, out.max], [1, 100_000_000]);
  assert.deepEqual(asked, ['https://wallet.example/.well-known/lnurlp/sam', 'https://wallet.example/cb/sam?amount=1234000']);
});

test('refused: another amount, the address\'s limits, its own error, no https, no address, a private host', async () => {
  const code = async (address, sats) => { try { await invoiceFor(address, sats); return 'ok'; } catch (e) { return `${e.status} ${e.detail}`; } };
  wallet({ pay: (msat) => msat + 1000 });
  assert.match(await code('sam@wallet.example', 1234), /^502 .*another amount/);
  wallet({ min: 10_000_000 });
  assert.match(await code('sam@wallet.example', 1234), /^409 .*10,000 to/);
  wallet({ max: 1_000_000 });
  assert.match(await code('sam@wallet.example', 1234), /^409 .*1 to 1,000 sats/);
  wallet({ cb: { status: 'ERROR', reason: 'Account closed' } });
  assert.match(await code('sam@wallet.example', 1234), /^409 .*Account closed/);
  wallet({ callback: 'http://wallet.example/cb/sam' });
  assert.match(await code('sam@wallet.example', 1234), /^409 .*can’t take a payment/);
  wallet({ meta: { tag: 'withdrawRequest' } });
  assert.match(await code('sam@wallet.example', 1234), /^409 /);
  assert.match(await code('', 1234), /^409 .*Plan gig/);
  assert.match(await code('sam@localhost', 1234), /^409 /);
  assert.match(await code('sam@192.168.1.2', 1234), /^409 /);
  wallet();
  assert.match(await code('sam@wallet.example', 12.5), /^409 /);
  assert.match(await code('sam@wallet.example', 0), /^409 /);
  globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
  assert.match(await code('sam@wallet.example', 1234), /^502 .*didn’t answer/);
});
