// The ticket page (session 85, board tp01; drawn in session 84): a fan weeks before the gig sees the poster, the price
// and two ways to pay, and after paying, their ticket. The gig's link opens it until the show is live; then the same
// link opens the player page (server/app.js ticketFirst), where the ticket is the same one: this page keeps it under
// the same names in this browser (the pass, the venue ticket's 32 bytes, the card payment's id) as the player page.
// Paying in Bitcoin fills this browser's own wallet from any Lightning or Cashu wallet with the price, then pays the
// ticket's 402 from it at once; nothing waits on the fan but their own wallet. Paying by card is session 80's: Stripe's
// own form, the money straight to the artist's Stripe, the NutPub asking Stripe before giving the ticket.
import { placeOf, clock, UK, withUK, dayLong, dayShort, timesLine, whenShort, kindOf, priceOf, pounds, satsText, inTicket, homeLine, viewOf, waysOf, passkeyName, walletsFor, mapLink, feeLine, btcRefusal, nightOf, nightWords, atClock, btcLine, ticketSteps, bothKinds, chipsOf, icsOf, isFree, FREE_WORDS, expectOf, freeAfter, NO_SIGNAL_TICKET, nightIsOver, ukTime, calledNotice, insideWords, shotOf, todayWord, SHOW_AT } from './ticketview.js';
import { shortY } from '../server/blind.js';
import { received, W } from './viewer/received.js';
import { seedFor, keepSeed, keepSealed, toOpen, opens, blindFor, signedTicket, doorLink } from './ticket.js';
import { NO_KEEPER } from './passkey-plain.js';
import { passkeysWork, makePasskey, checkPasskey, openSealed, keepHandle, warm } from './passkey.js';
import { stepAt, STEP } from '../server/totp.js';
import { refundLine } from '../server/refund-line.js';
import { frameSay, frameRun } from './qframe.js';
import { keepMe, keptMe, keptSkew, dropMe } from './kept-ticket.js';
import { keepPage, dropPage, freshen, wasKept } from './keep-page.js';

const $ = (id) => document.getElementById(id);
const body = document.body;
const PREVIEW = top !== self; // Plan gig's phone: what a new fan sees, nothing to press
const PHONE = matchMedia('(max-width: 760px)');
const SIDEWAYS = matchMedia('(min-width: 761px) and (max-height: 500px) and (pointer: coarse)'); // a phone held sideways (tp09): the same page as upright, never a QR to scan with itself
const onPhone = () => PHONE.matches || SIDEWAYS.matches;
const say = (text) => { $('status').textContent = text || ''; };
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

// The first questions, asked again until answered (se24, as the player page's): pub Wi-Fi drops.
let missing = 0;
let offline = false; // this ticket is the kept one: the site hasn't answered
function showSignal() {
  $('no-signal').hidden = !missing || offline; // a ticket that works says so under its QR, where the fan looks (Rajesh, 20 Dec)
}
async function ask(url, opts) {
  let missed = false;
  for (let i = 0; ; i += 1) {
    let r = null;
    try { r = await fetch(url, opts); } catch {}
    if (r && r.status < 500) { if (missed) { missing -= 1; showSignal(); } return r; }
    if (!missed) { missed = true; missing += 1; showSignal(); }
    await wait(([1, 2, 4, 8][i] ?? 15) * 1000);
  }
}
const post = (path, data, headers = {}) => fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(data) })
  .then(async (r) => ({ ok: r.ok, ...(await r.json().catch(() => ({}))) }));
// UK time now, "YYYY-MM-DDTHH:MM", as the player page compares with the gig's date and times.
const ukNow = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
};

