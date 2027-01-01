// The ticket page (session 85, board tp01; drawn in session 84): a fan weeks before the gig sees the poster, the price
// and two ways to pay, and after paying, their ticket. The gig's link opens it until the show is live; then the same
// link opens the player page (server/app.js ticketFirst), where the ticket is the same one: this page keeps it under
// the same names in this browser (the pass, the venue ticket's 32 bytes, the card payment's id) as the player page.
// Paying in Bitcoin fills this browser's own wallet from any Lightning or Cashu wallet with the price, then pays the
// ticket's 402 from it at once; nothing waits on the fan but their own wallet. Paying by card is session 80's: Stripe's
// own form, the money straight to the artist's Stripe, the NutPub asking Stripe before giving the ticket.
import { sellsWhole } from './ways.js';
import { clock, UK, priceOf, pounds, satsText, homeLine, viewOf, FREE_WORDS, nightIsOver, ukTime, calledNotice } from './ticketview.js';
import { passkeysWork } from './passkey.js';
import { DEMO_WORDS } from './demo.js';
import { $, body, PREVIEW, HELD, LOOK, PHONE, SIDEWAYS, onPhone, wait, ukNow, first, info, show, path, kind, pence, sats, FREE, DEMO, MINUTE, over, setOver, BOTH, CARDS, WAYS, on, setOn, askPaid, called, OFF, cardOk, payable, skew, setSkew, linked, door, waysHere, NEW } from './ticketpage/base.js';
import { priceText, gigStart, flagStart } from './ticketpage/gig.js';
import { drawFree, getFree, freeStart } from './ticketpage/free.js';
import { bought, doorQr, keepTicket, boughtStart, receivedStart } from './ticketpage/bought.js';
import { resumeCard, cardStart } from './ticketpage/card.js';
import { bitcoinStart, resumeBitcoin } from './ticketpage/bitcoin.js';
import { drawCards, cardsStart, paidLine } from './ticketpage/cards.js';
import { keepStart } from './ticketpage/keep.js';
import { twoStart } from './ticketpage/two.js';
import { leftStart } from './ticketpage/left.js';

// The gig, this browser's pass and what it holds (ticketpage/base.js), then the picture and the facts (ticketpage/gig.js), are
// there before this file runs. Each part below starts at the very spot its lines stood in when it was one file (se27).

