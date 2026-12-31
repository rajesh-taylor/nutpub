// The new show page's layout (dg01e3; drawn in dg01e, pictures 2 and 3): the same page (public/index.html) and the same parts, set
// out again. A laptop: the picture, the name, the goal beside the wallet, and the chat down the right. A phone: the picture, the
// name, then Chat, Goal, Wallet and ••• in tabs. The older page's own parts stay on it, hidden, until it goes (sp01). Before there's
// anything to play: waiting.js. A ticket to the room: atdoor.js. Looks: public/watch.css, in place of app.css.
import { sellsBoth, nextPrice } from '../ways.js';
import { toward, wholeToPay, TRY, replay, testMoney, byMinute, demoCard, cardTipsOn, show, health, colours, opensAt, opened, skew, liveOn, film, freeLeft, tipped } from '../viewer.js';
import { $, AS, KEEP } from './base.js';
import { wallet, balance, paidFetch, refusal, trouble } from './wallet.js';
import { inFiat, fiat, cash, SYMBOL, unit, rate, turnTo } from './money.js';
import { venueName } from './ticket.js';
import { longName } from './who.js';
import { tell } from '../ask.js';
import { el } from './nostr-sign-in.js';
import { pounds } from './received.js';
import { goalStart, goalPlus } from './goal.js';
import { glide } from './glide.js';
import { WHISTLE, PIN } from './pints.js';
import { walletHas, drawTaps } from './tiprow.js';
import { fullStart, purseIs, filmSays } from './full.js';
import { capped, budget, setBudget, buying, playing, goOn, limitWith, leaveFull } from './player.js';
import { YOURS as ALL, amount, countWords, limitFrom } from './count.js';
import { moveOut, CASHU_ME } from './moveout.js';
import { intoView, MIN_TIP } from './tips.js';
import { DEMO_WORDS as W } from '../demo.js';
import { costOf, restOf, endsAt, toTheEnd, minutesLeft, lowAt } from '../topping.js';
import { adder } from './adding.js';
import { leftover } from './leftover.js';

const NARROW = matchMedia('(max-width: 759px)');
const plain = (n) => Number(n).toLocaleString('en-GB');
export let feedBox = null; // what scrolls: the comments (#feed) are inside it
export let comments = null; // how they come in (glide.js)
let have = null; // sats in the wallet, once it has opened
let spare = 0; // what of them can go anywhere: less the mint's charge (client/wallet.js most)
let charge = 0; // the mint's, on each payment: in every sum of what a minute costs (Rajesh, 28 Dec)
const minute = () => costOf(show.stream.perMinute, charge, liveOn);
const freeNow = () => (byMinute && (liveOn || !opened || !film) ? freeLeft() : 0); // seconds of the first minutes, free on some nights: Infinity until they start. Of the stream alone, never of a film
const once = () => (liveOn ? show.stream.perMinute : Math.ceil(show.stream.perMinute / 6)); // one payment, without it
const nextCost = () => nextPrice(show, once(), toward) + charge; // the last one is what's left to the whole show (ww01)
const restNow = () => (sellsBoth(show) && show.online?.price ? restOf(wholeToPay(), once(), charge) : Infinity); // from here to all of it
export const canPay = () => have === null || freeNow() > 0 || have >= nextCost();
let REAL = true; // Move sats out moves them. Longy's demo only shows it: its test sats are nobody's
let ended = false; let theirs = false; // the night's over and this page is its replay (again.js); nothing left to pay for
let ready = false; // sats just added and the film not on yet: Play is the next press, and nothing else is amber
let adds; let remains; // Add sats, and what's left after Stop: set in watchStart(), once the page's own facts are here
const part = {}; // the wallet card's own pieces

