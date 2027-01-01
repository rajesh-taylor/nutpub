// The comment box on the new show page (dg01e3): the words, the one-tap tips, then ₿ wallet or £ card, the amount and send.
// ₿ or £ is a switch, and one side is always lit (Rajesh 26 Dec): £ for somebody who paid by card, ₿ for Bitcoin, then whichever
// they used last. The three over it are that side's: £3, £5 and £10, or the artist's own sats from Plan gig. The amount starts
// empty on both sides, and a comment is free until there's something in it.
// Full screen has the same boxes on one row (dg01e4): the comment and Tip; Tip turns it into ‹, the switch, the amount and send,
// with the three over it. ‹ goes back, the words still there.
// Tip by card opens a box over the comment box, inside the chat card. On a demo that's the demo's own card: one press, nothing charged.
// On a real gig it's Stripe's own fields (cardtip.js; sp01), the money straight to the artist, and nothing in the chat until it's paid.
import { TRY, show, pass, door, zapTo, cardTipsOn } from '../viewer.js';
import { $, T, KEEP } from './base.js';
import { comment, tipSats, sayBox } from './chat.js';
import { nutzap, MIN_TIP } from './tips.js';
import { nostrMe, el } from './nostr-sign-in.js';
import { cardPaid, cardHeaders } from './card.js';
import { leaveFull } from './player.js';
import { received, W, pounds } from './received.js';
import { plain, tidy } from './words-box.js';
import { NUTZAPS } from './lines.js';
import { DEMO_PAY } from '../demo.js';
import { unlockAudio } from './player.js';
import { addSats } from './watch.js';

const TAPS = [300, 500, 1000]; // £3, £5, £10
const LEAST = TRY ? 300 : 200; // a real gig takes £2, as the server does (server/stripe.js tipPence)
const okCard = (p) => Number.isInteger(p) && p >= LEAST && p <= 10_000;
const CARD_SAYS = `${pounds(LEAST)} to £100 by card.`;

let card = false; // this gig takes a card
let mode = 'sats'; // or 'card': the side that's lit
let have = 0; // sats in the wallet (watch.js)
let seg; let taps; let box; let tipKey; let noteTimer = 0;
const MOUSE = matchMedia('(pointer: fine)'); // a phone's keyboard would cover the three amounts
const during = (job) => (TRY ? TRY.during(job) : job); // a demo's last page waits while a tip is on its way
const amount = () => $('say-sats');
const typed = () => Number(plain(amount().value) || 0);
const pence = () => Math.round(typed() * 100);
const words = () => $('say-text').value.trim();

// One line under the comment box, for a few seconds. press: [its words, what it does], a button beside the line.
export function note(text, ms = 6000, press = null) {
  clearTimeout(noteTimer);
  const more = press && el('button', { type: 'button', className: 'linkish', textContent: press[0], onclick: () => press[1]() });
  $('say-thanks').replaceChildren(text, ...(more ? [' ', more] : []));
  $('say-thanks').hidden = !text;
  if (text) noteTimer = setTimeout(() => { $('say-thanks').hidden = true; }, ms);
}
const short = () => note(have ? 'Not enough in your wallet.' : 'Your wallet is empty.', 12_000, ['Add sats', async () => { note(''); const n = await during(addSats('Add sats to tip')); if (n) note(`${n.toLocaleString('en-GB')} sats added.`); }]);
// Comments come with a tip tonight, and there's none in the box.
export function tipFirst() {
  note('Add a tip to send it.');
  if (document.body.classList.contains('full')) document.body.classList.add('tipping');
  amount().focus({ preventScroll: true });
  lit();
}
const lit = () => $('say-send').classList.toggle('on', !!(typed() || (!tipping() && words()))); // amber once there's something to send

function pick(to, value = '') {
  mode = to;
  for (const b of seg.children) b.setAttribute('aria-pressed', String(b.dataset.m === mode));
  const a = amount();
  const inPounds = mode === 'card';
  a.inputMode = inPounds ? 'decimal' : 'numeric';
  a.placeholder = 'Add a tip';
  a.setAttribute('aria-label', `A tip with it, ${inPounds ? `by card, ${pounds(LEAST)} to £100` : `in sats, ${MIN_TIP} or more`}. Empty: a free comment.`);
  $('say-sats-box').classList.toggle('card', inPounds);
  a.value = tidy(value, inPounds);
  sayBox.amountIs('');
  tipKey.replaceChildren(el('b', { className: inPounds ? 'pd' : 'btc', textContent: inPounds ? '£' : '₿' }), ' Tip');
  drawTaps();
  lit();
}
export const clearTip = () => { tipRow(false); pick(mode); };
// Full screen's own two faces of the one row.
const tipping = () => document.body.classList.contains('tipping');
export function tipRow(open) {
  document.body.classList.toggle('tipping', open);
  if (open && MOUSE.matches) amount().focus({ preventScroll: true });
  lit();
}