if (!onPhone()) $('keep-note').textContent = 'Then open it on your phone.'; // saved on a laptop: that's what saving is for
$('tp-open-qr').src = `/api/show/qr.svg?to=ticket${kind === 'home' && !BOTH ? '&as=home' : ''}${FREE ? '&get=1' : ''}`; // the ticket page, even after the start (8 Dec)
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
  if (sellsWhole(show)) {
    const a = Object.assign(document.createElement('a'), { href: `${location.pathname}?as=home${NEW}`, textContent: 'watch online' });
    const [before, after] = home.split(/watch online/i);
    p.replaceChildren(before, before ? a : Object.assign(a, { textContent: 'Watch online' }), after);
  } else p.textContent = home;
}
const turned = () => body.classList.toggle('tp-side', SIDEWAYS.matches);
for (const m of [PHONE, SIDEWAYS]) m.addEventListener('change', () => { turned(); drawHome(); drawFree(); });
turned();
body.classList.toggle('tp-try', DEMO); // dg01a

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
// Safari can run this before the page's own looks have come (a slow signal): measured then, the photo was a strip for good
// (Rajesh saw it 26 Dec). So it's measured once they're in, and at the latest when everything has loaded.
const looksIn = () => document.readyState === 'complete' || [...document.querySelectorAll('link[rel="stylesheet"]')].every((l) => l.sheet);
if (!looksIn()) addEventListener('load', () => fitHero(), { once: true });
function fitHero() {
  const hero = $('tp-hero');
  hero.style.height = '';
  if (!PHONE.matches || view !== 'buy' || !looksIn()) return;
  const full = hero.offsetHeight;
  const below = $(CARDS.length ? 'tp-cards' : 'tp-pays').getBoundingClientRect().bottom - hero.getBoundingClientRect().bottom;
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
let roomOut = !!first?.soldOut;
function render() {
  const { draft, anyNumber } = info; // or01b: not opened on Your ticket yet; no number of places
  let v = viewOf({ show, door, kind, cardOk, payable, preview: PREVIEW && !HELD, over, called, draft, anyNumber });
  if (kind === 'room') roomOut = !!door.soldOut && !PREVIEW;
  // Two tickets, and only one of them can be had: the two still show, the room's with Sold out on it (tp07; dg01e2).
  if (BOTH && ['soldout', 'notyet'].includes(v) && viewOf({ show, kind: 'home', cardOk, payable, over, called, draft }) === 'buy') v = 'buy';
  drawNotice(v === 'bought');
  // Called off (Rajesh 22 Dec): one card for everyone, the news left, the night right; a ticket is only a line in it.
  if (OFF) { $('tp-notice').append(document.querySelector('.tp-facts')); $('nt-kind').hidden = v !== 'bought'; $('nt-kind').textContent = info.asDemo ? DEMO_WORDS[kind === 'room' ? 'kind' : 'kindHome'] : kind === 'room' ? 'Your ticket · the room' : 'Your ticket · watch online'; setTimeout(keepTicket, 0); return setView('called'); }
  setTimeout(keepTicket, 0);
  if (v === 'bought') { bought(); setView('bought'); return doorQr(); } // the code with the ticket, not at the next second
  const ways = waysHere();
  $('pay-btc').hidden = !ways.bitcoin || v !== 'buy';
  $('pay-card').hidden = !ways.card || v !== 'buy';
  $('tp-pays').classList.toggle('one', FREE || ways.bitcoin !== ways.card);
  $('get-free').hidden = !FREE || v !== 'buy';
  $('tp-pays').hidden = !!CARDS.length || v !== 'buy';
  $('tp-after').hidden = v !== 'buy';
  $('tp-refund').hidden = FREE || !!info.demo || v !== 'buy';
  $('tp-gets').hidden = $('tp-pounds').parentElement.hidden = v === 'none';
  const state = FREE && v === 'notyet' ? FREE_WORDS.notyet : v === 'soldout' ? 'Sold out.' : v === 'notyet' ? 'Tickets aren’t on sale yet.'
    : v === 'none' ? (show.stream?.mode === 'free' ? `Free to watch online${show.streams ? ` from ${clock(show.streams)} ${UK}` : ''}, on this page.` : show.stream?.mode === 'pay' ? `Watch online${show.streams ? ` from ${clock(show.streams)} ${UK}` : ''}, by the minute, on this page.` : 'Tickets aren’t on sale yet.')
      : door.refunded || (v === 'buy' ? paidLine() : '');
  $('tp-state').textContent = state;
  $('tp-state').hidden = !state;
  $('tp-sats').textContent = $('tp-sats-top').textContent = pence && sats && ways.bitcoin ? satsText(sats) : ''; // no "or" (Rajesh, 25 Dec): the two pays say it
  // Not on sold out (Rajesh, session 85b): that page answers from Sold out, with what's left (watching online). A fan's
  // ticket opens by itself on the phone they bought with, where its door QR lives.
  $('tp-find-row').hidden = PREVIEW || DEMO || !passkeysWork() || v !== 'buy';
  $('tp-open').hidden = PREVIEW;
  // Sold out takes the price's place (said once, not under it too); a phone's top corner says it as well.
  if (v === 'soldout') { $('tp-pounds').textContent = $('tp-price-top').textContent = FREE ? FREE_WORDS.full : 'Sold out'; $('tp-sats').textContent = $('tp-sats-top').textContent = ''; $('tp-state').hidden = true; }
  else if (v === 'over') $('tp-pounds').textContent = $('tp-price-top').textContent = door.night?.inAt ? FREE_WORDS.cheers : FREE_WORDS.over; // as Sold out: one big word
  else if (FREE) $('tp-pounds').textContent = $('tp-price-top').textContent = priceText; // a place came free again
  const two = CARDS.length > 0 && v === 'buy';
  body.classList.toggle('tp-both', two); // the two tickets in the box's place (ticket.css)
  drawCards(two, roomOut);
  setView(v);
  if (info.demo && v === 'none') import('./ticketpage/sofa.js').then((m) => m.sofa($('tp-buy'), show.stream)).catch(() => {}); // by the minute (dg01f): the offer, on paper
}

gigStart(); // the chips, Share, Add to calendar
boughtStart(); // the door QR and the night
flagStart();
receivedStart();
cardStart();
bitcoinStart();
cardsStart(); // In the room and Watch online, on a gig that sells both
freeStart();
keepStart(); // the ticket in a passkey
twoStart(); // somebody's ticket link on a phone that has a ticket

leftStart(fitHero);
render();
if (!PREVIEW) { resumeCard(); resumeBitcoin(); }
// Opened by the scan on a laptop's page (tp09): that was the asking. Once only: the address forgets it, so a reload, a
// shared link or Back never takes a second ticket. Someone who has one already just sees it.
if (linked.has('get')) {
  history.replaceState(null, '', location.pathname + location.search);
  if (FREE && view === 'buy') getFree();
}

// ---- The gig as it is now (mo36a): each time the fan looks at an open page, and when the gig has been saved since, its
// date, times, place and news are asked again; anything changed, and the page is loaded afresh. Not in the middle of paying.
const factsOf = (i) => JSON.stringify([priceOf(i.show || {}, 'room'), priceOf(i.show || {}, 'home'), i.show?.date, i.show?.doors, i.show?.streams, i.show?.lastOrders, i.show?.venue, i.show?.town, i.show?.postcode, i.show?.meetup, i.show?.support, i.called || null, !!i.draft]);
let looked = Date.now();
async function lookAgain() {
  if (PREVIEW || DEMO || ['card', 'btc'].includes(view)) return false; // a demo's gig never changes, and a visitor may be writing on its ticket (dg01c)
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
    if (s?.now) setSkew(s.now - Date.now());
    if (s?.updated && info.updated && s.updated !== info.updated) { if (await lookAgain()) info.updated = s.updated; } // no answer: asked again next time
    // A free ticket's link stays this page all night (server/app.js ticketFirst): only its end changes it.
    const is = nightIsOver(show, s?.stage, ukTime(Date.now() + skew));
    if (s && is !== over && !['card', 'btc'].includes(view)) { setOver(is); render(); } // paying: the server's answer says it
    // Both ways to watch are sold (ww01): the prices stay, and By the minute can be watched now; a ticket's holder goes to the show.
    if (s?.stage && WAYS && view !== 'bought') { const is = ['open', 'on'].includes(s.stage); if (is !== on) { setOn(is); if (is && kind === 'home' && location.pathname === path) history.replaceState(null, '', `/ticket?as=home${NEW}`); if (view === 'buy') render(); } }
    else if (FREE) {} else if (s?.stage && s.stage !== 'doors' && location.pathname === path && !['card', 'btc'].includes(view)) return location.reload();
    // Sold out: the artist may add tickets (Max. capacity in Plan gig); Pay comes back on this page, with a word.
    if (view === 'soldout' || (view === 'buy' && roomOut)) {
      const o = await fetch('/api/show/sold-out').then((r) => r.json()).catch(() => null);
      if (o && !o.soldOut) { door.soldOut = roomOut = false; if (first) first.soldOut = false; render(); $('tp-state').textContent = FREE ? FREE_WORDS.more : 'More tickets just went on sale.'; $('tp-state').hidden = false; }
    }
  }
  watchStage();
}
if (!PREVIEW) watchStage();

export { view, setView, render };
if (LOOK) import('./ticketpage/look.js').then((l) => l.dress(LOOK)); // up01b: in Your ticket's phone
if (DEMO && MINUTE) import('./ticketpage/try.js').then((t) => t.drawTry()).catch(() => {}); // dg01f: no ticket, so the last screens straight away