// ---- The wallet card: always there, empty too.
function purse() {
  const b = (textContent, onclick) => el('button', { type: 'button', className: 'btn', textContent, onclick });
  part.sats = el('button', { type: 'button', textContent: 'sats', onclick: () => turnTo('btc') });
  part.cash = el('button', { type: 'button', textContent: '£', onclick: nextCash });
  part.big = el('b', { className: 'w-big' });
  part.small = el('small');
  part.line = el('p', { className: 'w-line', role: 'status' });
  part.move = b('Move sats out', async () => { if (REAL) return sendOut(); await during(move()); if (over && !spare) TRY?.moved(); });
  part.add = b('Add sats', () => during(addSats()));
  part.give = b(`Give to ${show.artist}`, () => remains.give());
  part.skip = el('button', { type: 'button', className: 'linkish w-skip', textContent: W.on, hidden: true, onclick: () => TRY.now() }); // neither: the way on, while it waits
  part.move.hidden = part.give.hidden = true; // until the wallet says there's something in it
  part.keep = el('button', { type: 'button', className: 'btn giving', hidden: true, onclick: () => remains.keep() }, el('span'));
  part.tipped = el('b');
  part.row = el('p', { className: 'w-row', hidden: !byMinute }, el('span', { textContent: 'Tipped tonight' }), part.tipped);
  part.card = el('section', { className: 'w-card w-purse', ariaLabel: 'Your wallet' },
    el('div', { className: 'w-top' }, el('h2', { textContent: 'Your wallet' }), el('span', { className: 'w-cur', role: 'group', ariaLabel: 'Show amounts in' }, part.sats, part.cash)),
    el('p', { className: 'w-sum' }, part.big, ' ', part.small), ...(byMinute ? [counts()] : []), part.line, el('div', { className: 'w-btns' }, part.add, part.move, part.give, part.keep), ...(REAL ? [outNow()] : []), part.skip, part.row);
  return part.card;
}
const during = (job) => (TRY ? TRY.during(job) : job); // a demo's last page waits for it (wayon.js)
// £, and pressed again, $ and then €, as the page has always had.
const CASH = ['gbp', 'usd', 'eur'];
let shown = 'gbp';
const nextCash = () => turnTo(inFiat() ? CASH[(CASH.indexOf(unit) + 1) % CASH.length] : shown);

