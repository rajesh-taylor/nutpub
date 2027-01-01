// The viewer page: the set, 10 seconds at a time. Each piece's sound is bought just before it plays (NUT-24:
// a 402, paid in the same request from this browser's own wallet); its picture comes with it. Stop paying and it
// stops at once. "Free, with tips" shows play without a 402. The tip button is a 402 of its own.
import { seedText, userIdOf, opens, blindFor } from './ticket.js';
import { kept } from './paying.js';
import { linkOf, passHere, takeLink, isTicket } from './two-tickets.js';
import { keptMe } from './kept-ticket.js';
import { warm, openSealed } from './passkey.js';
import { WATCH, ask, PLAYER, $, AS, TICKET_VIEW, T, sats, KEEP, NOSTR_MOD, TOP_UP, say, CLOSING_VIEW, FRONT, STAGE_ID } from './viewer/base.js';
import { rate, inFiat, fiat, reads, moneyStart1, moneyStart2 } from './viewer/money.js';
import { todoTip, todoDraw, todoMark, judgeBoxStart1, judgeBoxStart2, judgeBoxStart3, judgeBoxStart4 } from './viewer/judge-box.js';
import { inReplay, liveFees, unlockAudio, playing, readyLive, pays, stop, play, nextPiece, playerStart1, playerStart2, playerStart3 } from './viewer/player.js';
import { nutzapButton, tip, tipsStart1, tipsStart2 } from './viewer/tips.js';
import { qrOpen, myDoor, split, receipt, walletLinks, WALLET_CARDS, HOLD, PASSKEYS, keepSkipped, keepTried, GIG3, doorWord, shortDay, venueName, doorQr, ticketTab, withTicket, pint, tidyKeys, ticketStart1, ticketStart2, ticketStart3, ticketStart4 } from './viewer/ticket.js';
import { sayBox, ownLine, lastMsg, chat, chatStart1, chatStart2 } from './viewer/chat.js';
import { nostrStart } from './viewer/nostr-sign-in.js';
import { received, W } from './viewer/received.js';
import { nightWords, todayWord, isFree, nightIsOver } from './ticketview.js';
import { wallet, balance, fill, paidFetch, refusal, trouble, walletStart, resumePaying } from './viewer/wallet.js';
import { body, tab, showTab, layoutStart1, layoutStart2, layoutStart3 } from './viewer/layout.js';
import { cardHere, cardTicketBox, refundSaid, refundLine, cardStart1, cardStart2 } from './viewer/card.js';
import { countdown } from './viewer/countdown.js';
import { tippedIs, countIs, noteOut, wholeSays, liveNow } from './viewer/watch.js';
import { again } from './viewer/again.js';
import { byTheMinute, otherCounts, whereTo, lendsTo } from './viewer/who.js';
import { nightKey, stakeIn } from './left.js';
import { sellsBoth, wholeLeft, wholeHeard } from './ways.js';
import { waiting } from './viewer/waiting.js';
import { atDoor } from './viewer/atdoor.js';
import { forgetHere } from './demo.js';
import { replayLines, replayStart } from './viewer/replay.js';
import { hostIs } from './badges.js';

// ---- Settings, words and formats (viewer/base.js)

