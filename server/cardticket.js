// Tickets by card (session 80): a fan with no sats buys the venue ticket or the Watch online ticket at its £ price, in
// Stripe's own card box. As with card tips (stripe.js) the artist is the merchant: a direct charge on the artist's own
// Stripe account, the NutPub's 5% as Stripe's application fee; the NutPub never holds the money and asks no email.
// The ticket is the same as a sats one: the venue ticket's blinded copy (blind.js) goes with the payment and tonight's
// gig key signs it once Stripe says paid, so the door can't tell a card ticket from a sats one, nor which purchase it
// came from. Off unless the artist switches it on in Plan gig (cardTickets) and Stripe is connected in Cellar.
// Session 83 (Rajesh 4 Dec): a venue ticket with a first drink sells by card too, at its one price: the drink is the
// artist's offer, costed into the ticket, nothing split out. A sats drink is a coin locked to the bar's key; a card
// drink has no coin (the whole price is in the artist's Stripe), so it's a number the bar pours once on the NutPub's
// record (door.js), and the artist settles with the venue for card drinks poured (Takings: pay the bar).
//
// One payment, one ticket: the payment is made by the server when the fan presses Pay, with a note of what it's for
// (kv cardTicket:<payment id>: this browser, the kind, the blinded ticket, the pounds, tonight's gig key). The ticket
// is given only after the server asks Stripe itself (never the page's word) and finds it paid, for that amount, on
// this gig; the note is taken in one statement (DELETE … RETURNING), so two checks can't both make a ticket, and
// card_tickets keys each ticket by Stripe's payment id. A payment the night can't honour (sold out meanwhile, a new
// night, this browser already has a ticket) is refunded at once, the 5% with it.
// Session 81: Stripe's own note (webhook.js, stripe-events.js) lands the ticket too, so a fan who closes the tab
// straight after paying has it waiting on their next visit; whichever comes first takes the note, the other finds the
// ticket made. A refund the artist gives in Stripe stops the ticket (refunded, below).
import { one, run, kv } from './db.js';
import { current, currentShow, ticketSplit, barCollab } from './shows.js';
import { json, body, now, randomHex } from './http.js';
import { stripe, stripeAccount, stageTag, cardTipsOn, fee, fees } from './stripe.js';
import { isPoint } from './blind.js';
import { gigKey, keepSigned, signedFor, hasTicket } from './door.js';

// A card ticket's price in pence, from the £ price the artist set in Plan gig; null where there's no card ticket.
// room: the venue ticket (its one price, a first drink in it or not); home: the Watch online ticket. £1 to £500.
const okPence = (p) => (Number.isInteger(p) && p >= 100 && p <= 50000 ? p : null);
const penceOf = (fiat) => (fiat ? Math.round(Number(fiat) * 100) : null);
export function cardTicketPence(show, kind) {
  if (!show?.cardTickets) return null;
  if (kind === 'room') return show.ticket?.on ? okPence(penceOf(show.ticket.fiat)) : null;
  if (kind === 'home') return show.stream?.mode === 'ticket' ? okPence(penceOf(show.online?.fiat)) : null;
  return null;
}
// The first drink's share of a card venue ticket, in pence: what the artist owes the bar once it's poured (Takings).
// The drink's £ price from Plan gig; with none, its share of the ticket's sats. Never the whole ticket.
export function cardDrinkPence(show) {
  const ticket = cardTicketPence(show, 'room');
  const { drink, total } = ticketSplit(show);
  if (!ticket || !drink) return 0;
  const p = penceOf(show.drink?.fiat) || Math.round((ticket * drink) / total);
  return p > 0 && p < ticket ? p : 0;
}
// For the fan's page (/api/show): the two prices, and whether the venue ticket has a first drink in it.
export async function cardTicketsInfo(show) {
  if (!show?.cardTickets || !(await cardTipsOn())) return null;
  const room = cardTicketPence(show, 'room'), home = cardTicketPence(show, 'home');
  return room || home ? { room, home, drink: !!cardDrinkPence(show) || barCollab(show) } : null;
}

const KIND = (k) => (k === 'home' ? 'home' : 'room');
export const roomFull = async (show) => !!show.capacity && (await one("SELECT COUNT(*) AS n FROM tickets WHERE kind = 'room'")).n >= show.capacity;
const PI = /^pi_[A-Za-z0-9]{8,64}$/;

// Back to the fan's card, the NutPub's 5% with it. Asked once more if a second check gets here too: Stripe refuses a
// second refund of the same payment, which is fine.
export async function refund(id, account, why) {
  try { await stripe('POST', '/v1/refunds', { account, form: { payment_intent: id, refund_application_fee: 'true', 'metadata[nutpub]': why } }); return true; }
  catch { return false; }
}

