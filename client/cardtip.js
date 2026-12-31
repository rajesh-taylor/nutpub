// Tip by card (session 62): on a gig whose artist connected Stripe in Cellar. The fan picks an amount and pays in
// Stripe's own card box (card, Apple Pay or Google Pay; no email). The money goes straight to the artist's Stripe
// account; the NutPub asks Stripe itself whether it was paid before saying thank you, and only then puts the tip in the
// live chat, tagged with its pounds (session 62b). Two places open the box: the tip row's By card, and the comment
// box's £ card (with the fan's words).
import { received, W, pounds } from './viewer/received.js';
import { plain } from './viewer/words-box.js';
const el = (tag, props = {}, ...kids) => { const x = Object.assign(document.createElement(tag), props); x.append(...kids); return x; };
const post = (path, data, headers = {}) => fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(data) })
  .then(async (r) => ({ ok: r.ok, ...(await r.json().catch(() => ({}))) }));
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
// £2 to £100 (Rajesh 4 Dec, session 82): Stripe keeps a fixed fee from every card payment, so a smaller tip would lose
// too much of itself. The server holds to the same (server/stripe.js tipPence).
export const okPence = (p) => Number.isInteger(p) && p >= 200 && p <= 10000;
export const TIP_FLOOR = 2;
const toPence = (v) => (String(v).trim() ? Math.round(Number(v) * 100) : 0);
// Stripe's form in the page's own colours: the player page's navy (until ds02), and the ticket page's warm panel in
// palette C's "before" (tp03): raised #352a20, cream text, smoke for its quiet words, amber for focus.
const LOOK = { theme: 'night', variables: { colorPrimary: '#d9953a', colorBackground: '#0b1426', colorText: '#efe3c8', borderRadius: '6px' } };
export const WARM = { theme: 'night', variables: { colorPrimary: '#d9953a', colorBackground: '#352a20', colorText: '#f2e5ca', colorTextSecondary: '#b8b0a1', borderRadius: '8px' } };

let stripeJs = null; // Stripe's own script, from Stripe (it must be): loaded the first time a fan opens a box
const loadStripe = () => stripeJs || (stripeJs = new Promise((ok, no) => {
  const s = el('script', { src: 'https://js.stripe.com/v3/', onload: () => ok(window.Stripe), onerror: () => { stripeJs = null; no(new Error('Stripe didn’t load.')); } });
  document.head.append(s);
}));

// Stripe's script fetched ahead, from a fan's first touch of Pay by Card (session 85b): its form opens sooner.
export const warmStripe = () => loadStripe().catch(() => {});

