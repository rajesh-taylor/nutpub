// The viewer page: the set, 10 seconds at a time. Each piece's sound is bought just before it plays (NUT-24:
// a 402, paid in the same request from this browser's own wallet); its picture comes with it. Stop paying and it
// stops at once. "Free, with tips" shows play without a 402. The tip button is a 402 of its own.
import { openWallet, walletStep } from './wallet.js';
import { money, satsFrom } from '../server/money.js';
import { stepAt } from '../server/totp.js';
import { seedFor, keepSeed, seedText, userIdOf, keepSealed, toOpen, opens, blindFor, signedTicket, proofAt, inAt } from './ticket.js';
import { passkeysWork, warm, makePasskey, openSealed, checkPasskey, tidyPasskeys, handleOf, keepHandle } from './passkey.js';
import { extension, signIn, signOut, whoAmI, connect, connected, signer, sign, publish } from './nostr.js';
import { pintGlass, playCoin } from './pint.js';
import { ask } from './ask.js'; // session 56: the site's own sheet, not the browser's boxes

const $ = (id) => document.getElementById(id);
// ?as=home: someone watching at home (the desktop view), with a pass and wallet of their own, apart from the
// phone in the room, even when both are open in one browser (the demo page).
const AS = new URLSearchParams(location.search).get('as') === 'home' ? 'home' : 'room';
// ?view=ticket: the setup page's picture of the ticket page, whatever this browser already holds and whatever the night.
const TICKET_VIEW = new URLSearchParams(location.search).get('view') === 'ticket';
const CLOSING_VIEW = new URLSearchParams(location.search).get('view') === 'closing'; // Takings' picture of the end of the night
// ?view=player: the Mod page's player (session 55e, <stage>/mod). This page in the Mod page's frame, the picture only,
// signed in as the mod there (a mod watches free, from before the start time). Fans never see it.
const PLAYER = new URLSearchParams(location.search).get('view') === 'player' && top !== self
  && (() => { try { return top.location.pathname === '/mod'; } catch { return false; } })();
if (PLAYER) document.documentElement.classList.add('player-view');
const KEEP = AS === 'home' ? '-home' : '';
// One screen for every fan (15 Nov, design B): the gig page on its own looks the same with a venue ticket and watching
// online (the four tabs on a phone; the picture, the chat beside it and the cards under it on a laptop). Only the
// Ticket tab differs. AS still says which ticket and wallet this page holds (the venue's, or watching online's).
// Inside a host page too (Show Time's two previews, Plan gig's phone), since 15 Nov: the artist sees exactly what fans
// see. The old room and home views (the !ONE branches below) are no longer reached; to clear out after 27 Nov.
const ONE = true;
const BUY_AHEAD = 3; // seconds before a piece starts that it's bought
const PIECE = 10;
const TOP_UP = 150_000; // test sats in every wallet: a ticket, a drink and plenty of tips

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
// A Nostr mod (session 55b) is a mod through this page's pass, signed in with their npub: no key of their own.
const NOSTR_MOD = 'nutpub-mod-nostr';
// An artist's stage (<id>.thenutpub.com), where mods come by invite; thenutpub.com, where their passkeys live.
const STAGE_ID = /^(?=[a-z0-9]*\d)[a-z][a-z0-9]{5}$/.test(location.hostname.split('.')[0]) ? location.hostname.split('.')[0] : null;
const FRONT = `${location.protocol}//${location.host.split('.').slice(1).join('.')}`;
const modH = () => (MOD ? { 'X-Pass': pass, ...(MOD_KEY ? { 'X-Mod': MOD_KEY } : {}) } : {});

// Every line this page says, in one place (the EN/DE table comes on the languages evening).
const T = {
  play: 'Play', stop: 'Stop',
  perMinute: (n) => `${n} sat${n === 1 ? '' : 's'} a minute`,
  freeFirst: (m, n) => `First ${m} minute${m === 1 ? '' : 's'} free, then ${n} sats a minute`,
  freeLeft: (m, n) => `Free for ${m} more minute${m === 1 ? '' : 's'}, then ${n} sats a minute`,
  full: 'Full screen', exitFull: 'Leave full screen',
  spent: (n) => `${Number(n).toLocaleString('en-GB')} sat${n === 1 ? '' : 's'}`,
  stopped: 'Stopped. Nothing more is charged.',
  paused: 'Paused. Nothing more is charged. Press play to rejoin the show, live.',
  budget: (n) => `You’ve reached your limit: ${n} sats tonight. Raise it to keep watching.`,
  liveEnded: 'The stream has stopped.', liveLost: 'The picture stopped. Press play to rejoin.',
  noSound: 'No sound came through: press play again.',
  empty: 'Your wallet’s empty. Top it up to keep playing.',
  tipDone: (label) => `${label}: paid. Thank you!`,
  ownTip: 'Tip', ownPay: (n) => `Tip ${n} sat${n === 1 ? '' : 's'}`, ownDone: (amount) => `${amount} tipped. Thank you!`, thanks: 'Thank you!',
  retrying: 'Lost the reply. Asking again with the same payment…',
  retried: 'Same payment, same 10 seconds. Charged once.',
  notReady: 'The show isn’t ready yet.',
  tapVideo: 'Tap the picture to start it.',
  noLive: 'Live video needs a newer browser (on iPhone, iOS 17.1 or later).',
  refused: {
    reused: 'That payment was already used.', wrong_mint: 'Wrong mint.', too_little: 'Not enough.',
    no_dleq: 'The payment carried no signature proof.', bad_dleq: 'The payment’s signature didn’t check out.',
    mint_unreachable: 'The mint isn’t answering.', mint_refused: 'The mint refused the payment.',
    not_locked: 'The payment wasn’t locked to the artist.', wrong_lock: 'The payment was locked to the wrong key.',
    has_refund: 'The payment could come back to you, so it isn’t a payment.', too_small: 'Tips are 21 sats or more.',
  },
};

// What just happened. On the home page it fades after 10 s: read once, it needn't stay.
let sayTimer = null;
// `shine`: good news about sats: Bitcoin orange, a shimmer, and it stays 30 s so it gets seen.
const say = (text, shine = false, ms = 0) => { // ms: how long it stays (session 51: a thank-you, 8 s, not a shine's 30)
  clearTimeout(sayTimer);
  $('status').classList.remove('fade');
  $('status').classList.toggle('shine', shine);
  $('status').textContent = text || '';
  if (text && document.body.classList.contains('wallet-card')) {
    sayTimer = setTimeout(() => {
      $('status').classList.add('fade');
      sayTimer = setTimeout(() => { $('status').textContent = ''; $('status').classList.remove('fade', 'shine'); }, 800);
    }, ms || (shine ? 30_000 : 10_000));
  }
};
const sats = (n) => `${Number(n).toLocaleString('en-GB')} sat${n === 1 ? '' : 's'}`;
// ₿ / £ / $: what the page's figures read in, remembered in this browser. Only the reading changes: every payment is in sats.
const SYMBOL = { gbp: '£', usd: '$', eur: '€' }; // € for display and tips (13 Nov); sats are what's paid
let rate = null; // from /api/rate; none, and the page stays in sats
let unit = 'btc';
try { unit = localStorage.getItem('nutpub-unit') || 'btc'; } catch {}
const inFiat = () => !!rate?.[unit] && !!SYMBOL[unit];
const fiat = (n) => money(n, rate[unit], SYMBOL[unit]);
const reads = (n) => (inFiat() ? fiat(n) : sats(n));

const [health, { show, photo: showPhoto, photos: showPhotos = {}, nutzap: zapTo = null, judge = false, gig: judgeGig = null, cues = [], cardTips: cardTipsOn = null }] = await Promise.all([
  fetch('/api/health').then((r) => r.json()),
  fetch('/api/show').then((r) => r.json()),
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
if (AS === 'room' && homeOnly) location.replace(`${location.pathname}?as=home${TICKET_VIEW ? '&view=ticket' : PLAYER ? '&view=player' : ''}`);
if (AS === 'home' && TICKET_VIEW && !homeOnly) location.replace(`${location.pathname}?view=ticket`);
// Free shows: no price and no "This set" (there's nothing to count).
// Free, then paid: the price says how long is left free; it's redrawn on every tick.
let freeUntil = null; // when the free minutes end, on the server's clock (seconds); null until the stream first goes public
let agreed = false;   // said yes to paying: tapped Keep watching, or pressed Play once the free part was over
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
    id = (await fetch('/api/pass', { method: 'POST' }).then((r) => r.json())).pass;
    try { localStorage.setItem(`nutpub-pass${KEEP}`, id); } catch {}
  }
  return id;
}
let pass = await getPass();
let spentHere = 0;
let tippedHere = 0; // this browser's tips, all of them (the server keeps the total)
let ticketHere = 0; // what this browser's ticket cost: it counts as support too
let resumeAt = 0; // this pass's first unpaid piece
let liveSpentSoFar = 0;
const me = await fetch('/api/pass/me', { headers: { 'X-Pass': pass } });
const gonePass = me.status === 403 ? pass : null; // the server doesn't know it: its ticket's passkeys go (tidyKeys)
if (me.status === 403) pass = await getPass(true);
// A Nostr mod's browser: this pass signed in with their npub. Asked only where one has been before (NOSTR_MOD).
let nostrModHere = false;
try { nostrModHere = !!localStorage.getItem(NOSTR_MOD); } catch {}
if (!MOD && nostrModHere && (top === self || PLAYER)) {
  const r = await fetch('/api/mod/me', { headers: { 'X-Pass': pass } }).catch(() => null);
  if (r?.ok) MOD = await r.json();
  else if (r?.status === 403) { try { localStorage.removeItem(NOSTR_MOD); } catch {} }
}
if (MOD) { INVITE = null; try { sessionStorage.removeItem('nutpub-mod-invite'); sessionStorage.removeItem('nutpub-mod-again'); } catch {} } // a mod already
else ({ spent: spentHere, next: resumeAt, live: liveSpentSoFar, tipped: tippedHere = 0 } = await me.json());
spentHere += liveSpentSoFar;
// The mint's fee on live minutes: it leaves the wallet too, so it counts towards the limit. Only this browser knows it.
let liveFees = 0;
try { liveFees = liveSpentSoFar ? Number(localStorage.getItem(`nutpub-fees${KEEP}`)) || 0 : 0; } catch {}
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
  // A judge's practice gig with the first drink (Frankie's, Your gig): once they've paid to watch at home, the venue
  // ticket is the next thing to try (Rajesh 14 Nov).
  $('try-venue').hidden = !(!ONE && judge && AS === 'home' && show.ticket.on && show.drinks && given > 0);
};
// A tip went through: the server says this browser's new total.
const tipped = (res) => res.clone().json().then((j) => { if (j.total != null) { const was = tippedHere; tippedHere = j.total; meter(); todoTip(j.total - was); } }).catch(() => {});
meter();

// ---- The judge's to-do box (Rajesh 15 Nov): on a judge's stage, the Ticket tab's box lists what to try on this gig and
// ticks each off as it's done (easier than remembering), then sends them back to the stage tab for End night. What only
// this browser knows (went full screen, said hello, played, stopped) is kept here with the pass; tips, the ticket, the
// door and the drink come from the server. Never on a real gig, never in the artist's previews.
// Show Time's phone frame is the judges' fan's phone (Rajesh 18 Nov): the judges' box shows there too.
const IN_SHOW = (() => { try { return top !== self && top.location.pathname === '/show'; } catch { return false; } })();
const TODO = judge && (top === self || IN_SHOW) && !MOD;
const TODO_KEY = `nutpub-todo${KEEP}`;
let todo = { pass };
let todoReady = false; // the first render: the door's state is known
try { const t = JSON.parse(localStorage.getItem(TODO_KEY) || 'null'); if (t?.pass === pass) todo = t; } catch {}
function todoMark(key) {
  if (!TODO || todo[key]) return;
  todo = { ...todo, pass, [key]: true };
  try { localStorage.setItem(TODO_KEY, JSON.stringify(todo)); } catch {}
  todoDraw();
}
// A tip went through: in full screen or out of it (Longy's list asks for one of each).
function todoTip(n) {
  const key = document.body.classList.contains('full') ? 'tipFull' : 'tipDesk';
  if (TODO && !todo[key]) todo[`${key}Sats`] = n;
  todoMark(key);
  todoDraw();
}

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
};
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

// ---- The player. Sound: Web Audio, each piece scheduled back to back on the audio clock, so the joins are seamless.
// Picture: two video elements taking turns, each loaded before its piece starts.
let ctx = null;
let master = null;
let sources = [];
let playing = false;
let run = 0;
let next = resumeAt; // the next piece to buy (the set loops on the server: piece n is file n % pieces)
const nextPiece = (n) => { next = n; }; // the replay starts the clip from its own place (tick)
const vids = [$('vid-a'), $('vid-b')];
// The picture's shape comes from the video itself: however the artist holds the phone, nothing is cropped.
const fit = ({ target: { videoWidth: w, videoHeight: h } }) => {
  if (!w || !h) return;
  document.body.style.setProperty('--ratio', w / h);
  document.body.dataset.shape = h > w ? 'tall' : 'wide';
};
for (const v of vids) { v.addEventListener('loadedmetadata', fit); v.addEventListener('resize', fit); }

function unlockAudio() {
  // At the very start of a tap, before any await, or iOS stays silent.
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
  ctx ??= new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state !== 'running') ctx.resume().catch(() => {}); // Safari also says 'interrupted' (another tab or frame took the sound)
  return ctx;
}
// The sound went quiet mid-set (Rajesh 19 Nov, Safari: no sound on gigs 2 and 4): any tap on the page brings it back.
addEventListener('pointerdown', () => { if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {}); }, { capture: true });
// Session 59 (Rajesh 23 Nov, Safari, gig 3's phone: ■ on, no sound): a set whose sound never starts, or stops on
// its own, stops too, so the button says play again and no piece is bought for silence. The next tap brings it back.
const silent = () => { if (playing && ctx && ctx.state !== 'running' && !document.body.classList.contains('live-video')) stop(T.noSound); };
const watchSound = (ac) => { if (!ac.onstatechange) ac.onstatechange = () => setTimeout(silent, 1500); setTimeout(silent, 2500); };

