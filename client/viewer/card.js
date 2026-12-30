// By card (viewer.js): the card tip's box, a ticket by card, a refund said once, and the artist's refund policy.
import { received, W, pounds } from './received.js';
import { refundLine as refundWords } from '../../server/refund-line.js';
import { show, pass, modH, meter, tick, render, door, setDoor, nightOver, ukNow, cardTipsOn, cardTicketsOn, refundPolicy } from '../viewer.js';
import { WATCH, $, AS, KEEP, say } from './base.js';
import { inFiat, SYMBOL, unit, saysSats } from './money.js';
import { playing, play } from './player.js';
import { myDoor } from './ticket.js';
import { sent, sayBox } from './chat.js';
import { el } from './nostr-sign-in.js';
import { blindFor } from '../ticket.js';

// Card tips (session 62): pounds, not sats, so their own small line under the total. Only this browser knows them,
// for tonight: forgotten after 18 hours, so the next gig starts at nothing.
let cardHere = 0;
try { const c = JSON.parse(localStorage.getItem(`nutpub-card${KEEP}`) || 'null'); if (c && Date.now() - c.at < 18 * 3600e3) cardHere = c.pence || 0; } catch {}
// Tip by card (session 62): only when the artist connected Stripe in Cellar; otherwise the buttons stay as they were.
// Session 62b: the tip row's ₿ wallet | £ card switch (byCard, cardtip.js cardWords); every card tip goes in the chat once
// Stripe says paid, so the chat asks again soon after.
var byCard = null; // var: drawUnit can run before this line
var cardBox = null; // the card box (cardtip.js): a sats button closes it (session 68)
const cardPaid = (pence) => { cardHere += pence; try { localStorage.setItem(`nutpub-card${KEEP}`, JSON.stringify({ pence: cardHere, at: Date.now() })); } catch {} meter(); setTimeout(() => tick().catch(() => {}), 300); };
const cardHeaders = () => ({ 'X-Pass': pass, ...modH() });
// A ticket by card (session 80): on a gig whose artist switched it on in Plan gig. The same ticket as a sats one once
// the NutPub has asked Stripe: saved with a passkey, the door QR. A payment made just before the tab closed: asked again.
var cardTicketBox = null; // var, as byCard: render can run before this line
var cardTicketPence = null; // set in cardStart1()
// A card ticket the artist refunded in Stripe (session 81): said once in this browser, until Done (session 82). The
// venue's ticket note keeps saying it.
function refundSaid(detail, pence = door?.refundedPence) {
  const SEEN = `nutpub-refund-seen${KEEP}`;
  try { if (localStorage.getItem(SEEN)) return; localStorage.setItem(SEEN, '1'); } catch {}
  received({ back: true, stay: true, line: pence ? W.refund(pounds(pence), false) : detail });
}
// The artist's refund policy (Cellar, session 82), one line under Pay and Pay by card while there's a ticket to buy.
let refundEl = null;
function refundLine(room, ticket) {
  const at = room ? $('door') : $('whole');
  const on = !!refundPolicy && !ticket && !nightOver && !at.hidden && !(room && door.soldOut); // Plan gig's phone too: the artist sees what fans read
  if (!on) { if (refundEl) refundEl.hidden = true; return; }
  if (!refundEl) refundEl = el('p', { className: 'refund-line' });
  refundEl.textContent = refundWords(refundPolicy, { kind: room ? 'room' : 'home', date: show.date, today: ukNow().slice(0, 10) });
  refundEl.hidden = false;
  const after = $('card-ticket') && !$('card-ticket').hidden ? $('card-ticket') : room ? $('buy') : !$('whole-card').hidden ? $('whole-card') : $('whole');
  const box = $('card-ticket')?.nextElementSibling?.classList.contains('card-ticket-box') ? $('card-ticket').nextElementSibling : null;
  const spot = box && !box.hidden ? box : after;
  if (spot.nextElementSibling !== refundEl) spot.after(refundEl);
}
// later: paid, then the tab closed before the page heard (found on the next visit). Payment received either way.
async function cardTicketPaid(out, later = false) {
  if (out.pence) cardPaid(out.pence);
  setDoor(await myDoor());
  render();
  const amount = pounds(out.pence || cardTicketPence);
  // A Bar collab's drink is a surprise until the door (session 85c): not a word of it here.
  received({ stay: true, line: later ? W.laterTicket(amount, AS, false) : AS === 'home' ? W.online(amount) : W.venue(amount, false, show.artist) });
  if (AS === 'home' && door.ticket && !playing) play();
}
export function cardStart1() {
  cardTicketPence = cardTipsOn && cardTicketsOn ? (AS === 'home' ? cardTicketsOn.home : cardTicketsOn.room) : null;
  // The gig's two card tip amounts (Plan gig, session 82): whole pounds; £5 and £10 when the artist left them empty.
  const cardTipAmounts = (show.cardTip || []).filter((n) => Number.isInteger(n)).map((n) => n * 100);
  if (cardTipsOn && WATCH) import('../cardtip.js').then(({ resumeTip }) => resumeTip({ keep: KEEP, artist: show.artist })); // the new show page's box is its own (tiprow.js)
  else if (cardTipsOn) import('../cardtip.js').then(({ cardTips, cardWords, resumeTip }) => {
    cardBox = cardTips({ row: $('tip-btns'), button: $('card-tip'), also: [$('goal-card')], ...cardTipsOn, artist: show.artist, headers: cardHeaders,
      paid: cardPaid, keep: KEEP, ...(cardTipAmounts.length ? { amounts: cardTipAmounts } : {}) });
    byCard = cardWords({ form: $('say'), text: $('say-text'), amount: $('say-sats'), unit: $('say-unit'), ...cardTipsOn, artist: show.artist,
      headers: cardHeaders, fiat: () => (inFiat() ? SYMBOL[unit] : null), satsLook: () => saysSats(inFiat() ? unit : 'btc'), paid: cardPaid, sent, amountIs: (word) => sayBox?.amountIs(word), keep: KEEP });
    resumeTip({ keep: KEEP, artist: show.artist }); // a card tip from a tab closed just after paying: said once
  });
}
export function cardStart2() {
  // Pay by card (session 80), once everything render() reads is in place.
  if (cardTicketPence) import('../cardtip.js').then(async ({ cardTicket }) => {
    cardTicketBox = cardTicket({ spot: AS === 'home' ? $('whole-card') : $('buy'), pence: cardTicketPence, kind: AS === 'home' ? 'home' : 'room',
      ...cardTipsOn, headers: cardHeaders, keep: KEEP, blind: () => blindFor(pass, KEEP), paid: cardTicketPaid });
    render();
    // Asked even with the ticket already here: Stripe's note may have made it while the tab was closed (session 81),
    // and the fan hears so once (session 82).
    const seen = await cardTicketBox.resume();
    if (seen?.in) await cardTicketPaid(seen, true); else if (seen?.refunded) refundSaid(seen.detail, seen.pence); else if (seen?.detail) say(seen.detail);
  });
}

export { cardPaid, cardHeaders, cardHere, byCard, cardBox, cardTicketBox, refundSaid, refundLine };