// Stripe's fields for one box, and paying with them: Stripe checks its fields, the NutPub makes the payment on the
// artist's account (and checks the words), Stripe takes the card, then the NutPub asks Stripe whether it was paid.
// express (session 86, the ticket page): Apple Pay and Google Pay as Stripe's own buttons above the card form, in an
// Elements group of their own, so the wallets show once (not again as tabs in the form). wallet.ready says whether
// this browser has one (a phone its own; a laptop's Chrome Google Pay, and Apple Pay by Apple's QR to an iPhone).
// The same payment, the same check, the same one ticket: only where the card comes from differs. No email is asked.
const PHONE_UA = /iPhone|iPad|iPod|Android/i;
export function stripeFields({ pk, account, demo = false }, { express = false, look = LOOK } = {}) {
  if (demo) return demoFields();
  let stripe = null, elements = null, xElements = null, onWallet = null;
  let kind = 'card'; // what's picked in the form: a card, or the phone's own wallet
  const field = el('div', { className: 'card-field' });
  const wallet = express ? { field: el('div', { className: 'card-wallets' }), ready: null } : null;
  let walletSeen = null;
  if (wallet) wallet.ready = new Promise((ok) => { walletSeen = ok; });
  const ready = loadStripe().then((Stripe) => {
    stripe = Stripe(pk, { stripeAccount: account });
    elements = stripe.elements({ mode: 'payment', amount: 500, currency: 'gbp', appearance: look });
    const form = elements.create('payment', { layout: 'tabs', ...(express ? { wallets: { applePay: 'never', googlePay: 'never' } } : {}) });
    form.on('change', (e) => { kind = e.value?.type || kind; });
    form.mount(field);
    if (!express) return;
    xElements = stripe.elements({ mode: 'payment', amount: 500, currency: 'gbp', appearance: look });
    const x = xElements.create('expressCheckout', {
      buttonType: { applePay: 'buy', googlePay: 'buy' }, buttonTheme: { applePay: 'white', googlePay: 'white' }, buttonHeight: 52,
      // A phone shows its own wallet only; a laptop's Chrome also offers Apple Pay, by Apple's own QR to the iPhone.
      paymentMethods: { applePay: PHONE_UA.test(navigator.userAgent) ? 'auto' : 'always', googlePay: 'auto', link: 'never', paypal: 'never', amazonPay: 'never', klarna: 'never' },
      layout: { maxColumns: 2, maxRows: 1 }, // not overflow 'never' with it: Stripe's ready then never comes (tried, session 86)
    });
    x.on('ready', ({ availablePaymentMethods: m }) => walletSeen(!!(m && (m.applePay || m.googlePay))));
    x.on('loaderror', () => walletSeen(false));
    x.on('click', (e) => e.resolve({})); // nothing asked of the fan: no email, no address
    x.on('confirm', (e) => { onWallet ? onWallet(e) : e.paymentFailed({ reason: 'fail' }); });
    x.mount(wallet.field);
  });
  ready.catch(() => walletSeen?.(false));
  // Paid through whichever Elements group: made by the NutPub, taken by Stripe, then asked of Stripe (a ticket waits
  // longer for a check already under way). failed(): the wallet's sheet told before Stripe was asked to take it.
  async function settle(group, pence, make, check, { tries = 4, made: onMade } = {}, failed = () => {}) {
    group.update({ amount: pence });
    const { error: wrong } = await group.submit();
    // Apple's or Google's sheet closed without paying: Stripe's own words are about a card that was never typed (Rajesh, 31 Dec).
    if (wrong) { failed(); return { error: group === elements && /^(apple|google)_pay$/.test(kind) ? 'Nothing was paid. Try again, or choose Card.' : wrong.message }; }
    const madeIt = await make().catch(() => ({}));
    // A word on the list or a link: the server's own words (messages.js, wordlist.js); nothing is charged.
    if (!madeIt.secret) { failed(); return { error: madeIt.detail || (/ /.test(madeIt.error || '') ? madeIt.error : 'That didn’t go through. Try again in a minute.'), refused: madeIt.error }; }
    const { error, paymentIntent } = await stripe.confirmPayment({ elements: group, clientSecret: madeIt.secret, redirect: 'if_required',
      confirmParams: { return_url: location.href } });
    if (error) return { error: error.message };
    onMade?.(paymentIntent.id);
    for (let i = 0; i < tries; i++) { // a card says paid at once; asked a few times in case Stripe is a moment behind
      const seen = await check(paymentIntent.id).catch(() => ({}));
      if (seen.status === 'succeeded') return { pence: seen.pence, ...seen };
      if (seen.status === 'refunded') return { error: seen.detail, refunded: true };
      await wait(1500);
    }
    return { error: 'Stripe is still taking it. If your card was charged, the artist has it.' };
  }
  return {
    field, ready, wallet,
    // A tip's amount while it's typed: only £2 to £100. A ticket's price: any Stripe takes (30p or more), so the wallet's
    // sheet says what the fan pays (8 Dec: a £1 ticket's Apple Pay sheet said the £5 it opened with).
    amount: (p, { ticket = false } = {}) => { if (ticket ? Number.isInteger(p) && p >= 30 : okPence(p)) { elements?.update({ amount: p }); xElements?.update({ amount: p }); } },
    clear: () => elements?.getElement('payment')?.clear(),
    // made(id): the payment's id, kept in this browser until it's checked, so a tip from a tab closed just after
    // paying is said on the next visit (session 82).
    pay(pence, text, headers, made) {
      return this.payWith(pence, () => post('/api/card-tip', { pence, text }, headers),
        (id) => post('/api/card-tip/check', { id }), { made });
    },
    // make: the NutPub makes the payment ({ secret } or a refusal); check(id): the NutPub asks Stripe (session 80: a
    // ticket's check too). A tip is checked a few times; a ticket waits longer for a check already under way.
    payWith(pence, make, check, opts) {
      if (!elements) return Promise.resolve({ error: 'Stripe’s card box isn’t open yet.' });
      return settle(elements, pence, make, check, opts);
    },
    // A wallet button pressed and the fan's face or finger said yes: run(pay) is the page's own Pay, given a pay()
    // that settles through the wallet instead of the card form.
    onWallet(run) {
      onWallet = (e) => run((pence, make, check, opts) => settle(xElements, pence, make, check, opts, () => e.paymentFailed({ reason: 'fail' })));
    },
  };
}

