// Pay by Card (ticketpage.js): Stripe's own form, the money straight to the artist's Stripe.
import { pounds } from '../ticketview.js';
import { blindFor } from '../ticket.js';
import { DEMO_PAY } from '../demo.js';
import { $, say, wait, post, stripeInfo, show, kind, KEEP, DEMO, DEMO_CARD, CARDS, askPaid, pence, artist, pass, ensurePass, myDoor, door, setDoor, setOver, waysHere } from './base.js';
import { cardButton } from './cards.js';
import { refund } from './gig.js';
import { landed, ticketWords } from './bought.js';
import { view, setView, render } from '../ticketpage.js';

// ---- Pay by card: Stripe's form in the NutPub's navy, full width (client/cardtip.js). One payment, one ticket.
const cardKey = () => `nutpub-cardticket${KEEP}`; // the room's and Watch online's, each its own
let card = null;
const cardHeaders = () => ({ 'X-Pass': pass });
// Stripe's form and the wallet, made once, only when the fan presses Pay by Card (wn14e-b, Rajesh 20 Dec, for the
// Privacy page: Stripe's script brings its own tracking, and a fan paying in Bitcoin never meets it). From 8 Dec until
// then it was made as the page opened, so Pay by Card opened at once. Its script starts loading on the press itself
// (pointerdown, above).
let cardOpen = null, cardShown = false;
const openCard = () => cardOpen || (cardOpen = (async () => {
  $('card-wallets').hidden = false; // laid out (unseen) while Stripe looks for a wallet, so its buttons can measure
  const { stripeFields, WARM } = await import('../cardtip.js');
  card = stripeFields(stripeInfo, { express: true, look: WARM });
  $('card-spot').replaceChildren(card.field);
  $('card-wallet-spot').replaceChildren(card.wallet.field);
  card.onWallet((pay) => payTicket(pay));
  await card.ready;
  card.amount(pence, { ticket: true });
  // The wallet buttons and the card form show together, once (session 86: nothing jumps): Stripe says within a
  // moment (about half a second) whether this browser has Apple Pay or Google Pay; past 2.5 s the card form shows alone.
  const has = await Promise.race([card.wallet.ready, wait(2500).then(() => false)]);
  const local = /(^|\.)localhost$/.test(location.hostname);
  if (!has && local) $('card-wallet-spot').replaceChildren(Object.assign(document.createElement('p'), { className: 'tp-wallet-local', textContent: 'Apple Pay or Google Pay shows here on the stage’s own address.' }));
  $('card-wallets').hidden = !has && !local;
})().catch((e) => { card = null; cardOpen = null; throw e; }));
// Paying: the amber button itself says so, with a spinner (session 85b), not a small line under it.
const cardBusy = (on) => {
  $('card-go').disabled = on;
  $('card-go').classList.toggle('busy', on);
  $('card-go').textContent = on ? 'Paying…' : `Pay ${pounds(pence)}`;
};
// One payment, one ticket, whichever way the card comes: the form (Pay £35) or Apple Pay / Google Pay (session 86).
// pay: the card form's, or the wallet's (cardtip.js onWallet); the NutPub makes the payment and asks Stripe the same.
let cardPaying = false;
async function payTicket(pay) {
  if (cardPaying) return;
  cardPaying = true;
  cardBusy(true);
  $('card-note').textContent = '';
  try {
    await ensurePass();
    const B_ = kind === 'room' ? await blindFor(pass, KEEP) : null;
    const out = await pay(pence, () => post('/api/card-ticket', { as: kind, blind: B_, pence }, cardHeaders()),
      (id) => post('/api/card-ticket/check', { id }, cardHeaders()),
      { tries: 8, made: (id) => { try { localStorage.setItem(cardKey(), JSON.stringify({ id, at: Date.now() })); } catch {} } });
    cardBusy(false);
    if (!out.in && out.refused === 'cheaper') { await lessNow(); return; }
    if (!out.in && out.refused === 'have_one') await resumeCard(); // the last press did go through, and its answer was lost (fz01a)
    if (!out.in) { $('card-note').textContent = out.error || 'That didn’t go through. Try again in a minute.'; return; }
    try { localStorage.removeItem(cardKey()); } catch {}
    $('card-note').textContent = '';
    await landed(ticketWords(pounds(out.pence || pence)));
  } finally { cardPaying = false; cardBusy(false); }
}
// Another tab paid for a minute meanwhile (ww01): there's less to pay, and it's said before it's paid.
async function lessNow() {
  await askPaid();
  if (door.ticket || pence < 100) return render(); // the minutes have paid for all of it, or there's too little left for a card
  card.amount(pence, { ticket: true });
  $('card-note').textContent = `It’s ${pounds(pence)} now. Press again.`;
}
// Paid, then the tab closed before the page heard (Stripe's note landed it): said once, on the next visit.
async function resumeCard() {
  let held = null;
  try { held = JSON.parse(localStorage.getItem(cardKey()) || 'null'); } catch {}
  if (!held?.id || !pass) return;
  if (Date.now() - held.at > 7 * 86400e3) { try { localStorage.removeItem(cardKey()); } catch {} return; }
  const seen = await post('/api/card-ticket/check', { id: held.id }, cardHeaders()).catch(() => ({}));
  if (seen.in || seen.status === 'refunded' || seen.error) { try { localStorage.removeItem(cardKey()); } catch {} }
  if (seen.status === 'refunded' && seen.detail) say(seen.detail); // said once: nobody is left wondering where the money went
  if (seen.in && view !== 'bought') await landed(ticketWords(pounds(seen.pence || pence), true));
}

