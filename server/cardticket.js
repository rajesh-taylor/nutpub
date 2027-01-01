// Tickets by card (session 80): a fan with no sats buys the venue ticket or the Watch online ticket at its £ price, in
// Stripe's own card box. As with card tips (stripe.js) the artist is the merchant: a direct charge on the artist's own
// Stripe account, the NutPub's fee as Stripe's application fee; the NutPub never holds the money and asks no email.
// The ticket is the same as a sats one: the venue ticket's blinded copy (blind.js) goes with the payment and tonight's
// gig key signs it once Stripe says paid, so the door can't tell a card ticket from a sats one, nor which purchase it
// came from. On for every gig once Stripe is connected in Cellar (tp04: How fans pay is set once, not per gig).
// Session 83 (Rajesh 4 Dec), one price since 85c: a Bar collab's drink is the artist's offer, costed into the ticket,
// nothing split out; the bar pours it once on the ticket's door QR (bar.js), and the artist settles with the venue
// before the night.
//
// One payment, one ticket: the payment is made by the server when the fan presses Pay, with a note of what it's for
// (kv cardTicket:<payment id>: this browser, the kind, the blinded ticket, the pounds, tonight's gig key). The ticket
// is given only after the server asks Stripe itself (never the page's word) and finds it paid, for that amount, on
// this gig; the note is taken in one statement (DELETE … RETURNING), so two checks can't both make a ticket, and
// card_tickets keys each ticket by Stripe's payment id. A payment the night can't honour (sold out meanwhile, a new
// night, the night just ended, this browser already has a ticket) is refunded at once, the fee with it. The note then says
// what became of it, so whoever asks next hears the same; a refund Stripe didn't answer is asked for again (fx04).
// Session 81: Stripe's own note (webhook.js, stripe-events.js) lands the ticket too, so a fan who closes the tab
// straight after paying has it waiting on their next visit; whichever comes first takes the note, the other finds the
// ticket made. A refund the artist gives in Stripe stops the ticket (refunded, below).
import { one, run, sql, batch, kv, all } from './db.js';
import { current, currentShow, barCollab, calledOff, stageNow, notOpen } from './shows.js';
import { json, body, now, randomHex } from './http.js';
import { stripe, stripeAccount, payAccount, stageTag, cardTipsOn, testKey, DEMO_ACCOUNT, fee, fees } from './stripe.js';
import { tryNow } from './setlist.js';
import { held } from './onsale.js';
import { isPoint } from './blind.js';
import { noStreamYet } from './live.js';
import { startCard, holdPlace, heldUp, BUSY } from './limits.js';
import { gigKey, signedSql, signedFor, hasTicket } from './tickets.js';
import { roomFull, placeOf, keepPlace, settlePlaces, ROOM_LEFT } from './places.js';
import { FREE_WORDS, nightIsOver, ukTime } from '../client/ticketview.js';
import { sellsWhole, sellsBoth, penceLeft } from '../client/ways.js';
import { towards, minuteHere } from './whole.js';

// A card ticket's price in pence, from the £ price the artist set in Plan gig; null where there's no card ticket.
// room: the venue ticket (its one price); home: the Watch online ticket. £1 to £500.
const okPence = (p) => (Number.isInteger(p) && p >= 100 && p <= 50000 ? p : null);
const penceOf = (fiat) => (fiat ? Math.round(Number(fiat) * 100) : null);
// paid: the sats of this browser's minutes, where they count towards the whole show (ww01): the same share of the pounds comes off.
export function cardTicketPence(show, kind, paid = 0) {
  if (kind === 'room') return show.ticket?.on ? okPence(penceOf(show.ticket.fiat)) : null;
  if (kind === 'home') return sellsWhole(show) ? okPence(penceLeft(show, penceOf(show.online?.fiat), paid)) : null;
  return null;
}
// For the fan's page (/api/show): the two prices.
export async function cardTicketsInfo(show) {
  if (!(await cardTipsOn())) return null;
  const room = cardTicketPence(show, 'room'), home = cardTicketPence(show, 'home');
  return room || home ? { room, home } : null;
}