// Stripe's word on a payment, checked against the note: paid, in pounds, the same amount, a NutPub ticket of this kind,
// and not refunded meanwhile (session 81: an artist may refund in Stripe before the ticket was made).
export function paidAsNoted(pi, note) {
  return pi?.status === 'succeeded' && pi.currency === 'gbp' && pi.amount === note.pence
    && pi.metadata?.nutpub === 'ticket' && pi.metadata?.kind === note.kind && !(pi.latest_charge?.amount_refunded > 0);
}

export const ticketBack = (kind) => `Your ${kind === 'home' ? 'Watch online ticket' : 'ticket'} was refunded. The money is going back to your card.`;
// What the fan's page hears about a ticket already made: given (the venue ticket's signature with it), or refunded.
async function madeAnswer(made, pass) {
  if (made.refunded >= made.pence) return { status: 'refunded', refunded: true, detail: ticketBack(made.kind), pence: made.pence };
  const drink = made.kind === 'room' && !!(await one('SELECT 1 AS x FROM drinks WHERE pass = ? AND locked = 0', pass));
  return { status: 'succeeded', in: true, pence: made.pence, ...(drink ? { drink } : {}), ...(made.kind === 'room' ? await signedFor(pass, (await one('SELECT blind FROM blinded WHERE pass = ?', pass))?.blind) : {}) };
}

