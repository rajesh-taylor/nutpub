// The door phone (wn14a, look f from wn14b; dr01, drawn in ap02b; /door.html). Screen 1 is the gig's own ticket page (the photo,
// the name, the doors' time, how many are taken) with one button. On the gig's day that's Open the doors: the screen parts and
// the camera's behind it, and everybody who runs the night sees who opened them and when. Opened already, or on any other day,
// it's Start scanning tickets. A door helper presses their own passkey first (they were invited, crew role 'door',
// server/door-phones.js); the artist's or producer's own browser, or a demo's DOOR pass (#k=), opens it without one. Then Ready: the camera in the page reads each ticket's QR (client/scan.js) and the
// answer fills the screen in one solid colour: Come in green, Already in and Try again cream, Sorry rust. Words:
// client/door-words.js. Close door entry, under the camera, asks once and closes every door phone; Open it again undoes it. The phone locks itself after 10 minutes with no scan, or 2 minutes put away.
// Blind-signed tickets (session 39): the door sees that tonight's gig signed the ticket, that its QR is fresh and that
// it's the first time in; never which purchase it came from. The phone's own camera app still works: a ticket's QR is
// a link to /door.html#d=<proof>, which this page scans once it's open.
import { plain } from './passkey-plain.js';
import { fitLine } from './qframe.js';
import { doorPhone, ticketId } from './door-phone.js';
import { newId } from './newid.js';
import { keepPage, dropPage, freshen } from './keep-page.js';
import { checkGet } from '../server/webauthn.js';
import { CHECK_ID, REENTRY, MESSAGES, MESSAGE_SAID, DOOR_PHONE, answersFor, sayFor, statesFor } from './door-words.js';
import { proofIn } from '../server/doorqr.js';
import { doorEdge } from './colour.js';
import { clock, atClock, dayShort, shotOf, todayWord, priceOf, pounds, satsText, isFree, isNight } from './ticketview.js';

const root = document.getElementById('door');
// One QR for the door and the bar (session 85c): a phone made the bar's scanner (its BAR pass) pours instead.
try {
  if (new URLSearchParams(location.hash.slice(1)).get('k')) localStorage.setItem('nutpub-scan', 'door');
  else if (localStorage.getItem('nutpub-scan') === 'bar') { location.replace(`/bar.html${location.hash}`); await new Promise(() => {}); }
} catch {}

const AWAY_MS = 2 * 60_000; // put away (the page hidden) for 2 minutes: locked
const HOLD = { go: 3500, check: 6000, no: 6000 }; // how long an answer stays (a tap goes back sooner)
const SAME_MS = 10_000; // the same ticket held up again just after its answer: not read again
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch {} },
  keys: () => { try { return Object.keys(localStorage); } catch { return []; } },
};
const hash = new URLSearchParams(location.hash.slice(1));
if (hash.get('k')) store.set('nutpub-door', hash.get('k')); // a demo's DOOR pass (it opens a practice stage's door only)
let artist = store.get('nutpub-admin'); // the artist's (or producer's) own browser; forgotten here if the server no longer knows it (openDoor)
const pass = () => (front.practice ? store.get('nutpub-door') : null); // a pass saved before door helpers had passkeys opens nothing now
let pending = proofIn(hash); // a ticket's QR opened by the camera app
const oldPage = !!hash.get('t');
const code = hash.get('c'); // straight from the invite: a one-time sign-in code
const passId = newId(); // this phone's own: if the answer to the code is lost, it may ask again
let passCode = hash.get('p'); // a Door pass for tonight's QR (Cellar): a one-time code
const DONE = '#finished'; // a Door pass's phone that has finished says so in its own address, and nowhere else: a reload stays finished
const over = location.hash === DONE;
const wipe = (to = '') => history.replaceState(null, '', location.pathname + location.search + to);
if (location.hash && !over) wipe(); // nothing else stays in the address bar

let paint = () => {};
// What this phone knows and keeps: its session, what's still to send, the count (client/door-phone.js).
const p = doorPhone({ store, fetch: (...a) => fetch(...a), host: location.host, changed: () => { if (isOpen() && p.known) front.doors = p.counted.doors; paint(); }, adopt: () => ({ artist, pass: pass() }) });
const isOpen = () => p.open || !!artist || !!pass();
// Opened with a Door pass: no passkey could open it again, so once it's off the door it has no Start button (rh01b).
let byPass = over || !!passCode || !!p.tonight;
const el = (tag, cls, text) => Object.assign(document.createElement(tag), cls ? { className: cls } : {}, text != null ? { textContent: text } : {});
const sign = () => { const s = el('p', 'sign'); s.innerHTML = 'THE NUTPU<span class="nb">₿</span><span class="sr">B</span>'; return s; };