// fr01: an invited stage, held to free tickets (server/onsale.js): the same boxes and the same two presses, with the demo card in
// the form's place. No number is typed, Stripe's script never loads, and the artist's own Stripe is never asked.
function demoFields() {
  const field = el('p', { className: 'card-demo', textContent: 'Demo card' });
  const said = (out) => ({ error: out.detail || (/ /.test(out.error || '') ? out.error : 'That didn’t go through. Try again in a minute.'), refused: out.error });
  return {
    field, ready: Promise.resolve(), wallet: null, amount() {}, clear() {}, onWallet() {},
    async pay(pence, text, headers) {
      const out = await post('/api/card-tip/demo', { pence, text }, headers).catch(() => ({}));
      return out.pence ? out : said(out);
    },
    // A ticket: made and paid in one ask; still landing (Stripe's own note got there first), it's asked for again, as a real one is.
    async payWith(pence, make, check, { tries = 4 } = {}) {
      let out = await make().catch(() => ({}));
      const { id } = out;
      for (let i = 0; id && !out.in && !out.refunded && i < tries; i++) { await wait(1000); out = await check(id).catch(() => ({})); }
      return out.in ? { pence, ...out } : said(out);
    },
  };
}

// Paid: the card box closes and Payment received says it, at the bottom of the screen (session 82: one moment for
// every payment). Rajesh 3 Dec's line: "£5 sent. Thanks for supporting Frankie Peroni’s gig."
// A card tip's id, kept until it's checked (session 82): a tab closed just after paying still hears about it.
const tipKey = (keep) => `nutpub-cardtip${keep}`;
export const holdTip = (keep) => (id) => { try { localStorage.setItem(tipKey(keep), JSON.stringify({ id, at: Date.now() })); } catch {} };
export const dropTip = (keep) => { try { localStorage.removeItem(tipKey(keep)); } catch {} };
// On the next visit: a tip paid, then the tab closed before the page heard (Stripe's note landed it): said once.
export async function resumeTip({ keep = '', artist }) {
  let held = null;
  try { held = JSON.parse(localStorage.getItem(tipKey(keep)) || 'null'); } catch {}
  if (!held?.id) return;
  if (Date.now() - held.at > 7 * 86400e3) return dropTip(keep);
  const seen = await post('/api/card-tip/check', { id: held.id }).catch(() => ({}));
  if (seen.status === 'succeeded') { dropTip(keep); received({ line: W.laterTip(pounds(seen.pence), artist) }); }
  else if (seen.status === 'canceled' || seen.error === 'Not a card tip.') dropTip(keep); // Stripe away: asked next time
}
const button = (textContent, className = 'btn') => el('button', { type: 'button', className, textContent });

