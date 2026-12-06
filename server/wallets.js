// Apple Pay and Google Pay (session 86, board mo08): Stripe shows them only on an address registered on the account
// that takes the money. Card payments are direct charges on the artist's own Stripe account, so each stage's own
// address (<id>.thenutpub.com, or thenutpub.com for Longy) is registered there, with the NutPub's key and the
// artist's account named (Stripe-Account), never on the NutPub's own account. Stripe has no "every subdomain": each
// stage is its own. Registering costs nothing; a wallet payment is a card payment, with the same fees.
// Done when the artist's Cellar or Plan gig asks how Stripe stands (cards on), and when a judge presses the demo
// account; kept in kv 'stripe' (wallets), so it's asked of Stripe once per stage and account. localhost can't be
// registered (Stripe needs a public https address), so a local server says so and asks nothing.
import { kv, siteUrl } from './db.js';
import { stripe } from './stripe.js';

// The address to register: the stage's own public one, and only when the request came to it (so a local server,
// whose SITE_URL still names thenutpub.com, never registers a stage that isn't live).
export function walletHost(c) {
  const host = c?.url?.hostname || '';
  if (!host || host === 'localhost' || host.endsWith('.localhost') || /^[\d.]+$|^\[/.test(host)) return null;
  let site = '';
  try { site = new URL(siteUrl(c)).hostname; } catch {}
  return host === site ? host : null;
}

const state = (d) => ({ apple: d?.apple_pay?.status || null, google: d?.google_pay?.status || null });
const RETRY = 10 * 60e3; // Stripe still checking Apple's side: asked again after ten minutes, not on every visit

// Registers the stage's address on the artist's account, once; gives back what Cellar says:
// { on: true } both wallets active, { local: true } a local server, { apple, google } otherwise (Stripe's own words).
export async function walletDomain(c, account) {
  const host = walletHost(c);
  if (!account) return null;
  if (!host) return { local: true };
  const saved = (await kv.get('stripe', null)) || {};
  const w = saved.wallets;
  if (w?.host === host && w.account === account && (w.on || Date.now() - w.at < RETRY)) return w;
  try {
    const found = await stripe('GET', `/v1/payment_method_domains?domain_name=${encodeURIComponent(host)}&limit=1`, { account });
    let d = found?.data?.[0] || null;
    if (!d) d = await stripe('POST', '/v1/payment_method_domains', { account, form: { domain_name: host, enabled: 'true' }, idem: `pmd-${account}-${host}` });
    else if (state(d).apple !== 'active' || state(d).google !== 'active') d = await stripe('POST', `/v1/payment_method_domains/${d.id}/validate`, { account });
    const s = state(d);
    const out = { host, account, id: d.id, ...s, on: s.apple === 'active' && s.google === 'active', at: Date.now() };
    await kv.set('stripe', { ...((await kv.get('stripe', null)) || {}), wallets: out });
    return out;
  } catch { return { host, error: true }; } // Stripe away: asked again on the next visit
}