// ---- The gig, as its ticket page shows it, and the door's state.
let gig = { show: {}, info: {} };
let front = { state: 'before', on: true, practice: false };
const adults = () => gig.show.age === 18;
// The door as it was last pressed: { is: 'open' | 'shut' | '' }. A locked phone has only what the site tells anyone, unless a
// press of its own is still to send.
const doorsNow = () => (((isOpen() && p.known) || p.queue.some((i) => i.kind === 'open' || i.kind === 'shut') ? p.counted.doors : front.doors) || { is: '' });
// The gig's own day, to 6am. Nobody has opened the doors yet, and somebody should: a demo's door has no doors to open.
const isDay = () => isNight(gig.show.date, p.now());
const unopened = () => isDay() && !front.practice && !front.called && !doorsNow().is && ['before', 'doors'].includes(front.state);
const free = () => isFree(gig.show); // a free ticket (wn15): the same door, no money words
// The gig as it is now: its words (a meetup says today), and its picture's colour as the thin edge (door.css).
let SAY = sayFor(false);
function setGig(next) {
  gig = next;
  SAY = sayFor(free(), !!gig.show.meetup);
  const { edge, ground } = gig.info.colours || {};
  for (const [k, v] of [['--edge', doorEdge(edge)], ['--ground', ground]]) if (v) root.style.setProperty(k, v); else root.style.removeProperty(k);
}
// The picture (tp09): the phone's, cropped round its face; a logo whole, on its own ground.
function picture() {
  const shot = shotOf(gig.show, gig.info, 'phone');
  const img = el('img', shot.logo ? 'logo' : '');
  if (shot.url) img.src = shot.url; // none: made on Your ticket, no picture yet (or01b)
  img.alt = ''; img.style.objectPosition = shot.focus;
  return img;
}
const artistPlain = () => gig.show.artist || (gig.show.meetup ? 'the organiser' : 'the artist');
const stateWord = () => statesFor(!!gig.show.meetup)[front.state]?.(clock(gig.show.doors || gig.show.streams)) || '';
const shortDay = (date) => dayShort(date).replace(/Sep$/, 'Sept');
const artistName = () => String(gig.show.artist || todayWord(gig.show)).toUpperCase();
const stateIs = () => (unopened() ? 'before' : front.state);
const stateSay = () => (unopened() ? SAY.practiceTag : stateWord()); // the start time has come, and nobody has opened the doors: not Doors open (rh01)
const stateEl = () => {
  const s = el('span', `st ${stateIs()}`);
  s.append(el('i'), document.createTextNode(stateSay()));
  return s;
};
const own = (path) => fetch(path, { signal: AbortSignal.timeout(4000) }).then(async (r) => { if (!r.ok) throw new Error('down'); return r.json(); });
// With no signal: the gig as this phone last had it.
async function loadGig() {
  try {
    const [show, f] = await Promise.all([own('/api/show'), own('/api/door/front')]);
    if (!show?.show || !f?.state) throw new Error('down');
    setGig({ show: show.show, info: show });
    front = f;
    if (screen !== 'done') p.keepGig({ ...gig, front });
  } catch (e) {
    const kept = gig.show.date ? null : p.keptGig();
    if (kept) { front = kept.front; setGig({ show: kept.show, info: kept.info }); }
    else if (!gig.show.date) throw e;
  }
}

// ---- Screen 1.
let screen = 'one'; // 'one' | 'ready' | 'shut' | 'sell' | 'done'
const button = (cls, text, go) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = () => go(b); return b; };
const saying = (text) => { const s = el('p', 'said', text); s.id = 'said'; s.setAttribute('role', 'status'); return s; };
const canOpen = () => !byPass || isOpen() || !!passCode;
function screenOne(said = '') {
  if (doorsNow().is === 'shut' && !front.called && front.state !== 'closed') { closedScreen(said); return; }
  stopCamera();
  closeAnswer();
  screen = 'one';
  root.className = 'dkf tk';
  const { show } = gig;
  const hero = el('header', 'hero');
  const img = picture();
  img.onload = () => { if (img.naturalWidth > img.naturalHeight * 1.6) hero.classList.add('across'); }; // a logo wider than a square: across the page
  hero.append(img, el('i'));
  const main = el('main', 'main');
  const name = el('div', 'name');
  const n = artistName().length;
  name.append(el('h1', `poster${n > 30 ? ' longest' : n > 16 ? ' longer' : n > 8 ? ' long' : ''}`, artistName()));
  if (adults()) name.append(el('span', 'chip', '18+'));
  // No venue: the door staff are standing in it (Rajesh, 16 Dec). The doors' time first and big, the start under it (dr01).
  const at = (words, t) => t && words.replace('{at}', clock(t));
  const starts = at(SAY.onStage, show.streams);
  const day = isDay() ? '' : shortDay(show.date);
  main.append(name);
  if (front.called) main.append(el('p', 'small', front.called === 'postponed' ? `Was ${shortDay(gig.info?.called?.was || '')}` : day), stateEl());
  else {
    const facts = [at(SAY.doors, show.doors) || at(SAY.starts, show.streams), show.doors && starts].filter(Boolean);
    if (facts[0]) main.append(el('p', 'facts', facts[0].toUpperCase()));
    const small = [day, facts[1], unopened() || !show.lastOrders ? '' : `Ends ${clock(show.lastOrders)}`].filter(Boolean).join(' · ');
    if (small) main.append(el('p', 'small', small));
    if (unopened()) main.append(...takenRow()); else if (front.state !== 'before') main.append(stateEl());
  }
  const bottom = el('div', 'bottom');
  let gone = ''; // a Door pass that's over: no Start, and why
  if (front.called) bottom.append(el('p', 'shut', answersFor(free(), !!show.meetup)[front.called].line)); // postponed or cancelled (mo36a): nothing to scan
  else if (front.state === 'closed') bottom.append(el('p', 'shut', SAY.closed));
  else if (!canOpen()) gone = SAY.passGone;
  else if (unopened()) bottom.append(button('btn-amber', SAY.openDoors, (b) => openDoor(b, 'open')), button('btn-plain', SAY.tryFirst, (b) => openDoor(b))); // Try it first: the camera and Practice scan, before there's a queue
  else bottom.append(button('btn-amber', SAY.open, (b) => openDoor(b)));
  bottom.append(saying(said || (p.queue.length ? SAY.later.replace('{n}', p.queue.length) : gone)), sign());
  main.append(bottom);
  root.replaceChildren(hero, main);
  drawnAs = asDrawn();
  paint = () => { if (screen === 'one' && !pressing && asDrawn() !== drawnAs) screenOne(document.getElementById('said')?.textContent || ''); };
}
let pressing = false; // a button's still working (a passkey, the press on its way): nothing is drawn again under it
// What Screen 1 was drawn from: drawn again only when it's changed.
let drawnAs = '';
const asDrawn = () => JSON.stringify([gig.show, front.state, front.called, doorsNow().is, unopened(), canOpen(), justCounted() && [p.counted.sold, p.counted.limit]]);
// 52 of 60 taken, and a ring for each place: only from a count the site has just given this phone. A locked phone has none.
const justCounted = () => p.known && isOpen() && Date.now() - p.fresh < 10 * 60_000;
function takenRow() {
  if (!justCounted()) return [];
  const { sold, limit } = p.counted;
  const row = el('p', 'taken', String(sold));
  row.append(el('small', '', limit ? SAY.taken.replace('{n}', limit) : SAY.takenNoLimit));
  if (!limit || limit > 60) return [row];
  const seats = el('p', 'seats');
  seats.setAttribute('aria-hidden', 'true');
  seats.append(...Array.from({ length: limit }, (_, i) => el('i', i < sold ? 'due' : '')));
  return [row, seats];
}

