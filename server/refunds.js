// Refunds (session 82): the artist's own policy, as the seller, set once in Cellar for every gig. Fans see it in one
// line under Pay and Pay by card, before paying: the same for sats and card tickets. Words only: the NutPub never holds
// the money, so a refund is the artist's (in Stripe for a card ticket, which stops the ticket by itself; by hand for
// sats). The UK's Consumer Contracts Regulations 2013, reg. 28(1)(h): leisure services on a set date have no 14-day
// cooling-off, so "no refunds" is allowed; a cancelled gig still means money back.
// kv 'refunds': { mode: 'none' } (the default) or { mode: 'until', days: 1 | 2 | 3 | 7 } (venue tickets only).
import { kv } from './db.js';
import { json, body } from './http.js';
import { cleanRefunds } from './refund-line.js';

export const refundsInfo = async () => cleanRefunds(await kv.get('refunds', null));

export function mountRefunds(route, admin) {
  route('GET', '/api/admin/refunds', admin, async () => json(await refundsInfo()));
  route('POST', '/api/admin/refunds', admin, async (c) => {
    const policy = cleanRefunds(await body(c));
    await kv.set('refunds', policy);
    return json(policy);
  });
}
