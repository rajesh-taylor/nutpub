// The gig page's ₿ / £ / $ / € switch and today's rate: only the reading changes, every payment is in sats.
import { money, satsFrom } from '../../server/money.js';
import { TRY, byMinute, door, meter, words, render } from '../viewer.js';
import { balance } from './wallet.js';
import { byCard } from './card.js';
import { WATCH, sats, $ } from './base.js';
import { unitIs } from './watch.js';
import { tipWords } from './lines.js';
import { DEMO_RATE } from '../demo.js';
import { MIN_TIP } from './tips.js';
import { lastGoal, goal, feed, sayBox } from './chat.js';

// ₿ / £ / $: what the page's figures read in, remembered in this browser. Only the reading changes: every payment is in sats.
const SYMBOL = { gbp: '£', usd: '$', eur: '€' }; // € for display and tips (13 Nov); sats are what's paid
let rate = null; // from /api/rate; none, and the page stays in sats
let unit = 'btc';
const inFiat = () => !!rate?.[unit] && !!SYMBOL[unit];
const fiat = (n) => money(n, rate[unit], SYMBOL[unit]);
const cash = (n) => (rate?.[lastFiat] ? money(n, rate[lastFiat], SYMBOL[lastFiat]) : ''); // in £ (or the $ or € last picked), whatever the page reads in
const reads = (n) => (inFiat() ? fiat(n) : sats(n));
let unitBox; // set in moneyStart2()
let ownMode = 'btc';
// Session 56 (Rajesh): the comment box's ₿ is the switch (the £/$ card placeholder went, for the words' room): ₿ to the
// fan's last £, $ or € (£ at first) and back, the same choice as the flags.
const NAMES = { btc: 'sats', gbp: 'pounds', usd: 'dollars', eur: 'euros' };
let lastFiat; // set in moneyStart2()
// A flag pressed (Rajesh 3 Dec): the ticket cards' prices too, at once, not at the next tick's render.
const turnTo = (u) => { if (u !== 'btc' && !rate?.[u]) return; unit = u; try { localStorage.setItem('nutpub-unit', unit); } catch {} switched(); };
const turnOver = () => turnTo(inFiat() ? 'btc' : lastFiat); // sats and back
function switched() { drawUnit(); render(); }
function drawUnit() {
  const mode = inFiat() ? unit : 'btc';
  if (mode !== 'btc') lastFiat = mode;
  $('say-unit').setAttribute('aria-label', `Show amounts in ${NAMES[mode === 'btc' ? lastFiat : 'btc']}`);
  $('say-unit').disabled = mode === 'btc' && !rate?.[lastFiat];
  for (const b of unitBox.querySelectorAll('button')) {
    b.setAttribute('aria-pressed', b.dataset.unit === mode);
    if (b.dataset.unit !== 'btc') b.disabled = !rate?.[b.dataset.unit]; // no real rate: sats only
  }
  const label = document.querySelector('#balance + span'); // "test sats", beside a figure that's now in £
  if (label) label.hidden = true; // the wallet card's own words say which money
  balance().catch(() => {});
  meter();
  words();
  if (lastGoal) goal(...lastGoal);
  if (WATCH) { for (const a of feed.querySelectorAll('.amt')) a.textContent = tipWords(Number(a.dataset.sats)); return unitIs(mode, lastFiat); }
  for (const a of feed.querySelectorAll('.amt')) a.textContent = inFiat() ? fiat(Number(a.dataset.sats)) : Number(a.dataset.sats).toLocaleString('en-GB');
  if (mode === ownMode) return byCard?.redraw();
  // The tip box takes pounds or dollars; its button still says the sats that will be paid.
  ownMode = mode;
  const box = $('own-sats');
  box.value = '';
  if (mode === 'btc') {
    Object.assign(box, { min: 21, max: 1_000_000, step: 1, inputMode: 'numeric', placeholder: '21 sats or more' });
    box.setAttribute('aria-label', 'Tip amount in sats, 21 or more');
  } else {
    let pence = 1;
    while (satsFrom(pence / 100, rate[mode]) < MIN_TIP) pence++;
    box.removeAttribute('max');
    Object.assign(box, { min: pence / 100, step: 0.01, inputMode: 'decimal', placeholder: `${SYMBOL[mode]}${(pence / 100).toFixed(2)} or more` });
    box.setAttribute('aria-label', `Tip amount in ${{ gbp: 'pounds', usd: 'dollars', eur: 'euros' }[mode]}`);
  }
  box.oninput();
  saysSats(mode);
}
// The comment box's tip field reads the same: ₿ and sats, or £ and pounds. With card tips on (session 62b) its own
// switch then says which money: pounds of sats read "£ in sats", and £ card keeps its own look.
function saysSats(mode) {
  const tipBox = $('say-sats');
  tipBox.value = '';
  tipBox.setAttribute('aria-label', 'A tip with it, in sats (21 or more). Empty: a free comment.');
  Object.assign(tipBox, mode === 'btc' ? { inputMode: 'numeric', placeholder: 'Tip, 21+ sats' } : { inputMode: 'decimal', placeholder: '0.00' });
  $('say-unit').textContent = mode === 'btc' ? '₿' : SYMBOL[mode];
  $('say-unit').disabled = mode === 'btc' && !rate?.[lastFiat];
  $('say-unit').setAttribute('aria-label', `Show amounts in ${NAMES[mode === 'btc' ? lastFiat : 'btc']}`);
  $('say-sats-box').classList.toggle('fiat', mode !== 'btc');
  sayBox?.amountIs(mode === 'btc' ? 'sats' : '');
  byCard?.redraw();
}
async function readRate() {
  try {
    const r = await (await fetch('/api/rate')).json();
    if (TRY) r.source = 'demo', r.usd *= DEMO_RATE / r.gbp, r.eur *= DEMO_RATE / r.gbp, r.gbp = DEMO_RATE; // a demo's own pound, everywhere on it (client/demo.js)
    rate = r.source !== 'fixed' && r.gbp > 0 && r.usd > 0 ? r : null; // the fixed rough figure is for setup, not for telling people what they hold
  } catch { /* keep the last one */ }
  drawUnit();
}