// The page now reads in sats or in money (money.js): the switch, the wallet and the one-tap tips follow.
export function unitIs(mode, last) {
  shown = last;
  if (!part.big) return;
  part.sats.setAttribute('aria-pressed', String(mode === 'btc'));
  part.cash.setAttribute('aria-pressed', String(mode !== 'btc'));
  part.cash.textContent = SYMBOL[last];
  part.cash.setAttribute('aria-label', { gbp: 'Pounds', usd: 'Dollars', eur: 'Euros' }[last]);
  drawWallet();
}
// Play with nothing to pay with: false, or Add sats is over the picture, and the film goes on by itself once they've landed.
export const noSats = async () => {
  if (have === null) await balance().catch(() => {}); // pressed before the wallet had opened
  if (canPay()) return false;
  during(addSats(count.spent ? OUT : rateIs(), true));
  return true;
};
export function walletIs(n, now = false, most = n) {
  if (!now && buying()) return; // ten seconds being paid for: the balance and the count move together (player.js)
  const more = have !== null && n > have;
  if (have === null) delete part.line?.dataset.said; // it had said it wouldn't open
  have = n;
  spare = most;
  if (more) { said(''); if (!over) word.replaceChildren(); }
  drawWallet();
  walletHas(n);
}
export const walletHolds = (n) => have !== null && spare >= n; // the mint's charge taken off
// After End night (again.js). all: there's nothing to pay for, so what's in the wallet is only to be moved out.
export function endedIs(on, all) {
  if (ended === on && theirs === (on && all)) return;
  ended = on; theirs = on && all;
  if (part.count) part.count.hidden = on;
  drawWallet();
}
// The wallet that won't open: said on its own card, and nothing there to press until it does.
export function walletShut(text) {
  if (!part.big || have !== null) return;
  part.line.dataset.said = part.line.textContent = text;
  part.line.hidden = false; part.add.hidden = part.move.hidden = part.give.hidden = true;
}
const rateIs = () => `${plain(show.stream.perMinute)} sats a minute`;
const OUT = 'Your sats ran out';
const lowNow = () => byMinute && playing && !over && freeNow() <= 0 && have !== null && have < restNow() && lowAt(have, minute());
const leftIs = () => { const m = minutesLeft(have, minute()); return m < 1 ? 'Under a minute left' : `About ${m} minute${m === 1 ? '' : 's'} left`; };
function drawWallet() {
  if (!part.big || have === null) return;
  const money = cash(have).replace(/^(\D)0\.00$/, '$10');
  part.big.textContent = inFiat() ? money : plain(have);
  part.small.replaceChildren(inFiat() ? `${plain(have)} sats` : 'sats', ...(!inFiat() && have && money && !money.startsWith('<') ? [el('span', { className: 'w-about', textContent: ` · about ${money}` })] : []));
  const now = (over || (theirs && !playing)) && !!spare && !ready; // stopped, or over: what's left goes to the artist or home, and that's the next press
  const giving = remains.state === 'giving' || remains.state === 'going';
  part.card.classList.toggle('now', now);
  part.add.hidden = now || giving || theirs;
  part.move.hidden = !spare || giving;
  part.give.hidden = !now || giving || ended || spare < MIN_TIP;
  part.keep.hidden = !giving;
  part.skip.hidden = !TRY || !now || giving;
  part.keep.classList.toggle('going', remains.state === 'going');
  part.move.classList.toggle('primary', now);
  part.add.classList.toggle('primary', byMinute && !ended && freeNow() <= 0 && !spare && !adds.on && !(over && out?.note)); // nothing plays without them
  if (!part.line.dataset.said) part.line.textContent = now ? YOURS : have || (ended && !theirs) ? '' : theirs ? 'Nothing left in here.' : byMinute ? (out?.note || count.spent ? '' : freeNow() > 0 ? '' : FIRST) : demoCard || cardTipsOn ? 'Tip by card, or add sats to tip in Bitcoin.' : 'Add sats to tip in Bitcoin.';
  part.line.hidden = !part.line.textContent;
  $('tab-balance').textContent = have ? (inFiat() ? fiat(have) : plain(have)) : '';
  if (byMinute) countIs();
  if (REAL) drawOut();
  adds.draw();
}
const FIRST = 'Add sats first, then press Play.'; // by the minute there's no ticket: the wallet pays as it plays
const YOURS = 'These sats are yours. Move them out before you go.';
const said = (text) => { part.line.dataset.said = text; part.line.textContent = text; drawWallet(); };
// What this browser has tipped tonight: its sats, and its card's pounds beside them.
export function tippedIs(sats, pence) {
  if (!part.row) return;
  part.row.hidden = !(sats || pence) && !byMinute;
  part.tipped.textContent = (!sats && !pence && '0') || [sats && (inFiat() ? fiat(sats) : `${plain(sats)} sats`), pence && pounds(pence)].filter(Boolean).join(' + ');
}