// The three in a row. Sats: one tap is a tip, with the box's words. Signed in with Nostr it goes out under that name, so the
// three have a purple edge then. £: they fill in the amount.
export function drawTaps() {
  if (!taps) return;
  const inPounds = mode === 'card';
  const list = inPounds ? TAPS.map((p) => [pounds(p), () => { pick('card', p / 100); if (MOUSE.matches) amount().focus({ preventScroll: true }); }])
    : NUTZAPS().map(({ sats, emoji }) => [`${emoji} ${sats.toLocaleString('en-GB')}`, (e) => tap(e.currentTarget, sats)]);
  taps.hidden = !list.length;
  taps.classList.toggle('nostr', !inPounds && !!nostrMe);
  taps.replaceChildren(...list.map(([text, onclick]) => el('button', { type: 'button', textContent: text, onclick })));
}
async function tap(b, n) {
  if (have < n) return short();
  for (const x of taps.children) x.disabled = true;
  await during(nostrMe && zapTo ? nutzap(b, n) : tipSats(n));
  clearTip(); // nothing left in the amount box, one press from being sent too (Rajesh 26 Dec)
}
// Sats just added: ₿ lights up, the sats are for tipping. The wallet emptied: £ again, where there's a card. Never while there's an amount in the box.
export function walletHas(n) {
  const was = have > 0;
  have = n;
  if (was !== n > 0 && taps && card && !amount().value) pick(n ? 'sats' : 'card');
}

