// The new show page's layout (dg01e3; drawn in dg01e, pictures 2 and 3): the same page (public/index.html) and the same parts, set
// out again. A laptop: the picture, the name, the goal beside the wallet, and the chat down the right. A phone: the picture, the
// name, then Chat, Goal, Wallet and ••• in tabs. The parts this page doesn't show yet stay on it, hidden, for sp01, which brings
// it to real gigs: until then the server gives it to a demo only. Looks: public/watch.css, in place of app.css.
import { TRY, byMinute, demoCard, show } from '../viewer.js';
import { $, AS, KEEP } from './base.js';
import { wallet, balance } from './wallet.js';
import { inFiat, fiat, cash, SYMBOL, unit, rate, turnTo } from './money.js';
import { venueName } from './ticket.js';
import { tell } from '../ask.js';
import { el } from './nostr-sign-in.js';
import { pounds } from './received.js';
import { goalStart } from './goal.js';
import { glide } from './glide.js';
import { WHISTLE, PIN } from './pints.js';
import { walletHas, drawTaps } from './tiprow.js';
import { fullStart, purseIs, filmSays } from './full.js';
import { budget, setBudget, buying } from './player.js';
import { amount, countWords, limitFrom } from './count.js';
import { moveOut, CASHU_ME } from './moveout.js';
import { intoView } from './tips.js';
import { DEMO_WORDS as W, DEMO_WALLET } from '../demo.js';

const NARROW = matchMedia('(max-width: 759px)');
const plain = (n) => Number(n).toLocaleString('en-GB');
export let feedBox = null; // what scrolls: the comments (#feed) are inside it
export let comments = null; // how they come in (glide.js)
let have = null; // sats in the wallet, once it has opened
const part = {}; // the wallet card's own pieces

// ---- The wallet card: always there, empty too.
function purse() {
  const b = (textContent, onclick) => el('button', { type: 'button', className: 'btn', textContent, onclick });
  part.sats = el('button', { type: 'button', textContent: 'sats', onclick: () => turnTo('btc') });
  part.cash = el('button', { type: 'button', textContent: '£', onclick: nextCash });
  part.big = el('b', { className: 'w-big' });
  part.small = el('small');
  part.line = el('p', { className: 'w-line', role: 'status' });
  part.move = b('Move sats out', async () => { if (byMinute) return sendOut(); await during(move()); if (over && !have) TRY?.moved(); });
  part.add = b('Add sats', () => during(addSats()));
  part.tipped = el('b');
  part.row = el('p', { className: 'w-row', hidden: !byMinute }, el('span', { textContent: 'Tipped tonight' }), part.tipped);
  part.card = el('section', { className: 'w-card w-purse', ariaLabel: 'Your wallet' },
    el('div', { className: 'w-top' }, el('h2', { textContent: 'Your wallet' }), el('span', { className: 'w-cur', role: 'group', ariaLabel: 'Show amounts in' }, part.sats, part.cash)),
    el('p', { className: 'w-sum' }, part.big, ' ', part.small), ...(byMinute ? [counts()] : []), part.line, el('div', { className: 'w-btns' }, part.add, part.move), ...(byMinute ? [outNow()] : []), part.row);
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
export const noSats = async () => { // Play with nothing to pay with: false, or the card says it and is in sight
  if (have === null) await balance().catch(() => {}); // pressed before the wallet had opened
  if (have !== 0) return have === null;
  if (NARROW.matches && !document.body.classList.contains('full')) choose('wallet');
  said(FIRST);
  word.replaceChildren(el('span', { textContent: 'Add test sats first.' }));
  purseIs(true, true);
  if (!document.body.classList.contains('full')) intoView(part.card);
  part.add.focus({ preventScroll: true });
  return true;
};
export function walletIs(n, now = false) {
  if (!now && buying()) return; // ten seconds being paid for: the balance and the count move together (player.js)
  const more = have !== null && n > have;
  have = n;
  if (more) { said(''); if (!over) word.replaceChildren(); }
  drawWallet();
  walletHas(n);
}
function drawWallet() {
  if (!part.big || have === null) return;
  const money = cash(have).replace(/^(\D)0\.00$/, '$10');
  part.big.textContent = inFiat() ? money : plain(have);
  part.small.replaceChildren(inFiat() ? `${plain(have)} sats` : 'sats', ...(!inFiat() && have && money ? [el('span', { className: 'w-about', textContent: ` · about ${money}` })] : []));
  part.move.hidden = !have;
  const now = over && !!have; // stopped, or over: the sats go home first, and that's the next press
  part.card.classList.toggle('now', now);
  part.move.classList.toggle('primary', now);
  part.add.classList.toggle('primary', byMinute && !have && !(over && out?.note)); // nothing plays without them
  if (!part.line.dataset.said) part.line.textContent = now ? YOURS : have ? '' : byMinute ? (out?.note ? '' : FIRST) : demoCard ? 'Tip by card, or add sats to tip in Bitcoin.' : 'Add sats to tip in Bitcoin.';
  part.line.hidden = !part.line.textContent;
  $('tab-balance').textContent = have ? (inFiat() ? fiat(have) : plain(have)) : '';
  if (byMinute) { countIs(); drawOut(); }
}
const FIRST = 'Add test sats first, then press Play.'; // by the minute there's no ticket: the wallet pays as it plays
const YOURS = 'These sats are yours. Move them to your own wallet before you go.';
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
  if (open) { part.box.value = budget(); part.box.focus({ preventScroll: true }); part.box.select(); } else part.change.focus({ preventScroll: true });
}
export function countIs(spent = count.spent, fees = count.fees) {
  count = { spent, fees };
  if (!part.count || !budget()) return;
  const w = countWords({ perMinute: show.stream.perMinute, spent, fees, limit: budget(), sats: !inFiat(), read: (n) => amount(n, inFiat() ? unit : 'btc', rate?.[unit]) });
  const [sum, ...far] = w.far.split(' ');
  part.rate.textContent = w.rate; part.far.replaceChildren(el('strong', { textContent: sum }), ` ${far.join(' ')}`); part.stops.textContent = w.stops;
  part.meter.style.width = spent ? `max(8px, ${Math.min(100, (spent / budget()) * 100)}%)` : '0';
  filmSays(spent || document.body.classList.contains('playing') ? w.film : '');
}
export const limitIs = () => countIs();