// ---- By the minute (dg01f): what it costs and what it has cost so far, over a line that fills towards where it stops by itself, as the
// goal's does beside it (Rajesh, 26 Dec: two lines of small print didn't look designed). Change opens a box in the limit's place; what's
// typed there holds from the next ten seconds.
let count = { spent: 0, fees: 0 };
function counts() {
  part.rate = el('span'); part.far = el('b'); part.stops = el('span');
  part.change = el('button', { type: 'button', className: 'c-change', textContent: 'Change', ariaLabel: 'Change where it stops by itself', onclick: () => change(true) });
  part.limit = el('p', { className: 'c-stop' }, part.stops, part.change);
  part.meter = el('i'); // how much of the limit is spent; the words say it too
  part.box = el('input', { inputMode: 'numeric', maxLength: 9, autocomplete: 'off', enterKeyHint: 'done', ariaLabel: 'Stop by itself at this many sats' });
  part.form = el('form', { hidden: true, noValidate: true }, el('label', {}, 'Stop at', part.box, 'sats'), el('button', { type: 'submit', className: 'btn', textContent: 'OK' }));
  part.form.onsubmit = (e) => { e.preventDefault(); const n = limitFrom(part.box.value); if (!n) return part.box.select(); setBudget(n); change(false); };
  part.form.onkeydown = (e) => { if (e.key === 'Escape') { e.stopPropagation(); change(false); } };
  part.count = el('div', { className: 'w-count' }, el('p', {}, part.rate, part.far), el('div', { className: 'c-line', ariaHidden: 'true' }, part.meter), part.limit, part.form);
  return part.count;
}
function change(open) {
  part.form.hidden = !open; part.limit.hidden = open;
  if (open) { part.box.value = capped() ? show.online.price : budget(); part.box.focus({ preventScroll: true }); part.box.select(); } else part.change.focus({ preventScroll: true });
}
export function countIs(spent = count.spent, fees = count.fees) {
  count = { spent, fees };
  if (!part.count || !budget()) return;
  const w = countWords({ perMinute: show.stream.perMinute, spent, fees, limit: budget(), most: capped() ? show.online.price : 0, charge, sats: !inFiat(), read: (n) => amount(n, inFiat() ? unit : 'btc', rate?.[unit]) });
  const [sum, ...far] = w.far.split(' ');
  const gift = freeNow(); // the first minutes free: said where what it has cost will be
  part.rate.textContent = w.rate; part.far.replaceChildren(...(gift > 0 && !spent ? [el('strong', { textContent: gift === Infinity ? `First ${show.stream.freeMinutes} minutes free` : `Free for ${Math.ceil(gift / 60)} more min` })] : [el('strong', { textContent: sum }), ` ${far.join(' ')}`])); part.stops.textContent = w.stops;
  const low = lowNow();
  if (low && (capped() || have <= budget() - spent)) part.stops.textContent = leftIs(); // the sats end before the limit does
  part.stops.classList.toggle('c-low', low); part.change.hidden = low;
  part.low.hidden = !low || adds.on;
  part.low.firstElementChild.textContent = low ? leftIs() : '';
  const [is, of] = capped() ? [toward, show.online.price] : [spent, budget()];
  part.meter.style.width = is ? `max(8px, ${Math.min(100, (is / of) * 100)}%)` : '0';
  filmSays(!ended && (spent || document.body.classList.contains('playing')) ? w.film : '');
}
export const limitIs = () => countIs();
// The whole show is theirs (ww01; viewer.js wholeIsTheirs): said where the limit was, the line full. From now on sats are only for tips.
export function wholeSays() {
  if (!part.count) return;
  adds.shut();
  part.rate.textContent = ALL.rate; part.stops.textContent = ALL.stops;
  part.stops.className = 'c-yours'; part.meter.style.width = '100%';
  part.form.hidden = part.change.hidden = part.low.hidden = true; part.limit.hidden = false;
  filmSays('');
  if (over) word.replaceChildren();
  ready = !playing && !ended; $('big-play').classList.toggle('next', ready);
  drawWallet();
}

// Move sats out, for real (moveout.js): Cashu.me opens in the press itself, or a phone blocks it, and gets the note once it's made. Until
// it has been taken there, this page waits: the same note again, or copied for another wallet, and a demo's way on by hand.
let out = null; // set in outNow()
let copied = false; let asking = 0;
function outNow() {
  out = moveOut({ wallet, key: `nutpub-note${KEEP}` });
  part.again = el('a', { className: 'btn', target: '_blank', rel: 'noopener noreferrer', textContent: 'Open Cashu.me' });
  part.copy = el('button', { type: 'button', className: 'btn', textContent: 'Copy the sats', onclick: async () => {
    try { await navigator.clipboard.writeText(out.note.token); copied = true; said('Copied. Paste them in any Cashu wallet.'); } catch { said('This browser won’t copy. Open Cashu.me instead.'); }
  } });
  part.on = el('button', { type: 'button', className: 'linkish', textContent: W.on, hidden: !TRY, onclick: () => TRY.now() });
  part.out = el('div', { className: 'w-out', hidden: true }, el('div', { className: 'w-btns' }, part.again, part.copy), part.on);
  return part.out;
}
export const noteOut = () => (!!out?.note && !copied) || (over && !!spare); // a demo's last page waits for them (try.js): on their way, or still here to give or move (Rajesh, 29 Dec: it left before he could press either)
function drawOut() {
  const n = out?.note;
  part.out.hidden = !n;
  const gone = !!n && !have && over; // nothing left to stop; opened again, Add sats is there
  part.move.parentElement.hidden = gone;
  if (part.limit) part.limit.hidden = gone || !part.form.hidden;
  if (!n) return;
  part.again.href = `${CASHU_ME}${n.token}`;
  if (!part.line.dataset.said) { part.line.hidden = false; part.line.textContent = `${plain(n.amount)} sats are on their way. In Cashu.me, say yes to the test mint, then Receive.`; }
  clearTimeout(asking);
  asking = setTimeout(async () => {
    const landed = document.hidden ? 0 : await out.taken(); // said when they're back here to read it
    if (!landed) return drawOut();
    copied = false;
    said(`${plain(landed)} sats moved to your own wallet.`);
    if (over && !spare) TRY?.moved();
  }, 2500);
}
async function sendOut() {
  const tab = window.open('', '_blank');
  part.move.disabled = true;
  copied = false; said('');
  try {
    const n = await during(remains.move());
    await balance();
    if (n && tab) { tab.opener = null; tab.location.href = `${CASHU_ME}${n.token}`; } else tab?.close();
  } catch { tab?.close(); said('No signal. Press again.'); }
  part.move.disabled = false;
  drawWallet();
  if (!document.body.classList.contains('full')) intoView(part.card);
}

