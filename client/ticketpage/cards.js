// In the room and Watch online, on a gig that sells both (dg01e2; drawn in dg01e, Rajesh's picks): two tickets, each with its
// price and its own two ways to pay. One press buys, with nothing to pick first and no reload: the page becomes that ticket's
// (base.js pickKind), then the pay that was pressed goes on as it does on a gig with one ticket. A gig with one: hidden.
import { priceOf, pounds, satsText, waysOf } from '../ticketview.js';
import { $, PREVIEW, BOTH, show, kind, cardOk, payable, door, pickKind } from './base.js';
import { drawKind } from './gig.js';
import { render } from '../ticketpage.js';

const KINDS = ['room', 'home'];
const cardOf = (k) => document.querySelector(`.tc[data-kind="${k}"]`);
export const cardButton = (way) => cardOf(kind).querySelector(`[data-way="${way}"]`); // the pressed one, to say it's paying

// roomOut: the room has sold out. Its card says so and has nothing to press; Watch online stays as it was.
export function drawCards(on, roomOut) {
  $('tp-cards').hidden = !on;
  for (const k of KINDS) {
    const { pence, sats } = priceOf(show, k);
    const out = k === 'room' && roomOut;
    const ways = waysOf({ show, kind: k, cardOk, payable, door: k === kind ? door : {} });
    const card = cardOf(k);
    card.classList.toggle('out', out);
    card.querySelector('.tc-price b').textContent = out ? 'Sold out' : pence ? pounds(pence) : satsText(sats);
    card.querySelector('.tc-price span').textContent = !out && pence && sats && ways.bitcoin ? satsText(sats) : '';
    card.querySelector('.tc-pays').hidden = out;
    // On a laptop the price is in its own button, under how you pay (Rajesh, 26 Dec); a phone has it beside the name.
    for (const [way, on, price] of [['btc', ways.bitcoin, satsText(sats)], ['card', ways.card, pounds(pence)]]) {
      const b = card.querySelector(`[data-way="${way}"]`);
      b.hidden = !on;
      if (!b.classList.contains('busy')) b.querySelector('small').textContent = price;
      b.setAttribute('aria-label', `${card.querySelector('h2').textContent}, pay ${way === 'btc' ? 'in Bitcoin' : 'by card'}, ${price}`);
    }
  }
}

let busy = false;
async function press(k, way) {
  if (PREVIEW || busy) return;
  busy = true;
  try { await pickKind(k); } finally { busy = false; }
  drawKind();
  if (door.ticket && door.ticketKind === k) return render(); // theirs already: nothing to pay
  $(`pay-${way}`).onclick();
}
export function cardsStart() {
  if (!BOTH) return;
  for (const k of KINDS) for (const b of cardOf(k).querySelectorAll('[data-way]')) b.onclick = () => press(k, b.dataset.way);
}
