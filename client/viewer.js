// The viewer page: the set, 10 seconds at a time. Each piece's sound is bought just before it plays (NUT-24:
// a 402, paid in the same request from this browser's own wallet); its picture comes with it. Stop paying and it
// stops at once. "Free, with tips" shows play without a 402. The tip button is a 402 of its own.
import { openWallet, walletStep } from './wallet.js';
import { keepSeed, seedText, userIdOf, opens, blindFor } from './ticket.js';
import { warm, openSealed } from './passkey.js';
import { ask, PLAYER, $, AS, TICKET_VIEW, T, sats, KEEP, NOSTR_MOD, TOP_UP, say, CLOSING_VIEW } from './viewer/base.js';
import { rate, inFiat, fiat, SYMBOL, unit, saysSats, reads, moneyStart1, moneyStart2 } from './viewer/money.js';
import { todoTip, todoPlace, todoDraw, TODO, todoMark, judgeBoxStart1, judgeBoxStart2, judgeBoxStart3, judgeBoxStart4 } from './viewer/judge-box.js';
import { liveFees, unlockAudio, playing, readyLive, pays, stop, stoppedAt, next, play, nextPiece, playerStart1, playerStart2, playerStart3 } from './viewer/player.js';
import { intoView, nutzapButton, tip, tipsStart1, tipsStart2 } from './viewer/tips.js';
import { qrOpen, myDoor, split, drinkDue, receipt, walletLinks, WALLET_CARDS, HOLD, PASSKEYS, keepSkipped, keepTried, GIG3, doorWord, shortDay, venueName, doorQr, coinDrink, soonDrink, ticketTab, owe, withTicket, pint, tidyKeys, ticketStart1, ticketStart2, ticketStart3, ticketStart4 } from './viewer/ticket.js';
import { sent, lastMsg, chat, chatStart1, chatStart2 } from './viewer/chat.js';
import { el, waiting, nostrStart } from './viewer/nostr-sign-in.js';
import { forgetOffer } from './viewer/forget.js';
import { received, W, pounds } from './viewer/received.js';
import { refundLine as refundWords } from '../server/refund-line.js';

// ---- Settings, words and formats (viewer/base.js)