// The page arrives filled in (server/app.js ticketPage, session 85b): the gig and the stage's step inside it, so the
// poster shows at once. The mint's address (only for Pay in Bitcoin) is asked for meanwhile, never waited on.
let first = null;
try { first = JSON.parse($('tp-first')?.textContent || 'null'); } catch {}
const healthP = ask('/api/health').then((r) => r.json());
const [info, firstStage] = first?.info ? [first.info, first.stage || {}] : await Promise.all([
  ask('/api/show').then((r) => r.json()),
  ask('/api/stage').then((r) => r.json()).catch(() => ({})),
]);
const { show, cardTips: stripeInfo = null, cardTickets: cardInfo = null, refunds = null, walletCards = {}, path = '/' } = info;
// A moderator's link (#mod=… or #invite=…): the player page, where mods work (?live always opens it).
if (/(^|[#&])(mod|invite)=/.test(location.hash)) { location.replace(`${path}?live${location.hash}`); await new Promise(() => {}); }

const AS = new URLSearchParams(location.search).get('as') === 'home' ? 'home' : 'room';
const kind = kindOf(show, AS);
const KEEP = kind === 'home' ? '-home' : '';
const { pence, sats } = priceOf(show, kind);
// A free ticket (wn15): one press, and not a word about money on the page. over: the night has been.
const FREE = kind === 'room' && isFree(show);
let over = FREE && nightIsOver(show, firstStage.stage, ukTime());
if (!FREE) healthP.then((h) => { $('tp-demo').hidden = !h?.mint?.test; }).catch(() => {}); // bt01: a demo says nothing is charged
// tp07: the choice In the room or Watch online, on a gig that sells both (Rajesh's call b, 8 Dec).
const BOTH = bothKinds(show);
// Postponed, cancelled or moved (mo36a; server/plans.js). OFF: nothing to get, and nothing to show at the door.
const called = info.called || null;
const OFF = ['postponed', 'cancelled'].includes(called?.state) ? called.state : '';
const cardOk = !!(stripeInfo && cardInfo && cardInfo[kind]);
const payable = PREVIEW || !!info.artistKey; // Plan gig's own phone always shows the price
// A Bar collab's drink is a surprise (Rajesh, session 85): no word of it on this page until the door lets the fan in
// (session 85c, nightOf): then, as the artist chose, at once or when they tell the room.
const place = placeOf(show);
const artist = show.artist || 'The artist';
let skew = wasKept() ? keptSkew() : firstStage.now ? firstStage.now - Date.now() : 0; // kept: the page's own clock is from then
document.title = `${show.artist || 'The gig'} · Tickets · The NutPub`;

// ---- This browser's pass: the same one the player page uses (nutpub-pass, or nutpub-pass-home for Watch online).
// A ticket's link (#ticket=<pass>&seed=…, the player page's Save ticket) brings it to this browser too.
const linked = new URLSearchParams(location.hash.slice(1));
if (/^[\w-]{8,128}$/.test(linked.get('ticket') || '')) {
  try { localStorage.setItem(`nutpub-pass${KEEP}`, linked.get('ticket')); } catch {}
  if (/^[\w-]{43}$/.test(linked.get('seed') || '')) keepSeed(linked.get('ticket'), linked.get('seed'), KEEP);
  history.replaceState(null, '', location.pathname + location.search);
}
let pass = null;
try { pass = PREVIEW ? null : localStorage.getItem(`nutpub-pass${KEEP}`); } catch {}
if (!/^[\w-]{8,128}$/.test(pass || '')) pass = null; // cut short or changed on the phone: as if there were none
const dropPass = () => { pass = null; try { localStorage.removeItem(`nutpub-pass${KEEP}`); } catch {} };
// A pass only once the fan presses Pay: looking at the page makes nothing.
async function ensurePass() {
  if (pass) return pass;
  pass = (await ask('/api/pass', { method: 'POST' }).then((r) => r.json())).pass;
  try { localStorage.setItem(`nutpub-pass${KEEP}`, pass); } catch {}
  return pass;
}
// What this browser holds: its ticket (the venue ticket unblinded here, for the door QR), a sealed one to open.
// No pass yet: nothing to ask (sold out comes inside the page). A pass the server doesn't know (403) is dropped: one
// question, not two (session 85b).
async function myDoor() {
  if (!pass) return { soldOut: !!first?.soldOut };
  // A room ticket opens with no signal (wn14e): this browser's last answer about it, until the site gives a new one.
  const kept = kind === 'room' && !PREVIEW ? keptMe(pass) : null;
  const me = { headers: { 'X-Pass': pass } };
  let r = kept ? await fetch('/api/door/me', { ...me, signal: AbortSignal.timeout(wasKept() ? 1500 : 4000) }).catch(() => null) : await ask('/api/door/me', me);
  let d = null;
  if (r?.status === 403) d = await r.json().catch(() => null);
  if (r?.status === 403 && (d?.error || !kept)) { dropPass(); dropMe(); return { soldOut: !!first?.soldOut }; }
  d = r?.ok ? await r.json().catch(() => null) : null;
  offline = !!kept && typeof d?.ticket !== 'boolean';
  d = offline ? kept : d || {};
  showSignal();
  if (d.ticketKind === 'room') {
    try { d.mine = await signedTicket(pass, d, KEEP); } catch { d.mine = null; }
    d.sealed = d.mine ? null : toOpen(pass, KEEP);
    d.night = nightOf({ show, door: d, short: d.mine ? shortY(d.mine.t.y) : null, now: ukNow() });
  }
  if (!offline && kind === 'room' && !PREVIEW) { if (d.ticketKind === 'room') keepMe(pass, d, d.mine ? shortY(d.mine.t.y) : null, skew); else dropMe(); }
  return d;
}
let door = await myDoor();
const QF = $('tk-qr').querySelector('.qf'); // the door QR's frame

// ---- The picture (tp09): the phone's or the laptop's, whichever this screen is, cropped round its own focus point: the big
// copy for the hero, the small one for the header while paying and the ticket's thumbnail. A logo is never cropped or
// faded: a sleeve on its own ground (ticket.css .tp-sleeve).
const COLOURS = info.colours || {};
if (COLOURS.ground) body.style.setProperty('--ground', COLOURS.ground);
let SHOT;
function drawShot() {
  SHOT = shotOf(show, info, PHONE.matches ? 'phone' : 'laptop');
  for (const [id, src] of [['tp-photo', SHOT.url], ['tp-mini-photo', SHOT.small], ['tk-photo', SHOT.small]]) { $(id).src = src; $(id).style.objectPosition = SHOT.focus; }
  body.classList.toggle('tp-sleeve', SHOT.logo);
}
drawShot();
PHONE.addEventListener('change', drawShot);
$('tp-photo').alt = [show.artist, place.name && `at ${place.name}`].filter(Boolean).join(' ');
$('tp-artist').textContent = show.artist || 'Tickets';
$('tp-artist').classList.toggle('long', (show.artist || '').length > 12); // smaller, stacked at the left: never across the photo (Rajesh, 22 Dec)
// The venue's name once, in the facts row (Rajesh, session 85b: the gold "Live at" line went): the name, then the
// address as a map link. A night with no venue named: the town.
const TO_COME = 'New date to follow';
const nightDay = OFF === 'postponed' ? '' : show.date || called?.was || '';
$('tp-day').textContent = OFF === 'postponed' ? TO_COME : dayLong(nightDay);
const WAS = OFF === 'postponed' && called.was ? `Was ${dayShort(called.was)}` : '';
$('tp-times').textContent = OFF ? WAS : timesLine(show);
$('tp-town').textContent = place.name || place.town;
// The address, a link to the phone's own map (mapLink).
const MAP = mapLink(place, navigator.userAgent);
function mapInto(el, text) {
  el.replaceChildren();
  if (!text) return;
  if (!MAP) { el.textContent = text; return; }
  const a = document.createElement('a');
  a.className = 'tp-map';
  a.href = MAP;
  a.textContent = text;
  if (MAP.startsWith('https:')) { a.target = '_blank'; a.rel = 'noopener'; }
  el.append(a);
}
mapInto($('tp-street'), place.name ? place.full : [place.street, place.postcode].filter(Boolean).join(', '));
// The phone's times: the flag after the last of them (Starts · Ends, or the doors on the day's line).
const phoneTimes = [show.doors && show.streams && `Starts ${clock(show.streams)}`, show.lastOrders && `Ends ${clock(show.lastOrders)}`].filter(Boolean).join(' · ');
const hasTime = !!(show.doors || show.streams);
$('tp-phone-day').textContent = OFF ? (OFF === 'postponed' ? TO_COME : dayShort(nightDay)) : !phoneTimes && hasTime ? withUK(whenShort(show)) : whenShort(show);
// A room ticket's phone: the address on its own line, so the town once only (Starts 8pm · Ends 11pm, then the address).
const roomWhere = kind === 'room' ? [place.name, place.full].filter(Boolean).join(', ') : '';
$('tp-phone-when').textContent = OFF ? WAS : [withUK(phoneTimes), !roomWhere && place.town].filter(Boolean).join(' · ');
mapInto($('tp-phone-where'), place.postcode ? roomWhere.replace(place.postcode, place.postcode.replace(/ /g, '\u00a0')) : roomWhere); // wn15: the postcode never splits
const priceText = FREE ? FREE_WORDS.price : pence ? pounds(pence) : sats ? satsText(sats) : '';
$('tp-price-top').textContent = $('tp-pounds').textContent = $('tp-mini-price').textContent = priceText;
$('tp-mini-artist').textContent = show.artist || '';
$('tp-mini-when').textContent = [dayShort(show.date), place.name].filter(Boolean).join(' · ');
$('tp-kind').textContent = kind === 'home' ? 'Watch online' : 'Ticket for the room';
for (const t of inTicket(show, kind)) $('tp-gets').append(Object.assign(document.createElement('li'), { textContent: t }));
const refund = refundLine(refunds, { kind: kind || 'room', date: show.date, today: ukNow().slice(0, 10) });
$('tp-refund').textContent = FREE ? '' : refund;
if (FREE) for (const [id, w] of [['get-free', 'get'], ['tp-find', 'find'], ['scan-h', 'scan'], ['scan-opens', 'opens'], ['scan-no', 'noPhone'], ['get-here', 'here'], ['expect-h', 'expect']]) $(id).textContent = FREE_WORDS[w];
$('expect-words').textContent = expectOf(show);
let scanning = false; // a laptop, Get my ticket pressed: the one QR, and what it does
function drawFree() {
  if (!FREE) return;
  if (onPhone()) scanning = false; // the window made as narrow as a phone's: the button again
  const on = scanning && view === 'buy';
  body.classList.toggle('tp-free', view === 'buy');
  body.classList.toggle('tp-qr', on);
  $('tp-scanme').hidden = !on;
  $('tp-expect').hidden = view !== 'buy' || on || !expectOf(show); // the QR takes its place
  $('tp-after').textContent = freeAfter(onPhone());
  $('tp-open').hidden = PREVIEW || (view === 'buy' && !on);
}
if (!onPhone()) $('keep-note').textContent = 'Then open it on your phone.'; // saved on a laptop: that's what saving is for
$('tp-open-qr').src = `/api/show/qr.svg?to=ticket${kind === 'home' ? '&as=home' : ''}${FREE ? '&get=1' : ''}`; // the ticket page, even after the start (8 Dec)
// Or watch online: only when the night streams too, "with this QR" where the page's QR shows beside the box. A Watch
// online ticket is its own page (?as=home).
function drawHome() {
  // Sold out (Rajesh, session 85b): watching online is the way in now, so the line sits in the box, the QR beside it.
  const out = view === 'soldout';
  const where = view === 'bought' ? 'bought' : !onPhone() && !PREVIEW && (view === 'buy' || out) ? 'qr' : 'page';
  const home = homeLine(show, kind, where, out);
  const p = $('tp-home');
  // Bought: on the ticket with its facts, laptop and phone (tp04). Otherwise under the box.
  if (view === 'bought') { $('tk-online').textContent = home; $('tk-online').hidden = !home || kind !== 'room'; p.hidden = true; return; } // tp04: on the ticket
  else if (out) $('tp-buy').append(p);
  else if (p.parentElement !== $('tp-row').parentElement) $('tp-row').after(p);
  p.classList.toggle('tp-offer', out);
  p.hidden = !home;
  // The page's QR on a sold-out night: only when there's a show to watch, and it says so.
  $('tp-open').classList.toggle('none', out && !home);
  $('tp-open-words').hidden = out || FREE; // free: #tp-scanme says it. Sold out: the line beside the QR says it (Rajesh, 85b)
  if (!home) return;
  if (show.stream.mode === 'ticket') {
    const a = Object.assign(document.createElement('a'), { href: `${location.pathname}?as=home`, textContent: 'watch online' });
    const [before, after] = home.split(/watch online/i);
    p.replaceChildren(before, before ? a : Object.assign(a, { textContent: 'Watch online' }), after);
  } else p.textContent = home;
}
const turned = () => body.classList.toggle('tp-side', SIDEWAYS.matches);
for (const m of [PHONE, SIDEWAYS]) m.addEventListener('change', () => { turned(); drawHome(); drawFree(); });
turned();

// ---- The views: buy, card, btc, bought (and sold out, not on sale yet, nothing to buy: buy's box with a line).
let view = 'wait';
function setView(v) {
  view = v;
  body.dataset.view = v;
  drawFree();
  $('tp-buy').hidden = !['buy', 'soldout', 'notyet', 'none', 'over'].includes(v);
  $('tp-card').hidden = v !== 'card';
  $('tp-btc').hidden = v !== 'btc';
  $('tp-bought').hidden = v !== 'bought';
  $('tp-row').hidden = v === 'called'; // postponed or cancelled, and no ticket here: the notice says it all
  drawHome();
  if (v === 'card' || v === 'btc' || (v === 'bought' && PHONE.matches)) (PHONE.matches ? window : $(`tp-${v}`)).scrollTo?.({ top: 0 });
  if ((v === 'card' || v === 'btc') && !PHONE.matches) $(`tp-${v}`).scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  fitHero();
}
// A phone shows every way to pay on its first screen (Rajesh, session 85: with Pay by Card below the fold, a fan new to
// Bitcoin reads a Bitcoin-only night and leaves). The photo gives way, down to a strip; never taller than ticket.css sets.
// Refit when the width changes only: iPhone Safari's bars fold away on scroll, and the photo mustn't jump.
function fitHero() {
  const hero = $('tp-hero');
  hero.style.height = '';
  if (!PHONE.matches || view !== 'buy') return;
  const full = hero.offsetHeight;
  const below = $('tp-pays').getBoundingClientRect().bottom - hero.getBoundingClientRect().bottom;
  // The layout's height, not innerHeight (session 85b: in a phone-size window innerHeight said 686 for a 659 screen).
  const fits = Math.round(document.documentElement.clientHeight - 14 - hero.offsetTop - below);
  hero.style.height = `${Math.max(140, Math.min(fits, full))}px`;
}
let fitW = innerWidth;
addEventListener('resize', () => { if (innerWidth !== fitW) { fitW = innerWidth; fitHero(); } });
PHONE.addEventListener('change', () => fitHero());
function drawNotice(ticket) {
  const n = calledNotice(show, called, { ticket, today: ukNow().slice(0, 10) });
  $('tp-notice').hidden = !n;
  body.classList.toggle('tp-told', !!n);
  if (!n) return;
  for (const [id, text] of [['title', n.title], ['quote', n.quote && `“${n.quote}”`], ['line', n.line], ['small', n.small]]) { $(`nt-${id}`).textContent = text; $(`nt-${id}`).hidden = !text; }
}
function render() {
  const v = viewOf({ show, door, kind, cardOk, payable, preview: PREVIEW, over, called });
  drawNotice(v === 'bought');
  // Called off (Rajesh 22 Dec): one card for everyone, the news left, the night right; a ticket is only a line in it.
  if (OFF) { $('tp-notice').append(document.querySelector('.tp-facts')); $('nt-kind').hidden = v !== 'bought'; $('nt-kind').textContent = kind === 'room' ? 'Your ticket · the room' : 'Your ticket · watch online'; setTimeout(keepTicket, 0); return setView('called'); }
  setTimeout(keepTicket, 0);
  if (v === 'bought') { bought(); return setView('bought'); }
  const ways = waysOf({ show, kind, cardOk, payable, door });
  $('pay-btc').hidden = !ways.bitcoin || v !== 'buy';
  $('pay-card').hidden = !ways.card || v !== 'buy';
  $('tp-pays').classList.toggle('one', FREE || ways.bitcoin !== ways.card);
  $('get-free').hidden = !FREE || v !== 'buy';
  $('tp-pays').hidden = v !== 'buy';
  $('tp-after').hidden = v !== 'buy';
  $('tp-refund').hidden = FREE || v !== 'buy';
  $('tp-gets').hidden = $('tp-pounds').parentElement.hidden = v === 'none';
  const state = FREE && v === 'notyet' ? FREE_WORDS.notyet : v === 'soldout' ? 'Sold out.' : v === 'notyet' ? 'Tickets aren’t on sale yet.'
    : v === 'none' ? (show.stream?.mode === 'free' ? `Free to watch online${show.streams ? ` from ${clock(show.streams)} ${UK}` : ''}, on this page.` : show.stream?.mode === 'pay' ? `Watch online${show.streams ? ` from ${clock(show.streams)} ${UK}` : ''}, by the minute, on this page.` : 'Tickets aren’t on sale yet.')
      : door.refunded || '';
  $('tp-state').textContent = state;
  $('tp-state').hidden = !state;
  $('tp-sats').textContent = $('tp-sats-top').textContent = pence && sats && ways.bitcoin ? `or ${satsText(sats)}` : '';
  // Not on sold out (Rajesh, session 85b): that page answers from Sold out, with what's left (watching online). A fan's
  // ticket opens by itself on the phone they bought with, where its door QR lives.
  $('tp-find-row').hidden = PREVIEW || !passkeysWork() || v !== 'buy';
  $('tp-open').hidden = PREVIEW;
  // Sold out takes the price's place (said once, not under it too); a phone's top corner says it as well.
  if (v === 'soldout') { $('tp-pounds').textContent = $('tp-price-top').textContent = FREE ? FREE_WORDS.full : 'Sold out'; $('tp-sats').textContent = $('tp-sats-top').textContent = ''; $('tp-state').hidden = true; }
  else if (v === 'over') $('tp-pounds').textContent = $('tp-price-top').textContent = door.night?.inAt ? FREE_WORDS.cheers : FREE_WORDS.over; // as Sold out: one big word
  else if (FREE) $('tp-pounds').textContent = $('tp-price-top').textContent = priceText; // a place came free again
  drawChoice(v);
  setView(v === 'buy' ? 'buy' : v);
}

// ---- tp07: In the room or Watch online (ds03 §3; Rajesh's call b). Only on a gig that sells both, only before buying:
// the chosen one amber (In the room at first), the price inside each. A Watch online ticket is its own page (?as=home),
// so choosing the other opens that page in this one's place. Sold out: the room's says so, and Watch online stays.
for (const k of ['room', 'home']) {
  const p = priceOf(show, k);
  $(`pick-${k}-price`).textContent = k === 'room' && first?.soldOut ? 'Sold out' : p.pence ? pounds(p.pence) : p.sats ? satsText(p.sats) : '';
  $(`pick-${k}`).setAttribute('aria-checked', String(k === kind));
  $(`pick-${k}`).disabled = k === 'room' && !!first?.soldOut && kind !== 'room';
  $(`pick-${k}`).onclick = () => { if (k !== kind && !PREVIEW) location.replace(`${location.pathname}${k === 'home' ? '?as=home' : ''}`); };
}
function drawChoice(v) {
  const on = BOTH && v === 'buy';
  $('tp-choice').hidden = !on;
  body.classList.toggle('tp-both', on); // the price big above the pays, the "Or watch online" line gone (ticket.css)
}

// ---- The chips under the photo, Share and Add to calendar (tp07; ds03 §2, §5).
const PAGE = `${location.origin}${location.pathname}`;
for (const t of chipsOf(show)) $('tp-chips').append(Object.assign(document.createElement('li'), { textContent: t }));
$('tp-share').onclick = async () => {
  if (navigator.share) { try { await navigator.share({ title: `${show.artist || 'Gig'} · ${dayShort(show.date)}`, url: PAGE }); } catch {} return; }
  try { await navigator.clipboard.writeText(PAGE); say('Link copied.'); } catch { say(PAGE); }
};
$('tp-cal').hidden = !!OFF || !icsOf({ show, kind, url: PAGE });
$('tp-cal').onclick = () => {
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([icsOf({ show, kind, url: PAGE })], { type: 'text/calendar' })),
    download: `${(show.artist || 'gig').toLowerCase().replace(/\W+/g, '-')}-${show.date}.ics`,
  });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};