// dg01b: a demo's own card, on a demo's stage only (server/cardticket.js demoCard): one press on Pay by Card pays with Stripe's
// test card. No form, no number, and Stripe's own script never loads.
// The button that was pressed says it's paying: the page's own two, or the pressed ticket's (cards.js).
function paying() {
  const pressed = CARDS.length ? cardButton('card') : $('pay-card');
  const all = document.querySelectorAll('.tp-pay');
  const small = pressed.querySelector('small');
  const was = small.textContent;
  for (const b of all) b.disabled = true;
  pressed.classList.add('busy');
  small.textContent = DEMO_PAY.paying;
  return () => { for (const b of all) b.disabled = false; pressed.classList.remove('busy'); small.textContent = was; };
}
async function payDemo() {
  if (cardPaying) return;
  cardPaying = true;
  if (view !== 'buy') setView('buy'); // Pay by card instead, from the Bitcoin screen
  const busy = paying();
  say('');
  try {
    await ensurePass();
    let out = await post('/api/card-ticket/demo', { as: kind, blind: kind === 'room' ? await blindFor(pass, KEEP) : null, pence }, cardHeaders());
    // Stripe's own note got to the ticket first, or it's still being made: asked again, as a real payment is.
    for (let i = 0; out.id && !out.in && !out.refunded && i < 8; i += 1) { await wait(1000); out = { id: out.id, ...(await post('/api/card-ticket/check', { id: out.id }, cardHeaders())) }; }
    if (out.in) return await landed(ticketWords(pounds(out.pence || pence)));
    if (out.error === 'have_one') { setDoor(await myDoor()); return render(); }
    if (out.error === 'sold_out') { door.soldOut = true; return render(); }
    if (out.error === 'cheaper') { await askPaid(); render(); }
    if (out.error === 'over') { setOver(true); return render(); }
    say(out.detail || 'That didn’t go through. Try again in a minute.');
  } catch { say('No signal. Press again.'); } finally { cardPaying = false; busy(); }
}

export function cardStart() {
  if (DEMO_CARD) {
    if (DEMO) $('pay-card').querySelector('small').textContent = DEMO_PAY.card; // an invited stage's has its Demo tag, once
    $('pay-card').onclick = payDemo;
    return;
  }
  for (const b of [$('pay-card'), ...document.querySelectorAll('.tc [data-way="card"]')]) b.addEventListener('pointerdown', () => { import('../cardtip.js').then((m) => m.warmStripe()).catch(() => {}); }, { once: true });
  $('pay-card').onclick = async () => {
    $('pay-card').setAttribute('aria-pressed', 'true');
    setView('card');
    $('card-go').textContent = `Pay ${pounds(pence)}`;
    $('card-words').textContent = `The money goes straight to ${artist}, through Stripe. ${refund}`;
    $('card-back').textContent = waysHere().bitcoin ? '← Pay in Bitcoin instead' : '← Back';
    $('pay-card').setAttribute('aria-pressed', 'false');
    if (cardShown) { card.amount(pence, { ticket: true }); return; } // the form stays; the other ticket's price in it
    $('card-note').textContent = 'Opening Stripe’s card form…';
    $('tp-card').classList.add('opening');
    try {
      await openCard();
      cardShown = true;
      $('card-note').textContent = '';
      $('card-go').disabled = false;
    } catch { $('card-wallets').hidden = true; $('card-note').textContent = 'Stripe’s card form didn’t open. Try again in a minute.'; }
    $('tp-card').classList.remove('opening');
  };
  $('card-go').onclick = () => payTicket((...a) => card.payWith(...a));
  $('card-back').onclick = () => { if (waysHere().bitcoin) $('pay-btc').onclick(); else render(); };
}

export { resumeCard };