// dg01b: a demo's own card. Pay by Card on a demo a stranger finishes alone (/try/room) pays in one press: Stripe's own
// test card, by its name (docs.stripe.com/testing: pm_card_visa, never a number), confirmed as the payment is made. All
// three or nothing: that demo's own stage (never an artist's), a test key, and the NutPub's demo account.
// fr01: and on an invited stage held to free tickets (onsale.js), always the demo account there, never its artist's.
export const demoCard = async () => testKey() && (await cardTipsOn()) && (held() || (!!(await tryNow()) && (await stripeAccount()) === DEMO_ACCOUNT));
export const DEMO_CARD = { payment_method: 'pm_card_visa', confirm: 'true', 'automatic_payment_methods[allow_redirects]': 'never', 'expand[]': 'latest_charge.balance_transaction', 'metadata[demo]': 'card' };
export const ONE_PRESS_MS = 30_000; // one payment at a time for each phone; a press cut off half way frees itself

const KIND = (k) => (k === 'home' ? 'home' : 'room');
const PI = /^pi_[A-Za-z0-9]{8,64}$/;

// Back to the fan's card, the NutPub's fee with it: true once Stripe has it. The key makes a second ask the same refund,
// and one Stripe has already made counts as made. Stripe takes it from the artist's own balance and keeps its first fee.
export async function refund(id, account, why) {
  try { await stripe('POST', '/v1/refunds', { account, idem: `nutpub-refund-${id}`, form: { payment_intent: id, refund_application_fee: 'true', 'metadata[nutpub]': why } }); return true; }
  catch (e) { return e.why === 'charge_already_refunded'; }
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
  return { status: 'succeeded', in: true, pence: made.pence, ...(made.kind === 'room' ? await signedFor(pass, (await one('SELECT blind FROM blinded WHERE pass = ?', pass))?.blind) : {}) };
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
  if (note.back) return { status: 'refunded', refunded: true, detail: note.back };
  if (!note.owed && !paidAsNoted(pi, note)) return { error: 'not_card_ticket', code: 400 };
  // A Bitcoin payment of this phone's, still to be heard of, is finished first: one ticket, never two paid for (places.js).
  if (!note.owed && (await placeOf(note.pass))?.coins) {
    await settlePlaces({ pass: note.pass });
    if ((await placeOf(note.pass))?.coins) return { status: 'retry', retry: true, code: 503 };
  }
  // Paid. Take the note: only one check gets it.
  const took = await one('DELETE FROM kv WHERE key = ? RETURNING value', `cardTicket:${id}`);
  if (!took) return { status: 'unknown' };
  const { show } = await currentShow();
  const pass = note.pass;
  // Never "refunded" before Stripe has said so: with no answer the note keeps what's owed, and the next check asks again.
  const back = async (why, detail) => {
    const done = await refund(id, account, why);
    await kv.set(`cardTicket:${id}`, done ? { pass, back: detail, at: note.at } : { ...note, owed: { why, detail } });
    return done ? { status: 'refunded', refunded: true, detail } : { status: 'retry', retry: true, code: 503 };
  };
  if (note.owed) return back(note.owed.why, note.owed.detail);
  if (note.gig !== (await gigKey()).id) return back('new_night', 'This gig’s night has moved on. Your card has been refunded.');
  if (await hasTicket(pass) || (await one('SELECT 1 AS x FROM card_tickets WHERE pass = ?', pass))) return back('have_one', 'You already had a ticket. Your card has been refunded.');
  // Paid in the seconds around End night (Rajesh, 25 Dec): nobody pays for a night that's over.
  if (nightIsOver(show, await stageNow(show), ukTime())) return back('over', 'The night had just ended. Your card has been refunded.');
  const soldOut = () => back('sold_out', 'Sold out just before your card went through. Your card has been refunded.');
  if (note.kind === 'room' && (await roomFull(show, pass))) return soldOut();
  try {
    // The ticket and its record together, or neither. The last place is counted inside the statement, places being paid for
    // in Bitcoin too (places.js), so two fans can't both have it: with none left `at` is empty, which the table refuses.
    const f = fees(pi), cap = note.kind === 'room' ? show.capacity || null : null, at = now();
    await batch([sql(`INSERT INTO tickets (pass, sats, at, kind, code) VALUES (?, 0, (SELECT ? WHERE ${ROOM_LEFT}), ?, ?)`, pass, at, cap, pass, Date.now(), cap, note.kind, randomHex(12)),
      sql('INSERT INTO card_tickets (pi, pass, kind, pence, fee, stripe_fee, net, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        id, pass, note.kind, pi.amount, pi.application_fee_amount || 0, f.stripeFee ?? null, f.net ?? null, at),
      ...(note.kind === 'room' ? [await signedSql(pass, note.blind)] : []), sql('DELETE FROM places WHERE pass = ?', pass)]);
  } catch (e) {
    if (/NOT NULL/i.test(String(e.message))) return soldOut();
    // Something broke half way: the note goes back, so the next check tries again; the payment stays the artist's.
    await run('INSERT OR IGNORE INTO kv (key, value) VALUES (?, ?)', `cardTicket:${id}`, took.value).catch(() => {});
    console.log(`card ticket ${id}: ${String(e.message).slice(0, 160)}`);
    return { status: 'retry', retry: true, code: 503 };
  }
  return { status: 'succeeded', in: true, pence: pi.amount, ...(note.kind === 'room' ? await signedFor(pass, note.blind) : {}) };
}

// End night (session fx04): a card payment started and not finished can't go through any more. Stripe is told to stop each
// one; one already paid isn't stopped (Stripe refuses): it's refunded when it lands (landTicket).
export async function stopCardPayments() {
  const account = await payAccount();
  if (!account) return;
  const open = (await all("SELECT key FROM kv WHERE key LIKE 'cardTicket:%' AND json_extract(value, '$.back') IS NULL AND json_extract(value, '$.at') > ? LIMIT 40", new Date(Date.now() - 3_600_000).toISOString())).map((r) => r.key.slice('cardTicket:'.length));
  await Promise.all(open.map((id) => stripe('POST', `/v1/payment_intents/${id}/cancel`, { account }).catch(() => {})));
}

// The other way about (session fx04): this phone pressed Pay by Card, never heard the end of it, and now asks to pay in
// Bitcoin. Stripe is asked first: paid, its ticket is made; not paid, that payment is stopped. Throws if Stripe can't say.
// Pay by Card pressed again (fz01a): the same is asked, so nobody's card is charged twice; one not paid yet is left alone (stop: false), as it
// may be in another tab's card form.
export async function settleCards(pass, { stop = true } = {}) {
  const open = await all("SELECT key FROM kv WHERE key LIKE 'cardTicket:%' AND json_extract(value, '$.back') IS NULL AND json_extract(value, '$.pass') = ? ORDER BY json_extract(value, '$.at') DESC LIMIT 5", pass);
  const account = open.length ? await payAccount() : null;
  if (!account) return;
  for (const { key } of open) {
    const id = key.slice('cardTicket:'.length);
    const pi = await stripe('GET', `/v1/payment_intents/${id}?expand[]=latest_charge.balance_transaction`, { account });
    if (pi.status === 'succeeded') { await landTicket(pi, account); continue; }
    if (pi.status !== 'canceled' && !stop) continue;
    if (pi.status !== 'canceled') await stripe('POST', `/v1/payment_intents/${id}/cancel`, { account });
    await run('DELETE FROM kv WHERE key = ?', key);
  }
}

// A refund the artist gave in Stripe (Stripe's note; pi asked again by the NutPub, with its charge): kept for Takings
// (refunded, and the fee given back, fee_back). In full, the ticket stops: Watch online won't play for it, and the fan's
// page says it was refunded and drops the door QR. The door itself can't tell (the ticket is blind, by design: held
// for after the privacy page, session 85c's notes); pours never pass room tickets sold. A part refund is between the
// artist and the fan.
export async function ticketRefunded(pi, feeBack) {
  const row = await one('SELECT pass, pence FROM card_tickets WHERE pi = ?', pi.id);
  if (!row) return false; // refunded by the NutPub itself before the ticket was made, or not this stage's
  const refunded = Math.min(pi.latest_charge?.amount_refunded || 0, row.pence);
  await run('UPDATE card_tickets SET refunded = ?, fee_back = ? WHERE pi = ?', refunded, feeBack, pi.id);
  if (refunded >= row.pence) { await run('DELETE FROM tickets WHERE pass = ?', row.pass); await run('DELETE FROM blinded WHERE pass = ?', row.pass); }
  return true;
}

export function mountCardTickets(route, pass) {
  // Pay by card, pressed: checked as a sats ticket is (on sale, not sold out, the blinded ticket for the venue), and a place
  // kept. An answer to give (a Response), or what the payment is for.
  const ready = async (c, shown = 0) => {
    const b = { ...((await body(c)) || {}), ...(shown ? { pence: shown } : {}) };
    const kind = KIND(b.as);
    const blind = String(b.blind || '').toLowerCase();
    const { show, path } = await current(c);
    try { await settleCards(c.pass, { stop: false }); } catch (e) { return json({ error: 'stripe', detail: e.message }, 502); } // paid by card already, and the page never heard
    if (kind === 'home') await minuteHere(show, c.pass); // a minute on its way comes off too (fz01a)
    const paid = kind === 'home' ? await towards(show, c.pass) : 0;
    const pence = cardTicketPence(show, kind, paid);
    const account = await payAccount();
    if (kind === 'home' && (await hasTicket(c.pass))) return json({ error: 'have_one', detail: 'You already have a ticket.' }, 409); // before its price: the minutes may have paid for all of it
    if (!pence || !account || !(await cardTipsOn())) return json({ error: 'not_ready', detail: 'No ticket by card on this gig.' }, 409);
    if (b.pence && pence > Number(b.pence)) return json({ error: 'dearer', detail: FREE_WORDS.changed }, 409); // never more than the price the page showed (fx04)
    if (kind === 'home' && b.pence && pence < Number(b.pence) && sellsBoth(show)) return json({ error: 'cheaper', detail: `It’s £${(pence / 100).toFixed(2).replace(/\.00$/, '')} now. Press again.` }, 409); // a minute paid for meanwhile came off (ww01)
    if (await hasTicket(c.pass)) return json({ error: 'have_one', detail: 'You already have a ticket.' }, 409);
    // Session 83: a card ticket refunded in full leaves its row (Takings keeps the refund), keyed by this browser: a
    // second one couldn't be kept, so it isn't sold here (the money would be taken with no ticket to give).
    if (await one('SELECT 1 AS x FROM card_tickets WHERE pass = ?', c.pass)) return json({ error: 'refunded_here', detail: 'This browser’s ticket was refunded. To buy again, use another browser.' }, 409);
    if (notOpen(await current(c))) return json({ error: 'not_open', detail: FREE_WORDS.notyet }, 409); // not opened on Your ticket yet (myticket.js)
    if (!show.date) return json({ error: 'not_ready', detail: 'This gig has changed. Reload the page.' }, 409); // no date, no tickets (tickets.js)
    if (kind === 'room' && !isPoint(blind)) return json({ error: 'no_blind', detail: 'Reload the page, then buy the ticket again.' }, 400);
    // Nobody pays for a night that has been, or was called off (session fx04), nor twice: a Bitcoin payment this phone was
    // cut off in the middle of is settled first (places.js).
    if (calledOff(await current(c))) return json({ error: 'called', detail: FREE_WORDS.changed }, 409);
    if (nightIsOver(show, await stageNow(show), ukTime())) return json({ error: 'over', detail: FREE_WORDS.over }, 409);
    const off = kind === 'home' && (await noStreamYet(show)); // sp01b
    if (off) return json(off, 409);
    if ((await placeOf(c.pass))?.coins) {
      await settlePlaces({ pass: c.pass });
      if (await hasTicket(c.pass)) return json({ error: 'have_one', detail: 'You already have a ticket.' }, 409);
      if ((await placeOf(c.pass))?.coins) return json({ error: 'paying', detail: 'Your Bitcoin payment is still going through.' }, 409);
    }
    if (kind === 'room' && (await roomFull(show, c.pass))) return json({ error: 'sold_out', detail: 'Sold out.' }, 409);
    const may = await startCard(c); // one internet address starts so many (limits.js)
    if (may.wait) { await heldUp(c, 'cards'); return json({ error: 'busy', detail: BUSY.card(may.wait) }, 429); }
    const no = await keepPlace(c, { show, kind, blind }); // two minutes to pay: nobody is charged for a place somebody else is paying for
    return no || { kind, blind, show, path, pence, account, paid };
  };
  // The payment made on the artist's account, and the note of what it's for.
  const makePayment = async (c, { kind, blind, show, path, pence, account }, more = {}) => {
    const collab = kind === 'room' && barCollab(show); // a Bar collab's drink is in the one price (and a surprise: session 85c)
    const what = kind === 'room' ? 'Venue ticket' : 'Watch online ticket';
    const pi = await stripe('POST', '/v1/payment_intents', { account, form: {
      amount: String(pence), currency: 'gbp', application_fee_amount: String(fee(pence)),
      'automatic_payment_methods[enabled]': 'true',
      description: `${what}: ${String(show?.title || show?.artist || 'the show').slice(0, 60)}, on the NutPub`,
      'metadata[nutpub]': 'ticket', 'metadata[kind]': kind, 'metadata[gig]': path, 'metadata[stage]': stageTag(),
      ...(collab ? { 'metadata[drink]': 'collab' } : {}), ...more,
    } });
    await kv.set(`cardTicket:${pi.id}`, { pass: c.pass, kind, blind: kind === 'room' ? blind : null, pence, gig: (await gigKey()).id, at: now() });
    return pi;
  };
  // Stripe's box takes the card; nothing is charged here.
  route('POST', '/api/card-ticket', pass, async (c) => {
    if (held()) return json({ error: 'demo', detail: 'A demo: only the demo card here.' }, 409); // never on the artist's own account (fr01)
    const it = await ready(c);
    if (it instanceof Response) return it;
    try {
      const pi = await makePayment(c, it);
      // From here no minute is asked for. One asked for while Stripe was making this payment comes off as well: this one is stopped, and the
      // page says the price it is now (fz01a).
      if (it.kind === 'home') await minuteHere(it.show, c.pass);
      if (it.kind === 'home' && (await towards(it.show, c.pass)) !== it.paid) {
        await stripe('POST', `/v1/payment_intents/${pi.id}/cancel`, { account: it.account });
        await run('DELETE FROM kv WHERE key = ?', `cardTicket:${pi.id}`);
        const again = await ready(c, it.pence);
        return again instanceof Response ? again : json({ error: 'cheaper', detail: 'The price has changed. Press again.' }, 409);
      }
      return json({ secret: pi.client_secret, id: pi.id, pence: it.pence });
    } catch (e) { return json({ error: 'stripe', detail: e.message }, 502); }
  });
  // dg01b: the demo card, on a demo's stage only. Paid and the ticket made in the one answer; if Stripe's own note got to
  // the ticket first, the page asks /check as ever. Two presses at once: the second is told the first is on its way.
  route('POST', '/api/card-ticket/demo', pass, async (c) => {
    if (!(await demoCard())) return json({ error: 'not_found' }, 404);
    const claim = `demoCard:${c.pass}`, at = Date.now();
    const { meta } = await run('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE CAST(kv.value AS INTEGER) < ?', claim, String(at), at - ONE_PRESS_MS);
    if (meta.changes !== 1) return json({ error: 'paying', detail: 'Your payment is still going through.' }, 409);
    try {
      const it = await ready(c);
      if (it instanceof Response) return it;
      const pi = await makePayment(c, it, DEMO_CARD);
      if (pi.status !== 'succeeded') return json({ id: pi.id, status: pi.status });
      const { code, retry, ...out } = await landTicket(pi, it.account);
      if (out.in) await holdPlace(c, 0, null);
      return json({ id: pi.id, ...out }, code || 200);
    } catch (e) { return json({ error: 'stripe', detail: e.message }, 502); } finally { await run('DELETE FROM kv WHERE key = ? AND value = ?', claim, String(at)); }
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
    if (note.back) return json({ status: 'refunded', refunded: true, detail: note.back }); // Stripe's own note got here first
    const account = await payAccount();
    if (!account) return json({ error: 'not_ready' }, 409);
    let pi;
    try { pi = await stripe('GET', `/v1/payment_intents/${id}?expand[]=latest_charge.balance_transaction`, { account }); }
    catch (e) { return json({ error: 'stripe', detail: e.message }, 502); }
    if (pi.status !== 'succeeded') return json({ status: pi.status }); // not paid (yet): the note stays for the next check
    const { code, retry, ...out } = await landTicket(pi, account);
    if (out.in) await holdPlace(c, 0, null); // no place is kept for it any more (limits.js)
    return json(out, code || 200);
  });
}