// ---- Bought: the ticket card, the door QR from the day before, the passkey, the phone's own wallet.
// A note in lines of its own (Rajesh, session 85b: the door QR's three short lines beside it).
function lines(el, text) {
  el.replaceChildren(...[].concat(text).map((t) => Object.assign(document.createElement('span'), { textContent: t })));
}
function bought() {
  const room = kind === 'room';
  $('tk-kind').textContent = room ? 'Your ticket · the room' : 'Your ticket · watch online';
  $('tk-artist').textContent = show.artist || '';
  $('tk-artist').classList.toggle('long', (show.artist || '').length > 12);
  // On the gig day the place leads (Rajesh, tp04: getting there is the job now): Tonight, then the venue big with its
  // map link; before the day the date leads (the costly mistake is the wrong day).
  const tonight = room && show.date === ukNow().slice(0, 10);
  $('tp-ticket').classList.toggle('tonight', tonight);
  $('tk-when').textContent = tonight ? todayWord(show) : dayLong(nightDay);
  $('tk-times').textContent = called?.state === 'moved' ? [timesLine(show), `Was ${dayShort(called.was)}`].filter(Boolean).join('\n') : timesLine(show);
  $('tk-place').textContent = room ? place.name : '';
  mapInto($('tk-address'), room ? place.full : '');
  $('tk-address').hidden = !room || !place.full;
  $('tk-place').hidden = !room;
  const scan = room && !!show.door?.on;
  // In at the door (session 85c): the QR stays only while a Bar collab's drink waits for the bar.
  const night = door.night || {};
  // The door QR from the moment of buying (Rajesh, tp03 part 2: no QR read as "wait for an email"; was the day before,
  // session 75). It's a fresh signature every 10 seconds whenever it's drawn, and only the door phone scans it, on the night.
  const showQr = scan && !!door.mine && (!night.inAt || (!!night.drink && !night.drink.poured));
  $('tk-night').hidden = !night.inAt;
  $('tk-pint').toggleAttribute('hidden', !night.drink?.poured); // an svg: no .hidden of its own
  $('tk-in').textContent = night.inAt ? `In, ${atClock(night.inAt)}` : '';
  $('tp-ticket').classList.toggle('in', !!night.inAt);
  $('tk-qr').hidden = !showQr;
  $('tk-open-row').hidden = !(scan && !door.mine && door.sealed);
  // What to do next (tp03): the door QR's lines, or when and where a Watch online ticket plays.
  const can = passkeysWork() && !PREVIEW;
  const steps = ticketSteps({ show, kind, now: ukNow(), sealed: !door.mine && !!door.sealed, saved: !!door.passkey });
  $('tk-watch-row').hidden = !steps.watch;
  $('tk-watch').href = `${path}?live`;
  watching = !!steps.watch;
  const note = (night.inAt ? nightLines() : offline ? [NO_SIGNAL_TICKET] : steps.lines).filter(Boolean); // in at the door: the drink waiting, poured, or the night (85c)
  lines($('tk-note'), note);
  if (showQr) { frameSay(QF, night.inAt ? SHOW_AT.bar : SHOW_AT.door, COLOURS.edge); qrDrawn = ''; doorQr(); }
  // Saved with a passkey: once, then a tick. Not in Plan gig's phone, nor where the browser can't.
  // tp04 (Rajesh 9 Dec): words about the phone, not the code, so nobody thinks they saved a picture that's gone stale.
  // A free ticket that's been let in has nothing left to save or be reminded of.
  const done = FREE && !!night.inAt;
  // Let in, with nothing more to show (Rajesh 21 Dec): the words fill the ticket; a gig's in a warm light, a meetup's plain.
  const inside = !!night.inAt && !night.drink;
  $('tp-ticket').classList.toggle('inside', inside);
  $('tp-ticket').classList.toggle('lit', inside && !show.meetup);
  $('tk-big').hidden = !inside;
  $('tk-big').textContent = inside ? insideWords(show).big : '';
  $('tk-note').hidden = !note.length;
  if (done) $('tp-keep').hidden = true;
  $('keep').hidden = $('keep-note').hidden = !can || !!door.passkey || done;
  $('keep-done').hidden = $('saved-note').hidden = !door.passkey;
  // The phone's own wallet: Apple on an iPhone, Google on Android, both on a laptop. The card is the reminder (no QR:
  // a card's QR can't change); the way in stays this page's QR. Only for a venue ticket with the door check on.
  const local = /(^|\.)localhost$/.test(location.hostname);
  const wallets = room && show.door?.on && door.code && !done ? walletsFor(navigator.userAgent) : [];
  $('wallet-apple').hidden = !(wallets.includes('apple') && (walletCards.apple || local));
  $('wallet-google').hidden = !(wallets.includes('google') && (walletCards.google || local));
  // A phone shows only its own wallet: plain words then. Android has two ways, so each says which.
  const file = wallets.length === 1 && wallets[0] === 'google' && (walletCards.apple || local);
  $('wallet-file').hidden = !file;
  if (wallets.length === 1 && !file) $(`wallet-${wallets[0]}`).textContent = 'Add to your wallet';
  if (door.code) {
    $('wallet-apple').href = `/api/door/ticket.pkpass?code=${door.code}`;
    $('wallet-google').href = `/api/door/ticket.gwallet?code=${door.code}`;
    $('wallet-file').href = `/api/door/ticket.pkpass?code=${door.code}&open=1`; // a QR to the gig page, not the serial (server/wallet.js)
  }
  // On localhost the buttons show for their look; without the wallet keys they say so here, not as a bare error page.
  for (const w of ['apple', 'google']) {
    $(`wallet-${w}`).onclick = walletCards[w] ? null : (e) => { e.preventDefault(); $('status').textContent = 'Wallet cards work on thenutpub.com. This test server has no wallet keys.'; };
  }
}

