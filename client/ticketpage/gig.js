// The gig on the ticket page (ticketpage.js): the picture, the night, the place, the price, the chips, Share and Add to calendar.
import { clock, UK, withUK, dayLong, dayShort, timesLine, supportLine, whenShort, pounds, satsText, inTicket, mapLink, chipsOf, icsOf, FREE_WORDS, expectOf, shotOf } from '../ticketview.js';
import { refundLine, refundLines } from '../../server/refund-line.js';
import { $, body, PHONE, say, ukNow, info, show, refunds, kind, pence, sats, FREE, called, OFF, place, DEMO, BOTH } from './base.js';
import { DEMO_WORDS } from '../demo.js';

// ---- The picture (tp09): the phone's or the laptop's, whichever this screen is, cropped round its own focus point: the big
// copy for the hero, the small one for the header while paying and the ticket's thumbnail. A logo is never cropped or
// faded: a sleeve on its own ground (ticket.css .tp-sleeve).
const COLOURS = info.colours || {};
if (COLOURS.ground) body.style.setProperty('--ground', COLOURS.ground);
let SHOT;
function drawShot() {
  SHOT = shotOf(show, info, PHONE.matches ? 'phone' : 'laptop');
  body.classList.toggle('tp-bare', !!SHOT.bare); // or01b: no picture yet
  if (SHOT.bare) return;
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
const SUPPORT = OFF ? '' : supportLine(show);
$('tp-support').textContent = SUPPORT;
$('tp-support').hidden = !SUPPORT;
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
const roomWhere = kind === 'room' || BOTH ? [place.name, place.full].filter(Boolean).join(', ') : '';
$('tp-phone-when').textContent = OFF ? WAS : [withUK(phoneTimes), !roomWhere && place.town].filter(Boolean).join(' · ');
if (SUPPORT) $('tp-phone-when').append(Object.assign(document.createElement('span'), { className: 'tp-phone-support', textContent: SUPPORT }));
mapInto($('tp-phone-where'), place.postcode ? roomWhere.replace(place.postcode, place.postcode.replace(/ /g, '\u00a0')) : roomWhere); // wn15: the postcode never splits
$('tp-mini-artist').textContent = show.artist || '';
$('tp-mini-when').textContent = [dayShort(show.date), place.name].filter(Boolean).join(' · ');
// What's this ticket's own: its price, its name, what's in it, its refunds. Again when the other one is pressed (dg01e2).
let priceText; let refund;
const refundOf = (k) => refundLine(refunds, { kind: k, date: show.date, today: ukNow().slice(0, 10) });
function drawKind() {
  priceText = FREE ? FREE_WORDS.price : pence ? pounds(pence) : sats ? satsText(sats) : '';
  $('tp-price-top').textContent = $('tp-pounds').textContent = $('tp-mini-price').textContent = priceText;
  $('tp-kind').textContent = kind === 'home' ? 'Watch online' : 'Venue ticket';
  $('tp-gets').replaceChildren($('tp-kind'), ...inTicket(show, kind).map((t) => Object.assign(document.createElement('li'), { textContent: t })));
  refund = refundOf(kind || 'room');
  const lines = BOTH ? refundLines(refunds, { date: show.date, today: ukNow().slice(0, 10) }) : [refund];
  if (BOTH) $('tp-after').after($('tp-refund')); // two tickets, one line for both: under them, not in either's price
  $('tp-refund').replaceChildren(...(FREE ? [] : lines.flatMap((t, i) => (i ? [document.createElement('br'), t] : [t]))));
}
drawKind();
if (FREE) for (const [id, w] of [['get-free', 'get'], ['tp-find', 'find'], ['scan-h', 'scan'], ['scan-opens', 'opens'], ['scan-no', 'noPhone'], ['get-here', 'here'], ['expect-h', 'expect']]) $(id).textContent = FREE_WORDS[w];
$('expect-words').textContent = expectOf(show);

// ---- The chips under the photo (Demo first, wherever a ticket is paid for in test money: fr01, in the strip's place), Share and Add to calendar (tp07; ds03 §2, §5).
const PAGE = `${location.origin}${location.pathname}`;
const DATED = info.asDemo ? { ...show, artist: `Demo · ${show.artist || 'Gig'}` } : show; // fr01: a Demo in the calendar says so, or somebody turns up
export function gigStart() {
  for (const t of [...(DEMO || (info.testMoney && !info.demo) ? [DEMO_WORDS.tag] : []), ...chipsOf(show)]) $('tp-chips').append(Object.assign(document.createElement('li'), { textContent: t }));
  $('tp-share').onclick = async () => {
    if (navigator.share) { try { await navigator.share({ title: `${show.artist || 'Gig'} · ${dayShort(show.date)}`, url: PAGE }); } catch {} return; }
    try { await navigator.clipboard.writeText(PAGE); say('Link copied.'); } catch { say(PAGE); }
  };
  $('tp-cal').hidden = !!OFF || !icsOf({ show: DATED, kind, url: PAGE });
  $('tp-cal').onclick = () => toCalendar();
}
// k: watching online's own, from By the minute (ww01): the page's address is where it is.
export function toCalendar(k = kind) {
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([icsOf({ show: DATED, kind: k, url: PAGE })], { type: 'text/calendar' })),
    download: `${(show.artist || 'gig').toLowerCase().replace(/\W+/g, '-')}-${show.date}.ics`,
  });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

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
export function flagStart() {
  new MutationObserver(() => flagRoom(body)).observe(body, { childList: true, subtree: true, characterData: true });
  flagRoom(body);
}

export { COLOURS, SHOT, nightDay, mapInto, priceText, refund, drawKind };
