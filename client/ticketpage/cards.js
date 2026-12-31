// In the room and Watch online, on a gig that sells both (dg01e2; drawn in dg01e, Rajesh's picks): two tickets, each with its
// price and its own two ways to pay. One press buys, with nothing to pick first and no reload: the page becomes that ticket's
// (base.js pickKind), then the pay that was pressed goes on as it does on a gig with one ticket. A gig with one: hidden.
// ww01 (31 Dec): Watch online's has a second press where the show is sold by the minute too. Nothing to pay there: weeks before it's
// Add to calendar, and once the show is on, Watch now. That gig has these cards with no room to sell, too.
import { pounds, satsText } from '../ticketview.js';
import { thousands } from '../ways.js';
import { $, PREVIEW, CARDS, WAYS, NEW, paid, on as playing, show, path, kind, door, pickKind, priceHere, waysHere, askPaid } from './base.js';
import { drawKind, toCalendar } from './gig.js';
import { render } from '../ticketpage.js';

const cardOf = (k) => document.querySelector(`.tc[data-kind="${k}"]`);
export const cardButton = (way) => cardOf(kind).querySelector(`[data-way="${way}"]`); // the pressed one, to say it's paying
const short = (n) => `${thousands(n)} sats`; // 26K sats: the exact ones where they're paid (Rajesh, 31 Dec)

// roomOut: the room has sold out. Its card says so and has nothing to press; Watch online stays as it was.
export function drawCards(shown, roomOut) {
  $('tp-cards').hidden = !shown;
  for (const k of CARDS) {
    const { pence, sats } = priceHere(k);
    const out = k === 'room' && roomOut;
    const ways = waysHere(k);
    const card = cardOf(k);
    card.classList.toggle('out', out);
    card.querySelector('.tc-price b').textContent = out ? 'Sold out' : pence ? pounds(pence) : short(sats);
    card.querySelector('.tc-price span').textContent = !out && pence && sats && ways.bitcoin ? short(sats) : '';
    card.querySelector('.tc-pays').hidden = out;
    // On a laptop the price is in its own button, under how you pay (Rajesh, 26 Dec); a phone has it beside the name.
    for (const [way, on, price, exact] of [['btc', ways.bitcoin, short(sats), satsText(sats)], ['card', ways.card, pounds(pence), pounds(pence)]]) {
      const b = card.querySelector(`[data-way="${way}"]`);
      b.hidden = !on;
      if (!b.classList.contains('busy')) b.querySelector('small').textContent = price;
      b.setAttribute('aria-label', `${card.querySelector('h2').textContent}${WAYS && k === 'home' ? ', the whole show' : ''}, pay ${way === 'btc' ? 'in Bitcoin' : 'by card'}, ${exact}`);
    }
  }
  if (!WAYS) return;
  const each = `${Number(show.stream.perMinute).toLocaleString('en-GB')} sats a minute`;
  const b = $('tw-go');
  b.querySelector('span').textContent = playing ? 'Watch now' : 'Add to calendar';
  b.querySelector('small').textContent = each;
  b.setAttribute('aria-label', `Watch online by the minute, ${each}, ${playing ? 'watch now' : 'add to calendar'}`);
  $('tw-each').textContent = Number(show.stream.perMinute).toLocaleString('en-GB');
}
// Said under them, once some minutes are paid for: why the whole show costs less here than on somebody else's phone.
export const paidLine = () => (WAYS && paid ? `The ${satsText(paid)} you’ve paid by the minute are taken off.` : '');

let busy = false;
async function press(k, way) {
  if (PREVIEW || busy) return;
  busy = true;
  try { if (k === kind) await askPaid(); else await pickKind(k); } finally { busy = false; }
  drawKind();
  if (door.ticket && door.ticketKind === k) return render(); // theirs already: nothing to pay
  if (WAYS && k === 'home') render(); // what's left, if a minute has been paid for meanwhile
  $(`pay-${way}`).onclick();
}
export function cardsStart() {
  // Watch online is drawn one way or the other: with its one price, or its two.
  if (WAYS) cardOf('home').replaceWith($('tw-card').content.firstElementChild);
  document.body.classList.toggle('tp-ways', WAYS);
  if (!CARDS.length) return;
  if (!CARDS.includes('room')) cardOf('room').remove();
  document.body.classList.toggle('tp-one', CARDS.length === 1);
  for (const k of CARDS) for (const b of cardOf(k).querySelectorAll('[data-way]')) b.onclick = () => press(k, b.dataset.way);
  if (WAYS) $('tw-go').onclick = () => { if (PREVIEW) return; if (playing) location.href = `${path}?as=home${NEW}`; else toCalendar('home'); };
}