// Run by the main file where this code was, so everything happens in the same order as before.
export function moneyStart1() {
  try { unit = localStorage.getItem('nutpub-unit') || 'btc'; } catch {}
}

// Run by the main file where this code was, so everything happens in the same order as before.
export function moneyStart2() {
  // ---- The ₿ / £ / $ switch: £ and $ first, ₿ to their right.
  unitBox = Object.assign(document.createElement('span'), { className: 'unit', id: 'unit' });
  unitBox.setAttribute('role', 'group');
  unitBox.setAttribute('aria-label', 'Show amounts in');
  unitBox.innerHTML = '<span><small>Bitcoin</small><button type="button" data-unit="btc" aria-label="Sats">₿</button></span><span><small>Pounds</small><button type="button" data-unit="gbp" aria-label="Pounds">£</button></span><span><small>Dollars</small><button type="button" data-unit="usd" aria-label="Dollars">$</button></span><span><small>Euros</small><button type="button" data-unit="eur" aria-label="Euros">€</button></span>';
  $('wallet-link').append(unitBox);
  try { if (TRY && !localStorage.getItem('nutpub-unit')) unit = door.ticketSats || byMinute ? 'btc' : 'gbp'; } catch {} // as they paid: sats, or pounds; by the minute it's sats
  lastFiat = unit !== 'btc' ? unit : 'gbp';
  $('say-unit').onclick = (e) => {
    e.preventDefault(); // inside the tip field's label
    const to = inFiat() ? 'btc' : lastFiat;
    if (to !== 'btc' && !rate?.[to]) return; // no real rate: sats only
    unit = to;
    try { localStorage.setItem('nutpub-unit', unit); } catch {}
    switched();
    $('say-sats').focus();
  };
  unitBox.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    e.preventDefault(); // it can sit inside the wallet link
    unit = b.dataset.unit;
    try { localStorage.setItem('nutpub-unit', unit); } catch {}
    switched();
  };
  addEventListener('storage', (e) => { if (e.key === 'nutpub-unit' && e.newValue) { unit = e.newValue; switched(); } }); // the page's other frames follow
  drawUnit();
  readRate();
  setInterval(readRate, 10 * 60_000);
}

export { rate, inFiat, fiat, cash, SYMBOL, unit, saysSats, reads, turnTo, turnOver };
