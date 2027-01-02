// Refunds (session 82): the artist's own policy, as the seller, set once in Cellar for every gig. Fans see it in one
// line under Pay and Pay by card, before paying: the same for sats and card tickets. Words only: the NutPub never holds
// the money, so a refund is the artist's (in Stripe for a card ticket, which stops the ticket by itself; by hand for
// sats). The UK's Consumer Contracts Regulations 2013, reg. 28(1)(h): leisure services on a set date have no 14-day
// cooling-off, so "no refunds" is allowed; a cancelled gig still means money back.
// kv 'refunds': { mode: 'none' } (the default) or { mode: 'until', days: 1 | 2 | 3 | 7 } (venue tickets only).
//
// Once a ticket for the room has been sold, it only gets kinder than what those tickets were sold with (or01c): the line was on the page
// they paid on. Kept beside it for that: sold, how many were out when it was last changed, so one pressed by mistake can go back while
// nobody has bought; floor, the kindest anybody bought with. A Demo's tickets hold nothing. Gone with the gig (shows.js clearGig).
import { kv, one, run } from './db.js';
import { json, body } from './http.js';
import { currentShow } from './shows.js';
import { demoGig } from './onsale.js';
import { isFree } from '../client/ticketview.js';
import { cleanRefunds } from './refund-line.js';

export const refundsInfo = async () => cleanRefunds(await kv.get('refunds', null));

const kindness = (p) => (p?.mode === 'until' ? 10 - p.days : 0); // one day before is kinder than seven
export async function saveRefunds(asked) {
  const policy = cleanRefunds(asked), { show } = await currentShow(), holds = !demoGig(show) && !isFree(show);
  for (;;) {
    const was = (await kv.get('refunds', null)) || {};
    const out = holds ? await one("SELECT (SELECT COUNT(*) FROM tickets WHERE kind = 'room') AS n, EXISTS (SELECT 1 FROM places WHERE kind = 'room' AND (until > ? OR coins IS NOT NULL)) AS paying", Date.now()) : { n: 0, paying: 0 };
    const floor = out.n || out.paying ? Math.max(was.floor || 0, out.paying || out.n > (was.sold || 0) ? kindness(cleanRefunds(was)) : 0) : 0;
    if (kindness(policy) < floor) throw Object.assign(new Error('Tickets are out, so refunds can only get kinder.'), { code: 'kinder' });
    const { meta } = await run(`INSERT INTO kv (key, value) SELECT 'refunds', ? WHERE ? OR (SELECT COUNT(*) FROM tickets WHERE kind = 'room') = ? ON CONFLICT(key) DO UPDATE SET value = excluded.value`, JSON.stringify({ ...policy, ...(out.n ? { sold: out.n } : {}), ...(floor ? { floor } : {}) }), holds ? 0 : 1, out.n);
    if (meta.changes) return policy; // somebody bought since it was looked at: looked at again
  }
}

export function mountRefunds(route, admin) {
  route('GET', '/api/admin/refunds', admin, async () => json(await refundsInfo()));
  route('POST', '/api/admin/refunds', admin, async (c) => {
    try { return json(await saveRefunds(await body(c))); } catch (e) { if (e.code !== 'kinder') throw e; return json({ error: e.code, detail: e.message }, 409); }
  });
}