// The ticket for a payment Stripe says is paid (pi: Stripe's own record, asked by the NutPub, with its charge), for the
// browser that started it (the note's). The page's check and Stripe's note both come here: the note is taken in one
// statement, so one of them makes the ticket and the other finds it made. Gives back what the fan's page is told.
export async function landTicket(pi, account) {
  const id = pi.id;
  const noteRow = await one('SELECT value FROM kv WHERE key = ?', `cardTicket:${id}`);
  const note = noteRow ? JSON.parse(noteRow.value) : null;
  if (!note) {
    const made = await one('SELECT kind, pence, refunded, pass FROM card_tickets WHERE pi = ?', id);
    return made ? madeAnswer(made, made.pass) : { status: 'unknown' };
  }
  if (!paidAsNoted(pi, note)) return { error: 'not_card_ticket', code: 400 };
  // Paid. Take the note: only one check gets it.
  const took = await one('DELETE FROM kv WHERE key = ? RETURNING value', `cardTicket:${id}`);
  if (!took) return { status: 'unknown' };
  const { show } = await currentShow();
  const pass = note.pass;
  const back = async (why, detail) => ({ status: 'refunded', refunded: await refund(id, account, why), detail });
  if (note.gig !== (await gigKey()).id) return back('new_night', 'This gig’s night has moved on. Your card has been refunded.');
  if (await hasTicket(pass) || (await one('SELECT 1 AS x FROM card_tickets WHERE pass = ?', pass))) return back('have_one', 'You already had a ticket. Your card has been refunded.');
  if (note.kind === 'room' && (await roomFull(show))) return back('sold_out', 'Sold out just before your card went through. Your card has been refunded.');
  try {
    const f = fees(pi);
    await run('INSERT INTO card_tickets (pi, pass, kind, pence, fee, stripe_fee, net, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      id, pass, note.kind, pi.amount, pi.application_fee_amount || 0, f.stripeFee ?? null, f.net ?? null, now());
    await run('INSERT INTO tickets (pass, sats, at, kind, code) VALUES (?, 0, ?, ?, ?)', pass, now(), note.kind, randomHex(12));
    if (note.kind === 'room') await keepSigned(pass, note.blind);
    // Its first drink (session 83): no coin, locked = 0; the drink's pence for the bar's share.
    if (note.drink || note.collab) await run('INSERT INTO drinks (pass, locked, at, pence) VALUES (?, 0, ?, ?)', pass, now(), note.drink || 0);
  } catch (e) {
    // Something broke half way: the note goes back, so the next check tries again; the payment stays the artist's.
    await run('DELETE FROM card_tickets WHERE pi = ? AND NOT EXISTS (SELECT 1 FROM tickets WHERE pass = ?)', id, pass).catch(() => {});
    await run('DELETE FROM drinks WHERE pass = ? AND locked = 0 AND NOT EXISTS (SELECT 1 FROM card_tickets WHERE pass = ?)', pass, pass).catch(() => {});
    await run('INSERT OR IGNORE INTO kv (key, value) VALUES (?, ?)', `cardTicket:${id}`, took.value).catch(() => {});
    console.log(`card ticket ${id}: ${String(e.message).slice(0, 160)}`);
    return { status: 'retry', retry: true, code: 503 };
  }
  // Two fans for the last place at once: the later one goes back to the card.
  if (note.kind === 'room' && show.capacity && (await one("SELECT COUNT(*) AS n FROM tickets WHERE kind = 'room'")).n > show.capacity) {
    const last = await one("SELECT pass FROM tickets WHERE kind = 'room' ORDER BY at DESC, rowid DESC LIMIT 1");
    if (last?.pass === pass) {
      await run('DELETE FROM tickets WHERE pass = ?', pass); await run('DELETE FROM blinded WHERE pass = ?', pass);
      await run('DELETE FROM drinks WHERE pass = ? AND locked = 0', pass); await run('DELETE FROM card_tickets WHERE pi = ?', id);
      return back('sold_out', 'Sold out just before your card went through. Your card has been refunded.');
    }
  }
  return { status: 'succeeded', in: true, pence: pi.amount, ...(note.drink || note.collab ? { drink: true } : {}), ...(note.kind === 'room' ? await signedFor(pass, note.blind) : {}) };
}

// A refund the artist gave in Stripe (Stripe's note; pi asked again by the NutPub, with its charge): kept for Takings
// (refunded, and the 5% given back, fee_back). In full, the ticket stops: Watch online won't play for it, and the fan's
// page says it was refunded and drops the door QR. The door itself can't tell (the ticket is blind, by design). Its
// first drink stops too unless poured (a pint can't go back): the drink's row stays, so the bar sees "Refunded" (door.js
// reads the refund from card_tickets). A part refund is between the artist and the fan: the drink stays.
export async function ticketRefunded(pi, feeBack) {
  const row = await one('SELECT pass, pence FROM card_tickets WHERE pi = ?', pi.id);
  if (!row) return false; // refunded by the NutPub itself before the ticket was made, or not this stage's
  const refunded = Math.min(pi.latest_charge?.amount_refunded || 0, row.pence);
  await run('UPDATE card_tickets SET refunded = ?, fee_back = ? WHERE pi = ?', refunded, feeBack, pi.id);
  if (refunded >= row.pence) { await run('DELETE FROM tickets WHERE pass = ?', row.pass); await run('DELETE FROM blinded WHERE pass = ?', row.pass); }
  return true;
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
    // Session 83: a card ticket refunded in full leaves its row (Takings keeps the refund), keyed by this browser: a
    // second one couldn't be kept, so it isn't sold here (the money would be taken with no ticket to give).
    if (await one('SELECT 1 AS x FROM card_tickets WHERE pass = ?', c.pass)) return json({ error: 'refunded_here', detail: 'This browser’s ticket was refunded. To buy again, use another browser.' }, 409);
    if (kind === 'room' && !isPoint(blind)) return json({ error: 'no_blind', detail: 'Reload the page, then buy the ticket again.' }, 400);
    if (kind === 'room' && (await roomFull(show))) return json({ error: 'sold_out', detail: 'Sold out.' }, 409);
    try {
      const drink = kind === 'room' ? cardDrinkPence(show) : 0;
      const collab = kind === 'room' && barCollab(show); // session 85: a drink in the one price, no price of its own
      const what = kind === 'room' ? (drink || collab ? 'Venue ticket with a first drink' : 'Venue ticket') : 'Watch online ticket';
      const pi = await stripe('POST', '/v1/payment_intents', { account, form: {
        amount: String(pence), currency: 'gbp', application_fee_amount: String(fee(pence)),
        'automatic_payment_methods[enabled]': 'true',
        description: `${what}: ${String(show?.title || show?.artist || 'the show').slice(0, 60)}, on the NutPub`,
        'metadata[nutpub]': 'ticket', 'metadata[kind]': kind, 'metadata[gig]': path, 'metadata[stage]': stageTag(),
        ...(drink ? { 'metadata[drink]': String(drink) } : collab ? { 'metadata[drink]': 'collab' } : {}),
      } });
      await kv.set(`cardTicket:${pi.id}`, { pass: c.pass, kind, blind: kind === 'room' ? blind : null, pence, ...(drink ? { drink } : collab ? { collab: true } : {}), gig: (await gigKey()).id, at: now() });
      return json({ secret: pi.client_secret, id: pi.id, pence });
    } catch (e) { return json({ error: 'stripe', detail: e.message }, 502); }
  });

  // After Stripe's box says paid, and again on a later visit if the tab closed first: the server asks Stripe, then
  // gives the ticket once. The same browser only (the note names it). Asked again once made: the same ticket back, or
  // that it was refunded.
  route('POST', '/api/card-ticket/check', pass, async (c) => {
    const id = String((await body(c))?.id || '');
    if (!PI.test(id)) return json({ error: 'not_card_ticket' }, 400);
    const made = await one('SELECT kind, pence, refunded FROM card_tickets WHERE pi = ? AND pass = ?', id, c.pass);
    if (made) return json(await madeAnswer(made, c.pass));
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
    const { code, retry, ...out } = await landTicket(pi, account);
    return json(out, code || 200);
  });
}