// The NutPub, looking in (np01, server/landlord.js): opened from its own list (…#landlord=<code>), the code taken out of the address and
// traded once for this gig's sign-in, kept for this tab. It watches free, as a mod does, and is never one. Its tools: viewer/house.js.
const HOUSE_KEY = 'nutpub-house';
let HOUSE = null; // { token, stopped, down, quiet }
if (top === self) {
  const code = new URLSearchParams(location.hash.slice(1)).get('landlord');
  let token = '';
  if (code) {
    history.replaceState(null, '', location.pathname + location.search);
    token = (await fetch('/api/landlord/gig', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) }).then((r) => r.json()).catch(() => ({}))).token || '';
    try { sessionStorage.setItem(HOUSE_KEY, token); } catch {}
    if (!token) { location.replace(STAGE_ID ? `${FRONT}/landlord` : '/landlord'); await new Promise(() => {}); } // run out, or used: back to the list for another
  } else { try { token = sessionStorage.getItem(HOUSE_KEY) || ''; } catch {} }
  if (token) {
    const r = await fetch('/api/landlord/gig', { headers: { 'X-Landlord': token } }).catch(() => null);
    if (r?.ok) HOUSE = { token, ...(await r.json()) };
    else if (r?.status === 403) { try { sessionStorage.removeItem(HOUSE_KEY); } catch {} }
  }
}
// A moderator's link (…#mod=<key>): kept in this browser, then taken out of the address bar so it isn't passed on by
// mistake. The key only moderates: the stream before it opens (free), links, delete, slow mode.
let MOD_KEY = null;
try {
  MOD_KEY = new URLSearchParams(location.hash.slice(1)).get('mod') || localStorage.getItem('nutpub-mod');
  if (HOUSE) MOD_KEY = null; // the NutPub's tools are its own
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
const modH = () => (HOUSE ? { 'X-Pass': pass, 'X-Landlord': HOUSE.token } : MOD ? { 'X-Pass': pass, ...(MOD_KEY ? { 'X-Mod': MOD_KEY } : {}) } : {});
const seesFree = () => !!(MOD || HOUSE); // nothing to pay, before its start time too, and no page of a fan's to be sent to
// ---- Settings, words and formats (viewer/base.js)
// ---- ₿ / £ / $ / € (viewer/money.js)
moneyStart1();

// The first questions (se24, session 75): asked again until answered, so a dropped signal never leaves a blank page.
// The mint's address comes with the gig, so a slow mint holds nothing up here: only the wallet waits for it.
const SHOW_INFO = await ask('/api/show').then((r) => r.json());
// A demo's show (dg01e2; viewer/try.js), or null: every other gig. No Stripe form on one: its card is the demo's own.
const TRY = SHOW_INFO.demo ? await import('./viewer/try.js') : null;
const testMoney = !!SHOW_INFO.testMoney; // a price that isn't real yet: Demo, once, on the page (fr01)
const asDemo = !!SHOW_INFO.asDemo; // an invited stage's paid gig (fr01): its ticket says Demo over the code
const demoCard = !!(TRY && SHOW_INFO.demoCard); // the new show page's; an invited stage's comes with cardTips (cardtip.js)
if (TRY && top === self && location.hash === '#new') { forgetHere(); history.replaceState(null, '', location.pathname + location.search); } // by the minute there's no ticket page first (dg01f)
if (TRY) { SHOW_INFO.cardTips = null; await fetch('/api/try/show', { method: 'POST' }).catch(() => {}); } // its chat from the start
const { mint, show, photo: showPhoto, photos: showPhotos = {}, shelf: showShelf = [], roles: photoRoles = {}, pictures, bare = false, colours = null, nutzap: zapTo = null, judge = false, gig: judgeGig = null, cues = [], cardTips: cardTipsOn = null, cardTickets: cardTicketsOn = null, refunds: refundPolicy = null } = SHOW_INFO;
const health = { mint };
document.title = `${show.artist || show.title || 'The show'} · The NutPub`;
hostIs(show); // a meetup's host has a mic by their name, not a plectrum
$('billing').textContent = show.title;
const free = show.stream.mode === 'free';
const online = show.stream.mode === 'ticket';
const film = SHOW_INFO.film !== false; // a film stands in until there's a stream: a Demo's. Not where an artist sells for real (sp01b; server/live.js filmPlays)
let byMinute = false; // the new show page, paid for as it plays (dg01f): known once this browser's ticket is, below (sp01)
document.body.classList.toggle('no-comments', show.comments === false);
document.body.dataset.rows = [5, 10].includes(show.chatRows) ? show.chatRows : 3; // the chat over the picture: the newest few, the artist's pick // tips stay; the words go // watching from home needs a Watch online ticket (or a venue ticket)
// A stream-only gig (no venue tickets): the show's link opens the home view.
// The setup page's phone (view=ticket) follows the same rule, and turns back when venue tickets are switched on again.
const homeOnly = !show.ticket.on && show.stream.mode !== 'off';
// Session 74: once the page moves on, nothing more runs here (it had made a fan pass for nothing, then thrown as it went).
// A ticket link goes along: the page it moves to takes it, or asks (session fx03). So does what the address asks for: ?live, and ?new or ?old.
const HERE = new URLSearchParams(location.search);
const moveTo = (to) => {
  const [path, q = ''] = to.split('?');
  const along = [...q.split('&'), ...['new', 'old', ...(path === '/ticket' ? [] : ['live'])].filter((k) => HERE.has(k))].filter(Boolean).join('&');
  location.replace(`${path}${along ? `?${along}` : ''}${linkOf(location.hash) ? location.hash : ''}`);
  return new Promise(() => {});
};
const pricesFirst = WATCH && !TICKET_VIEW && !PLAYER && !CLOSING_VIEW && sellsBoth(show); // the ticket page, unless they've bought (ww01): known below
if (AS === 'room' && homeOnly && !pricesFirst) await moveTo(`${location.pathname}?as=home${TICKET_VIEW ? '&view=ticket' : PLAYER ? '&view=player' : ''}`);
// A free room only night (wn15) has nothing to play or tip: fans belong on the ticket page, all night (a mod stays, for the chat).
if (isFree(show) && !seesFree() && !PLAYER) await moveTo('/ticket');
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

// UK time now, as "YYYY-MM-DDTHH:MM", to compare with the show's date and times.
const ukNow = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
};
// ---- This phone's pass: what paid pieces are recorded against. Kept in this browser.
// A saved ticket link (…#ticket=<pass>): this browser takes that pass, ticket and all. After the #, so it never reaches a server log.
// Read before the # is cleared (bt01: the seed was read after, so a venue ticket's link brought no door QR).
// Another ticket is here already: the ticket page asks first, and keeps both (two-tickets.js).
const linked = linkOf(location.hash);
const fromLink = linked?.pass || null;
if (linked) {
  const mine = passHere(KEEP);
  if (mine && mine !== linked.pass && await isTicket(mine, ask, KEEP ? null : keptMe(mine))) await moveTo(`/ticket${AS === 'home' ? '?as=home' : ''}`);
  takeLink(linked, KEEP, false);
}
if (/^#ticket=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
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
const addSpent = (n) => { spentHere += n; toward += n; }; // the player (viewer/player.js) adds to it
let toward = 0; // of it, what counts towards the whole show, on a gig that sells both ways (ww01)
const wholeToPay = () => wholeLeft(show, toward);
let tippedHere = 0; // this browser's tips, all of them (the server keeps the total)
let ticketHere = 0; // what this browser's ticket cost: it counts as support too
let resumeAt = 0; // this pass's first unpaid piece
let liveSpentSoFar = 0;
let clip = 0; // how many ten seconds the set has
// The new page (sp01) asks what this browser holds beside it, so it's known before anything is drawn.
const doorHere = () => (WATCH && !TICKET_VIEW ? ask('/api/door/me', { headers: { 'X-Pass': pass } }).then((r) => r.json()).catch(() => ({})) : null);
let doorAsked = doorHere();
const me = await ask('/api/pass/me', { headers: { 'X-Pass': pass } });
const gonePass = me.status === 403 ? pass : null; // the server doesn't know it: its ticket's passkeys go (tidyKeys)
if (me.status === 403) { pass = await getPass(true); doorAsked = doorHere(); }
// Session 73: the stage asked now, beside the questions below, not after them (one round trip less before the page
// knows doors, open or on). The pass is final here; nothing below changes it before firstStage.
const stageFor = (p) => ask('/api/stage', { headers: { 'X-Pass': p } }).then((r) => r.json()).catch(() => ({}));
let stageAsked = stageFor(pass);
// A Nostr mod's browser: this pass signed in with their npub. Asked only where one has been before (NOSTR_MOD).
let nostrModHere = false;
try { nostrModHere = !!localStorage.getItem(NOSTR_MOD); } catch {}
if (!MOD && !HOUSE && nostrModHere && (top === self || PLAYER)) {
  const r = await fetch('/api/mod/me', { headers: { 'X-Pass': pass } }).catch(() => null);
  if (r?.ok) MOD = await r.json();
  else if (r?.status === 403) { try { localStorage.removeItem(NOSTR_MOD); } catch {} }
}
if (MOD) { INVITE = null; try { sessionStorage.removeItem('nutpub-mod-invite'); sessionStorage.removeItem('nutpub-mod-again'); } catch {} } // a mod already
else ({ spent: spentHere = 0, next: resumeAt = 0, live: liveSpentSoFar = 0, tipped: tippedHere = 0, pieces: clip = 0 } = await me.json());
spentHere += liveSpentSoFar;
// The new page (sp01): a ticket, to the room or to watch online, plays the show, so its holder is never counted by the minute; and
// whoever belongs on another page goes there.
const otherKeep = AS === 'home' ? '' : '-home';
const otherTicket = async () => { const p = passHere(otherKeep); return !!p && isTicket(p, ask, otherKeep ? null : keptMe(p)); };
const belongs = async (mine, s) => {
  const about = { as: AS, show, ticket: !!mine.ticket, mod: seesFree() };
  const [here, there] = [KEEP, otherKeep].map((k) => (kept(`nutpub${k}`).some((e) => e.what === 'replay') ? 3 : stakeIn(k, nightKey(show)))); // a payment for the replay with no answer yet: it's finished there first
  return whereTo({ ...about, here, there, stage: s.stage, live: !!s.live, today: ukNow().slice(0, 10), other: otherCounts(about) && await otherTicket(), framed: top !== self });
};
const goTo = (to) => moveTo(to === 'ticket' ? `/ticket${AS === 'home' ? '?as=home' : ''}` : `${location.pathname}${to === 'home' ? '?as=home' : ''}`);
if (doorAsked) {
  const [mine, now] = await Promise.all([doorAsked, stageAsked]);
  byMinute = byTheMinute({ show, ticket: mine.ticket, mod: seesFree() });
  toward = mine.paid || 0;
  const to = TRY || PLAYER || CLOSING_VIEW ? '' : (await belongs(mine, now)) || (AS === 'room' && homeOnly && pricesFirst ? 'home' : '');
  if (to) await goTo(to);
  // The night's over, and sats are left on this side, but what was paid to watch is on the other one: the replay goes by that pass (ty01b).
  const p = WATCH && !TRY && !PLAYER && !CLOSING_VIEW && !seesFree() && now.stage === 'closed' && now.replay ? passHere(otherKeep) : null;
  const there = p && p !== pass ? await stageFor(p) : null;
  if (lendsTo(now.replay, there?.replay)) {
    pass = p;
    [doorAsked, stageAsked] = [doorHere(), there];
    ({ spent: spentHere = 0, next: resumeAt = 0, live: liveSpentSoFar = 0, tipped: tippedHere = 0 } = await ask('/api/pass/me', { headers: { 'X-Pass': pass } }).then((r) => r.json()).catch(() => ({})));
    spentHere += liveSpentSoFar;
    toward = (await doorAsked)?.paid || 0;
  }
}
// ---- The player (viewer/player.js)
playerStart1();
// What this browser has given tonight: minutes watched and tips. A free stream says so, and asks for a tip.
const meter = () => {
  if (WATCH) { tippedIs(tippedHere, cardHere); if (byMinute) countIs(spentHere + liveFees, liveFees); }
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

// ---- The wallet (viewer/wallet.js)
walletStart();
// ---- The player (viewer/player.js)
playerStart2();

// ---- Live: when the artist's stream is coming in (the live light), Play plays it instead of the recorded set.
// HLS through hls.js (iPhone Safari 17.1+ too), loaded only once a stream is on. Stream plays nothing without a token,
// and each 402 paid buys a token that outlasts the next payment: stop paying and the picture stops. hls.js puts the
// newest token in every playlist request; the segments' links come with their own signature.
let liveOn = false;
let dropped = false; // it was on, and isn't: nothing to play until it's back, where no film stands in
let stopped = false; // stopped by the NutPub (np01): nothing plays, a film neither, until it's put back
function liveIs(now, over, off = false) {
  const was = stopped;
  stopped = !!off && show.stream.mode !== 'off';
  dropped = !now && !over && (stopped || (!film && (liveOn || dropped)));
  liveOn = now;
  if (dropped && (!playing || stopped)) say(T.liveEnded, false, Infinity);
  else if ((now || over || (was && !stopped)) && $('status').textContent === T.liveEnded) say('');
}
let nightOver = false; // End night pressed (takeStage): the date line stops saying when it starts (session 51, the replay page)
// ---- The player (viewer/player.js)
playerStart3();
// ---- Tips (viewer/tips.js)
tipsStart1();
// ---- Tips (viewer/tips.js)
tipsStart2();

// ---- The night: the door, the welcome and the free drink, the stage (doors, open, on, closed), the live chat.
// ---- The page's layout (viewer/layout.js)
layoutStart1();
// ---- The judges' to-do box (viewer/judge-box.js)
judgeBoxStart3();
layoutStart2();
// ---- By card (viewer/card.js)
cardStart1();
layoutStart3();
// The words that come from the setup page: redrawn whenever it saves (the demo changes prices live).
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
  const live = !nightOver && !stopped && (liveOn || stage === 'on');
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
let door = TICKET_VIEW ? {} : await myDoor(doorAsked);
const setDoor = (d) => { door = d; }; // a ticket by card (viewer/card.js) sets it too
if (door.refunded) refundSaid(door.refunded); // a card ticket the artist refunded in Stripe (session 81)
ticketHere = door.ticketSats || 0;
meter();
// The server's stage: doors, open, on, closed. 'open' is still the doors in the room (the phone is the ticket until
// Start show), but at home the stream is public: before it, a countdown and no picture.
let opened = false;
let opensAt = null;
let skew = 0; // the server's clock less this phone's, so every countdown ends together
function takeStage(s) {
  if (TRY) { opened = true; return 'on'; } // weeks away, and on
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
liveIs(!!firstStage.live && (opened || seesFree()), nightOver, firstStage.stopped); // a sound check before the start time is live only for the mods
whenLine();
priceLine();
readyLive();
// ---- The ticket (viewer/ticket.js)
ticketStart2();

function render() {
  const room = AS === 'room';
  const ticket = !!door.ticket;
  const closed = (stage === 'closed' && !TICKET_VIEW) || CLOSING_VIEW;
  const been = closed || (!TICKET_VIEW && nightIsOver(show, stage, ukNow())); // no ticket is sold for a night that has been
  const s = split();
  body.dataset.stage = stage;
  // Full picture with the chat over it: the room once the set plays, and always at home.
  // The door check: late, after Start show, the QR comes first, then the set.
  const doorCheck = !!(show.ticket.on && show.door?.on);
  // A Bar collab's drink (session 85c): on the door QR once the door lets them in (viewer/ticket.js withTicket).
  const drinkHeld = room && ticket && !closed && !TICKET_VIEW && !!door.drink;
  // One screen: no drink card of its own and no full-window room view: the drink and the door live on the Ticket tab.
  const after = WATCH && closed && !CLOSING_VIEW; // the new page after End night: the last screen, with a replay or without (again.js)
  $('closing').hidden = !closed || after;
  $('door').hidden = been || !room || !show.ticket.on || ticket;
  $('inside').hidden = closed || !room || !ticket;
  $('drink-open').hidden = !drinkHeld || !!door.drink?.poured;
  // Bought ahead of the night: the page is only the confirmation (the photo, the receipt, the link). The tips, goals,
  // chat and wallet come on the gig day, or as soon as the stream or the show is on.
  const confirmed = !WATCH && ticket && !closed && !TICKET_VIEW && top === self && stage === 'doors' && !liveOn && show.date !== ukNow().slice(0, 10);
  body.classList.toggle('confirmed', confirmed);
  $('save-ticket').hidden = !confirmed;
  if (confirmed) receipt();
  walletLinks(WALLET_CARDS && room && doorCheck && door.ticketKind === 'room' && !closed && !TICKET_VIEW && !door.checkedAt && door.mine);
  body.classList.toggle('as-demo', testMoney && !TRY); // Demo, once, on the picture (fr01)
  body.classList.toggle('inside-doors', !$('inside').hidden);
  $('player').hidden = closed && !replaying() && !after;
  replayLines(closed);
  if (WATCH) again(after);
  $('money').hidden = (closed && !after) || (room && !ticket);
  // One screen: the chat is open whenever the night is.
  $('chat').hidden = closed && !(after && replaying() && (replay.free || replay.bought || ticket)); // the replay's comments: for whoever paid (Rajesh, 30 Dec; server/rules.js chatIsHushed)
  // At home the set plays whenever you press play (the clip, on a loop); in the room it waits for Start show.
  const there = !stopped && (film || liveOn || (playing && body.classList.contains('live-video'))); // a short gap in the stream: the player decides (playLive)
  const live = replaying() || (there && (AS === 'home' && !HOLD ? !closed && !confirmed && (opened || seesFree()) : stage === 'on' || (WATCH && liveOn))); // the new page plays the stream to a ticket holder from the moment it's on for everybody
  const counting = AS === 'home' && !closed && !confirmed && !opened && !TICKET_VIEW && !seesFree();
  $('countdown').hidden = !counting;
  body.classList.toggle('counting', counting);
  if (WATCH) { waiting({ closed, live }); atDoor({ held: room && ticket && doorCheck && door.ticketKind === 'room' && !closed }); } else countdown();
  // No stream (gig 3, at the venue): the photo and a line on it, no player (Rajesh 15 Nov, late).
  const noStream = show.stream.mode === 'off';
  body.classList.toggle('no-stream', noStream);
  $('doors-sign').hidden = noStream ? closed : (AS === 'home' && !HOLD) || stage !== 'doors';
  body.classList.toggle('hold-doors', HOLD);
  $('doors-sign').textContent = !noStream || stage === 'doors' ? 'Doors · chat open' : 'On stage now · at the venue only';
  $('live-badge').hidden = stopped || (stage !== 'on' && !liveOn);
  body.classList.toggle('stream-stopped', stopped); // no Play at all (np01)
  $('budget-box').hidden = !liveOn || !pays();
  $('live-badge').classList.toggle('on-air', liveOn); // the live light: glows while the artist's stream comes in
  // At home the whole ticket is a button beside the tips (board 2); the ticket box stays for the phone.
  $('whole').hidden = AS !== 'home' || !online || !show.online?.price || ticket || been || stopped || seesFree(); // a mod watches free (session 57)
  $('whole').textContent = `Watch online · ${sats(show.online?.price)}`;
  $('whole-card').hidden = true; // the old placeholder, never shown since card tickets work (83): only Pay by card's spot
  $('price-box').hidden = !pays();
  $('play').disabled = $('big-play').disabled = !live;
  if (!live && playing) stop();

  // At the door: the room's ticket; at home, the whole set.
  if (!ticket) {
    $('door-title').textContent = room ? 'Venue ticket' : 'Watch online';
    $('ticket-note').textContent = room ? '' : free ? 'Or watch free, with tips.' : 'Or press play and pay as you watch.'; // the ticket page has only its buttons
    $('buy').textContent = room ? `Venue ticket · ${sats(s.total)}` : `Pay ${sats(show.online?.price || 0)}`;
    if (isFree(show)) { $('door').hidden = true; $('buy').textContent = ''; } // a mod's page: no ticket to pay for (wn15)
    if (room && door.soldOut) { $('buy').textContent = 'Sold out'; $('buy').disabled = true; }
    $('door-home').hidden = !room || show.stream.mode === 'off';
    $('door-home').href = `${location.pathname}?as=home`;
    $('at-home-line').textContent = free ? 'The stream is free, with tips.' : show.stream.mode === 'ticket' ? 'One price for the whole show.' : 'Pay only for the minutes you watch.';
  } else $('door-home').hidden = true;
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
  if (tab === null) showTab(WATCH ? (byMinute && innerWidth < 760 ? 'wallet' : 'chat') : TICKET_VIEW || confirmed || keepOn || (room && (!ticket || (passOn && !door.checkedAt))) ? 'ticket' : 'chat'); // by the minute, on a phone: what it costs is the first thing seen, and Add sats the first press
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
    $('door-kicker').textContent = [asDemo && 'Demo', show.date === ukNow().slice(0, 10) ? todayWord(show) : shortDay(show.date && `${show.date}T12:00:00Z`), show.streams && `starts ${show.streams}`].filter(Boolean).join(' · ');
    $('door-artist-big').textContent = show.artist || '';
    $('door-venue').textContent = venueName();
  }
  if (passOn) {
    const inRoom = !!door.checkedAt;
    // In, with a Bar collab's drink to come (session 85c): the same QR stays, now for the bar.
    const night = nightWords(show, { drink: door.drink });
    const forBar = inRoom && !!door.drink && !door.drink.poured;
    $('door-show').hidden = inRoom && !forBar;
    $('door-show').textContent = forBar ? 'Show at the bar' : 'Show at the door';
    $('door-pass').classList.toggle('for-bar', forBar);
    $('door-pass-title').textContent = night ? night.title : inRoom ? 'You’re in' : 'Your ticket';
    $('door-pass-note').textContent = night ? night.line : inRoom ? '· enjoy the night' : userIdOf(pass, KEEP) && !seedText(pass, KEEP) ? '· sealed to your passkey' : '';
    doorQr();
    // Scanned while the QR is open: it says so, then closes by itself (with the drink's line, if it's said at the door).
    if (inRoom && !$('door-screen').hidden && $('door-in').hidden && !$('door-screen').classList.contains('for-bar')) {
      $('door-in').hidden = false; $('door-qf').hidden = $('door-note').hidden = true;
      $('door-small').textContent = night && !door.drink.poured ? `${night.title} ${night.line}` : 'Enjoy the night.'; $('door-small').classList.remove('door-url');
      setTimeout(() => { $('door-screen').hidden = true; }, night ? 6000 : 3000);
    }
  }

  $('at-home').hidden = $('door').hidden || $('door-home').hidden;
  ticketTab({ room, ticket, closed, s, confirmed });
  todoReady = true;
  todoDraw();
}
// ---- The ticket (viewer/ticket.js)
// ---- The judges' to-do box (viewer/judge-box.js)
judgeBoxStart4();
// ---- The replay and the strip at the top (viewer/replay.js)
replayStart();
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
  const due = door.ticket ? 0 : AS === 'room' ? s.total : show.online?.price || 0;
  const have = await wallet.balance();
  if (have < due && health.mint.test) {
    // On the test mint, short at the door: fill up by itself and carry on.
    say('Adding test sats…');
    const { id } = await wallet.topup(TOP_UP);
    for (let i = 0; i < 30 && !(await wallet.topupDone(id)); i += 1) await new Promise((r) => setTimeout(r, 1000));
  } else if (have < due) { $('door-topup').hidden = false; return say(`You need ${sats(due)} and have ${sats(have)}.`); }
  $('buy').disabled = true;
  say(AS === 'home' ? 'Paying for your ticket…' : 'Paying at the door…'); // Rajesh 19 Nov: not 'at the door' at home
  let line = '';
  try {
    // A venue ticket: made on this phone, only its blinded copy goes with the 402 (ticket.js).
    let res = door.ticket ? null : await paidFetch({ what: 'ticket', url: `/api/door/ticket${AS === 'home' ? '?as=home' : ''}`, most: due, keep: AS === 'home' ? {} : { 'X-Blind': await blindFor(pass, KEEP) } });
    if (res && !res.ok) throw new Error(await refusal(res));
    say('');
    // Payment received (session 82): what was paid, in sats, as on the button.
    line = AS === 'home' ? W.online(sats(show.online?.price || 0)) : W.venue(sats(s.total), false, show.artist);
  } catch (e) {
    say(''); // 'Paying…' goes
    trouble(e);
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
  // The phone only needs its door state while the door hasn't scanned it, or, with a Bar collab, until its drink's poured.
  const waiting = (show.door?.on && door.ticketKind === 'room' && !door.checkedAt) || (!!door.bar && !!door.checkedAt && !door.drink?.poured);
  const now = await fetch(`/api/tick?after=${lastMsg}${shownAt ? `&shown=${encodeURIComponent(shownAt)}` : ''}${waiting ? '&door=1' : ''}${MOD ? '&mod=1' : ''}${HOUSE ? '&house=1' : ''}`,
    { headers: { 'X-Pass': pass, ...modH() } }).then((r) => r.json());
  if (MOD && now.mod === false) { // removed by the artist (or the 12 words' lock-out): signed out at once
    try { localStorage.removeItem('nutpub-mod'); localStorage.removeItem(NOSTR_MOD); sessionStorage.removeItem('nutpub-mod-again'); } catch {}
    location.reload();
    return;
  }
  if (shownAt && now.show) { Object.assign(show, now.show); hostIs(show); words(); }
  shownAt = now.updated;
  tickEvery = TRY ? 1.5 : now.every || 2;
  const next = takeStage(now);
  const was = liveOn;
  liveIs(!!now.live && (opened || seesFree()), nightOver, now.stopped);
  if (was !== liveOn) liveNow();
  if (HOUSE && now.house === false) { try { sessionStorage.removeItem(HOUSE_KEY); } catch {} location.replace(STAGE_ID ? `${FRONT}/landlord` : '/landlord'); return; } // twelve hours are up, or signed out: back to its list
  if (HOUSE) houseSees?.(now.stopped);
  whenLine();
  priceLine();
  readyLive();
  stage = next;
  whenLine(); // the Live chip follows the stage at once
  if (now.door) {
    const pouredBefore = door.drink?.poured;
    door = await withTicket({ ...door, ...now.door });
    if (door.drink?.poured && !pouredBefore) pint(); // the bar just poured it: this phone found its pour in the list
  }
  replay = now.replay || null;
  if (stage === 'closed' && playing && !(replaying() && inReplay)) stop(''); // the night is over: nobody goes on paying for a hidden player
  if (!replaying()) replaySynced = false; // opened again: asked again after the next End night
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
    // The goodbye (bt01, Rajesh 9 Dec): sats home first, then thanks, signed by the artist. No 7-day line, no "forget".
    // Rajesh 9 Dec: the amount big (Bebas), as only the fan sees this screen, and large enough on a TV at home.
    const amt = Object.assign(document.createElement('b'), { className: 'amt', textContent: sats(left) });
    $('change').replaceChildren(...(left ? ['You have ', amt, ' left in this browser. Move them to your own wallet: this browser lets them go after 7 days.']
      : had ? ['✓ Your sats are now in your own wallet.'] : []));
    $('change').classList.toggle('all-done', !left && had);
    $('take-home').hidden = !left;
    $('goodbye').hidden = !!left; // a fan with sats reads only about their sats (Rajesh 18 Nov)
    $('sign').textContent = show.artist || '';
  }
  render();
  chat(now);
}
render();
let houseSees = null;
if (HOUSE) import('./viewer/house.js').then((h) => { houseSees = h.sees; h.start(); }); // never awaited: it uses this page
cardStart2();
tidyKeys();
if (!TICKET_VIEW && !PLAYER) resumePaying(); // a payment the signal cut off: sent again (paying.js)
TRY?.start({ play: () => { nextPiece(0); play(); }, box: sayBox, mine: ownLine, waits: noteOut });
$('w-standing')?.remove(); // the server's picture of this page, there until now (server/standing.js)
document.body.classList.add('ready'); // the page shows once it knows what to show (no flash of Doors before the ticket)
tick().catch(() => {}).finally(nextTick);
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick().catch(() => {}).finally(nextTick); });
// Both ways on sale (ww01): the minutes have come to the whole show's price, or it was bought in another tab. Whoever watches is a
// ticket's holder from here on: nothing stops, and nothing more is paid. This browser's other tabs hear it too.
function wholeIsTheirs() {
  if (!byMinute) return;
  byMinute = false;
  door = { ...door, ticket: true, ticketKind: 'home' };
  wholeSays();
  render();
  wholeHeard(KEEP);
}
// The minutes may have come to it: the server's word.
const wholeYet = async () => { if (sellsBoth(show) && (await myDoor()).ticket) wholeIsTheirs(); };
// A ticket that came in another tab while this one counts by the minute (sp01): nothing more is paid here, and the page is the ticket's.
if (byMinute && !TRY) {
  let asking = false;
  const ticketCame = async () => {
    if (asking || document.body.dataset.gone || !byMinute) return;
    asking = true;
    try {
      const mine = await fetch('/api/door/me', { headers: { 'X-Pass': pass } }).then((r) => r.json());
      if (mine.ticket && sellsBoth(show)) { asking = false; return wholeIsTheirs(); }
      const to = mine.ticket ? 'here' : await belongs(mine, { stage: nightOver ? 'closed' : opened ? 'on' : 'doors', live: liveOn }); // over: the last screen stays, where it went to the ticket page, Ended (ty01b)
      if (to) { document.body.dataset.gone = '1'; if (playing) stop(''); if (to === 'here') location.reload(); else goTo(to); }
    } catch {}
    asking = false;
  };
  addEventListener('storage', (e) => { if (/^nutpub-(pass|ticket)/.test(e.key || '')) ticketCame(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) ticketCame(); });
}

export { otherKeep, toward, wholeToPay, wholeIsTheirs, wholeYet, HOUSE, HOUSE_KEY, seesFree, stopped, TRY, asDemo, testMoney, byMinute, demoCard, health, show, pass, modH, colours, showPhoto, showPhotos, showShelf, photoRoles, pictures, bare, meter, tick, render, door, setDoor, nightOver, ukNow, cardTipsOn, cardTicketsOn, refundPolicy, opensAt, skew, replay, replaying, tipped, MOD, opened, stage, free, tippedHere, judge, todoReady, words, me, INVITE, noInvite, liveSpentSoFar, resumeAt, liveOn, film, dropped, online, freeUntil, freeLeft, setReplay, setFreeUntil, addSpent, cues, clip, judgeGig, spentHere, ticketHere, gonePass, zapTo };
