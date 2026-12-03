// Tickets by card (session 80): a fan with no sats buys the venue ticket or the Watch online ticket at its £ price, in
// Stripe's own card box. As with card tips (stripe.js) the artist is the merchant: a direct charge on the artist's own
// Stripe account, the NutPub's 5% as Stripe's application fee; the NutPub never holds the money and asks no email.
// The ticket is the same as a sats one: the venue ticket's blinded copy (blind.js) goes with the payment and tonight's
// gig key signs it once Stripe says paid, so the door can't tell a card ticket from a sats one, nor which purchase it
// came from. Off unless the artist switches it on in Plan gig (cardTickets) and Stripe is connected in Cellar; a gig
// with a first drink keeps card tickets for later (the drink is a coin locked to the bar's key, paid in sats).
//
// One payment, one ticket: the payment is made by the server when the fan presses Pay, with a note of what it's for
// (kv cardTicket:<payment id>: this browser, the kind, the blinded ticket, the pounds, tonight's gig key). The ticket
// is given only after the server asks Stripe itself (never the page's word) and finds it paid, for that amount, on
// this gig; the note is taken in one statement (DELETE … RETURNING), so two checks can't both make a ticket, and
// card_tickets keys each ticket by Stripe's payment id. A payment the night can't honour (sold out meanwhile, a new
// night, this browser already has a ticket) is refunded at once, the 5% with it.
import { one, run, kv } from './db.js';
import { current, ticketSplit } from './shows.js';
import { json, body, now, randomHex } from './http.js';
import { stripe, stripeAccount, cardTipsOn, fee, fees } from './stripe.js';
import { isPoint } from './blind.js';
import { gigKey, keepSigned, signedFor, hasTicket } from './door.js';

// A card ticket's price in pence, from the £ price the artist set in Plan gig; null where there's no card ticket.
// room: the venue ticket, only with no first drink (for now); home: the Watch online ticket. £1 to £500.
const okPence = (p) => (Number.isInteger(p) && p >= 100 && p <= 50000 ? p : null);
const penceOf = (fiat) => (fiat ? Math.round(Number(fiat) * 100) : null);
export function cardTicketPence(show, kind) {
  if (!show?.cardTickets) return null;
  if (kind === 'room') return show.ticket?.on && !ticketSplit(show).drink ? okPence(penceOf(show.ticket.fiat)) : null;
  if (kind === 'home') return show.stream?.mode === 'ticket' ? okPence(penceOf(show.online?.fiat)) : null;
  return null;
}
// For the fan's page (/api/show): the two prices, and whether the venue ticket waits for card because of the drink.
export async function cardTicketsInfo(show) {
  if (!show?.cardTickets || !(await cardTipsOn())) return null;
  const room = cardTicketPence(show, 'room'), home = cardTicketPence(show, 'home');
  const drinkSoon = !!(show.ticket?.on && ticketSplit(show).drink);
  return room || home || drinkSoon ? { room, home, drinkSoon } : null;
}

const KIND = (k) => (k === 'home' ? 'home' : 'room');
const roomFull = async (show) => !!show.capacity && (await one("SELECT COUNT(*) AS n FROM tickets WHERE kind = 'room'")).n >= show.capacity;
const PI = /^pi_[A-Za-z0-9]{8,64}$/;

// Back to the fan's card, the NutPub's 5% with it. Asked once more if a second check gets here too: Stripe refuses a
// second refund of the same payment, which is fine.
export async function refund(id, account, why) {
  try { await stripe('POST', '/v1/refunds', { account, form: { payment_intent: id, refund_application_fee: 'true', 'metadata[nutpub]': why } }); return true; }
  catch { return false; }
}

// Stripe's word on a payment, checked against the note: paid, in pounds, the same amount, a NutPub ticket of this kind.
export function paidAsNoted(pi, note) {
  return pi?.status === 'succeeded' && pi.currency === 'gbp' && pi.amount === note.pence
    && pi.metadata?.nutpub === 'ticket' && pi.metadata?.kind === note.kind;
}

