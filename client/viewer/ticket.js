// The gig page's ticket: the door, the drink, the Ticket tab, passkeys, the Pint Signal, saving the ticket and the receipt.
import { stepAt, STEP, qrFrom } from '../../server/totp.js';
import { seedFor, keepSeed, seedText, userIdOf, keepSealed, toOpen, signedTicket, proofAt, inAt } from '../ticket.js';
import { passkeysWork, makePasskey, checkPasskey, tidyPasskeys, handleOf, keepHandle } from '../passkey.js';
import { pintGlass, playCoin, stillCode } from '../pint.js';
import { show, pass, judge, judgeGig, door, skew, stage, ukNow, online, MOD, free, spentHere, tippedHere, ticketHere, tab, showTab, render, gonePass } from '../viewer.js';
import { KEEP, AS, TICKET_VIEW, $, say } from './base.js';
import { reads } from './money.js';
import { IN_SHOW } from './judge-box.js';
import { pays, leaveFull } from './player.js';

// The same split as the server's (server/shows.js ticketSplit): with the venue, the drink comes out of the price.
const split = () => {
  const total = show.ticket.price || 0;
  const drink = show.drink.mode === 'artist' ? Math.min(show.drink.price || 0, total) : 0;
  return { artist: total - drink, drink, total };
};
let DUE; // set in ticketStart1()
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
let GIG3; // set in ticketStart1()
let HOLD; // set in ticketStart1()
let PASSKEYS; // set in ticketStart1()
// Gig 3's Not now, kept for this ticket through a reload (session 51: Show Time reloaded, and the fan's phone asked again).
const SKIP = 'nutpub-keep-skip';
const skipMark = () => (pass ? String(pass).slice(0, 12) : '');
let keepSkipped; // set in ticketStart1()
// The passkey comes first, straight after paying: one button, "Press to save ticket now". Only after a cancel or a failure does the ticket show without it, so nobody is stuck at the door.
let keepTried = false;
// Wallet cards are held back from fans before 27 Nov (12 Nov): a card can't get anyone in (Apple won't let us change
// its QR), but people take a Wallet card for the ticket. The code stays (server/pass.js, gwallet.js); the buttons go.
const WALLET_CARDS = false;
// The door's QR, drawn here from the blind-signed ticket: the ticket and a signature of the 15-second step by the
// ticket's own key (blind.js), new every 15 seconds on the server's clock (skew), with no signal needed once the page
// has the ticket. A screenshot goes stale.
let qrDrawn = '';
async function doorQr() {
  if (!door.mine || $('door-pass').hidden) return;
  const step = stepAt(Date.now() + skew);
  const want = `${door.mine.t.y}.${step}`;
  if (qrDrawn === want) return;
  qrDrawn = want;
  try {
    const { qrSvg } = await import('../qr.js');
    const svg = await qrSvg(`${location.origin}/door.html#b=${proofAt(door.mine, step)}`, { icons: true }); // a peanut, a mic and a beer
    if (qrDrawn === want) $('door-qr').src = $('door-qr-tab').src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  } catch (e) { if (qrDrawn === want) qrDrawn = ''; throw e; } // try again next second, not next step
}
// Under the QR: a bar that empties as its step runs out, on the server's clock.
function doorBar() {
  const left = 1 - (((Date.now() + skew) / 1000) % STEP) / STEP;
  $('door-bar-fill').style.width = $('door-bar-tab-fill').style.width = `${Math.round(left * 100)}%`;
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
    $('drink-note').textContent = `${door.drink.card ? 'In your ticket.' : 'Paid for and locked to the bar.'} It reaches your phone ${show.drink?.at ? `at ${show.drink.at}` : 'when the show starts'}.`;
    if (coin.id !== 'soon') { coin.player?.stop(); coin = { id: 'soon', player: null }; $('drink-coin').replaceChildren(pintGlass({ empty: true })); }
    return;
  }
  $('drink-title').textContent = 'Your drink';
  $('drink-note').textContent = coin.failed ? 'This drink’s QR didn’t load: reload the page.'
    : door.drink.card ? `Show it at the bar. It’s in your ticket, on ${show.artist || 'the artist'}.`
      : `Show it at the bar. Locked to the bar until ${show.lastOrders || 'last orders'}; if it’s not poured by then, it goes back to ${show.artist || 'the artist'}.`;
  if (coin.id === door.drink.id) return;
  coin = { id: door.drink.id, player: null };
  const glass = pintGlass({ artist: show.artist });
  $('drink-coin').replaceChildren(glass);
  const failed = () => { coin.failed = true; $('drink-note').textContent = 'This drink’s QR didn’t load: reload the page.'; };
  // A drink in a ticket paid by card (session 83): no coin to play; the still QR to the bar's page, in the same glass.
  if (door.drink.card) { stillCode(glass, `${location.origin}/bar.html#d=${door.drink.id}`); return; }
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
// The Ticket tab when watching online: how this page watches, and the venue ticket on the venue's page beside it.
// (The venue's page shows its own ticket box, door QR and drink there, with "Watch online instead".)
function ticketTab({ room, ticket, closed, s, confirmed }) {
  const online = show.stream.mode === 'ticket';
  if (room) { // a venue ticket with no door QR to show: say so, so the tab is never empty
    $('tt-online').hidden = !ticket || closed || confirmed || !$('door-pass').hidden || !$('door-open').hidden; // session 59: or Open your ticket
    $('tt-online-k').textContent = 'Your venue ticket';
    $('tt-online-k').hidden = false;
    $('tt-online-line').textContent = 'Paid. The video plays free with it.';
    $('tt-online-line').hidden = false;
    $('tt-meter').hidden = true;
    $('tt-venue').hidden = true;
    return;
  }
  $('tt-online').hidden = closed || show.stream.mode === 'off';
  $('tt-online-k').textContent = 'Watching online';
  // Paid (session 82, Rajesh): the player working says it, so no "Paid" card; the wallet comes up (a judge's to-do or
  // the meter keep the card, without the words).
  const paid = online && !!ticket && !MOD;
  $('tt-online-k').hidden = !!(online && !ticket && !MOD) || paid; // session 56 (Rajesh): the Watch online button says it already
  $('tt-online-line').hidden = paid;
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
// No scanner? Show a door word: the phone sends the same proof as its QR, with no pass, and shows the word the door
// gave it (PUNTER-47); the artist lets that word in on Show Time.
let doorWord = null; // { word, until }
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
// A venue ticket's link carries its 32 bytes too (after the #, never sent): without them the door QR can't be made.
const ticketLink = () => { const seed = AS === 'room' && seedText(pass, KEEP); return `${location.origin}${location.pathname}${AS === 'home' ? '?as=home' : ''}#ticket=${pass}${seed ? `&seed=${seed}` : ''}`; };
const shortDay = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/London' }) : '');
const gigLine = () => [show.artist, shortDay(show.date && `${show.date}T12:00:00Z`), show.streams || show.starts].filter(Boolean).join(' · ');
let APPLE; // set in ticketStart4()
function walletLinks(code) {
  for (const id of ['save-wallet', 'door-wallet']) {
    const a = $(id);
    const file = $(`${id}-file`);
    a.hidden = !code;
    file.hidden = !code || APPLE;
    if (!code) continue;
    a.href = `/api/door/ticket.${APPLE ? 'pkpass' : 'gwallet'}?code=${code}`;
    a.textContent = APPLE ? 'Add to Apple Wallet' : 'Add to Google Wallet';
    file.href = `/api/door/ticket.pkpass?code=${code}&open=1`; // a QR to the gig page, not the serial (server/wallet.js)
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
  const qr = room && show.door?.on;
  const from = qr && show.date ? [shortDay(`${qrFrom(show.date).slice(0, 10)}T12:00:00Z`), show.streams].filter(Boolean).join(', ') : '';
  $('st-next').textContent = qr ? `Your door QR shows here from ${from.replace(/ /g, '\u00a0')}` : `The show plays here on ${day.replace(/ /g, '\u00a0')}`;
  $('st-next').parentElement.hidden = qr && qrOpen(); // the QR is right there
  $('st-where').textContent = `${location.host}${location.pathname}`;
}
// The door QR from a day ahead (session 75, server/totp.js qrFrom), so a fan can see it works before setting off; the
// chat, tips and wallet still wait for the gig day.
const qrOpen = () => !show.date || ukNow() >= qrFrom(show.date, show.streams);

// Run by the main file where this code was, so everything happens in the same order as before.
export function ticketStart1() {
  // The drink failed at the door after the ticket went through: remembered in this browser, so the phone offers it again.
  DUE = `nutpub-drink-due${KEEP}`;
  // Passkeys (passkey.js): on the page itself, not in the setup page's frames. None on a judge's stage (/judge, 14 Nov):
  // no Save ticket, no Find my ticket; the ticket lives in this browser, with its link to keep. Gig 3, the night at the
  // venue (session 39), has one optional step: Save your ticket as a passkey, on the fan's phone beside Show Time too.
  GIG3 = judge && judgeGig === 'pickle' && AS === 'room'; // the venue's page only, not the desktop view
  // Gig 3's desktop view on Show Time (Rajesh 20 Nov): like the fan's phone, Doors · chat open and no play until Start show,
  // so judges don't press play on the wrong player.
  HOLD = judge && judgeGig === 'pickle' && AS === 'home' && IN_SHOW;
  PASSKEYS = passkeysWork() && !TICKET_VIEW && (GIG3 || (top === self && !judge));
  keepSkipped = (() => { try { return !!skipMark() && localStorage.getItem(SKIP) === skipMark(); } catch { return false; } })();
}

// Run by the main file where this code was, so everything happens in the same order as before.
export function ticketStart2() {
  setInterval(() => { if (!document.hidden) { doorQr().catch(() => {}); if (!$('door-screen').hidden || !$('door-pass').hidden) doorBar(); } }, 1000);
}

// Run by the main file where this code was, so everything happens in the same order as before.
export function ticketStart3() {
  $('drink-open').onclick = () => { leaveFull(); showTab('ticket'); $('tab-ticket').scrollIntoView({ block: 'start' }); };
  // The ticket's QR, full screen: big and plain, so the door's camera reads it at once.
  $('door-show').onclick = async () => {
    $('door-artist').textContent = show.artist || '';
    $('door-when').textContent = [show.date === ukNow().slice(0, 10) ? 'Tonight' : shortDay(show.date && `${show.date}T12:00:00Z`), venueName()].filter(Boolean).join(' · ');
    $('door-in').hidden = true; $('door-qr').hidden = false; $('door-bar').hidden = $('door-note').hidden = false; doorBar(); $('door-small').textContent = `${location.host}${location.pathname}`; $('door-small').classList.add('door-url'); // the artist's own address
    $('door-screen').hidden = false;
    $('door-close').focus();
  };
  $('door-close').onclick = () => { $('door-screen').hidden = true; };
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
}

// Run by the main file where this code was, so everything happens in the same order as before.
export function ticketStart4() {
  // ---- Save your ticket: it lives in this browser, which can forget it after a week away. The link brings it back, on any device.
  // On the Ticket tab: the receipt at the top, Find my ticket under the cards.
  if (AS === 'home') { $('tab-ticket').prepend($('save-ticket')); $('tab-ticket').append($('find')); }
  // The venue ticket in the phone's wallet (the door check on): Apple Wallet on Apple devices, Google Wallet elsewhere
  // (Android, and Chrome on a computer, which saves it to the Google account). Not on Apple, the same .pkpass file as
  // Apple's for open-source wallets (Catima, PassAndroid): kept on the phone, no account. The card carries the page's door QR.
  APPLE = /iPhone|iPad|Macintosh/.test(navigator.userAgent);
  $('save-link').onclick = async () => {
    const url = ticketLink();
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) return await navigator.share({ title: 'My ticket', text: `My ticket: ${gigLine()}`, url });
      await navigator.clipboard.writeText(url);
      $('save-link').textContent = 'Link copied ✓';
    } catch { /* the share sheet was closed */ }
  };
}

export { qrOpen, myDoor, split, drinkDue, receipt, walletLinks, WALLET_CARDS, HOLD, PASSKEYS, keepSkipped, keepTried, GIG3, doorWord, shortDay, venueName, doorQr, coinDrink, soonDrink, ticketTab, owe, withTicket, pint, tidyKeys, drinkReady };