// ---- The door's closed (dr01): on every door phone, whoever pressed it, with the way back one press away.
function closedScreen(said = '') {
  stopCamera();
  if (screen !== 'ready' || !ov) closeAnswer(); // an answer that's up stays its few seconds
  document.querySelectorAll('.leaf').forEach((l) => l.remove());
  screen = isOpen() ? 'shut' : 'one';
  root.className = 'dkf done';
  const main = el('main', 'main');
  const n = el('p', 'n');
  const came = el('b');
  n.append(came, document.createTextNode(SAY.cameIn));
  const last = el('p', 'thanks');
  main.append(el('p', 'gig', artistName()), el('h1', 'poster', SAY.doorClosed.toUpperCase()), n, last);
  const bottom = el('div', 'bottom');
  if (canOpen()) bottom.append(button('btn-quiet', SAY.openAgain, (b) => openDoor(b, 'open')));
  const end = locks() && isOpen() ? button('btn-plain', SAY.finish, () => sheetOf(finishLines)) : null;
  if (end) bottom.append(end);
  bottom.append(saying(said || (canOpen() ? '' : SAY.passGone)), sign());
  root.replaceChildren(main, bottom);
  paint = () => {
    const { is, who, at } = doorsNow();
    if (pressing || screen === 'done') return;
    if (is !== 'shut') { if (isOpen()) { awake(); drawReady(); } else screenOne(); return; } // opened again, here or by somebody else
    n.hidden = !(p.known && isOpen());
    came.textContent = String(p.counted.came);
    const me = p.name() === DOOR_PHONE ? '' : p.name();
    last.textContent = at && who !== undefined && who !== p.name() ? SAY.closedBy.replace('{who}', who || bossName('', true)).replace('{at}', atClock(at)) : me ? SAY.thanksName.replace('{name}', me) : '';
    if (end) end.disabled = !!p.queue.length;
    if (!p.queue.length && document.getElementById('said')?.textContent === SAY.finishLater) tell(''); // it's back
  };
  paint();
}
// Who runs the night, by name; a meetup's organiser by the job, unless a producer is on it.
const bossName = (name, first = false) => { const t = name || gig.show.meetup || !gig.show.artist ? name || SAY.organiser : gig.show.artist; return first ? t[0].toUpperCase() + t.slice(1) : t; };

// ---- The last screen (rh01b): this helper's shift is over, not the gig. How many came in, on the screen only: by now the
// phone keeps nothing. A helper with a passkey can start again; a Door pass can't, so that phone has nothing to press.
function lastScreen(came) {
  stopCamera();
  closeAnswer();
  held?.release?.().catch(() => {}); // the phone may sleep again
  root.className = 'dkf done';
  const main = el('main', 'main');
  const n = el('p', 'n');
  n.append(el('b', '', String(came)), document.createTextNode(SAY.cameIn));
  main.append(el('p', 'gig', artistName()), el('h1', 'poster', SAY.finished.toUpperCase()), ...(came == null ? [] : [n]), el('p', 'thanks', SAY.thanks), el('p', '', SAY.closePage)); // opened again: the count isn't kept, so it isn't said
  const bottom = el('div', 'bottom');
  if (!byPass) {
    const go = el('button', 'btn-quiet', SAY.startAgain);
    go.type = 'button';
    go.onclick = async () => { p.setGig(p.gigId(gig.show)); await openDoor(go); if (screen === 'ready') loadGig().catch(() => {}); }; // the gig kept again, as when it was first opened
    const say = el('p', 'said');
    say.id = 'said';
    say.setAttribute('role', 'status');
    bottom.append(go, say);
  }
  bottom.append(sign());
  root.replaceChildren(main, bottom);
}