// ---- The background photo: the account holder's own; or the Berlin picks, one before Play and three taking
// turns while the set plays.
const BERLIN = { before: ['/img/peggy-5-1372.jpg'], playing: ['/img/fp-32.jpg', '/img/fp-37.jpg', '/img/peggy-17-8266.jpg'] };
const layers = [$('bd-a'), $('bd-b')];
let shown = 0;
let turn = null;
const backdropTo = (url) => {
  const img = new Image();
  img.onload = () => {
    shown = 1 - shown;
    layers[shown].style.backgroundImage = `url("${url}")`;
    layers[shown].classList.add('on');
    layers[1 - shown].classList.remove('on');
  };
  img.src = url; // a missing file (a fresh clone has no Berlin picks) just leaves midnight
};
function backdrop(on) {
  clearInterval(turn);
  // The home page has no backdrop: photos only on the ticket, the poster and the player before Play.
  if (ONE) return;
  // Two tall photos for phones, two wide for screens: the first until it plays, then they take turns.
  const mine = (matchMedia('(orientation: landscape)').matches ? [showPhotos.wide1, showPhotos.wide2] : [showPhotos.tall1, showPhotos.tall2]).filter(Boolean);
  const list = mine.length ? (on ? mine : mine.slice(0, 1)) : showPhoto ? [showPhoto] : on ? BERLIN.playing : BERLIN.before;
  let i = 0;
  backdropTo(list[0]);
  if (list.length > 1) turn = setInterval(() => backdropTo(list[(i += 1) % list.length]), 20_000);
}
backdrop(false);

// Gig 2's strip counts 10 seconds down after Stop (Rajesh 20 Nov), then asks for play again.
let stoppedAt = 0;
function controls(on) {
  if (!on && playing && TODO && !todo.again) {
    stoppedAt = Date.now();
    const t = setInterval(() => { todoDraw(); if (Date.now() - stoppedAt > 10_500) clearInterval(t); }, 1000);
  }
  if (on) todoMark(todo.stopped ? 'again' : 'played'); else if (playing) todoMark('stopped');
  playing = on;
  if (TODO) todoDraw(); // gig 2's full-screen step asks for play when it's stopped
  if (on) say(''); // playing again: the "Stopped" line goes
  backdrop(on);
  // The cover photo is for before Play: once playing, plain black behind the picture.
  $('player').style.backgroundImage = on ? 'none' : `url("${cover}")`;
  $('play').setAttribute('aria-label', on ? (document.body.classList.contains('live-video') ? 'Pause' : T.stop) : T.play);
  document.body.classList.toggle('playing', on);
}

// ---- Live: when the artist's stream is coming in (the live light), Play plays it instead of the recorded set.
// HLS through hls.js (iPhone Safari 17.1+ too), loaded only once a stream is on. Stream plays nothing without a token,
// and each 402 paid buys a token that outlasts the next payment: stop paying and the picture stops. hls.js puts the
// newest token in every playlist request; the segments' links come with their own signature.
let liveOn = false;
let nightOver = false; // End night pressed (takeStage): the date line stops saying when it starts (session 51, the replay page)
let Hls = null;
let hls = null;
let liveToken = '';
let liveSpent = liveSpentSoFar;
const readyLive = () => { if (liveOn && !Hls) import('hls.js').then((m) => { Hls = m.default; }).catch(() => {}); };
const withToken = (url) => (replaying()
  ? url.replace(/^(https:\/\/[^/]+\/)[\w-]+\.[\w-]+\.[\w-]+(\/)/, `$1${liveToken}$2`) // the recording: every link carries the token
  : url.replace(/^(https:\/\/[^/]+\/)[^/]+(\/manifest\/)/, `$1${liveToken}$2`));

// The viewer's limit for the night, kept in this browser. Tickets and free shows pay nothing, so have none.
const pays = () => !free && !online && !door.ticket && !MOD; // a mod watches free
const budget = () => Number($('budget').value) || 0;
try { $('budget').value = localStorage.getItem(`nutpub-budget${KEEP}`) || ''; } catch {}
$('budget').value ||= Math.max(500, (show.stream.perMinute || 0) * 6);
$('budget').oninput = () => { try { localStorage.setItem(`nutpub-budget${KEEP}`, $('budget').value); } catch {} };

const SCREEN = Math.random().toString(36).slice(2); // this page, this time: a ticket opens one screen at a time
// One token: free for a ticket or a free show, otherwise a 402. Returns its reply, or null with the picture stopped.
async function renew(mine, first, rp = false) {
  if (!rp && pays() && !agreed && freeUntil && freeLeft() <= 0) { freeOver(); return null; } // nobody starts paying without saying so
  if (!rp && pays() && agreed && liveSpent + liveFees + show.stream.perMinute > budget()) { stop(T.budget(liveSpent + liveFees)); return null; }
  const res = await paidFetch(rp ? '/api/replay/token' : `/api/live/token${first ? '?start=1' : ''}`, rp ? {} : { 'X-Screen': SCREEN, ...(pays() && !agreed ? { 'X-Free-Only': '1' } : {}) });
  if (res.paidWith) {
    liveFees += wallet.lastFee;
    try { localStorage.setItem(`nutpub-fees${KEEP}`, liveFees); } catch {}
  }
  if (mine !== run) return null; // paused while it was on its way
  const why = res.status === 409 ? (await res.clone().json()).error : '';
  if (rp && res.status === 410) { // the recording has gone, or the artist deleted it: the page says which
    replay = { ...replay, state: (await res.json().catch(() => ({}))).error === 'deleted' ? 'deleted' : 'gone' };
    stop(' '); render(); return null;
  }
  if (!rp && why === 'not_live') return { off: true };
  if (why === 'free_over') { freeUntil = (await res.json()).freeUntil || freeUntil; freeOver(); return null; }
  if (!res.ok) { stop(await refusal(res)); return null; }
  const reply = await res.json();
  if (rp) { if (reply.paid) { spentHere += reply.paid; meter(); balance(); } }
  else {
    if (reply.freeUntil) freeUntil = reply.freeUntil;
    if (reply.spent != null) { spentHere += reply.spent - liveSpent; liveSpent = reply.spent; meter(); balance(); }
  }
  liveToken = new URL(reply.url).pathname.split('/')[1];
  return reply;
}

// The free minutes are up and this viewer hasn't said yes to paying: the picture stops under one question.
function freeOver() {
  stop(' ');
  $('free-over').dataset.for = 'free';
  $('free-over').querySelector('b').textContent = 'The free part is over';
  $('free-over-price').textContent = T.perMinute(show.stream.perMinute);
  $('keep-watching').textContent = 'Keep watching';
  $('free-over').hidden = false;
}
// A Watch online gig, no ticket yet (Rajesh 15 Nov: Play did nothing, then "No price a minute set yet"): Play asks for
// the ticket on the picture itself, one tap to buy, and the set starts once it's paid.
const needsTicket = () => AS === 'home' && online && !door.ticket && !MOD;
function askTicket() {
  $('free-over').dataset.for = 'ticket';
  $('free-over').querySelector('b').textContent = `Watch ${show.artist || 'the show'} online`;
  $('free-over-price').textContent = 'One price for the whole show';
  $('keep-watching').textContent = `Watch online · ${reads(show.online?.price || 0)}`;
  $('free-over').hidden = false;
}
$('keep-watching').onclick = () => {
  $('free-over').hidden = true;
  if ($('free-over').dataset.for === 'ticket') return $('whole').onclick();
  agreed = true; playLive();
};

async function playLive(rp = false) {
  if (freeLeft() <= 0) agreed = true; // Play with the free part over (or none) is a yes, as before free minutes
  $('free-over').hidden = true;
  const v = vids[0];
  v.muted = muted;
  v.volume = volume;
  if (!Hls?.isSupported()) return say(T.noLive);
  const mine = ++run;
  v.play().catch(() => {}); // in the tap itself, or the sound stays off; the picture comes once it's paid for
  document.body.classList.add('live-video');
  controls(true);
  say('');
  let started = false;
  let off = 0;
  while (playing && mine === run) {
    const at = Date.now();
    let reply = null;
    try {
      reply = await renew(mine, !started, rp);
      if (!reply) break;
      off = reply.off ? off + 1 : 0;
      if (off >= 3) { stop(T.liveEnded); break; } // the artist has stopped
      if (reply.url && !started) {
        started = true;
        hls = new Hls({ lowLatencyMode: false, xhrSetup: (xhr, url) => xhr.open('GET', withToken(url)) });
        hls.on(Hls.Events.ERROR, (_, e) => { if (e.fatal && mine === run) stop(T.liveLost); });
        hls.loadSource(reply.url);
        hls.attachMedia(v);
        v.play().then(() => v.classList.add('on')).catch(() => say(T.tapVideo));
      }
    } catch (e) {
      if (/insufficient|not enough|balance/i.test(e.message)) { stop(T.empty); break; }
      if (mine === run) say(T.retrying); // the network: the token has 20 s of slack, so try again soon
    }
    await new Promise((r) => setTimeout(r, Math.max(0, (reply?.every || 5) * 1000 - (Date.now() - at))));
  }
}

// The replay's one payment (session 35): a 402 for the whole replay, before the first play. A ticket gets in free.
async function buyReplay() {
  if (replay.bought) return true;
  say('');
  let res;
  try { res = await paidFetch('/api/replay/buy'); } catch (e) { say(/insufficient|not enough|balance/i.test(e.message) ? T.empty : e.message); return false; }
  if (!res.ok) { say(await refusal(res)); return false; }
  const b = await res.json();
  replay = { ...replay, bought: true };
  if (b.paid) { spentHere += b.paid; meter(); balance(); }
  replayLines(true);
  return true;
}

async function play() {
  if (replaying() && !(await buyReplay())) return;
  if (replaying() && replay.recorded) return playLive(true);
  if (liveOn && !replaying()) return playLive();
  const ac = unlockAudio();
  const mine = ++run;
  controls(true);
  watchSound(ac);
  say('');
  master = ac.createGain();
  master.gain.value = muted ? 0 : volume;
  master.connect(ac.destination);
  const out = master;
  let startAt = ac.currentTime + 0.4;

  while (playing && mine === run) {
    const wait = (startAt - ac.currentTime - BUY_AHEAD) * 1000;
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    if (!playing || mine !== run) break;

    let res;
    try {
      res = await paidFetch(`/api/set/audio/${next}`);
    } catch (e) {
      stop(/insufficient|not enough|balance/i.test(e.message) ? T.empty : e.message);
      break;
    }
    if (!res.ok) { stop(await refusal(res)); break; }
    if (res.paidWith) { spentHere += Math.ceil(show.stream.perMinute / 6); meter(); balance(); }
    const buf = await ac.decodeAudioData(await res.arrayBuffer());
    if (!playing || mine !== run) break; // stopped while it was on its way: don't start it
    if (startAt < ac.currentTime) startAt = ac.currentTime + 0.05; // fell behind (slow network): start now
    const src = ac.createBufferSource();
    src.buffer = buf;
    src.connect(out);
    src.start(startAt);
    sources.push(src);
    src.onended = () => (sources = sources.filter((s) => s !== src));
    picture(next, startAt, mine);
    cueAt(next, startAt);
    next += 1;
    startAt += PIECE;
  }
}

// An example gig's chat line (Aaron of Essex 5 s into Longy's clip, a guest on Frankie's): due in this piece, asked
// for at its second. The server posts each once, for everyone (setlist.js cue()).
function cueAt(n, startAt) {
  cues.forEach((after, i) => {
    if (Math.floor(after / PIECE) !== n) return;
    setTimeout(() => {
      if (playing) fetch('/api/cue', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ n: i }) }).catch(() => {});
    }, Math.max(0, (startAt + (after % PIECE) - ctx.currentTime) * 1000));
  });
}

// The picture for a paid piece, started when its sound starts.
async function picture(n, startAt, mine) {
  try {
    const r = await fetch(`/api/set/video/${n}`, { headers: { 'X-Pass': pass, ...modH() } }); // a mod's picture is free too (session 55e)
    if (!r.ok) return;
    const v = vids[n % 2];
    const old = v.src;
    v.src = URL.createObjectURL(await r.blob());
    if (old.startsWith('blob:')) URL.revokeObjectURL(old);
    v.load();
    const go = () => {
      if (!playing || mine !== run) return;
      v.currentTime = 0;
      v.play().then(() => {
        v.classList.add('on');
        vids[(n + 1) % 2].classList.remove('on');
      }).catch(() => say(T.tapVideo));
    };
    const ms = (startAt - ctx.currentTime) * 1000;
    if (ms > 0) setTimeout(go, ms); else go();
  } catch {}
}

// Stop paying: the sound fades out now, not at the end of what was already bought.
// ---- Volume and mute: the sound is Web Audio, so the page sets its level (phones also have their own buttons).
let volume = 1;
let muted = false;
function level() {
  if (hls) { vids[0].muted = muted; vids[0].volume = volume; }
  if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.05);
  $('mute').setAttribute('aria-label', muted ? 'Sound on' : 'Mute');
  document.body.classList.toggle('muted', muted);
}
$('mute').onclick = () => { muted = !muted; level(); };
$('vol').oninput = () => { volume = Number($('vol').value); muted = volume === 0; level(); };

function stop(why) {
  run += 1;
  const wasLive = document.body.classList.contains('live-video');
  if (master) {
    master.gain.setTargetAtTime(0, ctx.currentTime, 0.12);
    for (const s of sources) { try { s.stop(ctx.currentTime + 0.7); } catch {} }
    sources = [];
    master = null;
  }
  for (const v of vids) { v.pause(); v.classList.remove('on'); }
  if (hls) { hls.destroy(); hls = null; }
  vids[0].muted = true;
  controls(false);
  document.body.classList.remove('live-video');
  say(why || (!pays() ? '' : wasLive ? T.paused : T.stopped)); // Rajesh 19 Nov: not with a ticket that covers the show
}

// The venue's page with no ticket yet: the video comes with the venue ticket, or with watching online (the other page).
// A free stream plays on the venue's page too, unless the door's checking tickets (session 36): then Play waits for one.
const needsVenue = () => ONE && AS === 'room' && !door.ticket && !MOD && (!free || !!show.door?.on);
const toggle = () => (playing ? stop() : replaying() ? play() : needsTicket() ? askTicket()
  : needsVenue() ? (showTab('ticket'), say(free ? 'At the venue? Venue ticket first. At home? Watch online instead: free.' : 'A venue ticket plays the show here. Or watch online.')) : play());
