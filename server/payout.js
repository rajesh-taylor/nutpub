// Send to my Lightning wallet (session 72): an invoice from the artist's own Lightning address (LUD-16, then LUD-06's
// payRequest), for Takings to pay from the artist's wallet in their browser (a NUT-05 melt at the stage's mint). The
// server only asks for the invoice and checks it's for the amount asked: it never sees a coin, and the invoice pays
// the artist's own wallet. On a real-sats stage only (mint.js): the test mint's Lightning is pretend.
// No encryption or signing here: plain HTTPS GETs, and the invoice's amount read from its human-readable part.

export const LN_ADDRESS = /^[a-z0-9._+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i; // name@wallet.example, as Plan gig saves it
// The public internet only: a name with a dot in it, never a number (however it's written) or a network's own name.
const publicHost = (host) => /^(?=.{4,253}$)([a-z0-9-]+\.)+[a-z][a-z0-9-]*[a-z0-9]$/i.test(host) && !/(^|\.)(localhost|local|internal|lan|home|arpa|invalid|onion)$/i.test(host);
// Where the invoice may come from (fx04): the address's own site, or the one a wallet is known to send its own from
// (asked of each, 24 Dec 2026). Anywhere else, nothing is asked for.
const SENDS_FROM = { 'walletofsatoshi.com': 'livingroomofsatoshi.com', 'zbd.gg': 'zebedee.io' };
const within = (host, site) => host === site || host.endsWith(`.${site}`);
const itsOwn = (from, host) => within(from, host) || within(host, from) || (!!SENDS_FROM[host] && within(from, SENDS_FROM[host]));

const fail = (detail, status = 502) => Object.assign(new Error(detail), { status, detail });
async function getJson(url) {
  let res;
  // Never on to another address (fx04): Workers have no redirect: 'error', so one is seen here, and refused.
  try { res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000), redirect: 'manual' }); } catch {
    throw fail('Your Lightning wallet’s server didn’t answer. Try again in a minute.');
  }
  if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) throw fail('Your Lightning wallet’s server sent something odd. Try again, or check the address on Plan gig.');
  const data = await res.json().catch(() => null);
  if (!data) throw fail('Your Lightning wallet’s server sent something odd. Try again, or check the address on Plan gig.');
  if (String(data.status).toUpperCase() === 'ERROR') throw fail(`Your Lightning wallet says: ${String(data.reason || 'no').slice(0, 160)}`, 409);
  return data;
}

// A BOLT11 invoice's amount, in millisats, from its human-readable part (lnbc2500u1… is 2,500 µBTC); null if none.
const PER = { m: 100_000_000n, u: 100_000n, n: 100n };
export function invoiceMsat(invoice) {
  const hrp = String(invoice || '').toLowerCase().slice(0, String(invoice || '').lastIndexOf('1'));
  const m = /^ln(?:bc|tb|bcrt|tbs)(\d+)([munp]?)$/.exec(hrp);
  if (!m) return null;
  const n = BigInt(m[1]);
  if (!m[2]) return n * 100_000_000_000n; // whole bitcoin
  if (m[2] === 'p') return n % 10n ? null : n / 10n; // pico: a tenth of a millisat
  return n * PER[m[2]];
}

// An invoice for `sats` from `address`: { invoice, min, max } (the address's own limits, in sats).
export async function invoiceFor(address, sats) {
  if (!LN_ADDRESS.test(address || '')) throw fail('Add your Lightning address on Plan gig first.', 409);
  const [name, host] = address.toLowerCase().split('@');
  if (!publicHost(host)) throw fail('That Lightning address isn’t on the public internet.', 409);
  const meta = await getJson(`https://${host}/.well-known/lnurlp/${encodeURIComponent(name)}`);
  let callback;
  try { callback = new URL(meta.callback); } catch {}
  if (meta.tag !== 'payRequest' || callback?.protocol !== 'https:') throw fail('That Lightning address can’t take a payment.', 409);
  if (callback.port || callback.username || callback.password || !publicHost(callback.hostname) || !itsOwn(callback.hostname, host)) {
    throw fail(`Your Lightning wallet’s invoices come from another site, ${callback.hostname.slice(0, 80)}. Nothing was paid.`, 409);
  }
  const min = Math.ceil(Number(meta.minSendable) / 1000) || 1;
  const max = Math.floor(Number(meta.maxSendable) / 1000) || 0;
  if (!Number.isSafeInteger(sats) || sats < min || (max && sats > max)) {
    throw fail(`Your Lightning wallet takes ${min.toLocaleString('en-GB')}${max ? ` to ${max.toLocaleString('en-GB')}` : ' or more'} sats at a time.`, 409);
  }
  callback.searchParams.set('amount', String(sats * 1000));
  const out = await getJson(callback.href);
  const invoice = String(out.pr || '');
  // Never pay more than asked: an invoice for another amount (or none) is refused here, before the browser sees it.
  if (invoiceMsat(invoice) !== BigInt(sats) * 1000n) throw fail('Your Lightning wallet sent an invoice for another amount: nothing was paid.');
  return { invoice, min, max };
}