// ---- Start scanning tickets: the passkey (a door helper), or straight in (the artist's browser, a demo's pass).
const enc = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const dec = (t) => { const s = String(t).replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(s + '='.repeat((4 - (s.length % 4)) % 4)), (ch) => ch.charCodeAt(0)); };
const parentSite = () => location.hostname.split('.').slice(1).join('.') || location.hostname; // thenutpub.com, whose passkey it is
// The passkey's question, asked for ahead of the press. The server takes one for 5 minutes, and this page sits open for
// hours (locked after 10 minutes, or opened before doors), so an older one is thrown away for a new one.
let challenge = null;
let warmAt = 0;
const CHALLENGE_OLD = 4 * 60_000;
let reached = true; // the last ask got through
const warm = () => fetch('/api/passkey/challenge', { method: 'POST', signal: AbortSignal.timeout(4000) }).then((r) => r.json()).then((c) => { challenge = c.challenge; warmAt = Date.now(); reached = !!challenge; }).catch(() => { reached = false; });
const stale = () => !challenge || Date.now() - warmAt > CHALLENGE_OLD;
const tell = (t) => { const s = document.getElementById('said'); if (s) s.textContent = t; };
// The passkey. With no signal the same press is checked here, against the public keys this phone was given when it opened
// tonight's door with a signal (wn14e): then the challenge is this phone's own. Nothing is kept of the press.
async function pressPasskey() {
  const keys = p.passkeys();
  if (stale()) { challenge = null; if (reached || !keys.length) await warm(); }
  if (!challenge && !keys.length) { tell(SAY.openOnce); return false; }
  const asked = challenge;
  const ch = asked || enc(crypto.getRandomValues(new Uint8Array(32)));
  let cred;
  try {
    cred = await navigator.credentials.get({ publicKey: { challenge: dec(ch), rpId: parentSite(), userVerification: 'preferred', timeout: 120000, ...(asked ? {} : { allowCredentials: keys.map((k) => ({ type: 'public-key', id: dec(k.id) })) }) } });
  } catch (e) { if (e?.name === 'NotAllowedError' || e?.name === 'AbortError') return false; throw plain(e); } finally { challenge = null; warm(); }
  const r = cred.response;
  const press = { challenge: ch, id: cred.id, clientDataJSON: enc(r.clientDataJSON), authenticatorData: enc(r.authenticatorData), signature: enc(r.signature) };
  if (asked) {
    try { const out = await p.api('POST', '/api/door/open', press); p.setOpen(out.key, out); return true; } catch (e) { if (e.status) throw e; }
  }
  const key = keys.find((k) => k.id === cred.id);
  if (!key) { tell(keys.length ? SAY.notYours : SAY.openOnce); return false; }
  await checkGet(press, key, { origin: location.origin, rpId: parentSite(), challenge: ch });
  p.reopen();
  return true;
}
// to 'open': Open the doors, or Open it again. Without it: Start scanning tickets.
async function openDoor(btn, to = '') {
  btn.disabled = pressing = true;
  try {
    if (!isOpen() && passCode) { if (!(await takePass())) return; }
    if (!isOpen()) {
      if (!window.PublicKeyCredential) { tell(SAY.noPasskeys); return; }
      if (!(await pressPasskey())) return;
    }
    if (to) await opened(); else await ready();
  } catch (e) {
    // A saved key the server no longer takes (a removed producer's, a replaced pass): forgotten, and the passkey asked for.
    if (e.status === 403 && !p.open && (artist || pass())) { artist = null; store.set('nutpub-door', null); await openDoor(btn, to); return; }
    if (e.status === 403 && p.open) { await shut(); return; }
    tell(e.error === 'not_yours' ? SAY.notYours : e.status === 403 ? SAY.locked : e.status || !/^no answer$/.test(e.message) ? e.message : SAY.noAnswer);
  } finally { btn.disabled = pressing = false; paint(); }
}
// Pressed: the door's open on this phone at once, the site told now or when it can be. The first time tonight the screen parts
// like a pair of doors, with the camera already starting behind it.
async function opened() {
  const first = unopened();
  lastTicket = { id: '', until: 0 }; // one just tried is let in now
  const sent = p.press('open');
  const said = await Promise.race([sent, new Promise((ok) => setTimeout(() => ok('slow'), 900))]);
  const no = () => Object.assign(new Error('locked'), { status: 403 });
  if (said === null) throw no();
  if (said === 'slow') sent.then((x) => (x === null ? shut() : null), () => count().catch(() => {})); // no answer yet: the doors don't wait for it
  if (screen === 'ready') { refresh(); return; } // pressed from the scanner (Try it first): it's open behind them already
  const halves = first ? leaves() : [];
  await ready('pressed');
  part(halves);
}
function leaves() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return [];
  return ['l', 'r'].map((side) => {
    const half = el('div', `leaf ${side}`);
    const copy = root.cloneNode(true);
    for (const n of [copy, ...copy.querySelectorAll('[id]')]) n.removeAttribute('id');
    for (const b of copy.querySelectorAll('button')) b.disabled = false; // as it looked when it was pressed
    copy.inert = true;
    half.setAttribute('aria-hidden', 'true');
    half.append(copy);
    return half;
  });
}
function part(halves) {
  if (!halves.length) return;
  const gone = () => halves.forEach((h) => h.remove());
  halves[1].onanimationend = gone;
  setTimeout(gone, 2000);
  document.body.append(...halves);
}
// A Door pass for tonight (wn14e): the QR's one-time code, traded once. With no signal it waits for the next press.
async function takePass() {
  try {
    const out = await p.api('POST', '/api/door/pass', { code: passCode, id: passId });
    passCode = null;
    p.setOpen(out.key, out);
    return true;
  } catch (e) {
    if (e.status) { passCode = null; screenOne(SAY.passGone); } else tell(SAY.noAnswer);
    return false;
  }
}

// ---- Ready: the camera and the count.
let scanner = null;
async function count() {
  const c = await p.count();
  if (c.state) front.state = c.state;
  front.on = c.on;
  paint();
}
// Every 10 seconds, after each answer, and when the signal's back: what's kept is sent, then the count. On the first
// screen a locked phone's scans still go.
const refresh = async () => {
  if (!isOpen()) { if (p.session) { const r = await p.finish(); if (screen === 'one' && r && r !== 'kept') tell(r === 'ended' ? SAY.ended : ''); } return; }
  const r = await p.flush();
  if (!isOpen() || screen === 'one') return;
  if (r === 'locked' || r === 'ended') { await shut(); return; }
  if (r === 'full' && !busy) answer('full');
  if (!p.queue.length) await count().catch((e) => (e.status === 403 ? shut() : null));
  if (p.signal === 'ok' && !p.queue.length && !busy && !document.querySelector('.sheet')) freshen(); // opened from the kept page: the new one, if there's been a deploy
};
addEventListener('online', () => refresh());