// ---- Add sats (as01b): the card's own file is adding.js. From here, from the low button, from Play and from the comment box.
const NOT_PHONE = matchMedia('(min-width: 760px) and (min-height: 541px), (min-width: 760px) and (pointer: fine)');
const addsStart = (under) => adder({
  player: $('player'), under, eye: colours?.eye, wallet, paste: (text) => (out ? out.back(text, () => wallet.paste(text)) : wallet.paste(text)), minutes: () => byMinute && restNow() > (have || 0), test: health.mint.test, mint: health.mint.url,
  rate: rateIs, cost: minute, most: () => restNow() - (have || 0), fees: () => !!charge, cash: (n) => cash(n),
  toEnd: () => { const now = Date.now() + skew; return toTheEnd({ now, ends: endsAt({ starts: show.streams, ends: show.lastOrders, opensAt, now, demo: !!TRY }), left: minutesLeft(have || 0, minute()) }); },
  left: () => (lowNow() ? minutesLeft(have, minute()) : null),
  phone: () => !NOT_PHONE.matches,
  inTab: () => { if (document.body.classList.contains('full')) leaveFull(); choose('wallet'); },
  landed, moved: () => drawWallet(),
});
export const addSats = (words = '', hold = false, need = 0) => adds.open(words, { hold, need });
// For the replay: what's missing, the mint's charge in it, to the next hundred.
export const addFor = (price) => addSats(`${plain(price)} sats to watch it again`, true, Math.ceil((price + charge * 2 - (have || 0)) / 100) * 100);
// They're here. The limit moves up with them, or the show would stop with sats still to spend; and if they'd run out, or Play was
// pressed, the film goes on by itself.
async function landed(sats, hold) {
  await balance().catch(() => {});
  if (byMinute && !capped()) setBudget(Math.max(budget(), count.spent + (have || 0)));
  if (ended && hold && walletHolds(replay?.price)) await goOn(); // Watch was pressed for the replay (again.js)
  ready = byMinute && !ended && !(hold && await goOn()) && !playing;
  $('big-play').classList.toggle('next', ready);
  drawWallet();
  if (NARROW.matches && document.body.dataset.tab === 'wallet' && (playing || !byMinute)) choose('chat');
}