$('play').onclick = toggle;
$('big-play').onclick = toggle;

// ---- Full screen: the picture fills the screen, with the controls and the tip on it. Phone turned sideways does
// it by itself. The button also asks the browser for real full screen where it can (not on iPhone: there the
// page alone fills the screen, with Safari's bars still round it).
// The Mod page's player (session 56): a short wide frame, never a sideways phone (it went full screen, with "Leave full screen").
const sideways = PLAYER ? { matches: false, addEventListener() {} } : matchMedia('(orientation: landscape) and (max-height: 540px)');
let wantFull = false;
let sidewaysOut = false; // a sideways phone starts full screen; the button steps out to the page (comments, wallet) until it's turned again
// Where the tip's amount lives off full screen (under the comment box, or under the money buttons).
const ownSpot = document.createComment('own-form');
$('own-form').before(ownSpot);
// One screen, full screen (15 Nov): the drink, the tip and the comment box go into the strip along the bottom, and come
// back to where they were on the way out. The chat's newest lines sit over the picture (styles).
const parked = new Map();
function fullMoves(full) {
  if (!ONE) return;
  $('strip').hidden = !full;
  for (const id of ['drink-open', 'tip', 'say']) {
    const el = $(id);
    if (full && !parked.has(id)) { const mark = document.createComment(id); el.before(mark); parked.set(id, mark); $('strip').append(el); }
    if (!full && parked.has(id)) { parked.get(id).replaceWith(el); parked.delete(id); }
  }
}
const layout = () => {
  const full = wantFull || (sideways.matches && !sidewaysOut);
  fullMoves(full);
  if (full) todoMark('full');
  document.body.classList.toggle('full', full);
  document.body.classList.toggle('sideways', sideways.matches);
  $('full').setAttribute('aria-label', full ? T.exitFull : T.full);
  // In full screen ₿ sits in the bottom bar, and the amount opens on the picture above it.
  if (full && $('own-form').parentElement !== $('player')) $('player').append($('own-form'));
  else if (!full && $('own-form').parentElement === $('player')) { ownSpot.after($('own-form')); $('own-form').hidden = true; } // full screen's own: off it, the comment box takes the sats
  wake();
};
// Full screen, playing: the bars fade after 3 seconds without the mouse (or a tap), as on YouTube.
let idle = 0;
function wake() {
  document.body.classList.remove('idle');
  clearTimeout(idle);
  idle = setTimeout(() => {
    const busy = !$('own-form').hidden || $('player').querySelector('.bar:hover');
    if (document.body.classList.contains('full') && playing && !busy) document.body.classList.add('idle');
    else if (document.body.classList.contains('full')) wake();
  }, 3000);
}
for (const e of ['mousemove', 'pointerdown', 'keydown']) document.addEventListener(e, wake, { passive: true });
$('ov-btc').onclick = () => { unlockAudio(); ownForm($('own-form').hidden); };
sideways.addEventListener('change', () => { sidewaysOut = false; layout(); });
layout();
$('full').onclick = () => {
  if (sideways.matches && !wantFull) { sidewaysOut = !sidewaysOut; layout(); return; }
  wantFull = !document.body.classList.contains('full');
  const doc = document.documentElement;
  if (wantFull) (doc.requestFullscreen || doc.webkitRequestFullscreen)?.call(doc)?.catch?.(() => {});
  else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  layout();
};
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && wantFull) { wantFull = false; layout(); } // left with Esc or the back gesture
});
// Esc goes back where the browser has no real full screen (the page alone fills the window).
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && wantFull && !document.fullscreenElement) { wantFull = false; layout(); } });
const leaveFull = () => {
  if (!body.classList.contains('full')) return;
  if (sideways.matches && !wantFull) sidewaysOut = true;
  wantFull = false;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  layout();
};

// iPhone (Low Power Mode) may refuse to start a video without a tap: any tap on the picture starts it.
// With a mouse, a click on the picture plays and pauses it, as on YouTube (a phone's tap keeps the old way).
$('player').addEventListener('click', (e) => {
  const onPicture = e.target === $('player') || e.target.tagName === 'VIDEO';
  if (onPicture && e.pointerType === 'mouse' && !$('play').disabled) return toggle();
  if (e.target.tagName === 'VIDEO') vids.find((v) => v.classList.contains('on') || v.src)?.play().catch(() => {});
});

// ---- The tip: one tap pays (the price is on the button). Off while paying, so a double tap pays once.
async function tip(button) {
  unlockAudio();
  if (button.disabled) return;
  button.disabled = true;
  try {
    const res = await paidFetch('/api/tip', said());
    if (res.ok) { sent(); tipped(res); }
    if (res.ok) thank(T.tipDone(show.tip.label || 'Tip') + feeNote()); else say(await refusal(res));
  } catch (e) {
    say(/insufficient|not enough|balance/i.test(e.message) ? T.empty : e.message);
  }
  button.disabled = false;
  balance();
}
$('tip').onclick = () => { cardBox?.close(); tip($('tip')); };

// ---- A Nutzap (NIP-61, server/nutzap.js): a tip with your Nostr name, in public. Only for a fan signed in with Nostr,
// once the artist has turned Nutzaps on. The wallet locks the sats to the artist (the same 402 as a tip), the fan's
// extension or signer app signs a public note carrying those coins, and the NutPub checks both. If the note isn't
// signed (the app said no, or never answered), the sats are already the artist's: they go as a plain tip instead.
// Under the comment box (Rajesh 12 Nov): up to three one-tap amounts, the artist's from Plan gig (⚡ 21 · ⚡ 210 · ⚡ 2,100
// by default), each with its emoji; the comment box's
// words go with it. Only signed in with Nostr, once the artist has turned Nutzaps on.
const NUTZAPS = () => (show.nutzaps || [{ sats: 21, emoji: '⚡' }, { sats: 210, emoji: '⚡' }, { sats: 2100, emoji: '⚡' }]).filter((z) => z.sats >= 21).slice(0, 3);
let nostrMe = null;
function nutzapButton() {
  const row = $('nutzaps');
  row.hidden = !(nostrMe && zapTo && NUTZAPS().length); // mods signed in with Nostr too (session 55b)
  if (row.hidden) return;
  $('nutzap-btns').replaceChildren(...NUTZAPS().map(({ sats: n, emoji }) => Object.assign(document.createElement('button'), {
    type: 'button', className: 'btn nutzap', textContent: `${emoji} ${n.toLocaleString('en-GB')}`,
    title: `Nutzap ${sats(n)}: a tip with your Nostr name on it, in public`, onclick: (e) => nutzap(e.currentTarget, n) })));
}
async function nutzap(b, n) {
  if (b.disabled) return;
  unlockAudio();
  for (const x of $('nutzap-btns').children) x.disabled = true;
  const url = `/api/nutzap/${n}`;
  const text = $('say-text').value.trim();
  try {
    const s = await signer();
    if (!s) throw new Error('Sign in with Nostr again first.');
    const ask = await fetch(url, { method: 'POST', headers: { 'X-Pass': pass } });
    if (ask.status !== 402) { say(await refusal(ask)); return; }
    const token = await wallet.pay(ask.headers.get('X-Cashu'));
    const proofs = wallet.lastProofs.map(({ amount, id, secret, C, dleq }) => ({ amount: Number(amount), id, secret, C, ...(dleq ? { dleq } : {}) }));
    let event = null;
    say('Sign the Nutzap in your Nostr app…', true);
    try {
      event = await sign(s, { kind: 9321, created_at: Math.floor(Date.now() / 1000), content: text,
        tags: [...proofs.map((p) => ['proof', JSON.stringify(p)]), ['u', health.mint.url], ['p', zapTo.pubkey], ['alt', `A Nutzap for ${show.artist || 'the artist'} at The NutPub`]] });
    } catch {}
    if (!event) { // not signed: the sats are locked to the artist already, so they go as a plain tip
      const res = await fetch(`/api/tip/${n}`, { headers: { 'X-Pass': pass, 'X-Cashu': token, ...said(), ...modH() } });
      if (res.ok) { sent(); tipped(res); }
      say(res.ok ? 'Not signed, so it went as a plain tip, without your name.' : await refusal(res), res.ok);
      return;
    }
    const res = await fetch(url, { method: 'POST', headers: { 'X-Pass': pass, 'X-Cashu': token, 'Content-Type': 'application/json', ...modH() }, body: JSON.stringify({ event }) });
    if (res.ok) {
      sent(); tipped(res);
      publish(event, zapTo.relays).catch(() => {}); // in public, where any Nostr app can see it
      thank(`Nutzapped ${reads(n)}: in the chat with your name.${feeNote()}`);
    } else say(await refusal(res));
  } catch (e) {
    say(/insufficient|not enough|balance/i.test(e.message) ? T.empty : e.message);
  } finally { for (const x of $('nutzap-btns').children) x.disabled = false; balance(); }
}
$('ov-tip').onclick = () => tip($('ov-tip'));

// ---- Tip sats, your amount. Off full screen it's the comment box's sats field (words and tip go together); in full
// screen, where the chat isn't on the picture, ₿ Tip in the bottom bar opens a box of its own on the picture.
const MIN_TIP = 21; // the server's minimum too (server/set.js)
// A box's amount in sats: it takes pounds, dollars or euros when the page reads in them.
const satsIn = (box) => { const v = box.value; const n = inFiat() ? satsFrom(v, rate[unit]) : Number(v); return Number.isInteger(n) && n >= MIN_TIP && n <= 1_000_000 ? n : 0; };
const ownSats = () => satsIn($('own-sats'));
const ownForm = (open) => {
  $('own-form').hidden = !open;
  if (open) { $('own-sats').value = ''; $('own-sats').oninput(); $('own-sats').focus(); }
};
$('own-cancel').onclick = () => ownForm(false);
$('own-sats').oninput = () => {
  const n = ownSats();
  $('own-pay').disabled = !n;
  $('own-pay').textContent = n ? T.ownPay(n) : T.ownTip;
};
$('own-form').onsubmit = async (e) => {
  e.preventDefault();
  const n = ownSats();
  if (!n) return;
  $('own-pay').disabled = true;
  try {
    const res = await paidFetch(`/api/tip/${n}`, said());
    if (res.ok) {
      sent(); tipped(res); thank(T.ownDone(reads(n)) + feeNote());
      if (document.body.classList.contains('full')) { $('own-pay').textContent = T.thanks; setTimeout(() => ownForm(false), 1500); } else ownForm(false);
    } else say(await refusal(res));
  } catch (err) {
    say(/insufficient|not enough|balance/i.test(err.message) ? T.empty : err.message);
  }
  $('own-pay').disabled = !ownSats();
  balance();
};
// The thank-you is the tipper's alone: small, by the comment box, for a few seconds (Rajesh 14 Nov: no pop-up on the
// picture; the tip itself shows in the chat). Full screen: the amount box says it. No box on screen: the status line.
let thanksTimer = 0;
// Session 51: the mint's own fee for the swap, when it took one, said after the thank-you (it leaves the wallet too).
const feeNote = () => { const f = wallet.lastFee; return f > 0 ? ` The mint took ${sats(f)} as its fee.` : ''; };
// Session 61: scroll this page only. In Show Time's phone frame, scrollIntoView also scrolled the Show Time page
// around it, so the comment box moved away from the judge's mouse after a tip.
function intoView(el) {
  const r = el.getBoundingClientRect();
  const by = r.bottom > innerHeight ? r.bottom - innerHeight + 12 : r.top < 0 ? r.top - 12 : 0;
  if (by) scrollBy({ top: by, behavior: 'smooth' });
}
function thank(text) {
  if (document.body.classList.contains('full')) return ONE ? say(text, true, 8000) : undefined; // the strip has no room under the box
  if (!$('say').offsetParent) return say(text, true, 8000);
  clearTimeout(thanksTimer);
  $('say-thanks').textContent = text;
  $('say-thanks').hidden = false;
  intoView($('say-thanks')); // session 58: in Show Time's phone frame it sat below the fold
  thanksTimer = setTimeout(() => { $('say-thanks').hidden = true; }, 6000);
}

