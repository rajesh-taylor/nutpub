// The bought ticket (ticketpage.js): the card, the door QR, the night, the ticket kept for no signal, and Payment received.
import { dayLong, dayShort, timesLine, supportLine, atClock, walletsFor, ticketSteps, chatPress, NO_SIGNAL_TICKET, nightWords, insideWords, todayWord, SHOW_AT } from '../ticketview.js';
import { wholeHeard } from '../ways.js';
import { received, W } from '../viewer/received.js';
import { doorLink } from '../ticket.js';
import { passkeysWork } from '../passkey.js';
import { stepAt, STEP } from '../../server/totp.js';
import { frameSay, frameRun } from '../qframe.js';
import { dropMe } from '../kept-ticket.js';
import { keepPage, dropPage, freshen, wasKept } from '../keep-page.js';
import { $, body, PREVIEW, HELD, PHONE, SIDEWAYS, offline, ukNow, info, show, walletCards, path, AS, kind, FREE, DEMO, called, OFF, place, skew, myDoor, door, setDoor, NEW, firstStage } from './base.js';
import { DEMO_WORDS } from '../demo.js';
import { COLOURS, SHOT, nightDay, mapInto } from './gig.js';
import { view, render } from '../ticketpage.js';

const QF = $('tk-qr').querySelector('.qf'); // the door QR's frame

// ---- Bought: the ticket card, the door QR from the day before, the passkey, the phone's own wallet.
// A note in lines of its own (Rajesh, session 85b: the door QR's three short lines beside it).
function lines(el, text) {
  el.replaceChildren(...[].concat(text).map((t) => Object.assign(document.createElement('span'), { textContent: t })));
}
function bought() {
  const room = kind === 'room';
  const demo = DEMO || info.asDemo; // an invited organiser's paid gig (fr01) as well as the demos
  $('tk-kind').textContent = room ? (demo ? DEMO_WORDS.kind : 'Your ticket · the room') : demo ? DEMO_WORDS.kindHome : 'Your ticket · watch online';
  $('tk-artist').textContent = show.artist || '';
  $('tk-artist').classList.toggle('long', (show.artist || '').length > 12);
  // On the gig day the place leads (Rajesh, tp04: getting there is the job now): Tonight, then the venue big with its
  // map link; before the day the date leads (the costly mistake is the wrong day).
  const tonight = room && show.date === ukNow().slice(0, 10);
  $('tp-ticket').classList.toggle('tonight', tonight);
  $('tk-when').textContent = tonight ? todayWord(show) : dayLong(nightDay);
  $('tk-times').textContent = called?.state === 'moved' ? [timesLine(show), `Was ${dayShort(called.was)}`].filter(Boolean).join('\n') : timesLine(show);
  $('tk-support').textContent = supportLine(show);
  $('tk-support').hidden = !supportLine(show);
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
  $('tk-in').textContent = !night.inAt ? '' : DEMO ? 'In' : `In, ${atClock(night.inAt)}`; // a demo's night is weeks away: no time beside its date
  $('tp-ticket').classList.toggle('in', !!night.inAt);
  $('tk-qr').hidden = !showQr;
  $('tk-open-row').hidden = !(scan && !door.mine && door.sealed);
  // What to do next (tp03): the door QR's lines, or when and where a Watch online ticket plays.
  const can = passkeysWork() && !PREVIEW;
  const steps = ticketSteps({ show, kind, now: ukNow(), sealed: !door.mine && !!door.sealed, saved: !!door.passkey });
  const chat = room ? chatWords() : '';
  $('tk-watch-row').hidden = !steps.watch && !chat;
  $('tk-watch').textContent = chat || 'Watch now';
  $('tk-watch').className = chat ? 'tp-quiet' : 'tp-go';
  $('tk-watch').href = `${path}?live${room ? '' : '&as=home'}${NEW}`; // the ticket it was bought as (dg01e2)
  watching = !!steps.watch; chatting = chat;
  const note = (night.inAt ? nightLines() : offline ? [NO_SIGNAL_TICKET] : DEMO && !room ? [] : steps.lines).filter(Boolean); // in at the door: the drink waiting, poured, or the night (85c); a demo's Watch online has its press there (try.js)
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
  if (done && !DEMO) $('tp-keep').hidden = true;
  if (DEMO) import('./try.js').then((t) => t.drawTry()).catch(() => {}); // a demo's own next press, in the place of these
  $('keep').hidden = $('keep-note').hidden = !can || !!door.passkey || done;
  $('keep-done').hidden = $('saved-note').hidden = !door.passkey;
  // The phone's own wallet: Apple on an iPhone, Google on Android, both on a laptop. The card is the reminder (no QR:
  // a card's QR can't change); the way in stays this page's QR. Only for a venue ticket with the door check on.
  const local = /(^|\.)localhost$/.test(location.hostname);
  const wallets = room && show.door?.on && door.code && !done ? walletsFor(HELD ? 'iPhone' : navigator.userAgent) : [];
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
      const { qrArtSrc } = await import('../qr-art.js');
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
  if (PREVIEW || DEMO || kind !== 'room' || AS === 'home' || (!show.date && !OFF)) return;
  if (OFF || nightGone() || (!offline && !door.ticket)) { dropMe(); if (wasKept() || navigator.serviceWorker?.controller) dropPage('ticket', PATHS); return; }
  if (!offline && view === 'bought' && show.door?.on) keepPage('ticket', { path: '/ticket', paths: PATHS, also: [SHOT.url, SHOT.small] });
}
const tonight = () => !!show.date && ukNow().slice(0, 10) >= show.date;
// A Watch online ticket's Watch now shows once the show has started; a room ticket's Chat and tip once they're in.
let watching = false; let chatting = '';
const chatWords = () => (DEMO || PREVIEW || offline ? '' : chatPress({ show, stage: firstStage.stage, now: ukNow(), inside: !!door.night?.inAt }));
export function boughtStart() {
  requestAnimationFrame(barLoop);
  setInterval(async () => { // the site answers again: its own answer, and its own page
    if (!offline || document.hidden) return;
    const d = await myDoor().catch(() => null);
    if (offline || !d) return;
    setDoor(d);
    render();
    if (wasKept()) freshen(true);
  }, 8000);
  setInterval(async () => {
    if (document.hidden || PREVIEW || view !== 'bought' || kind !== 'room' || !show.door?.on || !door.mine || !tonight()) return;
    const n = door.night || {};
    if (n.drink?.poured || (n.inAt && !door.bar)) return; // nothing more to come
    const was = JSON.stringify(n);
    const d = await myDoor().catch(() => null);
    if (!d?.mine) return;
    setDoor(d);
    if (JSON.stringify(door.night) === was) return;
    bought();
    if (door.night.drink?.poured && !JSON.parse(was).drink?.poured) $('tk-pint').classList.add('pour');
    else if (door.night.drink && !JSON.parse(was).drink) $('tp-ticket').classList.add('reveal');
  }, 5000);
  setInterval(() => {
    if (document.hidden) return;
    if (view === 'bought' && kind !== 'room' && !!ticketSteps({ show, kind, now: ukNow() }).watch !== watching) bought();
    if (view === 'bought' && kind === 'room' && chatWords() !== chatting) bought();
    doorQr();
  }, 1000);
}

