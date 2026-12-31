// The ticket page's settings, before anything is drawn (ticketpage.js): the gig as the server filled it in, this browser's
// pass, and what it holds. Every other part reads these; nothing here draws but the no-signal line.
import { kindOf, priceOf, isFree, nightIsOver, ukTime, bothKinds, cardsOf, placeOf, nightOf, waysOf } from '../ticketview.js';
import { sellsBoth, wholeLeft, penceLeft } from '../ways.js';
import { shortY } from '../../server/blind.js';
import { toOpen, signedTicket, standIn } from '../ticket.js';
import { linkOf, passHere, takeLink, isTicket } from '../two-tickets.js';
import { keepMe, keptMe, keptSkew, dropMe } from '../kept-ticket.js';
import { wasKept } from '../keep-page.js';
import { forgetHere, DEMO_WATCHED } from '../demo.js';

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
// up01b: the organiser's own ticket in Your ticket's phone (/my-ticket): this page with what they've typed on it, saved or not.
const LOOK = PREVIEW && !info.demo && new URLSearchParams(location.search).has('mine') ? await import('./look.js').then((l) => l.hear(info), () => new Promise(() => {})) : null; // didn't come: this one draws nothing, and Your ticket asks for another
const { show, cardTips: stripeInfo = null, cardTickets: cardInfo = null, refunds = null, walletCards = {}, path = '/' } = info;
// Which show page the address asks for, carried on to it: ?new or ?old (server/app.js page()).
const NEW = ['new', 'old'].filter((w) => new URLSearchParams(location.search).has(w)).map((w) => `&${w}`).join('');
// A moderator's link (#mod=… or #invite=…): the player page, where mods work (?live always opens it).
if (/(^|[#&])(mod|invite)=/.test(location.hash)) { location.replace(`${path}?live${NEW}${location.hash}`); await new Promise(() => {}); }

// dg01c: Now make yours. On a demo only, the name, the place, the prices and the picture this visitor chose stand in for the
// demo's in the phones on the last screen, which are this page in a frame; this page itself stays the demo's (dg01e2), and so do the frames of
// the demo's own night (?own), shown first. Opened again from the demo's own address (#new): gone. SAVED (dg01d): the frame that shows the ticket itself, as it's kept.
const YOURS = info.demo ? await import('./yours.js').then((y) => { if (PREVIEW) return new URLSearchParams(location.search).has('own') ? null : y.putOn(info); if (new URLSearchParams(location.hash.slice(1)).has('new')) y.forget(); return y.yoursHere(); }).catch(() => null) : null;
const SAVED = PREVIEW && !!info.demo && new URLSearchParams(location.search).has('saved');
const HELD = SAVED || (!!LOOK && (LOOK.v !== 'before' || LOOK.full)); // a frame that shows the ticket itself, not what the link opens
if (PREVIEW && info.demo) body.classList.add('tp-framed');
// The ticket this page is for just now: in the room, or watching online. let, all of them: a gig that sells both has the two on
// one page (dg01e2), and a press on either makes the page that ticket's (pickKind, below) with no reload.
let AS = new URLSearchParams(location.search).get('as') === 'home' ? 'home' : 'room';
let kind = kindOf(show, AS);
const keepOf = (k) => (k === 'home' ? '-home' : '');
let KEEP = keepOf(kind);
// The whole show or by the minute, on one gig (ww01). What this browser has paid for minutes tonight comes off the whole show's price;
// under £1 left, no card (server/cardticket.js okPence).
const WAYS = sellsBoth(show);
let paid = 0;
const priceHere = (k) => {
  const p = priceOf(show, k);
  if (k !== 'home' || !paid) return p;
  const left = penceLeft(show, p.pence, paid);
  return { pence: left < 100 ? 0 : left, sats: wholeLeft(show, paid) };
};
let { pence, sats } = priceHere(kind);
// A free ticket (wn15): one press, and not a word about money on the page. over: the night has been.
const FREE = kind === 'room' && isFree(show);
let over = !LOOK && nightIsOver(show, firstStage.stage, ukTime());
const setOver = (is) => { over = is; }; // a press and the watch on the stage set it too
// dg01a: a demo a stranger finishes alone (/try/bakers): the ticket shows on whatever they hold, then ticketpage/try.js.
const DEMO = !!info.demo && !PREVIEW;
// By the minute, nothing to buy first (dg01f): that demo is its show page, and this page only its last screens. Not watched yet: there.
const MINUTE = !!info.demo && show.stream?.mode === 'pay' && !show.ticket?.on;
const SHOW_AT = `${path}?live&as=home${NEW}`;
if (DEMO && MINUTE && !(() => { try { return sessionStorage.getItem(DEMO_WATCHED); } catch { return ''; } })()) { location.replace(`${SHOW_AT}${location.hash}`); await new Promise(() => {}); }
const DEMO_CARD = !!info.demoCard && !PREVIEW; // dg01b: Pay by Card there is one press, no form; and on an invited stage's Demo gig (fr01)
// In the room and Watch online, on a gig that sells both (tp07): two cards, each with its own two pays (dg01e2).
const BOTH = bothKinds(show);
const CARDS = cardsOf(show); // the tickets drawn side by side: those two, or Watch online alone with its two prices (ww01)
// Postponed, cancelled or moved (mo36a; server/plans.js). OFF: nothing to get, and nothing to show at the door.
const called = info.called || null;
const OFF = ['postponed', 'cancelled'].includes(called?.state) ? called.state : '';
const cardOk = !!(stripeInfo && cardInfo && cardInfo[kind]);
const payable = PREVIEW || !!info.artistKey; // Plan gig's own phone always shows the price
// The ways to pay for one kind of ticket at what's left to pay here: no card under £1 (ww01).
const waysHere = (k = kind) => {
  const p = priceHere(k);
  return waysOf({ show: { ...show, [k === 'home' ? 'online' : 'ticket']: { price: p.sats, fiat: p.pence / 100 } }, kind: k, cardOk: !!(stripeInfo && cardInfo?.[k]), payable, door: k === kind ? door : {} });
};
// A Bar collab's drink is a surprise (Rajesh, session 85): no word of it on this page until the door lets the fan in
// (session 85c, nightOf): then, as the artist chose, at once or when they tell the room.
const place = placeOf(show);
const artist = show.artist || 'The artist';
let skew = wasKept() ? keptSkew() : firstStage.now ? firstStage.now - Date.now() : 0; // kept: the page's own clock is from then
const setSkew = (ms) => { skew = ms; };
document.title = `${show.artist || 'The gig'} · Tickets · The NutPub`;

// ---- This browser's pass: the same one the player page uses (nutpub-pass, or nutpub-pass-home for Watch online).
// A ticket's link (#ticket=<pass>&seed=…, the player page's Save ticket) brings it to this browser too. Somebody else's, on
// a phone that has a ticket already: this one stays, and the page asks (ticketpage/two.js). The link waits in the address
// until it's answered, so a reload asks again.
const linked = new URLSearchParams(location.hash.slice(1));
const linkHere = PREVIEW ? null : linkOf(location.hash);
let asked = null;
if (linkHere) {
  const mine = passHere(KEEP);
  if (mine && mine !== linkHere.pass && await isTicket(mine, ask, kind === 'room' ? keptMe(mine) : null)) asked = linkHere;
  else { takeLink(linkHere, KEEP, false); history.replaceState(null, '', location.pathname + location.search); }
}
// Opened from its own address (public/try.html, #new): from the start, whatever this browser held. A reload goes on.
if (DEMO && linked.has('new')) { forgetDemo(); history.replaceState(null, '', location.pathname + location.search); }
// Everything a visitor did on a demo: both tickets, and that they've watched (try.js).
function forgetDemo() { forgetHere(); dropMe(); }
let pass = LOOK || (PREVIEW && !SAVED) ? null : passHere(KEEP); // cut short or changed on the phone: as if there were none
const dropPass = () => { pass = null; try { localStorage.removeItem(`nutpub-pass${KEEP}`); } catch {} };
const setPass = (p) => { pass = p; };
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
// The Fan's ticket phone when they bought Watch online themselves (dg01e2): a room ticket to look at, that no door would take.
const looksLike = async () => ({ ticket: true, ticketKind: 'room', passkey: true, code: 'demo', inside: [], mine: await standIn(), night: {} });
async function myDoor() {
  if (LOOK) return (await import('./look.js')).lookDoor(LOOK); // never this browser's own ticket, which a door would take
  if (SAVED && !pass) return looksLike();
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
  if (SAVED && !d.ticket) return looksLike();
  if (SAVED) { d.inside = []; d.passkey = true; } // the ticket as it's kept, before the door
  if (d.ticketKind === 'room') {
    try { d.mine = await signedTicket(pass, d, KEEP); } catch { d.mine = null; }
    d.sealed = d.mine ? null : toOpen(pass, KEEP);
    d.night = nightOf({ show, door: d, short: d.mine ? shortY(d.mine.t.y) : null, now: ukNow() });
  }
  if (!offline && kind === 'room' && !PREVIEW) { if (d.ticketKind === 'room') keepMe(pass, d, d.mine ? shortY(d.mine.t.y) : null, skew); else dropMe(); }
  return d;
}
let door = await myDoor();
const setDoor = (d) => { door = d; };
// The minutes this browser has paid for, under Watch online's own pass: asked before a price is said, and again before it's paid.
async function askPaid() {
  if (!WAYS || PREVIEW) return;
  const p = kind === 'home' ? pass : passHere('-home');
  const d = p ? await fetch('/api/door/me', { headers: { 'X-Pass': p }, signal: AbortSignal.timeout(4000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null) : {};
  if (!d) return; // no answer: as it was, and the server has the last word
  paid = d.paid || 0;
  if (kind === 'home') { ({ pence, sats } = priceHere('home')); if (d.ticket && !door.ticket) door = await myDoor(); }
}
await askPaid();
// The show is on (doors or not): By the minute can be watched now. On a gig that sells both, watching online's own address plays by
// the minute then, so a page that's about to sell the whole show keeps to /ticket, a reload too.
let on = ['open', 'on'].includes(firstStage.stage);
const setOn = (is) => { on = is; };
const tonight = () => WAYS && on;
// Which of the two tickets (dg01e2): its price, its pass and what this browser already holds of it. The address says which one
// too, so a reload comes back to it. Its own ticket here already: the page shows that, and nothing is paid twice.
async function pickKind(k) {
  if (!BOTH || k === kind) return;
  AS = kind = k;
  KEEP = keepOf(k);
  history.replaceState(null, '', `${tonight() ? '/ticket' : location.pathname}${k === 'home' ? `?as=home${NEW}` : NEW.replace('&', '?')}`);
  pass = passHere(KEEP);
  door = await myDoor();
  await askPaid();
  ({ pence, sats } = priceHere(k));
}

export { waysHere, $, body, PREVIEW, SAVED, HELD, LOOK, PHONE, SIDEWAYS, onPhone, say, wait, offline, ask, post, ukNow, first, healthP, info, firstStage, show, stripeInfo, cardInfo, refunds, walletCards, path, NEW, AS, kind, KEEP, pence, sats, FREE, DEMO, DEMO_CARD, MINUTE, SHOW_AT, YOURS, over, setOver, BOTH, CARDS, WAYS, paid, askPaid, priceHere, on, setOn, called, OFF, cardOk, payable, place, artist, skew, setSkew, linked, asked, pass, setPass, dropPass, ensurePass, myDoor, door, setDoor, pickKind, forgetDemo };