// The tip row splits in two (Rajesh 25 Nov): sats on the left, a hairline, then By card: £5, £10 or Other. Each opens
// Stripe's card box under the row with that amount ready. With no Stripe connected none of this runs.
// amounts: the gig's two one-tap amounts in pence (Plan gig, session 82); £5 and £10 when the artist left them empty.
export function cardTips({ row, button: oldButton, also = [], pk, account, demo, artist, headers = () => ({}), paid, amounts: gigAmounts = [500, 1000], keep = '' }) {
  const who = artist || 'the artist';
  const taps = gigAmounts.filter(okPence).slice(0, 2);
  if (!taps.length) taps.push(500, 1000);
  let pence = taps[0], box = null, card = null;

  // The row: the sats buttons keep their place, now under "In sats"; the old card button goes.
  oldButton.hidden = true;
  const amounts = el('span', { className: 'card-amounts' });
  const split = el('div', { className: 'tip-split' });
  row.before(split);
  split.append(el('div', { className: 'tip-side' }, el('small', { className: 'tip-k', textContent: 'In sats' }), row),
    el('div', { className: 'tip-side card-side' }, el('small', { className: 'tip-k', textContent: 'By card' }), amounts));

  // The row's hint was about the one custom amount; now there are two, so it says which.
  const hint = split.parentElement.querySelector('.hint');
  if (hint) hint.textContent = 'Tip custom amount: any amount of sats, from the comment box, with words or without.';
  const head = el('span', { className: 'tip-k' });
  const other = el('input', { type: 'number', min: TIP_FLOOR, max: 100, step: 1, inputMode: 'numeric', placeholder: `${TIP_FLOOR} to 100`, id: 'card-other', autocomplete: 'off' });
  const otherRow = el('label', { className: 'card-other' }, el('span', { textContent: '£' }), other);
  const pay = el('button', { type: 'button', className: 'btn primary' });
  const note = el('p', { className: 'card-note', role: 'status' });
  const badge = el('img', { src: '/badges/powered-by-stripe.svg', alt: 'Powered by Stripe', height: 22 });

  const show = (p) => {
    pence = p;
    const ok = okPence(p);
    head.textContent = ok ? `${pounds(p)} to ${who}` : `How much to ${who}?`;
    pay.textContent = ok ? `Tip ${pounds(p)}` : 'Tip';
    pay.disabled = !ok;
    card?.amount(p);
  };
  const pick = (key) => {
    for (const b of amounts.children) b.setAttribute('aria-pressed', String(b.dataset.k === key));
    otherRow.hidden = key !== 'other';
    show(key === 'other' ? toPence(other.value) : Number(key));
    open().then(() => { if (key === 'other') other.focus({ preventScroll: true }); });
  };
  for (const [key, label] of [...taps.map((p) => [String(p), pounds(p)]), ['other', 'Other']]) {
    const b = button(label, 'btn quiet');
    b.onclick = () => pick(key);
    b.dataset.k = key;
    amounts.append(b);
  }
  other.oninput = () => show(toPence(other.value));

  async function open() {
    if (box) box.hidden = false;
    else {
      card = stripeFields({ pk, account, demo });
      box = el('div', { className: 'card-tip-box' }, head, otherRow, card.field, el('p', { className: 'card-pay' }, pay, badge), note);
      split.after(box);
      note.textContent = 'Opening Stripe’s card box…';
      card.ready.then(() => { note.textContent = ''; card.amount(pence); })
        .catch(() => { note.textContent = 'Stripe’s card box didn’t open. Try again in a minute.'; box.remove(); box = null; });
    }
    await card.ready.catch(() => {});
    box?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  const close = () => { box.hidden = true; for (const b of amounts.children) b.setAttribute('aria-pressed', 'false'); };

  pay.onclick = async () => {
    if (pay.disabled) return;
    pay.disabled = true; note.textContent = 'Paying…';
    const out = await card.pay(pence, '', headers(), holdTip(keep));
    pay.disabled = false;
    if (!out.pence) { note.textContent = out.error; return; }
    dropTip(keep);
    // In the chat now, with its pounds (session 62b); the box closes and Payment received says it.
    paid?.(out.pence);
    card.clear();
    other.value = ''; note.textContent = '';
    close();
    received({ line: W.tip(pounds(out.pence), who) });
  };

  for (const b of also) { b.classList.add('on'); b.textContent = 'Tip by card'; b.removeAttribute('title'); b.onclick = () => { split.scrollIntoView({ block: 'center', behavior: 'smooth' }); pick(String(taps[0])); }; }
  // Session 68 (Rajesh's Safari): a sats button pressed while the card box is open closes it; the fan chose sats.
  return { close: () => { if (box && !box.hidden) close(); } };
}

// Words by card (session 62b; the row as drawn 24 Dec): beside the comment's amount, a ₿ wallet | £ card switch. £ card: the
// amount is pounds, £2 to £100, and ➤ opens Stripe's card box just above the comment box with the amount and the words,
// both read from the comment box as the fan changes them. Nothing goes in the chat until Stripe says paid. ₿: the box
// pays sats as before, and pounds shown for sats say so ("£ in sats"). Full screen keeps sats: the strip has no room.
// Gives back { on, send, redraw } for the page's own comment box code (viewer.js).
export function cardWords({ form, text, amount, unit, pk, account, demo, artist, headers = () => ({}), fiat = () => null, satsLook, paid, sent, amountIs = () => {}, keep = '' }) {
  const who = artist || 'the artist';
  const holder = amount.closest('.say-sats');
  let mode = 'sats', box = null, card = null;

  const seg = el('span', { className: 'say-money', role: 'group' });
  seg.setAttribute('aria-label', 'Pay with');
  const btc = button('', 'say-m');
  btc.append(el('span', { className: 'say-b', textContent: '₿' }), ' wallet');
  const gbp = button('£ card', 'say-m');
  btc.setAttribute('aria-label', 'Pay in sats');
  gbp.setAttribute('aria-label', 'Pay in pounds by card');
  seg.append(btc, gbp);
  holder.before(seg);
  holder.classList.add('with-card');
  form.classList.add('with-card');

  const head = el('span', { className: 'tip-k' });
  const quote = el('span', { className: 'card-words-quote' });
  const shut = button('Not now', 'linkish card-shut');
  const pay = el('button', { type: 'button', className: 'btn primary' });
  const note = el('p', { className: 'card-note', role: 'status' });
  const badge = el('img', { src: '/badges/powered-by-stripe.svg', alt: 'Powered by Stripe', height: 22 });
  const pence = () => toPence(plain(amount.value));

  // The box follows the comment box: its amount and its words, as typed.
  const fill = () => {
    if (!box) return;
    const p = pence(), words = text.value.trim(), ok = okPence(p);
    head.textContent = ok ? `${pounds(p)} to ${who}${words ? ', with your words' : ''}` : `How much to ${who}? £${TIP_FLOOR} to £100`;
    quote.textContent = words ? `“${words}”` : '';
    quote.hidden = !words;
    pay.textContent = ok ? `Tip ${pounds(p)}` : 'Tip';
    pay.disabled = !ok;
    if (ok) card?.amount(p);
  };
  text.addEventListener('input', fill);
  amount.addEventListener('input', fill);

  function redraw() {
    if (mode === 'card' && document.body.classList.contains('full')) mode = 'sats';
    btc.setAttribute('aria-pressed', String(mode === 'sats'));
    gbp.setAttribute('aria-pressed', String(mode === 'card'));
    holder.classList.toggle('paycard', mode === 'card'); // not 'card': app.css's boxes
    if (mode === 'card') {
      unit.textContent = '£'; unit.disabled = true;
      unit.setAttribute('aria-label', 'Pounds, by card');
      Object.assign(amount, { inputMode: 'decimal', placeholder: `£${TIP_FLOOR} to £100` });
      amount.setAttribute('aria-label', `A tip by card, £${TIP_FLOOR} to £100`);
    } else {
      const f = fiat(); // £, $ or € when the page shows sats in money: then the field says it pays sats
      if (f) { amount.placeholder = 'in sats'; amount.setAttribute('aria-label', `A tip with it, in sats, typed in ${f}`); }
      if (box) box.hidden = true;
    }
    amountIs(mode === 'card' ? '' : fiat() ? 'in sats' : 'sats');
  }
  const choose = (m) => (e) => {
    e.preventDefault();
    if (m === mode) return void amount.focus(); // this money already: the cursor in, and nothing typed is lost
    mode = m;
    amount.value = '';
    if (m === 'sats') satsLook?.(); // the page puts its own sats look back (₿ or £, its placeholder)
    redraw();
    amount.focus();
  };
  btc.onclick = choose('sats');
  gbp.onclick = choose('card');
  new MutationObserver(() => { if (mode === 'card' && document.body.classList.contains('full')) choose('sats')({ preventDefault() {} }); })
    .observe(document.body, { attributes: true, attributeFilter: ['class'] });

  async function open() {
    if (!box) {
      card = stripeFields({ pk, account, demo });
      box = el('div', { className: 'card-tip-box card-words' }, el('span', { className: 'card-words-top' }, head, shut), quote, card.field,
        el('p', { className: 'card-pay' }, pay, badge), note);
      form.before(box);
      note.textContent = 'Opening Stripe’s card box…';
      card.ready.then(() => { note.textContent = ''; fill(); })
        .catch(() => { note.textContent = 'Stripe’s card box didn’t open. Try again in a minute.'; box.remove(); box = null; });
    } else { box.hidden = false; note.textContent = ''; }
    fill();
    await card.ready.catch(() => {});
    if (!box) return;
    // Stripe's fields come in over the next second or two: its Tip button stays in sight as the box grows.
    const follow = new ResizeObserver(() => box?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
    follow.observe(box);
    setTimeout(() => follow.disconnect(), 5000);
  }
  shut.onclick = () => { box.hidden = true; amount.focus(); };

  // ➤ in card mode: the amount first, then Stripe's box. The words stay in the comment box until Stripe says paid.
  function send() {
    if (!okPence(pence())) {
      if (box) box.hidden = true;
      amount.focus();
      return `A card tip is £${TIP_FLOOR} to £100.`;
    }
    open().then(() => pay.focus({ preventScroll: true }));
    return null;
  }
  pay.onclick = async () => {
    const p = pence();
    if (pay.disabled || !okPence(p)) return;
    pay.disabled = true; note.textContent = 'Paying…';
    const out = await card.pay(p, text.value.trim(), headers(), holdTip(keep));
    pay.disabled = false;
    if (!out.pence) { note.textContent = out.error; if (out.refused) text.focus(); return; }
    dropTip(keep);
    paid?.(out.pence);
    card.clear();
    const words = !!text.value.trim();
    sent?.(); // the page clears the words and the chat catches up to show them
    amount.value = ''; amountIs();
    box.hidden = true; note.textContent = '';
    received({ line: W.tip(pounds(out.pence), who, words) });
  };

  redraw();
  return { on: () => mode === 'card', send, redraw };
}

// A ticket by card (session 80): the venue ticket or the Watch online ticket at its £ price, on a gig whose artist
// switched it on in Plan gig. Pay by card opens Stripe's card box under the button; the NutPub makes the payment on
// the artist's account with the ticket's blinded copy (the venue ticket), Stripe takes the card, and the NutPub asks
// Stripe before giving the ticket. paid(out): the page fetches the ticket as after a sats one. The payment's id stays
// in this browser until it's checked, so a tab closed straight after paying still gets its ticket (resume).
export function cardTicket({ spot, pence, kind, pk, account, demo, headers = () => ({}), blind = async () => null, paid, keep = '' }) {
  const KEY = `nutpub-cardticket${keep}`;
  const btn = button(`Pay by Card · ${pounds(pence)}`, 'btn wide');
  btn.id = 'card-ticket';
  let box = null, card = null;
  const note = el('p', { className: 'card-note', role: 'status' });
  const pay = button(`Pay ${pounds(pence)}`, 'btn primary');
  const badge = el('img', { src: '/badges/powered-by-stripe.svg', alt: 'Powered by Stripe', height: 22 });
  spot.after(btn);
  const check = (id) => post('/api/card-ticket/check', { id }, headers());
  const forget = () => { try { localStorage.removeItem(KEY); } catch {} };
  btn.onclick = async () => {
    if (box) { box.hidden = !box.hidden; return; }
    card = stripeFields({ pk, account, demo });
    box = el('div', { className: 'card-tip-box card-ticket-box' },
      el('span', { className: 'tip-k', textContent: `${kind === 'home' ? 'Watch online' : 'Venue ticket'} · ${pounds(pence)} by card` }),
      card.field, el('p', { className: 'card-pay' }, pay, badge), note);
    btn.after(box);
    note.textContent = 'Opening Stripe’s card box…';
    card.ready.then(() => { note.textContent = ''; card.amount(pence); box.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); })
      .catch(() => { note.textContent = 'Stripe’s card box didn’t open. Try again in a minute.'; box.remove(); box = null; });
  };
  pay.onclick = async () => {
    pay.disabled = true; note.textContent = 'Paying…';
    const B_ = kind === 'room' ? await blind() : null;
    const out = await card.payWith(pence, () => post(`/api/card-ticket${demo ? '/demo' : ''}`, { as: kind, blind: B_, pence }, headers()), check,
      { tries: 8, made: (id) => { try { localStorage.setItem(KEY, JSON.stringify({ id, at: Date.now() })); } catch {} } });
    pay.disabled = false;
    if (!out.in) { note.textContent = out.error; if (out.refunded) forget(); return; }
    forget();
    box.remove(); box = null; btn.hidden = true;
    paid?.(out);
  };
  return {
    set hidden(v) { btn.hidden = v; if (box && v) box.hidden = true; },
    // Paid, then the tab closed before the NutPub checked: on the next visit, asked once more.
    async resume() {
      let held = null;
      try { held = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch {}
      if (!held?.id) return null;
      if (Date.now() - held.at > 7 * 86400e3) { forget(); return null; }
      const seen = await check(held.id).catch(() => ({}));
      if (seen.in || seen.status === 'refunded' || seen.error) forget();
      return seen;
    },
  };
}