let held = null; // the wake lock
let sleepy = false; // refused: this phone may turn its own screen off
let asleep = false; // the camera was stopped because the page was hidden: Ready starts it again
let cameraTurn = 0; // which start of the camera is the live one: a page that moved on while it was starting stops it
function stopCamera() { cameraTurn += 1; scanner?.stop(); scanner = null; }
// how: 'again', the page was opened again on a phone whose door is open: the scanner at once with the count it had, and the site
// asked behind it (a phone it won't have goes back to Start). Waiting showed Start for seconds with no signal (mo36a).
// 'pressed': the doors were just opened here, and that press has asked the site already.
async function ready(how = '') {
  p.touch();
  if (!how) try { await count(); } catch (e) { if (e.status || !p.known) throw e; } // also the check that this phone may open the door; with no signal, the last count it had
  awake(); // asked again here: a phone that was locked while put away has lost it
  if (doorsNow().is === 'shut') { closedScreen(); return; } // Start scanning tickets, pressed as somebody else closed the door
  drawReady();
  const asked = refresh();
  if (how === 'pressed') return after();
  if (how) await Promise.race([asked, new Promise((ok) => setTimeout(ok, 4500))]);
  if (screen !== 'ready') return;
  await after();
}
async function after() {
  if (p.signal === 'ok') keepPage('door', { path: '/door.html', also: [shotOf(gig.show, gig.info, 'phone').url].filter(Boolean) }); // here before the signal goes
  if (pending) { const p = pending; pending = null; await scan(p); return; }
  if (oldPage) answer('retry');
}
function drawReady() {
  screen = 'ready';
  root.className = 'dkf';
  const top = el('div', 'top');
  const r1 = el('div', 'r1');
  // The sign small on the left, the artist in the middle, the menu on the right (Rajesh, 22 Dec).
  const long = artistName().length > 14; // two smaller lines, never cut off
  const who = el('b', long ? (artistName().length > 30 ? 'two three' : 'two') : '', artistName());
  r1.append(sign(), who);
  const m = el('button', 'menu', '☰'); m.type = 'button'; m.setAttribute('aria-label', 'Menu'); m.onclick = menu;
  r1.append(m);
  const st = stateEl();
  const r2 = el('div', 'r2'); r2.append(st);
  if (adults()) r2.append(el('span', 'chip', '18+'));
  top.append(r1, r2);
  const band = el('p', 'band cream'); // No signal. Your scans still count.: over the foot of the camera, by the count, so nothing moves (Rajesh, 22 Dec)
  const drink = el('p', 'band'); // the artist announced the drink: until it ends
  const tip = el('p', 'band', SAY.keepOn);
  const told = el('p', 'told'); // Sent to Jo: queue outside. Then: Jo is on the way, or somebody's coming (dr01, rh01)
  const cam = el('div', 'cam');
  const video = el('video');
  const frame = el('div', 'frame'); frame.append(el('i'), el('i'), el('i'), el('i'));
  const aim = el('div', 'aim'); aim.append(el('p', '', SAY.aim));
  cam.append(video, frame, aim, band);
  const foot = el('div');
  const cnt = el('div', 'cnt');
  const note = el('p', 'note', SAY.practiceNote); // Try it first: no numbers, there's nothing to count yet (rh01)
  const a = el('div'); const bIn = el('b'); a.append(bIn, el('small', '', SAY.inside));
  // Out and In, the clicker (Rajesh, 20 Dec). Once in, a fan's phone shows no QR, so back in is a press, by their stamp. In
  // works only while someone's out, so it never lets in a person with no ticket; it also puts right an Out pressed by mistake.
  const press = (word, say, go) => { const b = el('button', '', word.toUpperCase()); b.type = 'button'; b.setAttribute('aria-label', say); b.onclick = go; return b; };
  const out = press(SAY.out, SAY.outSay, oneOut);
  const inn = press(SAY.in, SAY.inSay, oneIn);
  const z = el('div'); const bTo = el('b'); const sTo = el('small'); z.append(bTo, sTo);
  cnt.append(note, a, z);
  const tools = el('div', 'tools');
  const pair = el('div', 'pair'); pair.append(out, inn);
  const each = button('btn-quiet', SAY.seeEach, () => answer(PRACTICE[0], { practice: 0 }));
  tools.append(pair, each);
  foot.append(cnt, tools);
  if (gig.show.ticket?.on && (gig.show.ticket.price || free())) {
    const s = el('button', 'btn-quiet', SAY.sell); s.type = 'button'; s.onclick = () => sell();
    tools.append(s);
  }
  // Close door entry, in sight under the camera; it asks once, in the same place and the same height, so nothing above it moves
  // and Not yet is where the press was. Before anybody has opened the doors (Try it first), Open the doors is here.
  const row = el('div', 'shut-row');
  const ask = el('div', 'ask');
  ask.append(el('p', '', SAY.closeSay), button('btn-amber', SAY.closeDoor, () => closeDoor()), button('btn-quiet', SAY.notYet, () => { ask.replaceWith(tools, row); }));
  const rowIs = () => (front.practice ? '' : unopened() ? 'open' : 'close');
  let rowWas = null;
  const drawRow = () => {
    if (rowIs() === rowWas) return;
    rowWas = rowIs();
    row.replaceChildren(...(rowWas === 'open' ? [button('btn-amber', SAY.openDoors, (b) => openDoor(b, 'open'))] : rowWas ? [button('btn-quiet', SAY.closeDoor, () => { tools.remove(); row.replaceWith(ask); })] : []));
    row.hidden = !rowWas;
    tools.classList.toggle('last', !rowWas);
  };
  foot.append(row);
  root.replaceChildren(top, tip, told, drink, cam, foot);
  if (!long) fitLine(who);
  paint = () => {
    if (doorsNow().is === 'shut') { closedScreen(); return; }
    drawRow();
    const trying = unopened();
    for (const [e, off] of [[note, !trying], [a, trying], [z, trying], [pair, trying], [each, !trying]]) e.hidden = off;
    const was = [bIn.textContent, bTo.textContent];
    bIn.textContent = String(p.counted.inside ?? 0);
    const { limit } = p.counted;
    const room = limit ? Math.max(0, limit - (p.counted.inside ?? 0)) : null;
    bTo.textContent = room === null ? String(Math.max(0, (p.counted.sold ?? 0) - (p.counted.came ?? 0))) : room ? String(room) : SAY.full.toUpperCase();
    sTo.textContent = room === null ? SAY.toCome : room === 1 ? SAY.oneRoom : room ? SAY.room : SAY.limit.replace('{n}', limit);
    z.classList.toggle('full', room === 0);
    out.disabled = !(p.counted.inside > 0);
    inn.disabled = !((p.counted.came ?? 0) > (p.counted.inside ?? 0));
    band.hidden = p.signal === 'ok' || !p.queue.length;
    const m = p.said();
    told.hidden = !m;
    if (m) told.textContent = (m.by === null ? SAY.sentTo : m.how === 'coming' ? SAY.coming : SAY.onWay).replace('{who}', bossName(m.by ?? p.counted.boss, m.by !== null)).replace('{what}', MESSAGE_SAID[m.which]);
    tip.hidden = !sleepy;
    band.textContent = `${p.signal === 'down' ? SAY.siteDown : SAY.noSignal}. ${SAY.stillCount}`;
    drink.hidden = !p.counted.drink;
    if (p.counted.drink) drink.replaceChildren(SAY.drink.replace('{artist}', artistPlain()), el('small', '', p.counted.drink.until ? SAY.drinkUntil.replace('{until}', clock(p.counted.drink.until)) : ''));
    for (const [n, w] of [[bIn, was[0]], [bTo, was[1]]]) if (w && w !== n.textContent) { n.classList.remove('tick'); void n.offsetWidth; n.classList.add('tick'); }
    st.className = `st ${stateIs()}`; st.lastChild.textContent = stateSay();
  };
  paint();
  startCamera(video, aim);
}
// One out, one back in: each press counted at once here and sent in order with its own id. At a full room the server holds
// the one coming back (flush), unless they're one of the people counted already.
const oneOut = () => { if (p.out()) refresh(); };
const oneIn = () => { if (p.in()) refresh(); };
// Sell a ticket (wn14b): the gig's own ticket page as a QR, in the ticket's frame. The fan pays on their own phone; no
// money and no card on this one. No 10-second ring: a buy code doesn't change.
async function sell() {
  p.touch();
  stopCamera();
  screen = 'sell';
  await loadGig().catch(() => {}); // the price as it is now
  const { show } = gig;
  const { pence, sats } = priceOf(show, 'room');
  root.className = 'dkf sell';
  const strip = el('div', 'strip');
  strip.append(picture(), el('i'));
  const main = el('div', 'main');
  const h = el('h1', 'poster', SAY.sell.toUpperCase());
  const price = el('p', 'price');
  const qf = el('div', 'qf');
  const code = el('div', 'qf-code');
  const foot = el('span', 'qf-foot'); foot.innerHTML = '<span class="qf-sign">THE NUTPU<i>₿</i></span>';
  const named = el('b', 'qf-name', artistName());
  qf.append(named, code, foot);
  const back = el('button', 'btn-quiet', SAY.backToDoor); back.type = 'button'; back.onclick = () => drawReady();
  main.append(h, price, qf, back);
  root.replaceChildren(strip, main);
  fitLine(named);
  paint = () => {
    const left = show.capacity ? Math.max(0, show.capacity - (p.counted.sold ?? 0)) : null;
    qf.hidden = left === 0;
    price.textContent = (left === 0 ? SAY.soldOut : [free() ? '' : pence ? pounds(pence) : satsText(sats), left === null ? '' : left === 1 ? SAY.oneLeft : SAY.left.replace('{n}', left), SAY.scanToBuy].filter(Boolean).join(' · ')).toUpperCase();
  };
  paint();
  const { qrArt } = await import('./qr-art.js');
  code.innerHTML = qrArt(`${location.origin}/ticket`, { eye: gig.info.colours?.eye });
}
// Close door entry, said twice: every door phone, at once here and at its next question on the others.
function closeDoor() {
  const sent = p.press('shut'); // drawn closed by the press itself (paint)
  held?.release?.().catch(() => {}); // the phone may sleep now
  sent.then((x) => (x === null ? shut() : refresh()), () => count().catch(() => {}));
}
async function startCamera(video, aim) {
  asleep = false;
  const help = (text, retry) => {
    aim.replaceChildren(el('p', '', text));
    if (retry) { const b = el('button', 'btn-quiet', SAY.startCamera); b.type = 'button'; b.onclick = () => startCamera(video, aim); aim.append(b); }
  };
  stopCamera();
  const turn = cameraTurn;
  try {
    const { cameraWorks, startScanner, readDoorQr } = await import('./scan.js').catch(() => { throw Object.assign(new Error('not loaded'), { name: 'NoReader' }); });
    if (turn !== cameraTurn) return;
    if (!cameraWorks()) { help(SAY.noCamera); return; }
    const started = await startScanner(video, (text) => { if (turn === cameraTurn) onQr(readDoorQr(text)); });
    if (turn !== cameraTurn) { started.stop(); return; }
    scanner = started;
    if (busy) scanner.pause(); // an answer came up meanwhile (a ticket opened by the camera app)
    aim.replaceChildren(el('p', '', SAY.aim));
  } catch (e) {
    if (turn !== cameraTurn) return;
    help({ NotAllowedError: SAY.cameraOff, NoReader: SAY.noAnswer }[e?.name] || SAY.noCamera, e?.name !== 'NotFoundError');
  }
}
let lastTicket = { id: '', until: 0 };
function onQr(q) {
  if (busy || q.kind === 'join') return; // the practice page shows both codes side by side
  if (q.kind === 'ticket') {
    if (ticketId(q.proof) === lastTicket.id && Date.now() < lastTicket.until) return;
    scan(q.proof);
  } else if (q.kind === 'old') answer('retry');
  else if (q.kind === 'buy') answer('buycode');
  else answer('nope');
}