export function mountCardTickets(route, pass) {
  // Pay by card, pressed: checked as a sats ticket is (on sale, not sold out, the blinded ticket for the venue), then the
  // payment made on the artist's account. Stripe's box takes the card; nothing is charged here.
  route('POST', '/api/card-ticket', pass, async (c) => {
    const b = (await body(c)) || {};
    const kind = KIND(b.as);
    const blind = String(b.blind || '').toLowerCase();
    const { show, path } = await current(c);
    const pence = cardTicketPence(show, kind);
    const account = await stripeAccount();
    if (!pence || !account || !(await cardTipsOn())) return json({ error: 'not_ready', detail: 'No ticket by card on this gig.' }, 409);
    if (await hasTicket(c.pass)) return json({ error: 'have_one', detail: 'You already have a ticket.' }, 409);
    if (kind === 'room' && !isPoint(blind)) return json({ error: 'no_blind', detail: 'Reload the page, then buy the ticket again.' }, 400);
    if (kind === 'room' && (await roomFull(show))) return json({ error: 'sold_out', detail: 'Sold out.' }, 409);
    try {
      const what = kind === 'room' ? 'Venue ticket' : 'Watch online ticket';
      const pi = await stripe('POST', '/v1/payment_intents', { account, form: {
        amount: String(pence), currency: 'gbp', application_fee_amount: String(fee(pence)),
        'automatic_payment_methods[enabled]': 'true',
        description: `${what}: ${String(show?.title || show?.artist || 'the show').slice(0, 60)}, on the NutPub`,
        'metadata[nutpub]': 'ticket', 'metadata[kind]': kind, 'metadata[gig]': path,
      } });
      await kv.set(`cardTicket:${pi.id}`, { pass: c.pass, kind, blind: kind === 'room' ? blind : null, pence, gig: (await gigKey()).id, at: now() });
      return json({ secret: pi.client_secret, id: pi.id, pence });
    } catch (e) { return json({ error: 'stripe', detail: e.message }, 502); }
  });

  // After Stripe's box says paid, and again on a later visit if the tab closed first: the server asks Stripe, then
  // gives the ticket once. The same browser only (the note names it). Asked again once made: the same ticket back.
  route('POST', '/api/card-ticket/check', pass, async (c) => {
    const id = String((await body(c))?.id || '');
    if (!PI.test(id)) return json({ error: 'not_card_ticket' }, 400);
    const made = await one('SELECT kind, pence FROM card_tickets WHERE pi = ? AND pass = ?', id, c.pass);
    if (made) return json({ status: 'succeeded', in: true, pence: made.pence, ...(made.kind === 'room' ? await signedFor(c.pass, (await one('SELECT blind FROM blinded WHERE pass = ?', c.pass))?.blind) : {}) });
    const noteRow = await one('SELECT value FROM kv WHERE key = ?', `cardTicket:${id}`);
    const note = noteRow ? JSON.parse(noteRow.value) : null;
    if (!note) return json({ status: 'unknown' }); // taken by a check a moment ago (the page asks again), or never made here
    if (note.pass !== c.pass) return json({ error: 'not_yours' }, 403);
    const account = await stripeAccount();
    if (!account) return json({ error: 'not_ready' }, 409);
    let pi;
    try { pi = await stripe('GET', `/v1/payment_intents/${id}?expand[]=latest_charge.balance_transaction`, { account }); }
    catch (e) { return json({ error: 'stripe', detail: e.message }, 502); }
    if (pi.status !== 'succeeded') return json({ status: pi.status }); // not paid (yet): the note stays for the next check
    if (!paidAsNoted(pi, note)) return json({ error: 'not_card_ticket' }, 400);
    // Paid. Take the note: only one check gets it.
    const took = await one('DELETE FROM kv WHERE key = ? RETURNING value', `cardTicket:${id}`);
    if (!took) return json({ status: 'unknown' });
    const { show } = await current(c);
    const back = async (why, detail) => json({ status: 'refunded', refunded: await refund(id, account, why), detail });
    if (note.gig !== (await gigKey()).id) return back('new_night', 'This gig’s night has moved on. Your card has been refunded.');
    if (await hasTicket(c.pass)) return back('have_one', 'You already had a ticket. Your card has been refunded.');
    if (note.kind === 'room' && (await roomFull(show))) return back('sold_out', 'Sold out just before your card went through. Your card has been refunded.');
    try {
      const f = fees(pi);
      await run('INSERT INTO card_tickets (pi, pass, kind, pence, fee, stripe_fee, net, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        id, c.pass, note.kind, pi.amount, pi.application_fee_amount || 0, f.stripeFee ?? null, f.net ?? null, now());
      await run('INSERT INTO tickets (pass, sats, at, kind, code) VALUES (?, 0, ?, ?, ?)', c.pass, now(), note.kind, randomHex(12));
      if (note.kind === 'room') await keepSigned(c.pass, note.blind);
    } catch (e) {
      // Something broke half way: the note goes back, so the next check tries again; the payment stays the artist's.
      await run('DELETE FROM card_tickets WHERE pi = ? AND NOT EXISTS (SELECT 1 FROM tickets WHERE pass = ?)', id, c.pass).catch(() => {});
      await run('INSERT OR IGNORE INTO kv (key, value) VALUES (?, ?)', `cardTicket:${id}`, took.value).catch(() => {});
      console.log(`card ticket ${id}: ${String(e.message).slice(0, 160)}`);
      return json({ status: 'retry' }, 503);
    }
    // Two fans for the last place at once: the later one goes back to the card.
    if (note.kind === 'room' && show.capacity && (await one("SELECT COUNT(*) AS n FROM tickets WHERE kind = 'room'")).n > show.capacity) {
      const last = await one("SELECT pass FROM tickets WHERE kind = 'room' ORDER BY at DESC, rowid DESC LIMIT 1");
      if (last?.pass === c.pass) {
        await run('DELETE FROM tickets WHERE pass = ?', c.pass); await run('DELETE FROM blinded WHERE pass = ?', c.pass);
        await run('DELETE FROM card_tickets WHERE pi = ?', id);
        return back('sold_out', 'Sold out just before your card went through. Your card has been refunded.');
      }
    }
    return json({ status: 'succeeded', in: true, pence: pi.amount, ...(note.kind === 'room' ? await signedFor(c.pass, note.blind) : {}) });
  });
}