// ---- By card: the box over the comment box. The chat above it gets shorter; the card keeps its height.
let going = false; // Pay pressed, and no answer yet
export const cardGoing = () => going;
function shut() {
  going = false;
  if (!box) return;
  box.remove(); box = null;
  document.body.classList.remove('by-card');
  $('say').hidden = false;
}
async function openCard(p) {
  const text = words();
  const pay = el('button', { type: 'button', className: 'btn primary', textContent: `Pay ${pounds(p)}` });
  const said = el('p', { className: 'cb-said', role: 'status' });
  const cancel = el('button', { type: 'button', className: 'linkish', textContent: 'Cancel', onclick: () => { shut(); $('say-text').focus({ preventScroll: true }); } });
  const spot = el('div', { className: 'cb-card', textContent: TRY ? DEMO_PAY.card : '' });
  box = el('section', { className: 'cardbox', tabIndex: -1, ariaLabel: `${pounds(p)} to ${show.artist}` },
    el('div', { className: 'cb-top' }, el('h3', { textContent: `${pounds(p)} to ${show.artist}` }), cancel),
    ...(text ? [el('p', { className: 'cb-words', textContent: `“${text}”` })] : []),
    spot, pay, said);
  const mine = box;
  box.onkeydown = (e) => { if (e.key === 'Escape') { e.stopPropagation(); if (!cancel.disabled) shut(); } };
  $('say').hidden = true;
  $('say').after(box);
  const done = (out) => { shut(); sayBox.clear(); clearTip(); cardPaid(out.pence); received({ line: W.tip(pounds(out.pence), show.artist, !!text) }); };
  const again = (why) => { going = false; pay.disabled = cancel.disabled = false; pay.textContent = `Pay ${pounds(p)}`; said.textContent = why; said.scrollIntoView({ block: 'nearest' }); };
  const paying = () => { going = true; pay.disabled = cancel.disabled = true; // on its way: no leaving it halfway
    pay.textContent = DEMO_PAY.paying; said.textContent = ''; };
  if (TRY) {
    pay.onclick = () => during((async () => {
      paying();
      TRY.keep(text); // the visitor's words: drawn beside the tip here, never sent
      let out = {};
      try {
        const r = await fetch('/api/card-tip/demo', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Pass': pass }, body: JSON.stringify({ pence: p }) });
        out = { ok: r.ok, ...(await r.json().catch(() => ({}))) };
      } catch { out = { detail: 'No signal. Press again.' }; }
      if (out.pence) return done(out);
      TRY.keep(''); again(out.detail || 'That didn’t go through. Press again.');
    })());
    return pay.focus({ preventScroll: true });
  }
  // A real gig's. The page may scroll on a phone while it's open: the card's fields are taller than what's left (watch.css .by-card).
  if (document.body.classList.contains('turned')) leaveFull(); // nobody types a card number sideways
  document.body.classList.toggle('by-card', !cardTipsOn.demo);
  box.focus({ preventScroll: true });
  new ResizeObserver(() => { if (mine.isConnected && !pay.dataset.hand) mine.scrollIntoView({ block: 'nearest' }); }).observe(mine); // Stripe's form grows as it opens
  for (const e of ['pointerdown', 'wheel', 'keydown']) mine.addEventListener(e, () => { pay.dataset.hand = '1'; }, { once: true, passive: true });
  pay.disabled = true;
  said.textContent = 'Opening…';
  const { stripeFields, holdTip, dropTip } = await import('../cardtip.js');
  const card = stripeFields(cardTipsOn);
  spot.append(card.field);
  if (!cardTipsOn.demo) said.after(el('img', { className: 'cb-stripe', src: '/badges/powered-by-stripe.svg', alt: 'Powered by Stripe' }));
  try { await card.ready; card.amount(p); } catch { said.textContent = 'The card form didn’t open. Press Cancel and try again.'; return; }
  if (box !== mine) return; // cancelled meanwhile
  pay.disabled = false; said.textContent = '';
  if (cardTipsOn.demo) pay.focus({ preventScroll: true });
  pay.onclick = async () => {
    paying();
    const out = await card.pay(p, text, cardHeaders(), holdTip(KEEP));
    if (out.pence) { dropTip(KEEP); return done(out); }
    if (!['not_welcome', 'no_links'].includes(out.refused)) return again(out.error);
    shut(); note(out.error); $('say-text').focus({ preventScroll: true }); // words the chat won't take: theirs to change, and nothing's charged
  };
}

async function send(e) {
  e.preventDefault();
  unlockAudio();
  if ($('say-send').disabled) return;
  if (amount().value) {
    if (mode === 'card') { if (!okCard(pence())) { note(CARD_SAYS); return amount().focus(); } return openCard(pence()); }
    const n = typed();
    if (!Number.isInteger(n) || n < MIN_TIP) { note(T.refused.too_small); return amount().focus(); }
    if (have < n) return short();
    $('say-send').disabled = true;
    if (await during(tipSats(n))) clearTip();
    $('say-send').disabled = false;
    return;
  }
  if (tipping()) return amount().focus();
  if (!words()) return $('say-text').focus();
  await comment(words());
  lit();
}

export function tipRowStart({ takesCard }) {
  card = takesCard;
  const form = $('say');
  const b = (m, ...kids) => { const x = el('button', { type: 'button' }, ...kids); x.dataset.m = m; x.onclick = () => { if (mode !== m) pick(m); }; return x; };
  const word = (textContent) => el('span', { className: 'seg-word', textContent }); // full screen has the signs alone
  seg = el('span', { className: 'seg', role: 'group', ariaLabel: 'Pay with' }, b('sats', el('i', { className: 'btc', textContent: '₿' }), word(' wallet')), ...(card ? [b('card', '£', word(' card'))] : []));
  tipKey = el('button', { type: 'button', className: 'f-tip', onclick: () => tipRow(true) });
  const goBack = el('button', { type: 'button', className: 'f-back', ariaLabel: 'Back to your comment', textContent: '‹', onclick: () => { clearTip(); if (MOUSE.matches) $('say-text').focus({ preventScroll: true }); } });
  taps = el('span', { className: 'taps', role: 'group', ariaLabel: 'Tip in one press' });
  $('say-unit').hidden = $('say-word').hidden = true;
  $('say-sats-box').prepend(el('span', { className: 'pre', textContent: '£', ariaHidden: 'true' }));
  const before = form.querySelector('.say-buttons'); // today's page's own two: other code still sets their words
  before.hidden = true;
  form.replaceChildren(goBack, form.querySelector('.say-words'), taps, el('span', { className: 'tiprow' }, seg, $('say-sats-box'), $('say-send')), tipKey, before);
  form.onsubmit = send;
  for (const x of [$('say-text'), amount()]) x.addEventListener('input', lit);
  form.addEventListener('keydown', (e) => { if (e.key === 'Escape' && tipping()) { e.stopPropagation(); clearTip(); $('say-text').focus({ preventScroll: true }); } }); // the row first, full screen after
  pick(card && !door.ticketSats ? 'card' : 'sats'); // as they paid
}