// A moderator's link (…#mod=<key>): kept in this browser, then taken out of the address bar so it isn't passed on by
// mistake. The key only moderates: the stream before it opens (free), links, delete, slow mode.
let MOD_KEY = null;
try {
  MOD_KEY = new URLSearchParams(location.hash.slice(1)).get('mod') || localStorage.getItem('nutpub-mod');
  if (MOD_KEY) localStorage.setItem('nutpub-mod', MOD_KEY);
} catch {}
// Session 55b: a moderator's invite from the artist's Cellar opens here (…#invite=<code>), kept for this tab only, and
// taken out of the address bar too. Said yes to with Nostr Sign In here, or with a passkey on thenutpub.com/crew.
let INVITE = null;
const noInvite = () => { INVITE = null; }; // Nostr sign-in (viewer/nostr-sign-in.js) clears it too
try {
  INVITE = new URLSearchParams(location.hash.slice(1)).get('invite') || sessionStorage.getItem('nutpub-mod-invite');
  if (INVITE) sessionStorage.setItem('nutpub-mod-invite', INVITE);
} catch {}
if (/(^|[#&])(mod|invite)=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
let MOD = null; // { name, icon, main, slow, nostr? } once the server knows the key (or, below, the Nostr sign-in)
if (MOD_KEY && (top === self || PLAYER)) {
  const r = await fetch('/api/mod/me', { headers: { 'X-Mod': MOD_KEY } }).catch(() => null);
  if (r?.ok) MOD = await r.json();
  else if (r?.status === 403) { try { localStorage.removeItem('nutpub-mod'); } catch {} MOD_KEY = null; }
}
const modH = () => (MOD ? { 'X-Pass': pass, ...(MOD_KEY ? { 'X-Mod': MOD_KEY } : {}) } : {});
// ---- Settings, words and formats (viewer/base.js)
// ---- ₿ / £ / $ / € (viewer/money.js)
moneyStart1();

// The first questions (se24, session 75): asked again until answered, so a dropped signal never leaves a blank page.
const [health, { show, photo: showPhoto, photos: showPhotos = {}, nutzap: zapTo = null, judge = false, gig: judgeGig = null, cues = [], cardTips: cardTipsOn = null, cardTickets: cardTicketsOn = null, refunds: refundPolicy = null }] = await Promise.all([
  ask('/api/health').then((r) => r.json()),
  ask('/api/show').then((r) => r.json()),
]);
document.title = `${show.artist || show.title || 'The show'} · The NutPub`;
$('billing').textContent = show.title;
$('about').textContent = show.description;
$('about').hidden = !show.description;
const free = show.stream.mode === 'free';
const online = show.stream.mode === 'ticket';
document.body.classList.toggle('no-comments', show.comments === false);
document.body.dataset.rows = [5, 10].includes(show.chatRows) ? show.chatRows : 3; // the chat over the picture: the newest few, the artist's pick // tips stay; the words go // watching from home needs a Watch online ticket (or a venue ticket)
// A stream-only gig (no venue tickets): the show's link opens the home view.
// The setup page's phone (view=ticket) follows the same rule, and turns back when venue tickets are switched on again.
const homeOnly = !show.ticket.on && show.stream.mode !== 'off';
// Session 74: once the page moves on, nothing more runs here (it had made a fan pass for nothing, then thrown as it went).
const moveTo = (to) => { location.replace(to); return new Promise(() => {}); };
if (AS === 'room' && homeOnly) await moveTo(`${location.pathname}?as=home${TICKET_VIEW ? '&view=ticket' : PLAYER ? '&view=player' : ''}`);
if (AS === 'home' && TICKET_VIEW && !homeOnly) await moveTo(`${location.pathname}?view=ticket`);
// Free shows: no price and no "This set" (there's nothing to count).
// Free, then paid: the price says how long is left free; it's redrawn on every tick.
let freeUntil = null; // when the free minutes end, on the server's clock (seconds); null until the stream first goes public
// The player (viewer/player.js) sets these too.
const setFreeUntil = (t) => { freeUntil = t; };
const freeMinutes = () => (show.stream.mode === 'pay' && show.stream.freeMinutes) || 0;
const freeLeft = () => (!freeMinutes() ? 0 : freeUntil ? freeUntil - (Date.now() + skew) / 1000 : Infinity);
function priceLine() {
  if (free || online) return void ($('price').textContent = '');
  const n = show.stream.perMinute;
  const left = freeLeft();
  $('price').textContent = !left || left <= 0 ? T.perMinute(n)
    : left === Infinity ? T.freeFirst(freeMinutes(), n) : T.freeLeft(Math.ceil(left / 60), n);
}
// The quick tip's words, the amount in them (Rajesh 15 Nov, late: beside "Tip custom amount", so a newcomer sees it's
// one of two ways): "Tip Frankie 2,100 sats". The artist's own words from Plan gig, else "Tip" and their name.
function tipLabel(amount) {
  const el = (tag, className, textContent) => Object.assign(document.createElement(tag), { className, textContent });
  const words = (show.tip.label || `Tip ${show.artist || ''}`).trim();
  $('tip').replaceChildren(el('span', 'tip-top', `${words} ${amount}`));
  $('ov-tip').textContent = `Tip ${show.artist || ''} · ${amount}`.replace('  ', ' ');
}
tipLabel(sats(show.tip.price || 0));

// ---- This phone's pass: what paid pieces are recorded against. Kept in this browser.
// A saved ticket link (…#ticket=<pass>): this browser takes that pass, ticket and all. After the #, so it never reaches a server log.
const linkedPass = new URLSearchParams(location.hash.slice(1)).get('ticket');
const fromLink = /^[\w-]{8,128}$/.test(linkedPass || '') ? linkedPass : null;
if (linkedPass) history.replaceState(null, '', location.pathname + location.search);
const linkedSeed = new URLSearchParams(location.hash.slice(1)).get('seed');
if (fromLink) { try { localStorage.setItem(`nutpub-pass${KEEP}`, fromLink); } catch {} }
if (fromLink && /^[\w-]{43}$/.test(linkedSeed || '')) keepSeed(fromLink, linkedSeed, KEEP);
async function getPass(fresh = false) {
  if (!fresh && fromLink) return fromLink;
  let id = null;
  try { id = fresh ? null : localStorage.getItem(`nutpub-pass${KEEP}`); } catch {}
  if (!id) {
    id = (await ask('/api/pass', { method: 'POST' }).then((r) => r.json())).pass;
    try { localStorage.setItem(`nutpub-pass${KEEP}`, id); } catch {}
  }
  return id;
}
let pass = await getPass();
let spentHere = 0;
const addSpent = (n) => { spentHere += n; }; // the player (viewer/player.js) adds to it
let tippedHere = 0; // this browser's tips, all of them (the server keeps the total)
let ticketHere = 0; // what this browser's ticket cost: it counts as support too
let resumeAt = 0; // this pass's first unpaid piece
let liveSpentSoFar = 0;
const me = await ask('/api/pass/me', { headers: { 'X-Pass': pass } });
const gonePass = me.status === 403 ? pass : null; // the server doesn't know it: its ticket's passkeys go (tidyKeys)
if (me.status === 403) pass = await getPass(true);
// Session 73: the stage asked now, beside the questions below, not after them (one round trip less before the page
// knows doors, open or on). The pass is final here; nothing below changes it before firstStage.
const stageAsked = ask('/api/stage', { headers: { 'X-Pass': pass } }).then((r) => r.json()).catch(() => ({}));
// A Nostr mod's browser: this pass signed in with their npub. Asked only where one has been before (NOSTR_MOD).
let nostrModHere = false;
try { nostrModHere = !!localStorage.getItem(NOSTR_MOD); } catch {}
if (!MOD && nostrModHere && (top === self || PLAYER)) {
  const r = await fetch('/api/mod/me', { headers: { 'X-Pass': pass } }).catch(() => null);
  if (r?.ok) MOD = await r.json();
  else if (r?.status === 403) { try { localStorage.removeItem(NOSTR_MOD); } catch {} }
}
if (MOD) { INVITE = null; try { sessionStorage.removeItem('nutpub-mod-invite'); sessionStorage.removeItem('nutpub-mod-again'); } catch {} } // a mod already
else ({ spent: spentHere = 0, next: resumeAt = 0, live: liveSpentSoFar = 0, tipped: tippedHere = 0 } = await me.json());
spentHere += liveSpentSoFar;
// ---- The player (viewer/player.js)
playerStart1();
// What this browser has given tonight: minutes watched and tips. A free stream says so, and asks for a tip.
// Card tips (session 62): pounds, not sats, so their own small line under the total. Only this browser knows them,
// for tonight: forgotten after 18 hours, so the next gig starts at nothing.
let cardHere = 0;
try { const c = JSON.parse(localStorage.getItem(`nutpub-card${KEEP}`) || 'null'); if (c && Date.now() - c.at < 18 * 3600e3) cardHere = c.pence || 0; } catch {}
const meter = () => {
  const given = (free ? 0 : spentHere + liveFees) + tippedHere + ticketHere;
  // In £, $ or €: one figure, card tips in it (the flags read the whole night). In sats: the card's pounds beside it,
  // the same size (Rajesh 25 Nov). In £, $ or € a quiet line says how much of it went by card.
  const card = `£${(cardHere / 100).toFixed(2)}`;
  const cardSats = cardHere && rate?.gbp ? Math.round((cardHere / 100 / rate.gbp) * 1e8) : 0;
  let byCard = $('spent-card');
  if (cardHere && !byCard) $('spent').after(byCard = Object.assign(document.createElement('small'), { id: 'spent-card', className: 'spent-card fine' }));
  if (byCard) { byCard.textContent = `${card} of it by card`; byCard.hidden = !inFiat(); }
  $('spent-label').textContent = `You've supported ${show.artist || 'the artist'} with`;
  $('spent').textContent = inFiat() ? fiat(given + cardSats) : cardHere ? `${T.spent(given)} + ${card}` : T.spent(given);
  $('spent-box').hidden = free && !given && !cardHere;
  $('free-note').hidden = !free;
};
// A tip went through: the server says this browser's new total.
const tipped = (res) => res.clone().json().then((j) => { if (j.total != null) { const was = tippedHere; tippedHere = j.total; meter(); todoTip(j.total - was); } }).catch(() => {});
meter();
// ---- The judges' to-do box (viewer/judge-box.js)
judgeBoxStart1();
let todoReady = false; // the first render: the door's state is known
// ---- The judges' to-do box (viewer/judge-box.js)
judgeBoxStart2();

// ---- The wallet (Coco, in this browser).
// Opened in the background: a browser with a long history can take seconds, and the page needn't wait for it.
// Everything that uses the wallet waits for it instead; the balance shows "…" until then.
let realWallet = null;
const walletReady = openWallet(health.mint.url, `nutpub${KEEP}`).then((w) => (realWallet = w));
const wallet = {
  balance: () => walletReady.then((w) => w.balance()),
  pay: (creq) => walletReady.then((w) => w.pay(creq)),
  topup: (n) => walletReady.then((w) => w.topup(n)),
  topupDone: (id) => walletReady.then((w) => w.topupDone(id)),
  on: (event, fn) => { walletReady.then((w) => w.on(event, fn)); },
  get lastFee() { return realWallet?.lastFee || 0; },
  get lastProofs() { return realWallet?.lastProofs || []; },
  forgettable: () => walletReady.then((w) => w.forgettable()),
  forget: () => walletReady.then((w) => w.forget()),
};
// Every coin here checked against the mint's public keys, offline (session 78): a bad one is said once, in the console
// and on the page; nothing is stopped, the fan can still move them.
walletReady.then((w) => w.checkCoins()).then(({ checked, bad }) => {
  if (!bad) return void (checked && console.info(`[wallet] ${checked} coins checked here against the mint's public keys: all signed`));
  console.warn(`[wallet] ${bad} of ${checked} coins failed the mint's signature check (NUT-12)`);
  say('Some coins here don’t match the mint’s public keys. Move your sats to your own wallet.');
}).catch(() => {});
const balance = async () => {
  const have = await wallet.balance();
  const n = have.toLocaleString('en-GB');
  $('balance').classList.remove('opening');
  $('balance').textContent = inFiat() ? fiat(have) : n;
  const d = document.getElementById('door-balance'); // on the door's ticket box too: you see what you have before you pay
  if (d) d.textContent = n;
  $('tab-balance').textContent = $('strip-balance').textContent = inFiat() ? fiat(have) : n; // the Wallet tab, the full-screen strip
};
// Until the wallet answers, say so: an empty balance would look like lost sats.
$('balance').classList.add('opening');
$('balance').textContent = '';
// If it never opens, say so: every wallet button waits for it, and a button that does nothing looks broken.
const walletTrouble = (text) => { $('balance').classList.add('opening'); $('balance').textContent = text; };
let walletFailed = false;
walletReady.catch((e) => { // Safari with Block All Cookies, for one, refuses a site its storage
  walletFailed = true;
  // The error can come wrapped (Coco's own Error with "SecurityError ..." in its message), so read both.
  const blocked = /SecurityError|security context|insecure/i.test(`${e.name} ${e.message}`);
  walletTrouble(blocked ? (/iPhone|iPad/.test(navigator.userAgent)
    ? 'This browser blocks the wallet. In Settings → Apps → Safari → Advanced, turn off Block All Cookies, then reload. Or use another browser.'
    : 'This browser blocks the wallet: it may be set to block all cookies. Allow them for this site and reload, or use another browser.')
    : `Your wallet didn't open: ${e.message}`);
});
setTimeout(() => { if (!realWallet && !walletFailed) walletTrouble(`Wallet stuck: ${walletStep.now}. Try reloading.`); }, 20_000);
balance().catch(() => {});
wallet.on('proofs:saved', balance);
// On the test mint every wallet fills itself to 150,000 test sats when the page opens: nobody fiddles before the show.
async function fill() {
  const have = await wallet.balance();
  if (!health.mint.test || have >= TOP_UP / 2) return;
  const { id } = await wallet.topup(TOP_UP - have);
  for (let i = 0; i < 30 && !(await wallet.topupDone(id)); i += 1) await new Promise((r) => setTimeout(r, 1000));
  await balance();
}
// (Called once the stage is known, below: after the night, an emptied wallet stays empty. Rajesh 18 Nov: it refilled
// to 150,000 when the fan came back from Cashu.me.)
if (!show.wallet.on) { $('wallet-link').removeAttribute('href'); $('wallet-page').hidden = true; } // balance only
$('topup').hidden = !health.mint.test;
$('wallet-page').parentElement.classList.toggle('solo', !health.mint.test);
$('play').disabled = $('big-play').disabled = false;
$('tip').disabled = $('ov-tip').disabled = !show.tip.price;

$('door-topup').onclick = () => $('topup').onclick();
$('topup').onclick = async () => {
  $('topup').disabled = true;
  if (!realWallet) say('Your wallet is still opening. One moment…');
  try {
    const { id } = await wallet.topup(TOP_UP);
    for (let i = 0; i < 30 && !(await wallet.topupDone(id)); i += 1) await new Promise((r) => setTimeout(r, 1000));
    await balance();
    say(`+${TOP_UP.toLocaleString('en-GB')} test sats.`, true);
  } catch (e) { say(e.message); }
  $('topup').disabled = false;
};

// ---- NUT-24: ask; on a 402, pay the creqA from this wallet and ask again with the cashuB.
// Safe retry (if on): a lost reply is asked for again with the same token, which the server answers without
// charging twice.
async function paidFetch(url, extra = {}) {
  const headers = { 'X-Pass': pass, ...modH(), ...extra };
  const res = await fetch(url, { headers });
  if (res.status !== 402) return res;
  const token = await wallet.pay(res.headers.get('X-Cashu'));
  const tries = show.retry.on ? 10 : 1;
  for (let i = 0; i < tries; i += 1) {
    try {
      const paid = await fetch(url, { headers: { ...headers, 'X-Cashu': token } });
      if (i > 0) say(T.retried);
      paid.paidWith = token;
      return paid;
    } catch (e) {
      if (i === tries - 1) throw e;
      say(T.retrying);
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}
const refusal = async (res) => {
  const body = await res.json().catch(() => ({}));
  if (body.error === 'not_ready') return `${T.notReady} ${body.detail || ''}`.trim();
  return T.refused[body.error] || body.detail || body.error || `Refused (${res.status})`;
};
// ---- The player (viewer/player.js)
playerStart2();

// ---- Live: when the artist's stream is coming in (the live light), Play plays it instead of the recorded set.
// HLS through hls.js (iPhone Safari 17.1+ too), loaded only once a stream is on. Stream plays nothing without a token,
// and each 402 paid buys a token that outlasts the next payment: stop paying and the picture stops. hls.js puts the
// newest token in every playlist request; the segments' links come with their own signature.
let liveOn = false;
let nightOver = false; // End night pressed (takeStage): the date line stops saying when it starts (session 51, the replay page)
// ---- The player (viewer/player.js)
playerStart3();
// ---- Tips (viewer/tips.js)
tipsStart1();
// ---- Tips (viewer/tips.js)
tipsStart2();

// ---- The night: the door, the welcome and the free drink, the stage (doors, open, on, closed), the live chat.
const body = document.body;
body.dataset.as = 'home'; // one look for both (15 Nov): the page's styles follow watching at home's
body.classList.add('one');
body.classList.toggle('poster-view', TICKET_VIEW); // Plan gig's phone: the tall photo, no player
// The tabs (phones): Chat, Tip, Ticket, Wallet. The first render picks one: Ticket while the venue's page needs its
// ticket or its door QR, Chat otherwise.
let tab = null;
function showTab(t) {
  tab = t;
  body.dataset.tab = t;
  for (const b of $('tabs').querySelectorAll('button')) b.setAttribute('aria-pressed', b.dataset.tab === t);
  if (t === 'ticket') $('tabs').querySelector('.nudge')?.classList.remove('nudge');
  todoPlace();
}
// ---- The judges' to-do box (viewer/judge-box.js)
judgeBoxStart3();
// One wallet card holding all the money buttons, the stretch goal over it: the venue's page and watching at home
// alike, since one screen (15 Nov).
{
  body.classList.add('wallet-card');
  // Session 63b (Rajesh 26 Nov): on a laptop the chat ends at the first screen's bottom, so its comment box sits beside
  // the whole player, as on a video site; scrolled, it stays in view (sticky). Measured from where the columns start
  // (under the Judges strip), never from the chat itself, which moves once it sticks.
  const main = document.querySelector('main');
  const fitChat = () => {
    if (!main) return;
    const top = main.getBoundingClientRect().top + scrollY + parseFloat(getComputedStyle(main).paddingTop);
    body.style.setProperty('--chat-h', `${Math.max(380, Math.round(innerHeight - top - 16))}px`);
  };
  fitChat();
  addEventListener('resize', fitChat);
  if (window.ResizeObserver) new ResizeObserver(fitChat).observe(document.body); // the Judges strip changing height
  // The wallet card: the wallet, what this costs, what just happened, the stretch goal.
  document.querySelector('.purse').append($('goal'));
  // The show's line under the picture, as on a video site: the artist and the date.
  const line = Object.assign(document.createElement('div'), { className: 'show-line' });
  $('player').after(line);
  // What just happened ("Stopped. Nothing more is charged.") on the same line, from the right.
  line.append(document.querySelector('.masthead'), $('when'), $('status'));
  // The balance is a figure, not a link; the buttons say what they do.
  const sum = $('wallet-link');
  sum.removeAttribute('href');
  sum.firstElementChild.textContent = 'Wallet balance';
  sum.lastElementChild.hidden = true;
  $('wallet-page').textContent = 'My browser wallet';
  $('topup').textContent = 'Add test sats';
  // The Ticket tab (a card of its own on a laptop): the venue's ticket box and the night's door and drink, or how this
  // page watches online: the Watch online ticket (a flat fee), the price a minute and the limit.
  $('whole').classList.add('primary', 'wide');
  $('tab-ticket').prepend($('door'), $('at-home'), $('inside'));
  $('at-home').append($('door-home'));
  $('tt-online').insertBefore($('whole'), $('tt-meter'));
  $('tt-online').insertBefore($('whole-card'), $('tt-meter')); // session 81: Pay by card goes after it, so it moves too
  $('tt-meter').append($('price-box'), $('budget-box'));
  $('door-home').textContent = 'Watch online instead';
  $('door-show').textContent = 'Full screen for the door';
  // The picture, the gig's line, then the tabs.
  line.after($('tabs'));
  // All the goals met: a ₿ button by them goes to the sats in the comment box.
  $('goal-more').onclick = () => { unlockAudio(); cardBox?.close(); intoView($('say')); $('say-sats').focus({ preventScroll: true }); };
}
// The Tip card: the stretch goal and the tip button. On a phone it's the Tip tab; on a laptop a card in the row under
// the picture, after the ticket's cards (Rajesh 15 Nov: with no tip button there, tipping hid in the comment box).
const PHONE = matchMedia('(max-width: 899px)');
const bottomSpot = document.createComment('bottom');
document.querySelector('.bottom').before(bottomSpot);
function phoneMoves() {
  // A laptop: the wallet card sits over the stretch goals (Rajesh 15 Nov: what I have, the goal, then the tip buttons).
  if (PHONE.matches) bottomSpot.after(document.querySelector('.bottom')); else $('tab-ticket').append(document.querySelector('.bottom'));
  $('tab-tip').prepend($('goal'));
  $('tip-btns').prepend($('tip'));
  $('tip-btns').append($('card-tip'));
  if (PHONE.matches) $('tab-ticket').before($('tab-tip'));
  else $('tab-ticket').append($('tab-tip'));
}
phoneMoves();
PHONE.addEventListener('change', phoneMoves);
// Tip by card (session 62): only when the artist connected Stripe in Cellar; otherwise the buttons stay as they were.
// Session 62b: the comment box's ₿ | £ card switch (byCard, cardtip.js cardWords); every card tip goes in the chat once
// Stripe says paid, so the chat asks again soon after.
var byCard = null; // var: drawUnit can run before this line
var cardBox = null; // the card box (cardtip.js): a sats button closes it (session 68)
const cardPaid = (pence) => { cardHere += pence; try { localStorage.setItem(`nutpub-card${KEEP}`, JSON.stringify({ pence: cardHere, at: Date.now() })); } catch {} meter(); setTimeout(() => tick().catch(() => {}), 300); };
const cardHeaders = () => ({ 'X-Pass': pass, ...modH() });
// A ticket by card (session 80): on a gig whose artist switched it on in Plan gig. The same ticket as a sats one once
// the NutPub has asked Stripe: saved with a passkey, the door QR. A payment made just before the tab closed: asked again.
var cardTicketBox = null; // var, as byCard: render can run before this line
var cardTicketPence = cardTipsOn && cardTicketsOn ? (AS === 'home' ? cardTicketsOn.home : cardTicketsOn.room) : null;
// A card ticket the artist refunded in Stripe (session 81): said once in this browser, until Done (session 82). The
// venue's ticket note keeps saying it.
function refundSaid(detail, pence = door?.refundedPence) {
  const SEEN = `nutpub-refund-seen${KEEP}`;
  try { if (localStorage.getItem(SEEN)) return; localStorage.setItem(SEEN, '1'); } catch {}
  // Its first drink stops too, unless it was poured (session 83): a poured one stays on the page.
  const drinkToo = AS === 'room' && !!split().drink && !door?.drink?.poured;
  received({ back: true, stay: true, line: pence ? W.refund(pounds(pence), drinkToo) : detail });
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
  door = await myDoor();
  render();
  const amount = pounds(out.pence || cardTicketPence);
  const drink = AS === 'room' && !!(out.drink || door.drink); // a first drink in the ticket (session 83)
  received({ stay: true, line: later ? W.laterTicket(amount, AS, drink) : AS === 'home' ? W.online(amount) : W.venue(amount, drink, show.artist) });
  if (AS === 'home' && door.ticket && !playing) play();
}
// The gig's two card tip amounts (Plan gig, session 82): whole pounds; £5 and £10 when the artist left them empty.
const cardTipAmounts = (show.cardTip || []).filter((n) => Number.isInteger(n)).map((n) => n * 100);
if (cardTipsOn) import('./cardtip.js').then(({ cardTips, cardWords, resumeTip }) => {
  cardBox = cardTips({ row: $('tip-btns'), button: $('card-tip'), also: [$('goal-card')], ...cardTipsOn, artist: show.artist, headers: cardHeaders,
    paid: cardPaid, keep: KEEP, ...(cardTipAmounts.length ? { amounts: cardTipAmounts } : {}) });
  byCard = cardWords({ form: $('say'), text: $('say-text'), amount: $('say-sats'), unit: $('say-unit'), ...cardTipsOn, artist: show.artist,
    headers: cardHeaders, fiat: () => (inFiat() ? SYMBOL[unit] : null), satsLook: () => saysSats(inFiat() ? unit : 'btc'), paid: cardPaid, sent, keep: KEEP });
  resumeTip({ keep: KEEP, artist: show.artist }); // a card tip from a tab closed just after paying: said once
});
// Your amount (Rajesh 15 Nov, late): the comment box's sats field is a tip of any amount; this puts the cursor there.
$('tip-own').onclick = () => {
  unlockAudio();
  cardBox?.close();
  if (PHONE.matches) body.dataset.tab = 'tip'; // the Tip tab keeps the comment box under it
  intoView($('say-sats'));
  $('say-sats').focus({ preventScroll: true });
};
const DEFAULT_PHOTO = '/img/peggy-5-1372.jpg';
$('welcome-photo').src = showPhoto || DEFAULT_PHOTO;
if (AS === 'home') for (const a of document.querySelectorAll('a[href="/wallet.html"]')) a.href = '/wallet.html?as=home'; // its own wallet
// Closing time ("Cheers", Take it home): the second wide photo, the night's last picture.
$('closing-photo').src = showPhotos.wide2 || showPhoto || DEFAULT_PHOTO;
// Before the set plays, the player shows the artist's photo, like a video's cover picture. One screen: the picture is
// wide on a phone too, so the wide photo first.
let cover;
const setCover = () => {
  cover = showPhotos.wide1 || showPhotos.wide2 || showPhoto || '/img/fp-32.jpg';
  // Plan gig's phone (Rajesh 15 Nov): the show hasn't started, so the gig's tall photo, the whole of it, as a poster.
  if (TICKET_VIEW) cover = showPhotos.tall1 || showPhotos.tall2 || showPhoto || cover;
  $('player').style.background = `#000 50% 28% / cover no-repeat url("${cover}")`;
  if (playing) $('player').style.backgroundImage = 'none';
};
setCover();
// The words that come from the setup page: redrawn whenever it saves (the demo changes prices live).
// UK time now, as "YYYY-MM-DDTHH:MM", to compare with the show's date and times.
const ukNow = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
};
// The line under the name follows the night: the date and both times before; once the stream is live, only what's
// next: the show's start, then when it ends.
function whenLine() {
  const day = show.date ? new Date(`${show.date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '';
  // The times are UK time: say which, for anyone watching from elsewhere.
  const zone = show.date ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', timeZoneName: 'short' }).formatToParts(new Date(`${show.date}T12:00:00Z`)).find((x) => x.type === 'timeZoneName').value.replace('+0', '') : 'UK time';
  let line;
  // One start time (10 Nov): the stream's.
  if (nightOver) line = [day && `Played ${day}`]; // the replay page, or a night that's over: no start time to wait for
  else if (liveOn || stage === 'on') line = []; // live (session 82, Rajesh): the red Live chip in place of the date
  else line = [day, show.streams && `starts ${show.streams} ${zone}`];
  // Each part stays whole on a narrow phone: the line breaks between parts, never inside "show starts 21:30".
  const text = line.filter(Boolean).map((x) => String(x).replace(/ /g, '\u00a0')).join(' · ');
  const live = !nightOver && (liveOn || stage === 'on');
  $('when').classList.toggle('is-live', live);
  $('when').classList.toggle('on-air', live && liveOn);
  if (live) { if ($('when').textContent !== 'Live') $('when').textContent = 'Live'; return; }
  if ($('when').textContent !== text) $('when').textContent = text;
}
try { history.scrollRestoration = 'manual'; } catch {}
function words() {
  whenLine();
  $('artist-line').textContent = show.artist;
  $('billing').textContent = show.title;
  $('billing').hidden = !show.title;
  $('about').textContent = show.description;
  tipLabel(reads(show.tip.price || 0));
  $('tip').disabled = $('ov-tip').disabled = !show.tip.price;
  $('tip').hidden = !show.tip.price; // no tip amount set for the gig: no "Tip 0 sats" (Rajesh 25 Nov)
  $('say-tip').textContent = `Send with ${reads(show.tip.price || 0)}`;
  nutzapButton();
}
words();
let shownAt = null;
// ---- The ticket (viewer/ticket.js)
ticketStart1();
let door = TICKET_VIEW ? {} : await myDoor();
if (door.refunded) refundSaid(door.refunded); // a card ticket the artist refunded in Stripe (session 81)
ticketHere = door.ticketSats || 0;
meter();
// The server's stage: doors, open, on, closed. 'open' is still the doors in the room (the phone is the ticket until
// Start show), but at home the stream is public: before it, a countdown and no picture.
let opened = false;
let opensAt = null;
let skew = 0; // the server's clock less this phone's, so every countdown ends together
function takeStage(s) {
  opened = s.stage === 'open' || s.stage === 'on';
  nightOver = s.stage === 'closed';
  opensAt = s.opensAt || null;
  if (s.now) skew = s.now - Date.now();
  if (s.freeUntil !== undefined) freeUntil = s.freeUntil;
  return s.stage === 'open' ? 'doors' : s.stage || 'doors';
}
const firstStage = await stageAsked;
let stage = takeStage(firstStage);
// The replay (session 34): after End night the page plays the night again until the recording is deleted, 7 days on.
// { state: 'on' | 'gone' | 'deleted', rate (sats a minute), days (left), recorded (Stream's recording, or the clip), free }.
let replay = firstStage.replay || null;
const setReplay = (r) => { replay = r; }; // the player (viewer/player.js) sets it too
let replaySynced = false; // the clip's replay starts from the top: where this pass's replay got to, asked once
const replaying = () => stage === 'closed' && replay?.state === 'on' && !TICKET_VIEW && !CLOSING_VIEW;
if (stage !== 'closed') fill().catch(() => {});
liveOn = !!firstStage.live && (opened || !!MOD); // a sound check before the start time is live only for the mods
whenLine();
priceLine();
readyLive();
// ---- The ticket (viewer/ticket.js)
ticketStart2();

function render() {
  const room = AS === 'room';
  const ticket = !!door.ticket;
  const closed = (stage === 'closed' && !TICKET_VIEW) || CLOSING_VIEW;
  const s = split();
  body.dataset.stage = stage;
  // Full picture with the chat over it: the room once the set plays, and always at home.
  // The door check: late, after Start show, the QR comes first, then the set.
  const doorCheck = !!(show.ticket.on && show.door?.on);
  const drinkHeld = room && ticket && !closed && !TICKET_VIEW && !!door.drink && !!s.drink && (!doorCheck || !!door.checkedAt);
  // One screen: no drink card of its own and no full-window room view: the drink and the door live on the Ticket tab.
  $('closing').hidden = !closed;
  // A ticket bought while the free drink was off stays a ticket: the drink is only offered again if it failed here.
  $('door').hidden = closed || !room || !show.ticket.on || (ticket && (!room || door.drink || !s.drink || !drinkDue()));
  $('inside').hidden = closed || !room || !ticket;
  $('drink-open').hidden = !drinkHeld || !!door.drink?.poured;
  // Bought ahead of the night: the page is only the confirmation (the photo, the receipt, the link). The tips, goals,
  // chat and wallet come on the gig day, or as soon as the stream or the show is on.
  const confirmed = ticket && !closed && !TICKET_VIEW && top === self && stage === 'doors' && !liveOn && show.date !== ukNow().slice(0, 10);
  body.classList.toggle('confirmed', confirmed);
  $('save-ticket').hidden = !confirmed;
  if (confirmed) receipt();
  walletLinks(WALLET_CARDS && room && doorCheck && door.ticketKind === 'room' && !closed && !TICKET_VIEW && !door.checkedAt && door.mine);
  body.classList.toggle('test-mint', !!health.mint.test);
  body.classList.toggle('inside-doors', !$('inside').hidden);
  $('player').hidden = closed && !replaying();
  replayLines(closed);
  $('money').hidden = closed || (room && !ticket);
  // One screen: the chat is open whenever the night is.
  $('chat').hidden = closed;
  // At home the set plays whenever you press play (the clip, on a loop); in the room it waits for Start show.
  const live = replaying() || (AS === 'home' && !HOLD ? !closed && !confirmed && (opened || !!MOD) : stage === 'on');
  const counting = AS === 'home' && !closed && !confirmed && !opened && !TICKET_VIEW && !MOD;
  $('countdown').hidden = !counting;
  body.classList.toggle('counting', counting);
  countdown();
  // No stream (gig 3, at the venue): the photo and a line on it, no player (Rajesh 15 Nov, late).
  const noStream = show.stream.mode === 'off';
  body.classList.toggle('no-stream', noStream);
  $('doors-sign').hidden = noStream ? closed : (AS === 'home' && !HOLD) || stage !== 'doors';
  body.classList.toggle('hold-doors', HOLD);
  $('doors-sign').textContent = !noStream || stage === 'doors' ? 'Doors · chat open' : 'On stage now · at the venue only';
  $('live-badge').hidden = stage !== 'on' && !liveOn;
  $('budget-box').hidden = !liveOn || !pays();
  $('live-badge').classList.toggle('on-air', liveOn); // the live light: glows while the artist's stream comes in
  // At home the whole ticket is a button beside the tips (board 2); the ticket box stays for the phone.
  $('whole').hidden = AS !== 'home' || !online || !show.online?.price || ticket || closed || !!MOD; // a mod watches free (session 57)
  $('whole').textContent = `Watch online · ${sats(show.online?.price)}`;
  $('whole-card').hidden = true; // the old placeholder, never shown since card tickets work (83): only Pay by card's spot
  $('price-box').hidden = !pays();
  $('play').disabled = $('big-play').disabled = !live;
  if (!live && playing) stop();

  // At the door: the room's ticket includes the drink; at home, the whole set for the artist's part alone.
  if (!ticket) {
    $('door-title').textContent = room ? 'Venue ticket' : 'Watch online';
    $('ticket-note').textContent = room ? '' : free ? 'Or watch free, with tips.' : 'Or press play and pay as you watch.'; // the ticket page has only its buttons
    $('buy').textContent = room ? `Venue ticket · ${sats(s.total)}` : `Pay ${sats(show.online?.price || 0)}`;
    if (room && door.soldOut) { $('buy').textContent = 'Sold out'; $('buy').disabled = true; }
    $('door-home').hidden = !room || show.stream.mode === 'off';
    $('door-home').href = `${location.pathname}?as=home`;
    $('at-home-line').textContent = free ? 'The stream is free, with tips.' : show.stream.mode === 'ticket' ? 'One price for the whole show.' : 'Pay only for the minutes you watch.';
  } else {
    $('door-home').hidden = true;
    $('door-title').textContent = 'Your drink';
    $('ticket-note').textContent = 'The ticket went through; the drink didn’t.';
    $('buy').textContent = `Pay for the drink · ${sats(s.drink)}`;
  }
  // Pay by card (session 80): beside Pay while there's no ticket; at home beside Watch online.
  // Not after a refund here (session 83): this browser can't keep a second card ticket.
  if (cardTicketBox) cardTicketBox.hidden = ticket || closed || !!door.refunded || (room ? $('door').hidden || !!door.soldOut : $('whole').hidden);
  if (room && !ticket && door.refunded) $('ticket-note').textContent = door.refunded; // session 81
  refundLine(room, ticket);

  // Find my ticket, where a ticket is bought; Keep it with a passkey, straight after paying until it's done: in the
  // ticket's box ahead of the gig, beside the door's line on the gig day, under the tips at home.
  // At home too whenever the gig sells tickets, even with a free stream (a venue ticket can be found from there).
  const findOn = PASSKEYS && !ticket && !closed && (room ? !$('door').hidden : !!(show.ticket.on || (online && show.online?.price)));
  $('find').hidden = !findOn;
  const keepOn = PASSKEYS && ticket && !door.passkey && !door.checkedAt && !closed && !keepSkipped && (confirmed || (room ? !$('inside').hidden : true));
  const keepFirst = keepOn && !keepTried; // nothing else to press until it's done
  $('keep').hidden = !keepOn;
  // Gig 3: the one optional step, in its own words, with Not now.
  if (GIG3) { $('keep-btn').textContent = 'Save your ticket as a passkey'; if (!confirmed) $('keep-note').textContent = 'Keep it in your password manager, so another phone can bring it back.'; }
  $('keep-skip').hidden = !GIG3;
  if (keepOn) {
    if (confirmed) { if ($('keep').nextElementSibling !== $('save-link')) $('save-link').before($('keep')); }
    else if (room) { if ($('keep').previousElementSibling !== $('door-pass')) $('door-pass').after($('keep')); }
    else if ($('keep').parentElement !== $('tab-ticket')) $('tab-ticket').append($('keep')); // on the Ticket tab
  }
  if (confirmed) {
    $('st-kicker').textContent = keepOn ? 'Paid · your ticket' : 'You’ve got your ticket';
    $('st-list').hidden = keepOn; // not saved yet (a cancel too): the one button, never a list that looks finished
    $('keep-note').textContent = keepTried ? 'Not saved yet · try again. Your ticket lives in this web browser until you do.'
      : 'Your ticket lives in this web browser. Save it to your phone’s passwords for safe keeping.';
    $('st-saved').hidden = !door.passkey;
  }
  $('save-link').classList.toggle('primary', !keepOn);
  $('save-link').hidden = keepFirst || PASSKEYS; // the passkey is the safe copy; the link stays for phones without one
  if (findOn || keepOn) warm();

  // The door's QR, from a day ahead (session 75: from the start time the day before, ticket.js qrOpen; a QR weeks ahead
  // would need a second device to show it). Bought ahead, it sits in the receipt, under its line. Scanned once, the page
  // says so by itself.
  const qrDay = room && doorCheck && door.ticketKind === 'room' && !closed && !TICKET_VIEW && (!confirmed || qrOpen());
  const passOn = qrDay && !!door.mine && !keepFirst;
  $('door-pass').hidden = !passOn;
  $('door-open').hidden = !(qrDay && !door.mine && !!door.sealed);
  const doorSpot = confirmed ? $('save-ticket') : $('welcome'); // under the receipt the day before; under the photo on the day
  if ($('door-pass').previousElementSibling !== doorSpot) doorSpot.after($('door-pass'), $('door-open'));
  // The first render picks the tab: the Ticket tab while the venue's page has no ticket or its door QR is still to show.
  if (tab === null) showTab(TICKET_VIEW || confirmed || keepOn || (room && (!ticket || (passOn && !door.checkedAt))) ? 'ticket' : 'chat');
  if (confirmed && tab !== 'ticket') showTab('ticket'); // bought ahead: the receipt is the page
  $('door-pass').classList.toggle('in', !!door.checkedAt);
  // A door word instead of the QR (No scanner?), until they're let in or its ten minutes run out.
  const word = passOn && !door.checkedAt && !!doorWord && doorWord.until > Date.now() + skew;
  $('door-pass').classList.toggle('word', word);
  $('door-word').hidden = !word;
  $('door-word-big').textContent = word ? doorWord.word : '';
  $('door-word-btn').hidden = !passOn || word || !!door.checkedAt;
  // Under Show at the door: where this page lives, so it's easy to find again on the night.
  $('door-where').hidden = !(passOn && !door.checkedAt);
  $('door-where').textContent = 'Open before you go in for door staff.';
  if (passOn) {
    $('door-kicker').textContent = [show.date === ukNow().slice(0, 10) ? 'Tonight' : shortDay(show.date && `${show.date}T12:00:00Z`), show.streams && `starts ${show.streams}`].filter(Boolean).join(' · ');
    $('door-artist-big').textContent = show.artist || '';
    $('door-venue').textContent = venueName();
  }
  if (passOn) {
    const inRoom = !!door.checkedAt;
    $('door-show').hidden = inRoom;
    $('door-pass-title').textContent = inRoom ? 'You’re in' : 'Your ticket';
    $('door-pass-note').textContent = inRoom ? '· enjoy the night' : userIdOf(pass, KEEP) && !seedText(pass, KEEP) ? '· sealed to your passkey' : '';
    doorQr();
    // Scanned while the QR is open: it says so, then closes by itself.
    if (inRoom && !$('door-screen').hidden && $('door-in').hidden) {
      $('door-in').hidden = false; $('door-qr').hidden = true; $('door-bar').hidden = $('door-note').hidden = true; $('door-small').textContent = 'Enjoy the night.'; $('door-small').classList.remove('door-url');
      setTimeout(() => { $('door-screen').hidden = true; }, 3000);
    }
  }

  // The free drink: a QR with its number only. The bar's page finds the locked token and pours it.
  $('drink').hidden = !door.drink || !s.drink;
  // One screen: with a door to get through, the drink waits under the door QR until the ticket's scanned.
  const drinkWaits = doorCheck && !door.checkedAt;
  $('drink').classList.toggle('waiting', drinkWaits);
  if (door.drink && drinkWaits) {
    $('drink-title').textContent = 'Your free drink';
    $('drink-note').textContent = 'Its QR shows here once you’re in.';
  } else if (door.drink) {
    $('drink-qr').src = `/api/door/drink-qr.svg?id=${door.drink.id}`;
    $('drink-title').textContent = door.drink.poured ? `Cheers from ${show.artist || 'the artist'}!` : 'Get your free drink';
    $('drink-note').textContent = door.drink.poured ? 'One drink per ticket.'
      : door.drink.card ? `Show this at the bar. It’s in your ticket, on ${show.artist || 'the artist'}.`
      : `Show this at the bar. ${sats(s.drink)}, locked to the bar’s key.${show.lastOrders ? ` Not poured by ${show.lastOrders}? It goes to ${show.artist || 'the artist'}.` : ''}`;
  }
  $('at-home').hidden = $('door').hidden || $('door-home').hidden;
  coinDrink(drinkWaits);
  soonDrink(room && show.ticket.on && !ticket && !closed && !$('door').hidden);
  ticketTab({ room, ticket, closed, s, confirmed });
  todoReady = true;
  todoDraw();
}
// ---- The ticket (viewer/ticket.js)
// ---- The judges' to-do box (viewer/judge-box.js)
judgeBoxStart4();
// The strip at the top (gigs 1 and 2, the page of its own): the one next thing, or the way back to Show Time.
const FAN_STRIP = TODO && AS !== 'room' && top === self;
const playAgainIn = () => Math.max(0, 10 - Math.floor((Date.now() - stoppedAt) / 1000));
// A step's own button in the strip (gig 2's Seen it): ticks that step.
$('fan-line').addEventListener('click', (e) => { const k = e.target.closest('[data-todo]')?.dataset.todo; if (k) todoMark(k); });
// The replay's badge on the picture and its line on the closing card: free with a ticket, else the rate; or why it's gone.
function replayLines(closed) {
  const on = replaying();
  body.classList.toggle('replaying', on);
  // In the page under the picture while the replay's on (it's a screen of its own otherwise).
  if (on && !closingSpot.isConnected) { $('closing').before(closingSpot); $('when').after($('closing')); }
  if (!on && closingSpot.isConnected) closingSpot.replaceWith($('closing'));
  $('replay-badge').hidden = !on;
  if (on) $('replay-badge').textContent = `Replay · ${replay.days === 1 ? 'last day' : `${replay.days} days left`}`;
  const gone = closed && !TICKET_VIEW && replay && replay.state !== 'on';
  const line = $('replay-line');
  line.hidden = !on && !gone;
  line.classList.toggle('gone', !!gone);
  const who = show.artist?.split(' ')[0] || 'The artist';
  const until = on ? new Date(replay.until).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '';
  line.textContent = gone ? (replay.state === 'deleted' ? `${who} deleted the recording.` : 'The recording has gone. Recordings are kept for 7 days after the gig.')
    : !on ? '' : replay.free || door.ticket ? `Your ticket plays the replay free, twice through, until ${until}: press play.`
      : replay.bought ? `Your replay: watch it twice through, until ${until}. Press play.`
        // UK reg 37 (session 83): digital content keeps 14 days to cancel unless the fan agrees it starts at once.
        : `Watch the replay: ${replayPrice()}, twice through, until ${until}. Press play to pay. It starts at once, so you can’t cancel it.`;
  replayStrip();
}
const closingSpot = document.createComment('closing');
// "£4 (8,228 sats)": the artist's pounds and the sats the 402 asks for.
const replayPrice = () => `${replay.pence ? `£${(replay.pence / 100).toFixed(2).replace(/\.00$/, '')} ` : ''}(${replay.price.toLocaleString('en-GB')} sats)`.replace(/^\((.*)\)$/, '$1');
// Gig 2's judges (session 34): one line for the replay, in the fan's strip at the top.
function replayStrip() {
  if (!FAN_STRIP || !replaying() || replay.free || door.ticket) return false;
  body.classList.add('fan-strip');
  $('fan-line').hidden = false;
  $('fan-line-k').textContent = 'Judges · replay';
  $('fan-line-story').textContent = 'The night’s over, but the replay runs for 7 days.';
  $('fan-line-story').hidden = !!replay.bought;
  $('fan-line-text').textContent = replay.bought ? 'Now press Move my sats: the rest is yours, take it home to Cashu.me, then close that tab. Then back to Show Time.'
    : `Press play to watch it: ${replayPrice()}, paid once. It starts at once, so it can’t be cancelled.`;
  return true;
}
function fanStrip(items) {
  if (!FAN_STRIP || replayStrip()) return;
  body.classList.toggle('fan-strip', items.length > 0);
  $('fan-line').hidden = !items.length;
  if (!items.length) return;
  const at = items.findIndex((i) => !i.done);
  $('fan-line-k').textContent = at < 0 ? 'Judges · all done' : `Judges · ${(items.base || 0) + at + 1} of ${items.total || items.length}`;
  const next = items[at];
  $('fan-line-story').textContent = next?.story || '';
  $('fan-line-story').hidden = !next?.story;
  if (!next) $('fan-line-text').textContent = 'All done here. Go back to the Show Time tab.'; // Show Time says what's next (gig 1: the TV page first; session 45)
  else if (next.html) $('fan-line-text').innerHTML = next.html; // our own words and icon only
  else $('fan-line-text').textContent = `${next.text}.`;
}
// ---- The judges' to-do box (viewer/judge-box.js)
// ---- The ticket (viewer/ticket.js)
ticketStart3();
// A sealed ticket on a later visit (session 59): its passkey opens it in this tab, then the door QR as before.
$('door-open-btn').onclick = async () => {
  try {
    const seed = await openSealed(door.sealed);
    if (!seed) return;
    opens(pass, seed, KEEP);
    door = await myDoor();
    render();
  } catch (e) { say(e.message); }
};
$('whole').onclick = () => $('buy').onclick();
$('say-tip').onclick = () => tip($('tip'));
$('buy').onclick = async () => {
  unlockAudio();
  // Enough in the wallet for what's left to pay? Say so before paying half of it.
  const s = split();
  const due = (door.ticket ? 0 : AS === 'room' ? s.total : show.online?.price || 0) - (door.ticket ? -s.drink : 0);
  const have = await wallet.balance();
  if (have < due && health.mint.test) {
    // On the test mint, short at the door: fill up by itself and carry on.
    say('Adding test sats…');
    const { id } = await wallet.topup(TOP_UP);
    for (let i = 0; i < 30 && !(await wallet.topupDone(id)); i += 1) await new Promise((r) => setTimeout(r, 1000));
  } else if (have < due) { $('door-topup').hidden = false; return say(`You need ${sats(due)} and have ${sats(have)}.`); }
  $('buy').disabled = true;
  say(AS === 'home' ? 'Paying for your ticket…' : 'Paying at the door…'); // Rajesh 19 Nov: not 'at the door' at home
  const had = !!door.ticket; // a ticket already: this pays for the drink only
  let line = '';
  try {
    // A venue ticket: made on this phone, only its blinded copy goes with the 402 (ticket.js).
    let res = door.ticket ? null : AS === 'home' ? await paidFetch('/api/door/ticket?as=home') : await paidFetch('/api/door/ticket', { 'X-Blind': await blindFor(pass, KEEP) });
    if (res && !res.ok) throw new Error(await refusal(res));
    if (AS === 'room' && split().drink) {
      res = await paidFetch('/api/door/drink');
      if (!res.ok) { owe(true); throw new Error(`You’re in, but the drink didn’t go through: ${await refusal(res)}`); }
      owe(false);
    }
    say('');
    // Payment received (session 82): what was paid, in sats, as on the button.
    line = had ? W.drink(sats(s.drink)) : AS === 'home' ? W.online(sats(show.online?.price || 0)) : W.venue(sats(s.total), !!s.drink, show.artist);
  } catch (e) {
    say(/insufficient|not enough|balance/i.test(e.message) ? T.empty : e.message);
  }
  door = await myDoor();
  ticketHere = door.ticketSats || 0;
  meter();
  render();
  if (line) received({ line, stay: true, small: wallet.lastFee > 0 ? W.fee(wallet.lastFee) : '' });
  $('buy').disabled = false;
  balance();
  // At home the ticket is the way in: the set starts at once (this tap lets the browser play sound).
  if (AS === 'home' && door.ticket && !playing) play();
};
// ---- The ticket (viewer/ticket.js)

// ---- The countdown to the start time, on the artist's picture: days, then hours, then minutes and seconds.
let cdTimer = null;
let cdShape = '';
const pad = (v) => String(v).padStart(2, '0');
function countdown() {
  const box = $('countdown');
  if (box.hidden) { clearInterval(cdTimer); cdTimer = null; return; }
  cdTimer ??= setInterval(countdown, 250);
  const left = opensAt ? Math.ceil(opensAt - (Date.now() + skew) / 1000) : null;
  let units = null;
  if (left > 0) {
    const d = Math.floor(left / 86400), h = Math.floor(left / 3600) % 24, m = Math.floor(left / 60) % 60, sec = left % 60;
    units = d ? [[d, d === 1 ? 'day' : 'days'], [pad(h), 'hrs'], [pad(m), 'min']]
      : h ? [[pad(h), 'hrs'], [pad(m), 'min'], [pad(sec), 'sec']] : [[pad(m), 'min'], [pad(sec), 'sec']];
  }
  const shape = units ? units.map((u) => u[1]).join() : left === null ? 'soon' : 'now';
  if (shape !== cdShape) { // a new layout: build it once, then only the numbers change
    cdShape = shape;
    const digits = $('cd-digits');
    if (units) {
      digits.replaceChildren(...units.flatMap(([, label], i) => {
        const unit = Object.assign(document.createElement('span'), { className: 'cd-unit' });
        unit.append(document.createElement('b'), Object.assign(document.createElement('small'), { textContent: label }));
        return i ? [Object.assign(document.createElement('span'), { className: 'cd-sep', textContent: ':', ariaHidden: 'true' }), unit] : [unit];
      }));
    } else digits.replaceChildren(Object.assign(document.createElement('span'), { className: 'cd-soon', textContent: left === null ? 'Starting soon' : 'Starting now' }));
    $('cd-label').hidden = !units;
    $('cd-when').textContent = opensAt ? `${new Date(opensAt * 1000).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} your time` : '';
  }
  if (units) {
    const bs = $('cd-digits').querySelectorAll('b');
    units.forEach(([v], i) => {
      if (bs[i].textContent === String(v)) return;
      bs[i].textContent = v;
      bs[i].classList.remove('tick'); void bs[i].offsetWidth; bs[i].classList.add('tick');
    });
    box.setAttribute('aria-label', `Live in ${units.map(([v, l]) => `${Number(v)} ${l}`).join(' ')}`);
  } else box.setAttribute('aria-label', left === null ? 'Starting soon' : 'Starting now');
  box.classList.toggle('final', left !== null && left > 0 && left <= 60);
  box.classList.toggle('last10', left !== null && left > 0 && left <= 10);
  box.classList.toggle('now', left !== null && left <= 0);
}
// ---- The live chat (viewer/chat.js)
chatStart1();
// ---- The ticket (viewer/ticket.js)
ticketStart4();
// ---- ₿ / £ / $ / € (viewer/money.js)
moneyStart2();
// ---- The live chat (viewer/chat.js)
chatStart2();
// ---- Nostr sign-in (viewer/nostr-sign-in.js)
await nostrStart();

// ---- One request, as often as the server says (every 2 s on the night, once a minute before it; not at all from a
// hidden tab): the stage, this phone's drink, the chat. (Polling: Cloudflare holds back live streams of events.)
let tickEvery = 2;
let tickTimer = null;
function nextTick() {
  clearTimeout(tickTimer);
  tickTimer = setTimeout(() => {
    // Hidden and quiet: no requests. Hidden but playing (Rajesh 20 Nov: the Show Time tab closed, the fan's tab played
    // on past End night): keep asking, so End night stops it and nobody goes on paying.
    if (document.hidden && !playing) nextTick();
    else tick().catch(() => {}).finally(nextTick);
  }, tickEvery * 1000);
}
async function tick() {
  // The phone only needs its door state while the door hasn't scanned it, or the bar hasn't poured its drink.
  const waiting = (show.door?.on && door.ticketKind === 'room' && !door.checkedAt) || (door.drink && !door.drink.poured);
  const now = await fetch(`/api/tick?after=${lastMsg}${shownAt ? `&shown=${encodeURIComponent(shownAt)}` : ''}${waiting ? '&door=1' : ''}${MOD ? '&mod=1' : ''}`,
    { headers: { 'X-Pass': pass, ...modH() } }).then((r) => r.json());
  if (MOD && now.mod === false) { // removed by the artist (or the 12 words' lock-out): signed out at once
    try { localStorage.removeItem('nutpub-mod'); localStorage.removeItem(NOSTR_MOD); sessionStorage.removeItem('nutpub-mod-again'); } catch {}
    location.reload();
    return;
  }
  if (shownAt && now.show) { Object.assign(show, now.show); words(); }
  shownAt = now.updated;
  tickEvery = now.every || 2;
  const next = takeStage(now);
  liveOn = !!now.live && (opened || !!MOD);
  whenLine();
  priceLine();
  readyLive();
  stage = next;
  whenLine(); // the Live chip follows the stage at once
  if (now.door) {
    const pouredBefore = door.drink?.poured;
    door = await withTicket({ ...door, ...now.door });
    if (door.drink?.poured && !pouredBefore) pint(); // the bar just poured it: the mint says it's spent (NUT-07)
  }
  replay = now.replay || null;
  if (stage === 'closed' && playing && !replaying()) stop(''); // the night is over: nobody goes on paying for a hidden player
  if (replaying() && !replay.recorded && !replaySynced) { // the clip's replay: from the top, live pieces don't count
    replaySynced = true;
    const m = await fetch('/api/pass/me', { headers: { 'X-Pass': pass } }).then((r) => r.json()).catch(() => null);
    if (m?.next != null && !playing) nextPiece(m.next);
  }
  if (stage !== 'closed' && !CLOSING_VIEW) { try { localStorage.removeItem(`nutpub-had${KEEP}`); } catch {} } // a new night
  if (stage === 'closed' || CLOSING_VIEW) {
    const left = await wallet.balance();
    // Moved out (Rajesh 18 Nov): the last thing the fan sees says they're done, so they know their sats are safe.
    const HAD = `nutpub-had${KEEP}`;
    let had = false;
    try { if (left) localStorage.setItem(HAD, '1'); had = !!localStorage.getItem(HAD); } catch {}
    if (!left && had) todoMark('home'); // gig 2's Show Time line moves on (judge-line.js)
    $('change').textContent = left ? `You have ${sats(left)} left in your browser wallet. Move them into your own Cashu or Lightning wallet now: this browser forgets them after 7 days, for good.`
      : had ? (TODO ? `All done. Close the Cashu.me tab now: ${show.artist || 'the artist'} needs it next.` // a judge (Rajesh 18 Nov): one Cashu.me at a time // a judge (Rajesh 18 Nov)
        : 'All done: your sats are in your own wallet. You can close this tab.') : '';
    $('change').classList.toggle('all-done', !left && had);
    $('take-home').hidden = !left;
    $('forget').hidden = !!$('change').textContent; // a fan with sats reads only about their sats (Rajesh 18 Nov)
    forgetOffer(stage === 'closed' && !CLOSING_VIEW, left);
  }
  render();
  chat(now);
}
render();
// Pay by card (session 80), once everything render() reads is in place.
if (cardTicketPence) import('./cardtip.js').then(async ({ cardTicket }) => {
  cardTicketBox = cardTicket({ spot: AS === 'home' ? $('whole-card') : $('buy'), pence: cardTicketPence, kind: AS === 'home' ? 'home' : 'room',
    ...cardTipsOn, headers: cardHeaders, keep: KEEP, blind: () => blindFor(pass, KEEP), paid: cardTicketPaid });
  render();
  // Asked even with the ticket already here: Stripe's note may have made it while the tab was closed (session 81),
  // and the fan hears so once (session 82).
  const seen = await cardTicketBox.resume();
  if (seen?.in) await cardTicketPaid(seen, true); else if (seen?.refunded) refundSaid(seen.detail, seen.pence); else if (seen?.detail) say(seen.detail);
});
tidyKeys();
document.body.classList.add('ready'); // the page shows once it knows what to show (no flash of Doors before the ticket)
tick().catch(() => {}).finally(nextTick);
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick().catch(() => {}).finally(nextTick); });

export { balance, meter, words, byCard, liveSpentSoFar, resumeAt, showPhotos, showPhoto, cover, liveOn, replaying, free, online, door, MOD, show, freeUntil, freeLeft, paidFetch, wallet, setReplay, replay, render, setFreeUntil, refusal, addSpent, replayLines, cues, pass, modH, showTab, body, judge, tab, tippedHere, stage, playAgainIn, todoReady, fanStrip, tipped, cardBox, zapTo, health, me, INVITE, noInvite, judgeGig, skew, ukNow, spentHere, ticketHere, gonePass, opened, tick };