// ---- The answer: a layer over Ready, so the camera runs on underneath and is back the moment it goes.
let busy = false;
let back = 0;
let ov = null;
function layer(cls) {
  if (!ov) { ov = el('div'); document.body.append(ov); }
  ov.className = `dkf ans ${cls}`;
  ov.setAttribute('role', 'status');
  return ov;
}
function closeAnswer() {
  clearTimeout(back);
  ov?.remove(); ov = null;
  busy = false;
}
async function scan(proof) {
  if (unopened()) { answer(p.tryOut(proof), { tag: true }); lastTicket = { id: ticketId(proof), until: Infinity }; return; } // Try it first (rh01): nobody's let in, whoever holds up a ticket
  busy = true;
  scanner?.pause();
  layer('wait').replaceChildren(); // plain navy the moment the code is read
  const out = await p.scan(proof).catch(() => ['wait', {}]);
  if (!out) { await shut(); return; }
  lastTicket = { id: ticketId(proof), until: Infinity };
  answer(...out);
  refresh();
}
// Back in, by their stamp or wristband: the helper looked, then pressed it on Already in.
async function backByStamp(first) {
  const key = await p.back().catch(() => 'wait');
  if (!key) { await shut(); return; }
  paint();
  answer(key, { first });
}
// practice: the menu's Practice scan, each answer in turn, nothing asked of the server.
const PRACTICE = ['in', 'already', 'retry', 'nope'];
function answer(key, { first = null, date = '', practice = -1, tag = false } = {}) {
  busy = true;
  scanner?.pause();
  clearTimeout(back);
  const a = answersFor(free(), !!gig.show.meetup)[key];
  const o = layer(a.colour);
  const who = el('p', 'gigtop');
  who.append(document.createTextNode(artistName()));
  if (adults()) who.append(el('span', 'chip', '18+'));
  if (practice >= 0 || tag) who.append(el('span', 'chip', SAY.practiceTag));
  const reentry = p.counted.reentry || gig.show.door?.reentry || 'stamp';
  const body = el('div', 'body');
  body.append(el('div', 'ring', a.mark), el('p', `poster word${a.word.length > 7 ? ' long' : ''}`, a.word.toUpperCase()));
  const fill = (t) => t.replace('{first}', first ? `at ${clock(new Date(first).toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }))}` : 'earlier').replace('{day}', date ? shortDay(date) : 'another night').replace('{reentry}', REENTRY[reentry]);
  if (a.warm && !adults()) body.append(el('p', 'poster warm', a.warm.toUpperCase()));
  if (a.line) body.append(el('p', 'why', fill(a.line)));
  if (a.next && fill(a.next)) body.append(el('p', 'next', fill(a.next)));
  if (a.colour === 'go' && adults()) body.append(el('p', 'poster id', CHECK_ID)); // Come in and Back in at an 18+ gig
  if (a.colour === 'go' && p.counted.drink && practice < 0) body.append(el('p', 'next', SAY.drinkIn.replace('{artist}', artistPlain())));
  const stamped = key === 'already' && practice < 0 && ['stamp', 'wrist'].includes(reentry);
  if (stamped) {
    const b = el('button', 'btn-quiet', SAY.backIn); b.type = 'button';
    b.onclick = (e) => { e.stopPropagation(); b.disabled = true; clearTimeout(back); backByStamp(first); };
    body.append(b);
  }
  o.replaceChildren(who, body);
  if ('vibrate' in navigator) try { navigator.vibrate(a.colour === 'no' ? [120, 80, 120, 80, 120] : a.colour === 'check' ? [120, 80, 120] : 150); } catch {}
  const done = () => {
    closeAnswer();
    if (practice >= 0 && practice < PRACTICE.length - 1) { answer(PRACTICE[practice + 1], { practice: practice + 1 }); return; }
    lastTicket.until = Date.now() + SAME_MS;
    if (screen !== 'ready') return;
    if (doorsNow().is === 'shut') { closedScreen(); return; }
    if (asleep && !document.hidden) drawReady(); else scanner?.resume();
  };
  o.onclick = done;
  back = setTimeout(done, stamped ? 12_000 : HOLD[a.colour] || 5000);
}