// ---- Payment received, by card or in Bitcoin.
const landed = async (line, small = '') => {
  setDoor(await myDoor());
  if (kind === 'home') wholeHeard('-home');
  render();
  // No Done (Rajesh 8 Dec): Save my ticket is the one press. On a laptop the ticket is beside it, not below (tp04).
  received({ line: PHONE.matches ? line : line.replace(/ (Your ticket is|Both are) below\.$/, ''), small, stay: true, done: false });
  placeReceived();
};
// Save my ticket is always in sight (dg01d): beside the ticket on a wide laptop; in a narrower window, on the ticket's own left
// half, under the address. It fell below the ticket there, where nobody scrolls.
const NARROW = matchMedia('(min-width: 761px) and (max-width: 1240px)');
const placeKeep = () => (NARROW.matches && !SIDEWAYS.matches ? document.querySelector('.tk-top') : $('tp-bought')).append($('tp-keep'));
// Payment received: top right on a laptop, as on the gig page (Rajesh, 25 Dec); on a phone, above the ticket.
function placeReceived() {
  const r = $('received');
  if (!r) return;
  // tp04: on a phone it sits above the ticket and scrolls away with the page, never pinned over the QR.
  if (view === 'bought' && PHONE.matches) $('tp-bought').prepend(r);
  else if (r.parentElement !== body) body.append(r);
}
export function receivedStart() {
  PHONE.addEventListener('change', placeReceived);
  placeKeep();
  for (const m of [NARROW, SIDEWAYS]) m.addEventListener('change', placeKeep);
}
const ticketWords = (amount, later = false) => (later ? W.laterTicket(amount, kind, false) : kind === 'home' ? W.online(amount) : W.venue(amount, false, show.artist));

export { bought, doorQr, keepTicket, landed, ticketWords };