// The door QR, drawn here from the blind-signed ticket, new every 10 seconds on the server's clock (as the player
// page's): the ticket and a signature of the step by the ticket's own key. A screenshot goes stale.
let qrDrawn = '';
async function doorQr() {
  if (view !== 'bought' || !door.mine || $('tk-qr').hidden) return;
  const step = stepAt(Date.now() + skew);
  const want = `${door.mine.t.y}.${step}`;
  if (qrDrawn !== want) {
    qrDrawn = want;
    try {
      const { qrArtSrc } = await import('./qr-art.js');
      if (qrDrawn === want) $('tk-qr-img').src = qrArtSrc(doorLink(door.mine, step), { eye: COLOURS.eye, peanut: true, quiet: 1.4 });
    } catch { if (qrDrawn === want) qrDrawn = ''; }
  }
}
// Round the QR: a line that fills through each step, smoothly, every frame (Rajesh, tp04: steady movement reassures;
// it jumped once a second and ran right to left).
// Rajesh's pick in tp04 (b): the line runs round the QR's cream frame (client/qframe.js, the gig page's too).
function barLoop() {
  if (view === 'bought' && !$('tk-qr').hidden && !document.hidden) frameRun(QF, (((Date.now() + skew) / 1000) % STEP) / STEP);
  requestAnimationFrame(barLoop);
}
requestAnimationFrame(barLoop);
// The night (session 85c): in at the door, then a Bar collab's drink on the same QR, then the pour. The lines beside
// the QR; while the phone waits for the door or the bar on the gig day, it asks every 5 seconds (its own pour is found
// in the night's list: the NutPub never says whose is whose).
function nightLines() {
  const n = door.night;
  if (!n?.inAt) return null;
  const w = nightWords(show, n);
  return w ? [w.title, w.line] : [insideWords(show).small];
}
// The ticket page kept on this phone (wn14e), so the door QR opens with no signal: once there's a ticket for the room, with
// the door check on. Gone the next time it's opened after the night (6am), with what this browser kept about the ticket.
const nightGone = () => Date.now() > Date.parse(`${show.date}T12:00:00Z`) + 18 * 3_600_000;
const PATHS = [location.pathname, '/ticket'];
function keepTicket() {
  if (PREVIEW || kind !== 'room' || AS === 'home' || (!show.date && !OFF)) return;
  if (OFF || nightGone() || (!offline && !door.ticket)) { dropMe(); if (wasKept() || navigator.serviceWorker?.controller) dropPage('ticket', PATHS); return; }
  if (!offline && view === 'bought' && show.door?.on) keepPage('ticket', { path: '/ticket', paths: PATHS, also: [SHOT.url, SHOT.small] });
}
setInterval(async () => { // the site answers again: its own answer, and its own page
  if (!offline || document.hidden) return;
  const d = await myDoor().catch(() => null);
  if (offline || !d) return;
  door = d;
  render();
  if (wasKept()) freshen(true);
}, 8000);
const tonight = () => !!show.date && ukNow().slice(0, 10) >= show.date;
setInterval(async () => {
  if (document.hidden || PREVIEW || view !== 'bought' || kind !== 'room' || !show.door?.on || !door.mine || !tonight()) return;
  const n = door.night || {};
  if (n.drink?.poured || (n.inAt && !door.bar)) return; // nothing more to come
  const was = JSON.stringify(n);
  const d = await myDoor().catch(() => null);
  if (!d?.mine) return;
  door = d;
  if (JSON.stringify(door.night) === was) return;
  bought();
  if (door.night.drink?.poured && !JSON.parse(was).drink?.poured) $('tk-pint').classList.add('pour');
  else if (door.night.drink && !JSON.parse(was).drink) $('tp-ticket').classList.add('reveal');
}, 5000);
// A Watch online ticket's Watch now shows once the show has started.
let watching = false;
setInterval(() => {
  if (document.hidden) return;
  if (view === 'bought' && kind !== 'room' && !!ticketSteps({ show, kind, now: ukNow() }).watch !== watching) bought();
  doorQr();
}, 1000);