// ---- The menu: help first, two presses from the scanner (Tell Jo); then the room's limit, practice, the camera app's way,
// Finish ticket scanning, Lock now. Nobody to tell on the phone of whoever runs the night.
const item = (w, small, fn, cls = '') => { const b = el('button', cls, w); b.type = 'button'; if (small) b.append(el('small', '', small)); b.onclick = (e) => { e.stopPropagation(); fn(); }; return b; };
function sheetOf(fill) {
  const dim = el('div', 'dim');
  const sheet = el('div', 'sheet');
  const close = () => { dim.remove(); sheet.remove(); };
  dim.onclick = close;
  fill(sheet, close);
  root.append(dim, sheet);
}
// The door is letting people in: then finishing asks about it too (rh01: he finished, and it stayed open).
const letsIn = () => isDay() && !front.called && !unopened() && doorsNow().is !== 'shut' && !['ended', 'closed'].includes(front.state);
const finishLines = (sheet, close) => (letsIn() ? sheet.replaceChildren(el('p', 'to', SAY.finishDoor), item(SAY.finishBoth, SAY.closeSay, closeAndFinish), item(SAY.finishMe, SAY.finishMeSay, finish), item(SAY.notYet, '', close))
  : sheet.replaceChildren(el('p', 'sheet-say', SAY.finishSure), item(SAY.finishYes, '', finish), item(SAY.close, '', close)));
async function closeAndFinish() {
  for (const b of document.querySelectorAll('.sheet button')) b.disabled = true;
  const told = await p.press('shut').catch(() => 'no'); // drawn closed by the press itself (paint)
  if (told === null) { await shut(); return; }
  if (told === 'no') { for (const b of document.querySelectorAll('.sheet button')) b.disabled = false; await count().catch(() => {}); return; } // the site said no: it can be pressed again
  if (p.queue.length) { tell(SAY.finishLater); return; } // closed here; Finish ticket scanning is on this screen, once the site knows
  if (doorsNow().is !== 'shut') return; // opened again meanwhile: somebody's still scanning
  await finish();
}
const menu = () => sheetOf((sheet, close) => {
  const { boss } = p.counted;
  if (boss !== null) {
    const say = el('p', 'sheet-say'); say.hidden = true;
    say.setAttribute('role', 'status');
    const tellThem = async (which) => {
      const all = [...sheet.querySelectorAll('button')];
      for (const b of all) b.disabled = true;
      try { await p.tell(which); close(); } catch (e) {
        if (e.status === 403) { await shut(); return; }
        say.textContent = SAY.notSent; say.hidden = false;
        for (const b of all) b.disabled = false;
      }
    };
    sheet.append(el('p', 'to', SAY.tell.replace('{who}', bossName(boss))), say, ...Object.entries(MESSAGES).map(([k, w]) => item(w, '', () => tellThem(k), 'say3')));
  }
  if (p.signal !== 'ok') { const row = el('p', 'sheet-row', p.signal === 'down' ? SAY.siteDown : SAY.noSignal); row.append(el('small', '', SAY.signalSay)); sheet.append(row); }
  if (p.counted.limit) { const row = el('p', 'sheet-row', SAY.roomLimit.replace('{n}', p.counted.limit)); row.append(el('small', '', SAY.roomLimitSay)); sheet.append(row); }
  sheet.append(item(SAY.practice, SAY.practiceSay, () => { close(); answer(PRACTICE[0], { practice: 0 }); }),
    item(SAY.cameraApp, SAY.cameraAppSay, close));
  if (locks()) {
    // Finish ticket scanning (rh01b): once everything's sent. A pass for tonight has no Lock now: nothing could open it again.
    const f = item(SAY.finish, p.queue.length ? SAY.finishWait : SAY.finishSay, () => finishLines(sheet, close));
    f.disabled = !!p.queue.length;
    sheet.append(f);
    if (!p.tonight) sheet.append(item(SAY.lockNow, '', () => lock()));
  }
  sheet.append(item(SAY.close, '', close));
});