// Move my sats, for real (moveout.js): Cashu.me opens in the press itself, or a phone blocks it, and gets the note once it's made. Until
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
export const noteOut = () => !!out?.note && !copied; // a demo's last page waits for it (try.js)
function drawOut() {
  const n = out?.note;
  part.out.hidden = !n;
  part.move.parentElement.hidden = part.limit.hidden = !!n && !have && over; // nothing left to stop; opened again, Add sats is there
  if (!part.form.hidden) part.limit.hidden = true;
  if (!n) return;
  part.again.href = `${CASHU_ME}${n.token}`;
  if (!part.line.dataset.said) { part.line.hidden = false; part.line.textContent = `${plain(n.amount)} sats are on their way. In Cashu.me, say yes to the test mint, then Receive.`; }
  clearTimeout(asking);
  asking = setTimeout(async () => {
    const landed = document.hidden ? 0 : await out.taken(); // said when they're back here to read it
    if (!landed) return drawOut();
    copied = false;
    said(`${plain(landed)} sats moved to your own wallet.`);
    if (over && !have) TRY?.moved();
  }, 2500);
}
async function sendOut() {
  const tab = window.open('', '_blank');
  part.move.disabled = true;
  copied = false; said('');
  try {
    const n = await during(out.out());
    await balance();
    if (n && tab) { tab.opener = null; tab.location.href = `${CASHU_ME}${n.token}`; } else tab?.close();
  } catch { tab?.close(); said('No signal. Press again.'); }
  part.move.disabled = false;
  drawWallet();
  if (!document.body.classList.contains('full')) intoView(part.card);
}

// A demo's: test sats in, and out again. A real gig's come with sp01 (client/wallet-page.js has both).
let adding = null; // from here and from the comment box (tiprow.js): once at a time
export const addSats = () => { adding ??= add().finally(() => { adding = null; }); return adding; };
async function add() {
  part.add.disabled = true;
  part.add.textContent = 'Adding…';
  let added = 0;
  try {
    const { id } = await wallet.topup(DEMO_WALLET);
    for (let i = 0; i < 30 && !added; i += 1) { if (await wallet.topupDone(id)) added = DEMO_WALLET; else await new Promise((r) => setTimeout(r, 1000)); }
    await balance();
  } catch { said('No signal. Press again.'); }
  part.add.disabled = false;
  part.add.textContent = 'Add sats';
  return added;
}
async function move() {
  part.move.disabled = true;
  part.move.textContent = 'Moving…';
  try {
    const out = await wallet.takeHome();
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
  const text = { stopping: 'Stopping…', stopped: 'Stopped', limit: 'Your limit' }[how] || '';
  const small = how === 'limit' ? `Stopped before ${plain(budget())} sats. Nothing more is charged.` : over && how !== 'stopping' && !free ? 'Nothing more is charged.' : '';
  word.replaceChildren(...(text ? [el('b', { textContent: text })] : []), ...(small ? [el('span', { textContent: small })] : []));
  if (over && how !== 'stopping' && part.line.dataset.said) said(''); else drawWallet();
  purseIs(over, !!have);
  const writing = $('say-text').value || $('say-sats').value; // not from under somebody's thumbs
  if (!over && from) { choose(from); from = ''; }
  if (over && have && NARROW.matches && !writing && !document.body.classList.contains('full') && document.body.dataset.tab !== 'wallet') { from = document.body.dataset.tab; choose('wallet'); }
  if (over && have && !document.body.classList.contains('full')) requestAnimationFrame(() => intoView(part.card)); // a low window: the next press is in sight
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
  const who = el('div', { className: 'w-who' }, $('artist-line'), place, ...(TRY ? [el('span', { className: 'w-demo', textContent: W.tag })] : []));
  const goal = el('section', { className: 'w-card w-goal', ariaLabel: 'The goal', hidden: true });
  const under = el('div', { className: 'w-under' }, goal, purse());
  const left = el('div', { className: 'w-left' }, $('player'), who, $('status'), $('tabs'), under);
  const rest = el('div', { className: 'w-rest', hidden: true }, ...main.children); // what this page has no place for yet
  main.replaceChildren(el('div', { className: 'w-lap' }, left, chat), rest, invite);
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
  fullStart();
  if (AS === 'home') document.body.dataset.tab = 'chat';
}
// The sign's ₿ glints once when a Bitcoin tip lands.
export function glint() {
  const b = document.querySelector('.ov-mark .nb');
  b.classList.remove('glint'); void b.offsetWidth; b.classList.add('glint');
}
// Signed in with Nostr, or out again: the one-tap tips' edge.
export const nostrIs = () => drawTaps();