// ---- The night: the door, the welcome and the free drink, the stage (doors, open, on, closed), the live chat.
const body = document.body;
body.dataset.as = ONE ? 'home' : AS; // one look for both: the page's styles follow watching at home's
body.classList.toggle('one', ONE);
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
// The judges' box (Rajesh 18 Nov): at the bottom of the Tip tab too, and in the Chat tab, so the tip step needs no trip back to Ticket.
function todoPlace() {
  const card = $('tt-todo');
  if (!card) return;
  const phone = matchMedia('(max-width: 899px)').matches;
  if (tab === 'tip' && phone) { if (card.parentElement !== $('tab-tip')) $('tab-tip').append(card); }
  // And in the Chat tab, under the pinned message (Rajesh 18 Nov): say hello without a trip back to Ticket.
  else if (tab === 'chat' && phone) { if (card.parentElement !== $('chat')) $('chat').querySelector('.chat-top').after(card); }
  else if (card.parentElement !== $('tab-ticket')) $('tab-ticket').prepend(card);
}
$('tabs').onclick = (e) => { const b = e.target.closest('button[data-tab]'); if (b) { showTab(b.dataset.tab); scrollTo(0, 0); } };
$('tabs').hidden = !ONE;
$('tab-tip').hidden = $('tab-ticket').hidden = !ONE;
if (top !== self) { // inside a host page: it has its own way out, and its own test strip
  $('back-link').remove();
  body.classList.add('in-frame');
  document.querySelector('.test-banner')?.remove();
}
// At home the stretch goal sits under the money buttons, in a box of its own (board 2); the chat keeps the messages.
// The page of its own (not inside The show's frame): the goal over one wallet card holding all the money buttons.
const WALLET_CARD = ONE; // the venue's page too, since one screen (15 Nov)
if (WALLET_CARD) {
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
  $('tt-meter').append($('price-box'), $('budget-box'));
  $('door-home').textContent = 'Watch online instead';
  $('door-show').textContent = 'Full screen for the door';
  // The picture, the gig's line, then the tabs.
  line.after($('tabs'));
  // All the goals met: a ₿ button by them goes to the sats in the comment box.
  $('goal-more').onclick = () => { unlockAudio(); cardBox?.close(); intoView($('say')); $('say-sats').focus({ preventScroll: true }); };
} else if (AS === 'home') $('money').after($('goal'));
// The Tip card: the stretch goal and the tip button. On a phone it's the Tip tab; on a laptop a card in the row under
// the picture, after the ticket's cards (Rajesh 15 Nov: with no tip button there, tipping hid in the comment box).
const PHONE = matchMedia('(max-width: 899px)');
const bottomSpot = document.createComment('bottom');
document.querySelector('.bottom').before(bottomSpot);
function phoneMoves() {
  if (!ONE) return;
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
if (cardTipsOn) import('./cardtip.js').then(({ cardTips, cardWords }) => {
  cardBox = cardTips({ row: $('tip-btns'), button: $('card-tip'), also: [$('goal-card')], ...cardTipsOn, artist: show.artist, headers: cardHeaders,
    chat: () => { if (PHONE.matches) showTab('chat'); intoView($('say')); $('say-text').focus({ preventScroll: true }); },
    paid: cardPaid });
  byCard = cardWords({ form: $('say'), text: $('say-text'), amount: $('say-sats'), unit: $('say-unit'), ...cardTipsOn, artist: show.artist,
    headers: cardHeaders, fiat: () => (inFiat() ? SYMBOL[unit] : null), satsLook: () => saysSats(inFiat() ? unit : 'btc'), paid: cardPaid, sent });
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
// Before the set plays, the player shows the artist's photo, like a video's cover picture.
// A wide photo on a wide screen.
const WIDE = matchMedia('(orientation: landscape)');
let cover;
const setCover = () => {
  // One screen: the picture is wide on a phone too, so the wide photo first.
  cover = ((ONE || WIDE.matches) && (showPhotos.wide1 || (ONE && showPhotos.wide2))) || showPhoto || '/img/fp-32.jpg';
  // Plan gig's phone (Rajesh 15 Nov): the show hasn't started, so the gig's tall photo, the whole of it, as a poster.
  if (TICKET_VIEW) cover = showPhotos.tall1 || showPhotos.tall2 || showPhoto || cover;
  $('player').style.background = `#000 center / cover no-repeat url("${cover}")`;
  if (playing) $('player').style.backgroundImage = 'none';
};
setCover();
// A window dragged narrow (or a phone turned) swaps to the tall photo, and back.
let wasWide = WIDE.matches;
addEventListener('resize', () => { if (WIDE.matches === wasWide) return; wasWide = WIDE.matches; setCover(); backdrop(playing); });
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
  else if (liveOn) line = ['Live now', show.lastOrders && `ends ${show.lastOrders} ${zone}`];
  else line = [day, show.streams && `starts ${show.streams} ${zone}`];
  // Each part stays whole on a narrow phone: the line breaks between parts, never inside "show starts 21:30".
  const text = line.filter(Boolean).map((x) => String(x).replace(/ /g, '\u00a0')).join(' · ');
  if ($('when').textContent !== text) { $('when').textContent = text; doorTop(); }
}
// At the door the photo starts under the words, however many lines the artist's name takes (page coordinates:
// the phone may open the page scrolled, and the poster font may arrive after the first layout).
function doorTop() {
  if (document.body.classList.contains('at-door')) document.body.style.setProperty('--door-top', `${Math.ceil($('when').getBoundingClientRect().bottom + scrollY) + 10}px`);
}
try { history.scrollRestoration = 'manual'; } catch {}
document.fonts?.ready.then(doorTop);
addEventListener('resize', doorTop);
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

// The same split as the server's (server/shows.js ticketSplit): with the venue, the drink comes out of the price.
const split = () => {
  const total = show.ticket.price || 0;
  const drink = show.drink.mode === 'artist' ? Math.min(show.drink.price || 0, total) : 0;
  return { artist: total - drink, drink, total };
};
// The drink failed at the door after the ticket went through: remembered in this browser, so the phone offers it again.
const DUE = `nutpub-drink-due${KEEP}`;
const drinkDue = () => { try { return localStorage.getItem(DUE) === pass; } catch { return false; } };
const owe = (yes) => { try { if (yes) localStorage.setItem(DUE, pass); else localStorage.removeItem(DUE); } catch {} };
// The blind-signed venue ticket (ticket.js): unblinded here from the gig's signature, kept in this browser so the QR
// works with no signal. Let in: the phone finds its own ticket in the door's list (the server can't say whose is whose).
async function withTicket(d) {
  if (d?.ticketKind !== 'room') return d;
  try { d.mine = await signedTicket(pass, d, KEEP); } catch { d.mine = null; }
  d.sealed = d.mine ? null : toOpen(pass, KEEP); // sealed in this browser, not opened in this tab yet (session 59)
  d.checkedAt = d.mine ? inAt(d.mine, d.inside) : null;
  return d;
}
const myDoor = () => fetch('/api/door/me', { headers: { 'X-Pass': pass } }).then((r) => r.json()).then(withTicket).catch(() => ({}));
// Passkeys (passkey.js): on the page itself, not in the setup page's frames. None on a judge's stage (/judge, 14 Nov):
// no Save ticket, no Find my ticket; the ticket lives in this browser, with its link to keep. Gig 3, the night at the
// venue (session 39), has one optional step: Save your ticket as a passkey, on the fan's phone beside Show Time too.
const GIG3 = judge && judgeGig === 'pickle' && AS === 'room'; // the venue's page only, not the desktop view
// Gig 3's desktop view on Show Time (Rajesh 20 Nov): like the fan's phone, Doors · chat open and no play until Start show,
// so judges don't press play on the wrong player.
const HOLD = judge && judgeGig === 'pickle' && AS === 'home' && IN_SHOW;
const PASSKEYS = passkeysWork() && !TICKET_VIEW && (GIG3 || (top === self && !judge));
// Gig 3's Not now, kept for this ticket through a reload (session 51: Show Time reloaded, and the fan's phone asked again).
const SKIP = 'nutpub-keep-skip';
const skipMark = () => (pass ? String(pass).slice(0, 12) : '');
let keepSkipped = (() => { try { return !!skipMark() && localStorage.getItem(SKIP) === skipMark(); } catch { return false; } })();
// The passkey comes first, straight after paying: one button, "Press to save ticket now". Only after a cancel or a failure does the ticket show without it, so nobody is stuck at the door.
let keepTried = false;
// Wallet cards are held back from fans before 27 Nov (12 Nov): a card can't get anyone in (Apple won't let us change
// its QR), but people take a Wallet card for the ticket. The code stays (server/pass.js, gwallet.js); the buttons go.
const WALLET_CARDS = false;
let door = TICKET_VIEW ? {} : await myDoor();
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
const firstStage = await fetch('/api/stage', { headers: { 'X-Pass': pass } }).then((r) => r.json()).catch(() => ({}));
let stage = takeStage(firstStage);
// The replay (session 34): after End night the page plays the night again until the recording is deleted, 7 days on.
// { state: 'on' | 'gone' | 'deleted', rate (sats a minute), days (left), recorded (Stream's recording, or the clip), free }.
let replay = firstStage.replay || null;
let replaySynced = false; // the clip's replay starts from the top: where this pass's replay got to, asked once
const replaying = () => stage === 'closed' && replay?.state === 'on' && !TICKET_VIEW && !CLOSING_VIEW;
if (stage !== 'closed') fill().catch(() => {});
liveOn = !!firstStage.live && (opened || !!MOD); // a sound check before the start time is live only for the mods
whenLine();
priceLine();
readyLive();

// The door's QR, drawn here from the blind-signed ticket: the ticket and a signature of the 30-second step by the
// ticket's own key (blind.js), new every 30 seconds on the server's clock (skew), with no signal needed once the page
// has the ticket. A screenshot goes stale.
let qrDrawn = '';
async function doorQr() {
  if (!door.mine || $('door-pass').hidden) return;
  const step = stepAt(Date.now() + skew);
  const want = `${door.mine.t.y}.${step}`;
  if (qrDrawn === want) return;
  qrDrawn = want;
  try {
    const { qrSvg } = await import('./qr.js');
    const svg = await qrSvg(`${location.origin}/door.html#b=${proofAt(door.mine, step)}`, { icons: true }); // a peanut, a mic and a beer
    if (qrDrawn === want) $('door-qr').src = $('door-qr-tab').src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  } catch (e) { if (qrDrawn === want) qrDrawn = ''; throw e; } // try again next second, not next step
}
// Under the QR: a bar that empties as its 30 seconds run out, on the server's clock.
function doorBar() {
  const left = 1 - (((Date.now() + skew) / 1000) % 30) / 30;
  $('door-bar-fill').style.width = $('door-bar-tab-fill').style.width = `${Math.round(left * 100)}%`;
}
setInterval(() => { if (!document.hidden) { doorQr().catch(() => {}); if (!$('door-screen').hidden || (ONE && !$('door-pass').hidden)) doorBar(); } }, 1000);

let doorShown = false;
// The free drink on its own (Rajesh 14 Nov): it opens by itself once the ticket's in (after the door, if the door scans),
// until Back to the show; Your free drink by the tips brings it back. Poured: "Enjoy your pint", then back.
let drinkAside = false;
function render() {
  const room = AS === 'room';
  const ticket = !!door.ticket;
  const closed = (stage === 'closed' && !TICKET_VIEW) || CLOSING_VIEW;
  const s = split();
  body.dataset.stage = stage;
  // Full picture with the chat over it: the room once the set plays, and always at home.
  // The door check: late, after Start show, the QR comes first, then the set.
  const doorCheck = !!(show.ticket.on && show.door?.on);
  const atDoor = room && ticket && door.ticketKind === 'room' && doorCheck && !door.checkedAt && stage === 'on';
  const drinkHeld = room && ticket && !closed && !TICKET_VIEW && !!door.drink && !!s.drink && (!doorCheck || !!door.checkedAt);
  // One screen: no drink card of its own and no full-window room view: the drink and the door live on the Ticket tab.
  const drinkFocus = !ONE && drinkHeld && !drinkAside;
  body.classList.toggle('drink-focus', drinkFocus);
  $('closing').hidden = !closed;
  // A ticket bought while the free drink was off stays a ticket: the drink is only offered again if it failed here.
  $('door').hidden = closed || !room || !show.ticket.on || (ticket && (!room || door.drink || !s.drink || !drinkDue()));
  $('inside').hidden = closed || !room || !ticket || (!ONE && stage !== 'doors' && !atDoor && !drinkFocus);
  $('drink-back').hidden = !drinkFocus;
  $('drink-open').hidden = !drinkHeld || drinkFocus || !!door.drink?.poured;
  // Bought ahead of the night: the page is only the confirmation (the photo, the receipt, the link). The tips, goals,
  // chat and wallet come on the gig day, or as soon as the stream or the show is on.
  const confirmed = ticket && !closed && !TICKET_VIEW && top === self && stage === 'doors' && !liveOn && show.date !== ukNow().slice(0, 10);
  body.classList.toggle('confirmed', confirmed);
  $('save-ticket').hidden = !confirmed;
  if (confirmed) receipt();
  walletLinks(WALLET_CARDS && room && doorCheck && door.ticketKind === 'room' && !closed && !TICKET_VIEW && !door.checkedAt && door.mine);
  // At the door the artist's photo fills the top of the phone; the date and the ticket sit in the bottom half.
  body.classList.toggle('at-door', !ONE && room && !$('door').hidden);
  body.classList.toggle('test-mint', !!health.mint.test);
  if (body.classList.contains('at-door')) { if (!doorShown) scrollTo(0, 0); doorShown = true; doorTop(); }
  body.classList.toggle('inside-doors', !$('inside').hidden);
  $('player').hidden = (closed && !replaying()) || (!ONE && room && (!ticket || stage !== 'on' || atDoor));
  replayLines(closed);
  $('money').hidden = closed || (room && !ticket);
  // In the room the chat opens with the set: at doors the phone is the ticket and the drink. One screen: always.
  $('chat').hidden = closed || (!ONE && room && !ticket); // at doors the room's phone shows only the goal (styles hide the rest)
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
  $('whole-card').hidden = !WALLET_CARD || $('whole').hidden;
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
    else if (ONE) { if ($('keep').parentElement !== $('tab-ticket')) $('tab-ticket').append($('keep')); } // on the Ticket tab
    else { const purse = document.querySelector('.purse'); if ($('keep').nextElementSibling !== purse) purse.before($('keep')); } // at home: above the wallet, in sight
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

  // The door's QR, on the gig day (a QR weeks ahead would need a second device to show it). Scanned once, the page says
  // so by itself.
  const passOn = room && doorCheck && door.ticketKind === 'room' && !confirmed && !closed && !TICKET_VIEW && !!door.mine && !keepFirst;
  $('door-pass').hidden = !passOn;
  $('door-open').hidden = !(room && doorCheck && door.ticketKind === 'room' && !confirmed && !closed && !TICKET_VIEW && !door.mine && !!door.sealed);
  // One thing at a time until they're in: save the passkey, then Show at the door. Goals, tips and chat come after.
  // In the room only: at home the show is on the screen, so the chat and the wallet stay (Rajesh 15 Nov: a Watch online
  // ticket left the page blank under the video, the Save button hidden with the rest).
  body.classList.toggle('ticket-steps', !ONE && room && (keepFirst || (passOn && !door.checkedAt)));
  // The first render picks the tab: the Ticket tab while the venue's page has no ticket or its door QR is still to show.
  if (ONE && tab === null) showTab(TICKET_VIEW || confirmed || keepOn || (room && (!ticket || (passOn && !door.checkedAt))) ? 'ticket' : 'chat');
  if (ONE && confirmed && tab !== 'ticket') showTab('ticket'); // bought ahead: the receipt is the page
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
  // Photo first, then who and where, then the button (13 Nov design): the page's own heading steps aside.
  body.classList.toggle('ticket-head', !ONE && room && (confirmed || (passOn && !door.checkedAt)));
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
  $('drink').hidden = !door.drink || !s.drink || (!ONE && drinkHeld && drinkAside); // set aside: Your free drink by the tips brings it back
  // One screen: with a door to get through, the drink waits under the door QR until the ticket's scanned.
  const drinkWaits = ONE && doorCheck && !door.checkedAt;
  $('drink').classList.toggle('waiting', drinkWaits);
  if (door.drink && drinkWaits) {
    $('drink-title').textContent = 'Your free drink';
    $('drink-note').textContent = 'Its QR shows here once you’re in.';
  } else if (door.drink) {
    $('drink-qr').src = `/api/door/drink-qr.svg?id=${door.drink.id}`;
    $('drink-title').textContent = door.drink.poured ? `Cheers from ${show.artist || 'the artist'}!` : 'Get your free drink';
    $('drink-note').textContent = door.drink.poured ? 'One drink per ticket.'
      : `Show this at the bar. ${sats(s.drink)}, locked to the bar’s key.${show.lastOrders ? ` Not poured by ${show.lastOrders}? It goes to ${show.artist || 'the artist'}.` : ''}`;
  }
  $('at-home').hidden = !ONE || $('door').hidden || $('door-home').hidden;
  coinDrink(drinkWaits);
  soonDrink(room && show.ticket.on && !ticket && !closed && !$('door').hidden);
  if (ONE) ticketTab({ room, ticket, closed, s, confirmed });
  todoReady = true;
  todoDraw();
}

// Gig 3 (17 Nov): the drink as the coin itself. Once bought, the Ticket tab plays this phone's own locked drink token
// as an animated NUT-16 QR inside a pint glass, for the bar's camera; poured, it says so. Before buying, the empty glass
// and what the ticket holds fill the space under the buy button (Rajesh 17 Nov).
let coin = { id: null, player: null };
function coinDrink(waits) {
  const on = !!show.drinkCoin && !!door.drink && !waits;
  if (show.drinkCoin) $('drink-qr').hidden = true;
  $('drink-coin').hidden = !on || !!door.drink?.poured;
  if (!on) return;
  if (door.drink.poured) {
    coin.player?.stop(); coin = { id: null, player: null };
    $('drink-title').textContent = `Cheers from ${show.artist || 'the artist'}!`; // Rajesh 18 Nov
    $('drink-note').textContent = 'The bar has your drink. One per ticket.';
    return;
  }
  // Bought days ahead (Rajesh 18 Nov): paid and locked to the bar at the ticket, but its QR waits for the show to start
  // (or the artist's time): an empty glass until then.
  if (!drinkReady()) {
    $('drink-title').textContent = 'Your drink';
    $('drink-note').textContent = `Paid for and locked to the bar. It reaches your phone ${show.drink?.at ? `at ${show.drink.at}` : 'when the show starts'}.`;
    if (coin.id !== 'soon') { coin.player?.stop(); coin = { id: 'soon', player: null }; $('drink-coin').replaceChildren(pintGlass({ empty: true })); }
    return;
  }
  $('drink-title').textContent = 'Your drink';
  $('drink-note').textContent = coin.failed ? 'This drink’s QR didn’t load: reload the page.'
    : `Show it at the bar. Locked to the bar until ${show.lastOrders || 'last orders'}; if it’s not poured by then, it goes back to ${show.artist || 'the artist'}.`;
  if (coin.id === door.drink.id) return;
  coin = { id: door.drink.id, player: null };
  const glass = pintGlass({ artist: show.artist });
  $('drink-coin').replaceChildren(glass);
  const failed = () => { coin.failed = true; $('drink-note').textContent = 'This drink’s QR didn’t load: reload the page.'; };
  fetch('/api/door/drink/coin', { headers: { 'X-Pass': pass } }).then((r) => r.json()).then(async (c) => {
    if (coin.id !== c.id || !c.token) return;
    coin.player = await playCoin(glass, c.token, { onError: failed });
  }).catch(failed);
}
// When the drink's QR reaches the phone: the same rule as the server's (server/shows.js drinkOpen).
const drinkReady = () => stage === 'on' || stage === 'closed' || (!!show.drink?.at && !!show.date && ukNow() >= `${show.date}T${show.drink.at}`);
function soonDrink(open) {
  const box = $('drink-soon');
  box.hidden = !open || !show.drinkCoin;
  if (box.hidden || box.childElementCount) return;
  const gets = document.createElement('ul');
  gets.className = 'drink-gets';
  for (const t of [`Entry to ${venueName() || 'the gig'}`, `A drink from the bar, on ${show.artist || 'the artist'}`, 'The stream, free'])
    gets.append(Object.assign(document.createElement('li'), { textContent: t }));
  box.replaceChildren(gets); // no glass before buying (Rajesh 17 Nov): "A drink from the bar, on Longy" says it
}

// The judge's list for this page: by what the gig sells, not by its name. { done, text, did }; `now` is the line on the
// picture in full screen, for the steps that can be done there (the rest wait for "leave full screen").
const FULL_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.6" role="img" aria-label="the full screen button"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
function todoItems() {
  const s = split();
  // `short`: the words in the laptop's one row; `tip`: the step is a tip (full screen's tip box glows for it).
  const full = { done: !!todo.full, html: `Go full screen ${FULL_ICON} (bottom right of the video): comments land over the picture`, did: 'Went full screen', short: `Full screen ${FULL_ICON}` };
  const tip = { done: tippedHere > 0, text: 'Tip with a comment', did: `Tipped ${sats(tippedHere)}`, now: 'Now tip with a comment: the tip box below', short: 'Tip with a comment', tip: true };
  const hello = { done: !!todo.hello, text: 'Say hello in the chat', did: 'Said hello in the chat', now: 'Say hello: the comment box below', short: 'Say hello in the chat' };
  if (AS === 'room') { // the venue's page, when the venue ticket brings the door or a drink
    if (!show.ticket.on || !(show.door?.on || s.drink)) return [];
    return [{ done: !!door.ticket, text: 'Scroll down to buy the venue ticket', did: 'Bought the venue ticket', short: 'Buy the venue ticket' },
      // Gig 3's passkey (Rajesh 20 Nov: the list skipped it and went straight to the door): optional, Not now counts.
      PASSKEYS && { done: !!door.passkey || keepSkipped || !!door.checkedAt, text: 'Save your ticket as a passkey, below, or press Not now', did: door.passkey ? 'Saved the ticket as a passkey' : 'Passkey: not now', short: 'Passkey, or Not now' },
      show.door?.on && { done: !!door.checkedAt, text: IN_SHOW ? 'Get let in: the doormen’s phone scans your QR, or show a door word and press Let in, on the left' : 'Get let in: the doormen’s phone scans your QR, or show a door word for Let in on Show Time', did: 'Let in at the door', short: 'Get let in at the door' },
      // Rajesh 18 Nov: a comment first, so Longy's clip plays a while (his clip, kindly lent for the demo).
      // A hello in Show Time's desktop view counts too: either way the clip plays on (Rajesh 18 Nov).
      // Rajesh 20 Nov: the phone's player has no play button until the show starts: say where Start show is.
      s.drink && { done: stage === 'on' || stage === 'closed', text: IN_SHOW ? 'Press Start show, on the left: the set starts here' : 'On the laptop’s Show Time, press Start show: the set starts here', did: 'The show is on', short: 'Start show' },
      // Session 58 (Rajesh 23 Nov): a free stream's chat goes with a tip (55c), so on gig 3 hello and the tip are one step.
      ...(s.drink && free ? [{ ...tip, done: tippedHere > 0 || (IN_SHOW && homeHello()), text: `Press play, then go to the Chat tab. Say hello and tip ${sats(show.tip?.price || 2100)}`, did: tippedHere > 0 ? `Said hello with ${sats(tippedHere)}` : 'Said hello with a tip', short: 'Play, hello with a tip' }]
        : [s.drink && { ...hello, done: !!todo.hello || (IN_SHOW && homeHello()), text: 'Press play, then say hello in the Chat tab', short: 'Play, say hello in Chat' },
          free ? { ...tip, text: `Tip ${show.artist || 'the artist'} ${sats(show.tip?.price || 2100)} in the Tip tab`, short: 'Tip: the stream is free' } : tip]),
      // Rajesh 20 Nov (session 40): the drink after the music, hello and tip: a breather before the bar.
      // Rajesh 18 Nov: say exactly where to go. Pour by hand on the laptop stands in for the bar scanning the glass.
      s.drink && { done: !!door.drink?.poured, text: show.drinkCoin && !drinkReady() ? (IN_SHOW ? 'Your drink arrives here when you press Start show, on the left' : 'Keep this page open. On the laptop’s Show Time, press Start show: your drink arrives here') : (IN_SHOW ? 'Your drink is below. Press Pour by hand in the Judges line on the left: that’s the bar taking it' : 'Get your drink: on the laptop, press Pour by hand on Show Time (that’s the bar scanning this QR)'), did: 'Drink poured', short: 'Get your drink poured' }].filter(Boolean);
  }
  // Longy's, gig 1 (Rajesh 21 Nov, session 47): one count for the whole gig, whole numbers, 9 steps. 1 the 12 words, 2 on to
  // Plan gig, 3 Plan gig, 4 Start show; here 5 the ticket, 6 one big tip in full screen (both goals), 7 Pub TV; 8, 9.
  // One tip, not several: the test mint stumbled on quick ones, and 50,000 passes both goals at once.
  if (show.stream.mode === 'ticket') {
    const tv = `${location.pathname.replace(/\/$/, '')}/screen`;
    const list = [{ done: !!door.ticket, text: 'Buy the ticket: press Watch online, below the video', did: 'Bought the ticket', short: 'Buy the ticket',
        story: 'One 402 buys the ticket, paid from the wallet in this browser. Nostr users can sign in at the top of the chat.' },
      { done: !!todo.tipFull, story: 'Tips fill Longy’s stretch goals: an encore, then the debut of his latest song.',
        html: `Go full screen ${FULL_ICON} (bottom right of the video), type Yes! in the comment box, put 50,000 in the sats box beside it, then press the yellow ➤ button`,
        text: 'Go full screen, type Yes! in the comment box, put 50,000 in the sats box beside it, then press the yellow ➤ button',
        now: 'Type Yes!, put 50,000 in the sats box beside it, then press the yellow ➤ button',
        did: 'Tipped 50,000: both stretch goals met', short: 'Full screen: Yes!, 50,000', tip: true },
      { done: !!todo.tv2, story: 'Tips and the chat go up on Pub TV too: your Yes! is there.',
        text: 'Press Open Pub TV: it opens in a new tab. Have a look, then come back here and press Seen it',
        html: `Press Open Pub TV: it opens in a new tab. Have a look, then come back here and press Seen it. <a class="btn quiet" data-todo="tv" href="${tv}" target="_blank" rel="noopener">Open Pub TV ↗</a> <button type="button" class="btn primary" data-todo="tv2">Seen it</button>`,
        now: 'Now leave full screen: the button, bottom right', did: 'Saw Pub TV', short: 'Pub TV' }];
    return Object.assign(list, { base: 4, total: 9 });
  }
  // Gig 2 (Rajesh 20 Nov): one thing a step. Play and stop; play again once the countdown's done; the Network tab a step
  // of its own (it proves the 402 and the paid 200), ticked by Seen it or by going on to full screen.
  if (show.stream.mode === 'pay') return [
    { done: !!todo.stopped || !!todo.again, story: `Each 10-second piece answers 402 until your wallet pays ${sats(Math.ceil(show.stream.perMinute / 6))} for it.`, text: 'Press play, watch about 5 seconds, then stop', did: 'Played, then stopped', now: 'Watch about 5 seconds, then stop: bottom left', short: 'Play 5 seconds, then stop', shortDid: 'Played, stopped' },
    { done: !!todo.again, story: 'Stopped, and the payments stop.', text: playAgainIn() > 0 ? `Play again in ${playAgainIn()} ${playAgainIn() === 1 ? 'second' : 'seconds'}` : 'Now press play again: you pay only for what you watch', did: 'Played again: paid only for what you watched', now: 'Press play again: bottom left', short: 'Play again', shortDid: 'Played again' },
    { done: !!todo.net || !!todo.full, story: 'Every piece is a 402: the server asks, the wallet in this browser pays, the piece arrives with a 200.', text: 'Open developer tools (⌥⌘I) on the Network tab, type “audio” in its filter box, then press play: each piece shows a 402, then the paid 200. Then close developer tools (⌥⌘I again) and press Seen it',
      html: 'Open developer tools (⌥⌘I) on the Network tab, type “audio” in its filter box, then press play: each piece shows a 402, then the paid 200. Then close developer tools (⌥⌘I again). <button type="button" class="btn primary" data-todo="net">Seen it</button>',
      did: 'Saw the 402s and the 200s', short: 'The Network tab: 402, then 200', shortDid: 'Saw the 402s' },
    // Rajesh 20 Nov: the video's playing for the tip and until End night.
    { ...full, story: 'Full screen, then a tip, as at Longy’s.', ...(playing ? {} : { html: `Press play, then go full screen ${FULL_ICON} (bottom right of the video): comments land over the picture` }) },
    // Rajesh 20 Nov: a big tip, so Takings shows a real night's tips (the chat's scripted tips are words only).
    { ...tip, done: !!todo.tipFull || tippedHere >= 50000, story: 'A tip is another 402, with your words beside it.', text: 'In full screen, type a comment, put 50,000 in the sats box beside it, then press the yellow ➤ button on the right',
      now: 'Type a comment, put 50,000 in the sats box beside it, then press the yellow ➤ button', short: 'Tip 50,000 in full screen', shortDid: 'Tipped in full screen' }];
  return [];
}
// The desktop view's fan (Show Time's other frame) said hello: its list, kept beside this one.
// Only tonight's: the list's pass is the desktop view's pass now (an earlier gig's hello on this stage doesn't count).
const homeHello = () => { try { const t = JSON.parse(localStorage.getItem('nutpub-todo-home') || 'null'); return !!t?.hello && t.pass === localStorage.getItem('nutpub-pass-home'); } catch { return false; } };
if (IN_SHOW && !KEEP) addEventListener('storage', (e) => { if (e.key === 'nutpub-todo-home') todoDraw(); });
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
        : `Watch the replay: ${replayPrice()}. Pay once, watch it twice through, until ${until}. Press play.`;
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
    : `Press play to watch it: ${replayPrice()}, paid once.`;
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
function todoDraw() {
  if (!TODO || !todoReady) return;
  const items = stage === 'closed' ? [] : todoItems();
  fanStrip(items);
  const box = $('todo');
  if (AS === 'room' && !$('tt-todo')) { // the venue's page has no Watching online box: a card of its own, first on the tab
    const card = Object.assign(document.createElement('div'), { className: 'card tt-card tt-todo', id: 'tt-todo' });
    card.append(box);
    $('tab-ticket').prepend(card);
    todoPlace();
  }
  box.hidden = !items.length;
  if ($('tt-todo')) $('tt-todo').hidden = box.hidden;
  $('todo-now').hidden = box.hidden;
  if (box.hidden) return;
  const n = items.filter((i) => i.done).length;
  const all = n === items.length;
  // In full screen: the next step that can be done there; none left, the way out (the rest is on the page).
  $('todo-now-k').textContent = all ? 'Judges · all done' : `Judges · ${(items.base || 0) + n + 1} of ${items.total || items.length}`;
  $('todo-now-text').textContent = items.find((i) => !i.done && i.now)?.now || 'Now leave full screen: the button, bottom right';
  box.classList.toggle('done', all);
  $('todo-k').textContent = all ? 'Judges: all done' : `Judges: try this · ${(items.base || 0) + n + 1} of ${items.total || items.length}`;
  const next = items.find((i) => !i.done);
  // Full screen's tip box glows while the next step is a tip.
  document.body.classList.toggle('todo-tip', !!next?.tip);
  $('todo-list').replaceChildren(...items.map((i) => {
    const li = Object.assign(document.createElement('li'), { className: i.done ? 'done' : i === next ? 'now' : '' });
    // Two wordings, CSS shows one: the full words on a phone's Ticket tab, the short ones in a laptop's row.
    const words = Object.assign(document.createElement('span'), { className: 'long' });
    const brief = Object.assign(document.createElement('span'), { className: 'short' });
    if (i.done || !i.html) words.textContent = i.done ? i.did : i.text; else words.innerHTML = i.html; // our own words and icon only
    if (i.done) brief.textContent = i.shortDid || i.did; else brief.innerHTML = i.short || i.text; // ours too
    li.append(words, brief);
    return li;
  }));
  $('todo-next').hidden = !all;
  if (IN_SHOW) $('todo-next').textContent = 'Now press End night, on the left.';
  if (all) todoMark('all'); // Show Time's line reads it (judge-line.js): End night comes next
}
// The Ticket tab when watching online: how this page watches, and the venue ticket on the venue's page beside it.
// (The venue's page shows its own ticket box, door QR and drink there, with "Watch online instead".)
function ticketTab({ room, ticket, closed, s, confirmed }) {
  const online = show.stream.mode === 'ticket';
  if (room) { // a venue ticket with no door QR to show: say so, so the tab is never empty
    $('tt-online').hidden = !ticket || closed || confirmed || !$('door-pass').hidden || !$('door-open').hidden; // session 59: or Open your ticket
    $('tt-online-k').textContent = 'Your venue ticket';
    $('tt-online-k').hidden = false;
    $('tt-online-line').textContent = 'Paid. The video plays free with it.';
    $('tt-meter').hidden = true;
    $('tt-venue').hidden = true;
    return;
  }
  $('tt-online').hidden = closed || show.stream.mode === 'off';
  $('tt-online-k').textContent = 'Watching online';
  $('tt-online-k').hidden = !!(online && !ticket && !MOD); // session 56 (Rajesh): the Watch online button says it already
  $('tt-online-line').textContent = MOD ? 'You watch free: you’re a mod.'
    : online ? (ticket ? 'Paid: the whole show plays here.' : 'One price for the whole show.')
    : free ? 'Free to watch, with tips.' : 'Stop the video and nothing more is charged.';
  $('tt-meter').hidden = !pays();
  const venue = !room && !closed && !!show.ticket.on;
  $('tt-venue').hidden = !venue;
  if (!venue) return;
  // A judge who has paid to watch: the venue ticket is the next thing to try (Rajesh 14 Nov).
  const nudge = judge && show.drinks && (spentHere + tippedHere + ticketHere) > 0;
  $('tt-venue-k').textContent = `Going to ${venueName() || 'the gig'}?`; // Rajesh 15 Nov: not "At": they're at home
  $('tt-venue-line').textContent = `Venue ticket ${reads(s.total)}${s.drink ? ', first drink free' : ''}.`;
  // A link, not a payment: it opens the venue's page, where the Venue ticket button (with its price) pays. The arrow says so.
  $('tt-venue-go').textContent = `${nudge ? 'Now try the venue ticket' : 'Venue ticket'} →`;
  $('tt-venue-go').href = location.pathname;
  const then = [show.door?.on && 'your door QR', s.drink && 'your drink'].filter(Boolean);
  $('tt-venue-note').textContent = then.length ? `${then.join(' and ').replace(/^y/, 'Y')} then show${then.length > 1 ? '' : 's'} here.` : '';
  $('tt-venue-note').hidden = !then.length;
  $('tabs').querySelector('[data-tab="ticket"]').classList.toggle('nudge', nudge && tab !== 'ticket');
}
$('drink-open').onclick = () => { if (ONE) { leaveFull(); showTab('ticket'); $('tab-ticket').scrollIntoView({ block: 'start' }); } };

$('drink-back').onclick = () => { drinkAside = true; render(); scrollTo(0, 0); };
if (!ONE) $('drink-open').onclick = () => { drinkAside = false; render(); scrollTo(0, 0); };

// The ticket's QR, full screen: big and plain, so the door's camera reads it at once.
$('door-show').onclick = async () => {
  $('door-artist').textContent = show.artist || '';
  $('door-when').textContent = [show.date === ukNow().slice(0, 10) ? 'Tonight' : shortDay(show.date && `${show.date}T12:00:00Z`), venueName()].filter(Boolean).join(' · ');
  $('door-in').hidden = true; $('door-qr').hidden = false; $('door-bar').hidden = $('door-note').hidden = false; doorBar(); $('door-small').textContent = `${location.host}${location.pathname}`; $('door-small').classList.add('door-url'); // the artist's own address
  $('door-screen').hidden = false;
  $('door-close').focus();
};
$('door-close').onclick = () => { $('door-screen').hidden = true; };
// No scanner? Show a door word: the phone sends the same proof as its QR, with no pass, and shows the word the door
// gave it (PUNTER-47); the artist lets that word in on Show Time.
let doorWord = null; // { word, until }
$('door-word-btn').onclick = async () => {
  if (!door.mine) return;
  $('door-word-btn').disabled = true;
  try {
    const out = await fetch('/api/door/word', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ proof: proofAt(door.mine, stepAt(Date.now() + skew)) }) }).then((r) => r.json());
    if (out.result === 'word') doorWord = out;
    else say(out.result === 'already' ? 'This ticket is already in.' : out.result === 'off' ? 'The door check is off for this gig.' : out.detail || 'That didn’t work: try again.');
  } catch { say('No connection: try again in a moment.'); }
  $('door-word-btn').disabled = false;
  render();
};
$('door-word-back').onclick = () => { doorWord = null; render(); };
$('keep-skip').onclick = () => { keepSkipped = true; try { if (skipMark()) localStorage.setItem(SKIP, skipMark()); } catch {} render(); };
// Keep it with a passkey: the password manager lists it by the artist and the date.
// A venue ticket: "Longy · The Fickle Pickle · ticket · 21 Nov", one passkey per ticket (session 39).
function passkeyName() {
  const day = show.date ? new Date(`${show.date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Europe/London' }) : '';
  return (door.ticketKind === 'room' ? [show.artist, venueName(), 'ticket', day] : ['NutPub ticket', show.artist, shortDay(show.date && `${show.date}T12:00:00Z`)]).filter(Boolean).join(' · ');
}
// Passkeys kept tidy (session 50): each time the page opens with a ticket, its passkeys get today's name and are the
// only ones for its user ID; once the server says the ticket (or the pass) is gone, none are, so the password manager
// drops them. Only where the browser can (passkey.js). A fan who never opens the page again keeps theirs.
function tidyKeys() {
  if (!PASSKEYS) return;
  if (gonePass) for (const id of [userIdOf(gonePass, KEEP), handleOf(gonePass)]) tidyPasskeys(id, []);
  // None on the server (a save the server never took): the password manager's copy goes too.
  if (door.ticket === true && Array.isArray(door.passkeyIds)) tidyPasskeys(door.ticketKind === 'room' ? userIdOf(pass, KEEP) : handleOf(pass), door.passkeyIds, passkeyName());
  else if (door.ticket === false) for (const id of [userIdOf(pass, KEEP), handleOf(pass)]) tidyPasskeys(id, []);
}
$('keep-btn').onclick = async () => {
  try {
    const name = passkeyName();
    const room = door.ticketKind === 'room';
    const seed = room ? seedFor(pass, KEEP) : null;
    const made = await makePasskey(pass, name, seed, room);
    if (!made) { keepTried = true; return render(); }
    // The passkey gave no PRF answer after all (session 59): one more press saves it as before.
    if (made.again) { $('keep-note').textContent = 'One more press to finish saving.'; return; }
    if (made.sealed) keepSealed(pass, made, seed, KEEP); // the plain 32 bytes leave this browser; this tab keeps it open
    door.passkey = true;
    render();
  } catch (e) { keepTried = true; render(); say(e.message); }
};
// Find my ticket: the passkey picks the ticket; this browser takes its pass (and door secret), then opens its page.
$('find').onclick = async () => {
  try {
    const t = await checkPasskey();
    if (!t) return;
    const keep = t.kind === 'home' ? '-home' : '';
    try {
      localStorage.setItem(`nutpub-pass${keep}`, t.pass);
      if (t.kind === 'room' && t.sealed) keepSealed(t.pass, t.sealed, t.seed, keep); // sealed (session 59): opened in this tab
      else if (t.kind === 'room' && t.seed) keepSeed(t.pass, t.seed, keep); // the passkey's user ID: the ticket's 32 bytes
      if (t.kind === 'home' && t.seed) keepHandle(t.pass, t.seed); // a Watch online ticket's: its name kept current
    } catch { return say('This browser can’t keep the ticket (private window?).'); }
    location.replace(`${location.pathname}${t.kind === 'home' ? '?as=home' : ''}`);
  } catch (e) { say(e.message); }
};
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
  } catch (e) {
    say(/insufficient|not enough|balance/i.test(e.message) ? T.empty : e.message);
  }
  door = await myDoor();
  ticketHere = door.ticketSats || 0;
  meter();
  render();
  $('buy').disabled = false;
  balance();
  // At home the ticket is the way in: the set starts at once (this tap lets the browser play sound).
  if (AS === 'home' && door.ticket && !playing) play();
};

// ---- The Pint Signal: the bar never talks to this phone; the phone sees its drink spent at the mint and lights up.
function pint() {
  // Poured while this page was out of sight (another tab): the pour waits until it's back, so nobody misses it (Rajesh 18 Nov).
  if (document.hidden) {
    const back = () => { if (document.hidden) return; document.removeEventListener('visibilitychange', back); pint(); };
    document.addEventListener('visibilitychange', back);
    return;
  }
  $('pint-line').textContent = `Cheers\nfrom\n${(show.artist || 'the artist').split(' ')[0]}!`; // one word a line (Rajesh 18 Nov)
  $('pint-screen').hidden = false;
  setTimeout(() => { $('pint-screen').hidden = true; }, 7000);
}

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

// ---- The live chat. Every message is set as text, never as HTML.
const feed = $('feed');
let lastMsg = 0;
// Short amounts for the goals: 25k, 4.2k, 1.5M.
const short = (n) => (n < 1000 ? String(n) : n < 1e6 ? `${+(n / 1000).toFixed(n < 1e4 ? 1 : 0)}k` : `${+(n / 1e6).toFixed(1)}M`);
// Stretch goals: one track from 0 to the last goal, a small notch at each, gold filling along it. Every goal on one line.
let notchesFor = '';
let lastGoal = null; // redrawn when ₿ / £ / $ changes
const MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z"/></svg>';
const WIDE_CARD = matchMedia('(min-width: 900px)');
function goal(tipped, goals, thanks) {
  // Desktop has the room for whole figures (25,000 sats); a phone gets 25k.
  lastGoal = [tipped, goals, thanks];
  const fiatOn = inFiat();
  const fig = fiatOn ? fiat : WIDE_CARD.matches ? (n) => Number(n).toLocaleString('en-GB') : short;
  const word = fiatOn ? '' : ' sats';
  const list = [...goals].sort((a, b) => a.at - b.at).slice(0, 3);
  const top = list[list.length - 1];
  $('goal').hidden = $('ov-goal').hidden = !top;
  const spot = top ? $('goal') : $('wallet-link'); // the switch sits by the goal figure, or by the balance on a gig with no goals
  if ($('unit') && $('unit').parentNode !== spot) spot.append($('unit'));
  if (!top) return;
  const next = list.find((x) => tipped < x.at) || top;
  const allMet = tipped >= top.at;
  $('goal-sum').textContent = allMet
    ? `${fig(tipped)}${word} · all goal${list.length > 1 ? 's' : ''} met`
    : `${fig(tipped)} / ${fig(next.at)}${WIDE_CARD.matches ? word : ''}`;
  $('goal-more-row').hidden = !allMet; // the goals are done, the tips needn't be
  $('goal-label').hidden = allMet; // and the list of what they were folds away
  // Every goal met and the artist wrote a thank-you: the message instead of the bar.
  const done = tipped >= top.at && !!thanks;
  $('goal-thanks').hidden = !done;
  $('goal-thanks').textContent = thanks || '';
  $('goal-track').hidden = $('goal-sum').hidden = done;
  $('goal-bar').style.width = `${Math.min(100, (tipped / top.at) * 100)}%`;
  const key = list.map((g) => g.at).join();
  if (key !== notchesFor) { // redrawn only when the goals change
    notchesFor = key;
    $('goal-track').querySelectorAll('.notch').forEach((x) => x.remove());
    for (const g of list) {
      const mic = Object.assign(document.createElement('s'), { className: 'notch mic', title: g.label });
      mic.style.left = `${(g.at / top.at) * 100}%`;
      mic.dataset.at = g.at;
      mic.innerHTML = MIC; // our own fixed icon, never the artist's text
      $('goal-track').append(mic);
    }
  }
  $('goal-track').querySelectorAll('.mic').forEach((m) => m.classList.toggle('met', tipped >= Number(m.dataset.at)));
  $('goal-label').replaceChildren(...list.flatMap((g, i) => {
    const el = Object.assign(document.createElement('span'), { className: tipped >= g.at ? 'met' : '', textContent: `${tipped >= g.at ? '✓ ' : ''}${g.label} ${fig(g.at)}` });
    return i ? [' · ', el] : [el];
  }));
  const ov = fiatOn ? fiat : short;
  $('ov-goal').textContent = allMet ? `All goals met · ${ov(tipped)}` : `${next.label} · ${ov(tipped)} / ${ov(next.at)}`;
}
// A mod's links: http(s) only, opened in a new tab, the rest of the words as text.
const LINKS = /\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|co|uk|me|app|xyz|link|ly|gg|tv|fm|shop|store|info|biz|music|band|live|events?)\b(?:\/\S*)?/gi;
function withLinks(text) {
  const out = [];
  let at = 0;
  for (const m of text.matchAll(LINKS)) {
    const url = m[0].replace(/[.,!?;:)\]]+$/, '');
    out.push(text.slice(at, m.index));
    const a = Object.assign(document.createElement('a'), { href: /^https?:\/\//i.test(url) ? url : `https://${url}`, textContent: url, target: '_blank', rel: 'noopener noreferrer nofollow ugc' });
    out.push(a);
    at = m.index + url.length;
  }
  out.push(text.slice(at));
  return out.filter((x) => x !== '');
}
// The mod's strip over the chat (their name, slow mode), and the line guests see while slow mode is on. busy: a busy
// chat turned it on by itself (session 55c).
function modBar(slow, busy = false) {
  $('slow-note').hidden = !slow || !!MOD;
  $('slow-note').textContent = busy ? 'Busy chat: one message every 30 seconds.' : 'Slow mode: one message every 30 seconds.';
  $('mod-bar').hidden = !MOD;
  $('im-mod').hidden = !!MOD || !STAGE_ID || top !== self || show.comments === false; // fans: "I'm a mod" (session 55b)
  if (!MOD) return;
  $('mod-who').replaceChildren(`${MOD.icon || ''} ${MOD.name} `.trimStart(), Object.assign(document.createElement('span'), { className: 'mod-tag', textContent: 'Mod' })); // session 56: the chat's own Mod tag
  $('pin-btn').hidden = !MOD.main;
  $('mod-out').hidden = MOD.via !== 'passkey'; // a Nostr mod signs out of Nostr; a link stays the mod's own
  $('mod-page').hidden = false; // the Mod page (session 55e): the chat and the player, a page of its own
  $('slow-btn').textContent = `Slow mode · ${slow ? 'on' : 'off'}${busy ? ' · busy' : ''}`;
  $('slow-btn').setAttribute('aria-pressed', !!slow);
  $('mod-say').textContent = !opened && stage !== 'closed' ? 'Viewers see the countdown: you see the stream already.' : '';
}
// The pinned message, beside "Live chat": the artist's (Plan gig) or the main mod's. Links work in it.
let pinNow = null;
function pin(text = '') {
  if (text === pinNow) return;
  pinNow = text;
  $('pin').hidden = !text;
  $('pin-text').replaceChildren(...withLinks(text));
  $('pin').title = text;
}
$('pin-btn').onclick = async () => {
  const text = await ask({ title: 'Pin a message', text: 'It sits over the chat for everyone. 140 characters; links work. Empty it to take it down.', field: { value: pinNow || '', maxLength: 140, label: 'The pinned message' }, yes: 'Pin it', no: 'Cancel' });
  if (text === null) return;
  const r = await fetch('/api/mod/pin', { method: 'POST', headers: { ...modH(), 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
  if (r.ok) pin((await r.json()).pin); else say((await r.json().catch(() => ({}))).detail || 'Not pinned.');
};
$('mod-out').onclick = async () => { // this browser only: "I'm a mod" brings them back
  await fetch('/api/mod/me', { method: 'DELETE', headers: modH() }).catch(() => {});
  try { localStorage.removeItem('nutpub-mod'); } catch {}
  location.reload();
};
$('slow-btn').onclick = async () => {
  const on = $('slow-btn').getAttribute('aria-pressed') !== 'true';
  const r = await fetch('/api/mod/slow', { method: 'POST', headers: { ...modH(), 'Content-Type': 'application/json' }, body: JSON.stringify({ on }) });
  if (r.ok) { const o = await r.json(); modBar(o.slow, o.busy); } else say('Slow mode not changed: are you still a mod on this gig?');
};
// Session 55c: comments need a tip while none of the artist's mods is on (their switch on Plan gig; on for a free
// stream). The note over the chat says so, and ➤ with words and no sats asks for the tip instead of sending.
let TIP_ONLY = null;
function tipWords(on) {
  on = !!on && !MOD;
  if (on === TIP_ONLY) return;
  TIP_ONLY = on;
  $('tip-note').hidden = !on;
  $('say-text').placeholder = on ? 'Your comment, with a tip' : 'Leave a comment';
  if (!$('say-sats-box').classList.contains('fiat') && !$('say-sats-box').classList.contains('paycard')) $('say-sats').placeholder = on ? '21+ sats' : 'sats';
}
const TIP_FIRST = 'Add a tip to send it: 21 sats or more.';
// Session 58 (Rajesh 23 Nov): gig 3's phone on Show Time holds its chat still until the fan's hello with a tip has gone:
// nothing new comes in while they read and type. Held lines aren't lost: the next tick after asks from the same place.
const holdChat = () => IN_SHOW && AS === 'room' && free && !!split().drink && !(tippedHere > 0 || homeHello());
function chat(r) {
  if (holdChat()) r = { ...r, messages: r.messages.filter((m) => m.id <= lastMsg) }; // Undo's lines back still show
  for (const m of r.messages) {
    // Two ticks crossing: already shown. A line back after Undo (session 56) is older: shown again, in its place.
    if (m.id <= lastMsg && !(m.back && !feed.querySelector(`[data-id="${m.id}"]`))) continue;
    const li = document.createElement('li');
    li.dataset.id = m.id;
    const who = document.createElement('span');
    who.className = m.nostr ? 'from nostr' : 'from';
    who.textContent = m.who;
    li.append(who, ' ');
    if (m.mod) { // the name first, then the artist's icon for them and the Mod tag
      if (m.icon) li.append(Object.assign(document.createElement('span'), { className: `mod-icon${m.icon === '₿' ? ' btc' : ''}`, textContent: m.icon }), ' ');
      li.append(Object.assign(document.createElement('span'), { className: 'mod-tag', textContent: 'Mod' }), ' ');
    }
    if (m.nutzap) li.append(Object.assign(document.createElement('span'), { className: 'nutzap-tag', textContent: 'Nutzap', title: 'A tip with their Nostr name, in public' }), ' ');
    if (m.sats) { // the name first, then what they tipped, in gold
      li.className = 'tipped';
      const amt = document.createElement('b');
      amt.className = 'amt';
      amt.dataset.sats = m.sats;
      amt.textContent = inFiat() ? fiat(m.sats) : m.sats.toLocaleString('en-GB');
      li.append(amt, ' ');
    } else if (m.pence) { // a card tip (session 62b): its pounds, never turned into sats
      li.className = 'tipped';
      li.append(Object.assign(document.createElement('b'), { className: 'by-card', textContent: `£${m.pence % 100 ? (m.pence / 100).toFixed(2) : m.pence / 100} by card` }), ' ');
    }
    if (m.mod) li.classList.add('mod');
    if (m.text) li.append(...(m.mod ? withLinks(m.text) : [m.text])); // only a mod's links are links
    if (MOD) {
      const del = Object.assign(document.createElement('button'), { type: 'button', className: 'del', textContent: '×', title: 'Delete this message' });
      del.setAttribute('aria-label', 'Delete this message');
      del.onclick = async () => {
        const r = await fetch(`/api/mod/messages/${m.id}`, { method: 'DELETE', headers: modH() });
        if (r.ok) li.remove(); else say('Not deleted: are you still a mod on this gig?');
      };
      li.append(del);
      if (!m.mod && !m.cue) { // Quiet (session 55c): that phone's words stay out of the chat tonight; the artist can undo it
        const hush = Object.assign(document.createElement('button'), { type: 'button', className: 'del hush', textContent: '🔇', title: 'Quiet this phone tonight' });
        hush.setAttribute('aria-label', 'Quiet this phone tonight');
        hush.onclick = async () => {
          const r = await fetch('/api/mod/quiet', { method: 'POST', headers: { ...modH(), 'Content-Type': 'application/json' }, body: JSON.stringify({ message: m.id }) });
          if (r.ok) li.remove(); else say((await r.json().catch(() => ({}))).detail || 'Not quietened: are you still a mod on this gig?');
        };
        li.append(hush);
      }
    }
    if (m.id < lastMsg) feed.insertBefore(li, [...feed.children].find((x) => Number(x.dataset.id) > m.id) || null);
    else feed.append(li);
    lastMsg = Math.max(lastMsg, m.id);
  }
  for (const id of r.deleted) feed.querySelector(`[data-id="${id}"]`)?.remove();
  modBar(r.slow, r.busy);
  tipWords(r.tipOnly);
  pin(r.pin);
  while (feed.children.length > 60) feed.firstElementChild.remove();
  // Session 58 (Rajesh 23 Nov): while a fan types, the chat holds still (new lines wait below); it catches up once they've sent.
  if (!document.activeElement?.closest?.('#say') || feedCatchUp) { feed.scrollTop = feed.scrollHeight; feedCatchUp = false; }
  goal(r.tipped, r.goals, r.thanks);
}
// Full screen on a phone: the keyboard covers the tip box (sideways it leaves only a strip), so while typing the box
// goes to the top of the part still visible, and the bars get out of its way.
const vv = window.visualViewport;
function tipAboveKeyboard() {
  const typing = body.classList.contains('full') && document.activeElement === $('own-sats') && matchMedia('(pointer: coarse)').matches;
  body.classList.toggle('tip-typing', typing);
  $('own-form').style.top = typing ? `${(vv?.offsetTop || 0) + 8}px` : '';
}
$('own-sats').addEventListener('focus', () => { tipAboveKeyboard(); setTimeout(tipAboveKeyboard, 350); });
$('own-sats').addEventListener('blur', tipAboveKeyboard);
vv?.addEventListener('resize', tipAboveKeyboard);
vv?.addEventListener('scroll', tipAboveKeyboard);
// ---- Save your ticket: it lives in this browser, which can forget it after a week away. The link brings it back, on any device.
if (ONE) { // on the Ticket tab: the receipt at the top, Find my ticket under the cards
  if (AS === 'home') { $('tab-ticket').prepend($('save-ticket')); $('tab-ticket').append($('find')); }
} else if (AS === 'home') {
  document.querySelector('.bottom').append($('save-ticket'));
  $('money').after($('find')); // Find my ticket: under the tips at home (the ticket box is the room's)
} else $('welcome').append($('save-ticket')); // in the room: over the photo
// A venue ticket's link carries its 32 bytes too (after the #, never sent): without them the door QR can't be made.
const ticketLink = () => { const seed = AS === 'room' && seedText(pass, KEEP); return `${location.origin}${location.pathname}${AS === 'home' ? '?as=home' : ''}#ticket=${pass}${seed ? `&seed=${seed}` : ''}`; };
const shortDay = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/London' }) : '');
const gigLine = () => [show.artist, shortDay(show.date && `${show.date}T12:00:00Z`), show.streams || show.starts].filter(Boolean).join(' · ');
// The venue ticket in the phone's wallet (the door check on): Apple Wallet on Apple devices, Google Wallet elsewhere
// (Android, and Chrome on a computer, which saves it to the Google account). Not on Apple, the same .pkpass file as
// Apple's for open-source wallets (Catima, PassAndroid): kept on the phone, no account. The card carries the page's door QR.
const APPLE = /iPhone|iPad|Macintosh/.test(navigator.userAgent);
function walletLinks(code) {
  for (const id of ['save-wallet', 'door-wallet']) {
    const a = $(id);
    const file = $(`${id}-file`);
    a.hidden = !code;
    file.hidden = !code || APPLE;
    if (!code) continue;
    a.href = `/api/door/ticket.${APPLE ? 'pkpass' : 'gwallet'}?code=${code}`;
    a.textContent = APPLE ? 'Add to Apple Wallet' : 'Add to Google Wallet';
    file.href = `/api/door/ticket.pkpass?code=${code}`;
  }
}
// The card is the receipt: what it's for and what was paid. Paid amounts stay in sats, whatever the page reads in.
// The venue's name: setup asks for the name and address ("The Bell, 1 High Street, Bath"); the ticket shows the name.
const venueName = () => String(show.venue || '').split(',')[0].trim();
function receipt() {
  const day = shortDay(show.date && `${show.date}T12:00:00Z`);
  $('st-artist').textContent = show.artist || '';
  $('st-when').textContent = [day, show.streams && `starts ${show.streams}`, venueName()].filter(Boolean).join(' · ');
  const room = door.ticketKind !== 'home';
  $('st-next').textContent = room && show.door?.on ? `Your door QR appears here on ${day.replace(/ /g, '\u00a0')}` : `The show plays here on ${day.replace(/ /g, '\u00a0')}`;
  $('st-where').textContent = `${location.host}${location.pathname}`;
}
$('save-link').onclick = async () => {
  const url = ticketLink();
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) return await navigator.share({ title: 'My ticket', text: `My ticket: ${gigLine()}`, url });
    await navigator.clipboard.writeText(url);
    $('save-link').textContent = 'Link copied ✓';
  } catch { /* the share sheet was closed */ }
};
// ---- The ₿ / £ / $ switch: £ and $ first, ₿ to their right.
const unitBox = Object.assign(document.createElement('span'), { className: 'unit', id: 'unit' });
unitBox.setAttribute('role', 'group');
unitBox.setAttribute('aria-label', 'Show amounts in');
unitBox.innerHTML = '<span><small>Bitcoin</small><button type="button" data-unit="btc" aria-label="Sats">₿</button></span><span><small>Pounds</small><button type="button" data-unit="gbp" aria-label="Pounds">£</button></span><span><small>Dollars</small><button type="button" data-unit="usd" aria-label="Dollars">$</button></span><span><small>Euros</small><button type="button" data-unit="eur" aria-label="Euros">€</button></span>';
$('wallet-link').append(unitBox);
let ownMode = 'btc';
// Session 56 (Rajesh): the comment box's ₿ is the switch (the £/$ card placeholder went, for the words' room): ₿ to the
// fan's last £, $ or € (£ at first) and back, the same choice as the flags.
const NAMES = { btc: 'sats', gbp: 'pounds', usd: 'dollars', eur: 'euros' };
let lastFiat = unit !== 'btc' ? unit : 'gbp';
$('say-unit').onclick = (e) => {
  e.preventDefault(); // inside the tip field's label
  const to = inFiat() ? 'btc' : lastFiat;
  if (to !== 'btc' && !rate?.[to]) return; // no real rate: sats only
  unit = to;
  try { localStorage.setItem('nutpub-unit', unit); } catch {}
  drawUnit();
  $('say-sats').focus();
};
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
  if (label) label.hidden = WALLET_CARD || mode !== 'btc';
  balance().catch(() => {});
  meter();
  words();
  if (lastGoal) goal(...lastGoal);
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
  const box = $('own-sats');
  tipBox.value = '';
  tipBox.setAttribute('aria-label', 'A tip with it, in sats (21 or more). Empty: a free comment.');
  if (mode === 'btc') Object.assign(tipBox, { min: 21, max: 1_000_000, step: 1, inputMode: 'numeric', placeholder: TIP_ONLY ? '21+ sats' : 'sats' });
  else { tipBox.removeAttribute('max'); Object.assign(tipBox, { min: box.min, step: 0.01, inputMode: 'decimal', placeholder: '0.00' }); }
  $('say-unit').textContent = mode === 'btc' ? '₿' : SYMBOL[mode];
  $('say-unit').disabled = mode === 'btc' && !rate?.[lastFiat];
  $('say-unit').setAttribute('aria-label', `Show amounts in ${NAMES[mode === 'btc' ? lastFiat : 'btc']}`);
  $('say-sats-box').classList.toggle('fiat', mode !== 'btc');
  byCard?.redraw();
}
unitBox.onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  e.preventDefault(); // it can sit inside the wallet link
  unit = b.dataset.unit;
  try { localStorage.setItem('nutpub-unit', unit); } catch {}
  drawUnit();
};
addEventListener('storage', (e) => { if (e.key === 'nutpub-unit' && e.newValue) { unit = e.newValue; drawUnit(); } }); // the page's other frames follow
async function readRate() {
  try {
    const r = await (await fetch('/api/rate')).json();
    rate = r.source !== 'fixed' && r.gbp > 0 && r.usd > 0 ? r : null; // the fixed rough figure is for setup, not for telling people what they hold
  } catch { /* keep the last one */ }
  drawUnit();
}
drawUnit();
readRate();
setInterval(readRate, 10 * 60_000);
// What the message box says goes with the next tip (highlighted), or on its own with Send.
// The words stay in the box until the tip has gone through, so a failed tip loses nothing.
function said() {
  const text = $('say-text').value.trim();
  return text ? { 'X-Message': encodeURIComponent(text) } : {};
}
var feedCatchUp = false; // var: the chat can draw before this line runs. Set by a send: the chat scrolls to the newest line once, even with the box still focused
function sent() {
  feedCatchUp = true;
  if ($('say-text').value.trim()) todoMark('hello');
  $('say-text').value = '';
  setTimeout(() => tick().catch(() => {}), 300);
}
// The comment box: words, sats or both. Enter (or Send) sends them together; no sats is a free comment.
$('say').onsubmit = async (e) => {
  e.preventDefault();
  unlockAudio();
  if (byCard?.on()) { const why = byCard.send(); if (why) thank(why); return; } // £ card: Stripe's box, above
  const box = $('say-sats');
  const n = satsIn(box);
  if (box.value.trim() && !n) { say(T.refused.too_small); box.focus(); return; }
  if (n) {
    $('say-send').disabled = $('say-free').disabled = true;
    $('say-send').textContent = '…'; // session 51: the mint can take a few seconds; the button says it's on its way
    try {
      const res = await paidFetch(`/api/tip/${n}`, said());
      if (res.ok) { sent(); tipped(res); box.value = ''; thank(T.ownDone(reads(n)) + feeNote()); } else {
        const why = await res.clone().json().catch(() => ({})); // a word on the list: said under the box, where the words are (session 56)
        (why.error === 'not_welcome' ? thank : say)(await refusal(res));
      }
    } catch (err) {
      say(/insufficient|not enough|balance/i.test(err.message) ? T.empty : err.message);
    }
    $('say-send').disabled = $('say-free').disabled = false;
    $('say-send').textContent = '➤';
    balance();
    return;
  }
  const text = $('say-text').value.trim();
  if (!text) { if (show.comments === false) box.focus(); return; }
  if (TIP_ONLY) { thank(TIP_FIRST); box.focus(); return; } // nothing sent, nothing paid
  const r = await fetch('/api/message', { method: 'POST', headers: { 'X-Pass': pass, ...modH(), 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
  if (r.ok) { $('say-text').value = ''; todoMark('hello'); tick().catch(() => {}); return; }
  const why = await r.json().catch(() => ({}));
  if (why.error === 'tip_words') { tipWords(true); thank(TIP_FIRST); box.focus(); } else if (why.error === 'not_welcome') thank(why.detail); else say(why.detail || 'Not sent.');
};

// ---- Nostr sign-in for the chat, a purple button in the Live chat header for every fan (not mods: they have their own
// names). With a Nostr extension (NIP-07) it signs straight in. Without one (phones, mostly), Nostr Connect (NIP-46):
// a QR for the signer app on a computer, a button that opens it on a phone. Their Nostr name replaces "guest 3f2a"
// from their next message on.
const TOUCH = matchMedia('(pointer: coarse)').matches;
let waiting = null; // a Nostr Connect waiting for the fan's app
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
// Session 55b: mods see it too (a passkey mod may sign in with Nostr as well: a purple name and Nutzaps). A Nostr sign-in
// whose npub moderates this gig makes this page a mod's: it reloads as one. Signing out of it makes it a fan's again.
function nostrLine(me) {
  const line = $('nostr-in');
  line.hidden = false;
  line.classList.remove('connecting');
  nostrMe = me?.name ? me : null;
  nutzapButton();
  if (me?.mod && !MOD && top === self) return becomeMod();
  const btn = (text, onclick, className = 'linkish') => el('button', { type: 'button', className, textContent: text, onclick });
  if (me?.name) {
    line.replaceChildren(el('b', { textContent: me.name, title: me.npub || '' }), ' · ',
      btn('Sign out', async () => {
        await signOut(pass).catch(() => {});
        if (MOD?.nostr) { try { localStorage.removeItem(NOSTR_MOD); } catch {} location.reload(); return; }
        nostrLine({});
      }));
    return;
  }
  const b = btn('Nostr Sign In', () => nostrGo(b), 'nostr-btn');
  line.replaceChildren(b);
}
// Nostr Sign In, from the chat's button or a mod's invite (then it says yes to the invite too).
async function nostrGo(b) {
  b.disabled = true;
  const extra = INVITE ? { invite: INVITE } : {};
  // Already signed in through a signer app here (Amber, nsec.app): that app signs the invite's note, no new QR.
  const kept = !window.nostr && connected() ? await signer().catch(() => null) : null;
  if (kept) {
    say('Say yes in your signer app…');
    try { nostrLine(await signIn(pass, kept, extra)); } catch (e) { inviteSaid(e?.message); say(e?.message || 'Nostr sign-in didn’t work.'); }
    b.disabled = false;
    return;
  }
  if (!window.nostr) {
    if (INVITE) { $('mod-invite').hidden = true; showTab('chat'); $('nostr-in').scrollIntoView({ block: 'center', behavior: 'smooth' }); } // the QR is in the chat
    await connectPanel(extra).catch((e) => { inviteSaid(e?.message); say(e?.message || 'Nostr Connect didn’t start.'); nostrLine({}); });
    b.disabled = false;
    return;
  }
  try { nostrLine(await signIn(pass, null, extra)); } catch (e) { inviteSaid(e?.message); say(e?.message || 'Nostr sign-in cancelled.'); }
  b.disabled = false;
}
// This page, as a mod's: once per tab, so a server that disagrees can't keep it reloading. On an artist's stage a mod's
// place is the Mod page (session 55e): Nostr Sign In, from the chat or an invite, lands there.
function becomeMod() {
  try {
    localStorage.setItem(NOSTR_MOD, '1');
    sessionStorage.removeItem('nutpub-mod-invite');
    if (sessionStorage.getItem('nutpub-mod-again')) return;
    sessionStorage.setItem('nutpub-mod-again', '1');
  } catch {}
  if (STAGE_ID) location.assign('/mod'); else location.reload();
}
// Nostr Connect, waiting for the fan's signer app. Words for fans: no "NIP", no "bunker".
async function connectPanel(extra = {}) {
  const line = $('nostr-in');
  const c = await connect(pass, { extra, onAuth: (url) => { if (/^https:\/\//.test(url)) window.open(url, '_blank', 'noopener'); } });
  waiting = c;
  const btn = (text, onclick, className = 'linkish') => el('button', { type: 'button', className, textContent: text, onclick });
  const status = el('span', { className: 'nostr-wait', textContent: 'Waiting for your signer app…' });
  const copy = btn('Copy link', async () => { try { await navigator.clipboard.writeText(c.uri); copy.textContent = 'Copied'; } catch { say('Couldn’t copy.'); } });
  const cancel = btn('Cancel', () => { c.cancel(); waiting = null; nostrLine({}); });
  const open = el('a', { className: 'nostr-btn', href: c.uri, textContent: 'Open my signer app' });
  // Rajesh 12 Nov: a phone's own camera reads the QR but can't use it ("no usable data"), so say where to scan it.
  const parts = [el('span', { className: 'nostr-note', textContent: TOUCH
    ? 'Opens your Nostr signer app (such as Amber) to say yes. Your secret key stays in the app.'
    : 'Open your Nostr signer app (such as Amber or nsec.app) and scan this from inside it, not with the phone’s camera. Your secret key stays in the app.' })];
  const row = el('span', { className: 'nostr-row' }, status, ' ', copy, ' · ', cancel);
  if (!TOUCH) { // a computer: the QR, then the words and the waiting line beside it (Rajesh 13 Nov), not under it
    const { qrSvg } = await import('./qr.js');
    parts.unshift(el('span', { className: 'nostr-qr', innerHTML: await qrSvg(c.uri) }));
    parts.splice(1, 1, el('span', { className: 'nostr-side' }, parts[1], row));
  } else parts.push(open, el('span', { className: 'nostr-wait', textContent: 'Nothing opened? This phone needs a Nostr signer app first, or use Copy link and paste it into one.' }), row);
  line.classList.add('connecting');
  line.classList.toggle('side', !TOUCH);
  line.replaceChildren(...parts);
  try {
    const me = await c.done;
    if (waiting === c) nostrLine(me);
  } catch (e) {
    if (waiting !== c) return; // cancelled
    inviteSaid(e?.message);
    say(e?.message?.includes('closed') ? 'Nostr Connect stopped waiting: try again.' : e?.message || 'Nostr sign-in didn’t work.');
    nostrLine({});
  } finally { if (waiting === c) waiting = null; }
}
// ---- A moderator's invite (session 55b), opened on the gig page: Nostr Sign In says yes here (the invite goes with the
// sign-in, and their npub becomes their mod sign-in); Make your mod passkey goes to thenutpub.com/crew with it.
const inviteSaid = (text) => { if (!$('mod-invite').hidden && text) { $('mi-said').textContent = text; $('mi-said').hidden = false; } };
if (INVITE && top === self && STAGE_ID) {
  const r = await fetch('/api/mod/invite', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: INVITE }) }).catch(() => null);
  const info = r?.ok ? await r.json() : null;
  const artist = info?.artist || show.artist || 'the artist';
  $('mod-invite').hidden = false;
  if (info) {
    $('mi-chip').textContent = `Invited by ${artist} · ${[info.icon, info.name].filter(Boolean).join(' ')}`;
    $('mi-head').textContent = `Moderate ${artist}’s chat`;
    $('mi-passkey').href = `${FRONT}/crew#i=${STAGE_ID}.${INVITE}`;
    $('mi-nostr').onclick = (e) => nostrGo(e.currentTarget);
    $('mi-later').onclick = () => { // the invite stays good: open the link again to say yes
      INVITE = null;
      try { sessionStorage.removeItem('nutpub-mod-invite'); } catch {}
      $('mod-invite').hidden = true;
    };
  } else {
    $('mi-later').textContent = 'Close';
    $('mi-later').onclick = () => { $('mod-invite').hidden = true; };
    INVITE = null;
    try { sessionStorage.removeItem('nutpub-mod-invite'); } catch {}
    $('mi-chip').hidden = $('mi-btns').hidden = $('mi-fine').hidden = true;
    $('mi-head').textContent = 'This invite has gone';
    $('mi-say').textContent = `This invite has been used or has run out: ask ${artist} for a new one.`;
  }
}
// Fans: "I'm a mod", quietly under the chat: a passkey mod's way back in (thenutpub.com/crew, then straight back here).
if (STAGE_ID) $('im-mod-link').href = `${FRONT}/crew#in=${STAGE_ID}`;
nostrLine({});
if (connected()) whoAmI(pass).then(nostrLine);
else extension().then(async (n) => { if (n) nostrLine(await whoAmI(pass)); });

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
  }
  render();
  chat(now);
}
render();
tidyKeys();
document.body.classList.add('ready'); // the page shows once it knows what to show (no flash of Doors before the ticket)
tick().catch(() => {}).finally(nextTick);
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick().catch(() => {}).finally(nextTick); });