// The UK flag gets equal room on both sides (Rajesh, session 86: in Chrome it touched the word after it). Every line
// that carries it is plain text, so the flag is wrapped where it lands, once.
const FLAG = new RegExp(UK, 'u');
function flagRoom(root) {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const hits = [];
  for (let n = walk.nextNode(); n; n = walk.nextNode()) if (FLAG.test(n.data) && !n.parentElement?.classList.contains('uk')) hits.push(n);
  for (const n of hits) {
    const [before, ...rest] = n.data.split(UK);
    const parts = [before.replace(/ $/, '')];
    rest.forEach((after) => parts.push(Object.assign(document.createElement('span'), { className: 'uk', textContent: UK }), after.replace(/^ /, '')));
    n.replaceWith(...parts);
  }
}
new MutationObserver(() => flagRoom(body)).observe(body, { childList: true, subtree: true, characterData: true });
flagRoom(body);

// ---- Pay by card: Stripe's form in the NutPub's navy, full width (client/cardtip.js). One payment, one ticket.
const CARD_KEY = `nutpub-cardticket${KEEP}`;
let card = null;
const cardHeaders = () => ({ 'X-Pass': pass });
const landed = async (line, small = '') => {
  door = await myDoor();
  render();
  // No Done (Rajesh 8 Dec): Save my ticket is the one press. On a laptop the ticket is beside it, not below (tp04).
  received({ line: PHONE.matches ? line : line.replace(/ (Your ticket is|Both are) below\.$/, ''), small, stay: true, done: false });
  placeReceived();
};
// Payment received on a laptop (Rajesh, tp03): in the free space beside the ticket, not over the photo; first in the
// column since tp04 (Rajesh 8 Dec: ticked, then Save my ticket, then the wallets). A phone keeps it pinned at the top.
function placeReceived() {
  const r = $('received');
  if (!r) return;
  // tp04: on a phone it sits above the ticket and scrolls away with the page, never pinned over the QR.
  if (view === 'bought') (PHONE.matches ? $('tp-bought') : $('tp-keep')).prepend(r);
  else if (r.parentElement !== body) body.append(r);
}
PHONE.addEventListener('change', placeReceived);
const ticketWords = (amount, later = false) => (later ? W.laterTicket(amount, kind, false) : kind === 'home' ? W.online(amount) : W.venue(amount, false, show.artist));
$('pay-card').addEventListener('pointerdown', () => { import('./cardtip.js').then((m) => m.warmStripe()).catch(() => {}); }, { once: true });
// Stripe's form and the wallet, made once, only when the fan presses Pay by Card (wn14e-b, Rajesh 20 Dec, for the
// Privacy page: Stripe's script brings its own tracking, and a fan paying in Bitcoin never meets it). From 8 Dec until
// then it was made as the page opened, so Pay by Card opened at once. Its script starts loading on the press itself
// (pointerdown, above).
let cardOpen = null, cardShown = false;
const openCard = () => cardOpen || (cardOpen = (async () => {
  $('card-wallets').hidden = false; // laid out (unseen) while Stripe looks for a wallet, so its buttons can measure
  const { stripeFields, WARM } = await import('./cardtip.js');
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
$('pay-card').onclick = async () => {
  $('pay-card').setAttribute('aria-pressed', 'true');
  setView('card');
  $('card-go').textContent = `Pay ${pounds(pence)}`;
  $('card-words').textContent = `The money goes straight to ${artist}, through Stripe. ${refund}`;
  $('card-back').textContent = waysOf({ show, kind, cardOk, payable, door }).bitcoin ? '← Pay in Bitcoin instead' : '← Back';
  $('pay-card').setAttribute('aria-pressed', 'false');
  if (cardShown) return;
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
    const out = await pay(pence, () => post('/api/card-ticket', { as: kind, blind: B_ }, cardHeaders()),
      (id) => post('/api/card-ticket/check', { id }, cardHeaders()),
      { tries: 8, made: (id) => { try { localStorage.setItem(CARD_KEY, JSON.stringify({ id, at: Date.now() })); } catch {} } });
    cardBusy(false);
    if (!out.in) { $('card-note').textContent = out.error || 'That didn’t go through. Try again in a minute.'; return; }
    try { localStorage.removeItem(CARD_KEY); } catch {}
    $('card-note').textContent = '';
    await landed(ticketWords(pounds(out.pence || pence)));
  } finally { cardPaying = false; cardBusy(false); }
}
$('card-go').onclick = () => payTicket((...a) => card.payWith(...a));
$('card-back').onclick = () => { if (waysOf({ show, kind, cardOk, payable, door }).bitcoin) $('pay-btc').onclick(); else render(); };
// Paid, then the tab closed before the page heard (Stripe's note landed it): said once, on the next visit.
async function resumeCard() {
  let held = null;
  try { held = JSON.parse(localStorage.getItem(CARD_KEY) || 'null'); } catch {}
  if (!held?.id || !pass) return;
  if (Date.now() - held.at > 7 * 86400e3) { try { localStorage.removeItem(CARD_KEY); } catch {} return; }
  const seen = await post('/api/card-ticket/check', { id: held.id }, cardHeaders()).catch(() => ({}));
  if (seen.in || seen.status === 'refunded' || seen.error) { try { localStorage.removeItem(CARD_KEY); } catch {} }
  if (seen.in && view !== 'bought') await landed(ticketWords(pounds(seen.pence || pence), true));
}

// ---- Pay in Bitcoin: this browser's wallet is filled by an invoice for the price (any Lightning wallet, or a Cashu
// wallet paying it), then pays the ticket at once. The mint's own fee (a sat or two) is added to the invoice.
let wallet = null;
let paying = 0; // this Pay in Bitcoin's number: going back or paying by card stops the wait
async function reserve() {
  try {
    const { keysets = [] } = await fetch(`${(await healthP).mint.url}/v1/keysets`, { signal: AbortSignal.timeout(4000) }).then((r) => r.json());
    const ppk = Math.max(0, ...keysets.filter((k) => k.active && k.unit === 'sat').map((k) => Number(k.input_fee_ppk) || 0));
    return Math.ceil((ppk * 32) / 1000); // up to 32 coins a payment
  } catch { return 4; }
}
async function paidFetch(url, extra = {}) {
  const headers = { 'X-Pass': pass, ...extra };
  const res = await fetch(url, { headers });
  if (res.status !== 402) return res;
  const token = await wallet.pay(res.headers.get('X-Cashu'));
  for (let i = 0; ; i += 1) { // the same token again if the answer is lost: charged once (the server keeps it)
    try { return await fetch(url, { headers: { ...headers, 'X-Cashu': token } }); } catch (e) { if (i >= 9) throw e; await wait(1500); }
  }
}
const refusal = async (res) => { const b = await res.json().catch(() => ({})); return b.detail || b.error || `Refused (${res.status})`; };
// The server's no, with its code kept (sold out, not ready), so the page can say it in a fan's words.
const refused = async (res) => { const b = await res.json().catch(() => ({})); return Object.assign(new Error(b.detail || b.error || `Refused (${res.status})`), { code: b.error }); };
const ticketUrl = () => (kind === 'home' ? '/api/door/ticket?as=home' : '/api/door/ticket');
const blindHeader = async () => (kind === 'room' ? { 'X-Blind': await blindFor(pass, KEEP) } : {});
async function payFromWallet() {
  $('btc-wait-text').textContent = 'Paid. Making your ticket…';
  $('btc-wait').classList.add('done');
  let fee = 0;
  let res = await paidFetch(ticketUrl(), await blindHeader());
  fee += wallet.lastFee || 0;
  if (!res.ok) throw await refused(res);
  await landed(ticketWords(satsText(sats)), fee ? W.fee(fee) : '');
}
// The Bitcoin screen keeps its place for the QR, Open my wallet and Copy while the payment is made, so nothing below
// jumps (session 85b); a no hides them and says so plainly, with Try again.
const btcMaking = (on) => $('tp-btc').classList.toggle('making', on);
function btcError(e) {
  btcMaking(false);
  $('btc-open').hidden = $('btc-scan').hidden = $('btc-qr-box').hidden = $('btc-copy').hidden = $('btc-wait').hidden = true;
  $('btc-error-text').textContent = btcRefusal(e, { kept: !!wallet });
  $('btc-error').hidden = false;
}
$('pay-btc').onclick = async () => {
  const mine = ++paying;
  setView('btc');
  $('btc-back').hidden = !waysOf({ show, kind, cardOk, payable, door }).card;
  $('btc-line').textContent = btcLine(sats);
  $('btc-fee').textContent = '';
  $('btc-error').hidden = true;
  $('btc-open').hidden = $('btc-scan').hidden = $('btc-qr-box').hidden = $('btc-copy').hidden = $('btc-wait').hidden = false;
  $('btc-open').removeAttribute('href');
  btcMaking(true);
  $('btc-wait').classList.remove('done');
  $('btc-wait-text').textContent = 'Making your payment…';
  try {
    await ensurePass();
    // Asked before any money moves (session 85b): sold out, or a ticket that can't be sold yet, is said now, not after
    // the fan has paid into this browser. A ticket already held comes straight back.
    const probe = await fetch(ticketUrl(), { headers: { 'X-Pass': pass, ...(await blindHeader()) } });
    if (mine !== paying) return;
    if (probe.ok) { door = await myDoor(); return render(); }
    if (probe.status !== 402) {
      const e = await refused(probe);
      if (e.code === 'sold_out') { door.soldOut = true; render(); return; }
      throw e;
    }
    if (!wallet) { const { openWallet } = await import('./wallet.js'); wallet = await openWallet((await healthP).mint.url, `nutpub${KEEP}`); }
    const need = sats + (await reserve());
    const have = await wallet.balance();
    if (have < need) {
      const { id, request } = await wallet.topup(need - have);
      if (mine !== paying) return;
      // One amount, said whole (Rajesh, session 85b): the price, and the few sats the mint may take on top.
      const extra = need - have - sats;
      $('btc-line').textContent = btcLine(need - have);
      $('btc-fee').textContent = feeLine(sats, extra);
      $('btc-open').href = `lightning:${request}`;
      const { qrSvg } = await import('./qr.js');
      $('btc-qr').src = `data:image/svg+xml,${encodeURIComponent(await qrSvg(request.toUpperCase()))}`;
      $('btc-copy').onclick = async () => { try { await navigator.clipboard.writeText(request); $('btc-copy').textContent = 'Copied ✓'; } catch {} };
      $('btc-copy').textContent = 'Copy';
      btcMaking(false);
      $('btc-wait-text').textContent = 'Waiting for your payment…';
      // Paid from the fan's own wallet: asked every 2 seconds while this screen is open (the mint keeps the invoice,
      // and this browser's wallet mints it even after a reload).
      while (mine === paying && view === 'btc' && !(await wallet.topupDone(id))) await wait(2000);
      if (mine !== paying || view !== 'btc') return;
    }
    await payFromWallet();
  } catch (e) {
    if (mine !== paying) return;
    btcError(e);
  }
};
$('btc-again').onclick = () => $('pay-btc').onclick();
$('btc-back').onclick = () => { paying += 1; $('pay-card').onclick(); };
$('btc-open').onclick = (e) => { if (!$('btc-open').getAttribute('href')) e.preventDefault(); };

// ---- Get my ticket (wn15): a free ticket, given by the server with nothing to pay. Pressed again after a dropped signal,
// the same browser gets the same ticket back.
async function getFree() {
  if (PREVIEW) return;
  const b = $('get-free');
  b.disabled = true;
  b.classList.add('busy');
  say('');
  try {
    let r = null;
    for (let i = 0; i < 2 && !r?.ok; i += 1) { // a pass the server has forgotten: once more with a new one
      if (r && r.status !== 403) break;
      if (r) dropPass();
      await ensurePass();
      const res = await fetch('/api/door/free', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Pass': pass }, body: JSON.stringify({ blind: await blindFor(pass, KEEP) }) });
      r = { ok: res.ok, status: res.status, ...(await res.json().catch(() => ({}))) };
    }
    if (r.ok) door = await myDoor();
    else if (r.error === 'full') door.soldOut = true;
    else if (r.error === 'over') over = true;
    else return say(r.detail || FREE_WORDS.noSignal);
    render();
  } catch { say(FREE_WORDS.noSignal); } finally { b.disabled = false; b.classList.remove('busy'); }
}
// On a phone the ticket opens here. On a laptop the press takes nothing yet: it shows the QR, and the scan is the asking.
$('get-free').onclick = () => {
  if (PREVIEW) return;
  if (onPhone()) { getFree(); return; }
  scanning = true;
  drawFree();
  $('scan-h').focus({ preventScroll: true });
  $('tp-row').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
};
$('get-here').onclick = getFree;

// ---- Save ticket with a passkey (tp03, Rajesh; the player page's Save ticket): opened on any of the fan's devices with it.
$('keep').onclick = async () => {
  try {
    const room = kind === 'room';
    const seed = room ? seedFor(pass, KEEP) : null;
    const made = await makePasskey(pass, passkeyName(show, kind), seed, room);
    if (!made) return;
    if (made.again) { $('keep-note').textContent = 'One more press to finish saving.'; return; }
    if (made.sealed) keepSealed(pass, made, seed, KEEP);
    door.passkey = true;
    bought();
  } catch (e) {
    if (e.message === NO_KEEPER) $('keep-note').textContent = 'This phone has no password manager to save it in. Your ticket stays in this browser.';
    else say(e.message);
  }
};
// Find my ticket: a passkey made on another device brings its ticket here.
$('tp-find').onclick = async () => {
  try {
    const t = await checkPasskey();
    if (!t) return;
    const keep = t.kind === 'home' ? '-home' : '';
    try {
      localStorage.setItem(`nutpub-pass${keep}`, t.pass);
      if (t.kind === 'room' && t.sealed) keepSealed(t.pass, t.sealed, t.seed, keep);
      else if (t.kind === 'room' && t.seed) keepSeed(t.pass, t.seed, keep);
      if (t.kind === 'home' && t.seed) keepHandle(t.pass, t.seed);
    } catch { return say('This browser can’t keep the ticket (private window?).'); }
    // This page's kind: the ticket shows here at once, no reload (session 85b); the other kind is its own page.
    if (t.kind === (kind === 'home' ? 'home' : 'room')) { pass = t.pass; door = await myDoor(); return render(); }
    location.replace(`${location.pathname}${t.kind === 'home' ? '?as=home' : ''}`);
  } catch (e) { say(e.message); }
};
// A sealed ticket on a later visit (session 59): its passkey opens it in this tab, then the door QR.
$('tk-open').onclick = async () => {
  try {
    const seed = await openSealed(door.sealed);
    if (!seed) return;
    opens(pass, seed, KEEP);
    door = await myDoor();
    render();
  } catch (e) { say(e.message); }
};
if (passkeysWork() && !PREVIEW) warm();

render();
if (!PREVIEW) resumeCard();
// Opened by the scan on a laptop's page (tp09): that was the asking. Once only: the address forgets it, so a reload, a
// shared link or Back never takes a second ticket. Someone who has one already just sees it.
if (linked.has('get')) {
  history.replaceState(null, '', location.pathname + location.search);
  if (FREE && view === 'buy') getFree();
}

// ---- The gig as it is now (mo36a): each time the fan looks at an open page, and when the gig has been saved since, its
// date, times, place and news are asked again; anything changed, and the page is loaded afresh. Not in the middle of paying.
const factsOf = (i) => JSON.stringify([i.show?.date, i.show?.doors, i.show?.streams, i.show?.lastOrders, i.show?.venue, i.show?.town, i.show?.postcode, i.show?.meetup, i.called || null]);
let looked = Date.now();
async function lookAgain() {
  if (PREVIEW || ['card', 'btc'].includes(view)) return false;
  looked = Date.now();
  const now = await fetch('/api/show', { signal: AbortSignal.timeout(5000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (now?.show && factsOf(now) !== factsOf(info) && !['card', 'btc'].includes(view)) location.reload();
  return !!now?.show;
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - looked > 3000) lookAgain(); });
addEventListener('pageshow', (e) => { if (e.persisted) lookAgain(); });

// ---- Live: once the show opens, the gig's link is the player page. Asked every 30 seconds (10 on the gig day); a
// fan in the middle of paying is left alone until the ticket lands. /ticket itself stays the ticket page.
const gigDay = () => ukNow().slice(0, 10) === show.date;
async function watchStage() {
  await wait(gigDay() ? 10_000 : 30_000);
  if (!document.hidden) {
    const s = await fetch('/api/stage').then((r) => r.json()).catch(() => null);
    if (s?.now) skew = s.now - Date.now();
    if (s?.updated && info.updated && s.updated !== info.updated) { if (await lookAgain()) info.updated = s.updated; } // no answer: asked again next time
    // A free ticket's link stays this page all night (server/app.js ticketFirst): only its end changes it.
    if (FREE) { const is = nightIsOver(show, s?.stage, ukTime(Date.now() + skew)); if (s && is !== over) { over = is; render(); } }
    else if (s?.stage && s.stage !== 'doors' && location.pathname === path && !['card', 'btc'].includes(view)) return location.reload();
    // Sold out: the artist may add tickets (Max. capacity in Plan gig); Pay comes back on this page, with a word.
    if (view === 'soldout') {
      const o = await fetch('/api/show/sold-out').then((r) => r.json()).catch(() => null);
      if (o && !o.soldOut) { door.soldOut = false; if (first) first.soldOut = false; render(); $('tp-state').textContent = FREE ? FREE_WORDS.more : 'More tickets just went on sale.'; $('tp-state').hidden = false; }
    }
  }
  watchStage();
}
if (!PREVIEW) watchStage();