// ---- What's left after Stop (leftover.js): to the artist, or out, and only ever one of them.
const remainsStart = () => leftover({
  most: () => wallet.most(),
  out: () => (REAL ? out.out() : wallet.takeHome()),
  give: (n) => during((async () => {
    try {
      const res = await paidFetch({ what: 'tip', url: `/api/tip/${n}`, most: n });
      if (!res.ok) { said(await refusal(res)); return false; }
      tipped(res); goalPlus(n);
      await balance().catch(() => {});
      return true;
    } catch (e) { trouble(e); await balance().catch(() => {}); return false; }
  })()),
  says: (state, n) => {
    if (state === 'giving') { part.keep.firstElementChild.textContent = `Giving ${plain(n)} to ${show.artist}. Keep them`; said(''); }
    if (state === 'going') part.keep.firstElementChild.textContent = `Giving ${plain(n)} to ${show.artist}…`;
    if (state === 'given') said('Cheers!');
    drawWallet();
    if (state === 'giving') part.keep.focus({ preventScroll: true });
    if (state === 'given') TRY?.moved();
  },
});
async function move() {
  part.move.disabled = true;
  part.move.textContent = 'Moving…';
  try {
    const out = await remains.move();
    await balance();
    if (out) said(`${plain(out.amount)} sats moved to your own wallet.`);
  } catch { said('No signal. Press again.'); }
  part.move.disabled = false;
  part.move.textContent = 'Move sats out';
}

// ---- Stopped, or over (player.js): the picture dimmed with Play in a ring, then the sats. how: 'stopping' while ten seconds are
// still being paid for, 'stopped', 'limit' (the fan's own, by the minute), 'end' (it came to its own end: no word), or null (playing).
// free: nothing was being charged.
let over = false; let word; let from = ''; // from: the tab that was open, for Play to go back to
export function stopIs(how, free = true) {
  over = !!how;
  document.body.classList.toggle('stopped', over);
  ready = false; $('big-play').classList.remove('next');
  if (!over) remains.keep();
  const text = { stopping: 'Stopping…', stopped: 'Stopped', limit: 'Your limit', empty: OUT }[how] || '';
  const small = how === 'limit' ? `Stopped before ${plain(budget())} sats. Nothing more is charged.` : over && how !== 'stopping' && !free ? 'Nothing more is charged.' : '';
  word.replaceChildren(...(text ? [el('b', { textContent: text })] : []), ...(small ? [el('span', { textContent: small })] : []));
  if (over && how !== 'stopping' && part.line.dataset.said) said(''); else drawWallet();
  purseIs(over, !!spare);
  const writing = $('say-text').value || $('say-sats').value; // not from under somebody's thumbs
  if (!over && from) { choose(from); from = ''; }
  if (over && spare && NARROW.matches && !writing && !document.body.classList.contains('full') && document.body.dataset.tab !== 'wallet') { from = document.body.dataset.tab; choose('wallet'); }
  if (over && spare && !document.body.classList.contains('full')) requestAnimationFrame(() => intoView(part.card)); // a low window: the next press is in sight
  if (how === 'empty') during(addSats(OUT, true)); // what's next, over the picture
}