// ---- The lock: back to screen 1; what's kept is sent and the session ended on the server, now or when the signal's back.
function lock() { p.lock(); screenOne(); }
// The server won't have this phone: the artist removed the helper or ended the pass, or the session has run out. What it
// let in before then is sent first.
async function shut() {
  if (screen === 'done' && !p.open) return; // finished here: an answer that was still on its way changes nothing
  const asked = p.open ? p.lock(true) : null; // first, so a Door pass's phone is drawn with no Start
  const locked = byPass ? SAY.passGone : SAY.locked;
  screenOne(locked);
  if (!asked) return;
  const r = await asked;
  if (r === 'ended') dropPage('door');
  if (screen === 'one') tell(r === 'ended' ? SAY.ended : p.queue.length && (r === 'kept' || !byPass) ? (byPass ? SAY.later : SAY.again).replace('{n}', p.queue.length) : locked);
}
async function finish() {
  for (const b of document.querySelectorAll('.sheet button')) b.disabled = true; // once: a second press would count nobody
  stopCamera(); // nothing more is read while the site is told
  if (p.signal === 'ok') await count().catch(() => {}); // the other door phones' too, as it is now
  if (p.queue.length) { if (doorsNow().is === 'shut') closedScreen(); else drawReady(); return; }
  const { came } = p.counted;
  screen = 'done';
  paint = () => {};
  await p.lock();
  p.forget();
  p.gig = ''; // a count still on its way is kept by nobody
  await dropPage('door');
  if (byPass) wipe(DONE);
  lastScreen(came);
}
const locks = () => !artist && !pass(); // the artist's own browser and a demo's pass don't lock
const mustLock = () => locks() && p.open && (p.idle() || p.over());
setInterval(() => {
  if (screen === 'done') { if (!byPass && !document.hidden && stale()) warm(); return; }
  if (screen === 'one') {
    if (document.hidden) return;
    if (mustLock()) { lock(); if (p.over()) tell(SAY.ended); }
    if (stale()) warm();
    if (!gig.show.date || front.called) loadGig().then(() => { p.setGig(p.gigId(gig.show)); if (screen === 'one') screenOne(); }).catch(() => {});
    else if (isOpen()) count().catch((e) => (e.status === 403 && p.open ? shut() : null)); // waiting for doors: how many are taken, and whether somebody has opened them
    else if (isDay()) own('/api/door/front').then((f) => { if (f?.state && screen === 'one' && !isOpen()) { front = f; paint(); } }).catch(() => {});
    refresh();
    return;
  }
  if (mustLock()) { lock(); if (p.over()) tell(SAY.ended); return; }
  if (!document.hidden) refresh(); // the count (another door's scans too), the state, the drink line; what's still to send
}, 10_000);
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); asleep = true; stopCamera(); return; }
  if (screen === 'done') return;
  if (mustLock() || (locks() && p.open && !p.tonight && Date.now() - hiddenAt > AWAY_MS)) { lock(); return; }
  awake();
  if (screen === 'one') loadGig().then(() => { if (screen === 'one') screenOne(document.getElementById('said')?.textContent || ''); }).catch(() => {}); // the gig as it is now: moved, cancelled
  if (screen === 'ready' && !ov) drawReady(); // the camera again
  if (screen === 'shut') refresh();
});
// A ticket's QR opened by the camera app while this page is open in the same tab.
addEventListener('hashchange', () => {
  const h = new URLSearchParams(location.hash.slice(1));
  if (screen === 'done' && (h.get('p') || h.get('c'))) { location.reload(); return; } // a new pass or invite, on a phone that has finished: from the start
  const b = proofIn(h);
  wipe(screen === 'done' && byPass ? DONE : '');
  if (!b) return;
  if (screen === 'one') pending = b; else if (!busy && screen !== 'done') scan(b);
});
// The phone stays awake while the page is open (the browser's wake lock; asked again on coming back). An iPhone grants it
// only from a tap (a reload has none, and the passkey's wait outlasts the one on Start), so every tap asks if it isn't
// held, and until then the page says to tap (Rajesh's iPhone, 20 Dec).
async function awake() {
  if (document.hidden || ['done', 'shut'].includes(screen) || !navigator.wakeLock || (held && !held.released)) return;
  try { held = await navigator.wakeLock.request('screen'); sleepy = false; } catch { sleepy = !(held && !held.released); }
  paint();
}
addEventListener('click', awake, true);

// ---- Start. The morning after a night, with everything sent: nothing of it stays on this phone (as Finish ticket scanning).
if (p.nightOver()) { p.forget(); byPass = over || !!passCode; await dropPage('door'); }
if (over) screen = 'done'; // finished already: only its last screen
const had = !over && p.open && !code && !passCode ? p.keptGig() : null; // the door was open when this page was closed
if (had) { front = had.front; setGig({ show: had.show, info: had.info }); } else await loadGig().catch(() => {});
if (gig.show.date && !over) p.setGig(p.gigId(gig.show));
const straight = !!had && p.known && !mustLock() && !front.called && !unopened();
if (had && !straight) await loadGig().catch(() => {});
if (code) try { const out = await p.api('POST', '/api/door/handoff', { code }); p.setOpen(out.key, out); byPass = false; } catch {}
// The gig as it is now, once the site says: drawn again only if something changed.
async function lookAgain() {
  const was = JSON.stringify(gig.show);
  await loadGig().catch(() => {});
  if (p.gig !== p.gigId(gig.show)) p.setGig(p.gigId(gig.show));
  if (screen !== 'ready') return;
  if ((front.called || unopened()) && !ov) { screenOne(); return; }
  if (JSON.stringify(gig.show) === was) paint(); else if (ov) asleep = true; else drawReady(); // under an answer: once it goes
}
if (over) lastScreen(null); else if (!straight) screenOne();
// A phone that's just been let on to the door, by a link or a pass: before the doors open it waits on Screen 1 (dr01).
const onward = async () => { if (!unopened()) { await ready(); return; } await count().catch((e) => { if (e.status) throw e; }); if (unopened()) screenOne(); else await ready(); };
// Your ticket's Open the doors, or Scan tickets, on the artist's own phone (myticket.js): pressed there, so it isn't pressed again here.
let pressedThere = false;
try { pressedThere = Date.now() - Number(sessionStorage.getItem('nutpub-open-doors')) < 15_000; sessionStorage.removeItem('nutpub-open-doors'); } catch {}
if (over) { /* nothing to open */ } else if (straight) { lookAgain(); ready('again').catch(() => {}); } else if (passCode) { if (await takePass()) await onward().catch(() => {}); } else if (p.open) {
  if (mustLock()) lock(); else await onward().catch((e) => (e.status === 403 ? shut() : tell(SAY.noAnswer)));
} else if (artist && !front.practice) {
  const amber = pressedThere && root.querySelector('.btn-amber');
  if (amber) await openDoor(amber, unopened() ? 'open' : ''); else count().catch(() => {});
}
awake();
if (!over) warm();