// ---- The tabs, on a phone. Goal keeps the comment box under it, so a tip is one press away.
let menu = null;
function openMenu(on) {
  menu.hidden = !on;
  $('w-more').setAttribute('aria-expanded', String(on));
}
function choose(tab) {
  document.body.dataset.tab = tab;
  for (const b of $('tabs').querySelectorAll('[data-tab]')) b.setAttribute('aria-pressed', String(b.dataset.tab === tab));
}
function tabs() {
  const t = (tab, ...kids) => { const b = el('button', { type: 'button' }, ...kids); b.dataset.tab = tab; b.onclick = () => { openMenu(false); choose(tab); }; return b; };
  const goal = t('goal', el('span', { textContent: 'Goal' }));
  const more = el('button', { type: 'button', id: 'w-more', ariaLabel: 'More', textContent: '•••', onclick: () => openMenu(menu.hidden) });
  more.setAttribute('aria-expanded', 'false');
  $('tabs').replaceChildren(t('chat', 'Chat'), goal, t('wallet', el('span', { textContent: 'Wallet' }), $('tab-balance')), more);
  $('tabs').hidden = false;
  menu = el('div', { className: 'w-menu', hidden: true });
  const drop = el('div', { className: 'w-drop' }); // takes no room: the menu hangs from the tabs, whichever is open
  drop.append(menu);
  $('tabs').after(drop);
  document.addEventListener('pointerdown', (e) => { if (!menu.hidden && !menu.contains(e.target) && e.target !== more && !$('nostr-in').classList.contains('connecting')) openMenu(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { openMenu(false); more.focus(); } });
  return goal;
}

export function watchStart() {
  const main = document.querySelector('main');
  const chat = $('chat');
  const invite = $('mod-invite');
  // The picture's own line: the name, the place, Demo.
  const place = el('p', { className: 'w-place' }, el('span', { textContent: venueName() }), ...(show.town ? [el('span', { className: 'w-town', textContent: `, ${show.town}` })] : []));
  const who = el('div', { className: `w-who${longName(show.artist) ? ' long' : ''}` }, $('artist-line'), place, ...(TRY || testMoney ? [el('span', { className: 'w-demo', textContent: W.tag })] : []));
  const goal = el('section', { className: 'w-card w-goal', ariaLabel: 'The goal', hidden: true });
  REAL = byMinute || !TRY;
  remains = remainsStart();
  const under = el('div', { className: 'w-under' }, goal, purse());
  adds = addsStart(under);
  NOT_PHONE.addEventListener('change', () => adds.shut());
  const left = el('div', { className: 'w-left' }, $('player'), who, $('status'), $('tabs'), under);
  const now = $('w-standing'); now?.remove(); // on show until the page is ready
  const rest = el('div', { className: 'w-rest', hidden: true }, ...main.children); // what this page has no place for yet
  main.replaceChildren(el('div', { className: 'w-lap' }, left, chat), rest, invite, ...(now ? [now] : []));
  goalStart(goal, tabs());
  // The chat's top: Live chat, Mod, Nostr Sign In; the pinned line under it. On a phone the two are behind •••.
  const head = chat.querySelector('.chat-top');
  head.after($('pin'));
  $('pin').firstElementChild.innerHTML = PIN;
  $('im-mod-link').innerHTML = `${WHISTLE}Mod`;
  // Nobody is a mod of a demo: the button says what it's for, and the show goes on.
  if (TRY) $('im-mod-link').onclick = (e) => { e.preventDefault(); openMenu(false); tell('Mods', `${show.artist} picks who looks after the chat. A mod signs in here to pin a line, slow the chat down or take a comment out.`); };
  const seat = () => (NARROW.matches ? menu.append($('nostr-in'), $('im-mod')) : head.append($('im-mod'), $('nostr-in')));
  seat();
  NARROW.addEventListener('change', () => { openMenu(false); seat(); });
  // The comments scroll inside a box of their own, so the list can glide in it.
  const more = el('button', { type: 'button', className: 'w-new', textContent: 'New comments', hidden: true });
  feedBox = el('div', { className: 'feed-box', tabIndex: 0, role: 'region', ariaLabel: 'Comments' });
  const hold = el('div', { className: 'feed-hold' }, feedBox, more);
  $('feed').before(hold);
  feedBox.append($('feed'));
  comments = glide({ box: feedBox, list: $('feed'), more });
  // The comment box, its card box and its one line go together: into full screen and back (full.js).
  const wrap = el('div', { className: 'w-say' });
  $('say').before(wrap);
  wrap.append($('say'), $('say-thanks'));
  word = el('p', { className: 'w-stopped', role: 'status' });
  $('big-play').after(word);
  part.low = el('button', { type: 'button', className: 'f-low', hidden: true, onclick: () => during(addSats(NOT_PHONE.matches ? '' : leftIs())) }, el('span'), el('b', { textContent: 'Add sats' }));
  $('player').append(part.low);
  fullStart();
  if (AS === 'home') document.body.dataset.tab = 'chat';
}
// The wallet has opened: what its mint charges on each payment is known, and goes into every sum.
export const chargeIs = (c) => { charge = c; limitWith(c); drawWallet(); };
// The sign's ₿ glints once when a Bitcoin tip lands.
export function glint() {
  const b = document.querySelector('.ov-mark .nb');
  b.classList.remove('glint'); void b.offsetWidth; b.classList.add('glint');
}
// Signed in with Nostr, or out again: the one-tap tips' edge.
export const nostrIs = () => drawTaps();
