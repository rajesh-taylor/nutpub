// The door phone (wn14a, look f from wn14b; /door.html). Screen 1 is the gig's own ticket page (the photo, the artist,
// the day and times, the show's state) with one button, Start scanning tickets: a door helper presses their own passkey (they
// were invited in Cellar, crew role 'door', server/door.js); the artist's or producer's own browser, or a demo's DOOR
// pass (#k=), opens it without one. Then Ready: the camera in the page reads each ticket's QR (client/scan.js) and the
// answer fills the screen: Come in pours teal; Already in, Try again and the rest are a slate ring on navy; Sorry an
// ember one. Words: client/door-words.js. The phone locks itself after 10 minutes with no scan, or 2 minutes put away.
// Blind-signed tickets (session 39): the door sees that tonight's gig signed the ticket, that its QR is fresh and that
// it's the first time in; never which purchase it came from. The phone's own camera app still works: a ticket's QR is
// a link to /door.html#d=<proof>, which this page scans once it's open.
import { plain } from './passkey-plain.js';
import { fitLine } from './qframe.js';
import { CHECK_ID, REENTRY, MESSAGES, answerOf, scanAnswer, answersFor, sayFor, STATE_WORDS, SAY } from './door-words.js';
import { proofIn } from '../server/doorqr.js';
import { clock, dayShort, gigPhoto, focusOf, priceOf, pounds, satsText, isFree } from './ticketview.js';

const root = document.getElementById('door');
// wn14's looks on localhost or the home Wi-Fi only (?look=a…f&say=…): drawn with made-up numbers, no server.
if (/^(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)$/.test(location.hostname) && new URLSearchParams(location.search).get('look')) {
  root.remove();
  await (await import('./door-look.js')).drawLook();
  await new Promise(() => {});
}
// One QR for the door and the bar (session 85c): a phone made the bar's scanner (its BAR pass) pours instead.
try {
  if (new URLSearchParams(location.hash.slice(1)).get('k')) localStorage.setItem('nutpub-scan', 'door');
  else if (localStorage.getItem('nutpub-scan') === 'bar') { location.replace(`/bar.html${location.hash}`); await new Promise(() => {}); }
} catch {}

const IDLE_MS = 10 * 60_000; // no scan for 10 minutes: locked
const AWAY_MS = 2 * 60_000; // put away (the page hidden) for 2 minutes: locked
const HOLD = { go: 3500, check: 6000, no: 6000 }; // how long an answer stays (a tap goes back sooner)
const SAME_MS = 10_000; // the same ticket held up again just after its answer: not read again
const KEY = 'nutpub-door-key'; // a door helper's door session (server/door.js), with when it last scanned
const AT = 'nutpub-door-at';
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch {} },
};
const hash = new URLSearchParams(location.hash.slice(1));
if (hash.get('k')) store.set('nutpub-door', hash.get('k')); // a demo's DOOR pass (it opens a practice stage's door only)
let artist = store.get('nutpub-admin'); // the artist's (or producer's) own browser; forgotten here if the server no longer knows it (openDoor)
const pass = () => (front.practice ? store.get('nutpub-door') : null); // a pass saved before door helpers had passkeys opens nothing now
let session = store.get(KEY);
const lastAt = () => Number(store.get(AT) || 0);
if (session && Date.now() - lastAt() > IDLE_MS) { session = null; store.set(KEY, null); }
let pending = proofIn(hash); // a ticket's QR opened by the camera app
const oldPage = !!hash.get('t');
const code = hash.get('c'); // straight from the invite: a one-time sign-in code
if (location.hash) history.replaceState(null, '', location.pathname + location.search); // nothing stays in the address bar

let signal = true; // false: the last thing sent didn't get through (no answer within 4 s counts; then 2 s, so a queue isn't held up)
async function api(method, path, body) {
  let r;
  try {
    r = await fetch(path, { method, headers: { 'X-Door': session || pass() || '', 'X-Admin': artist || '', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(signal ? 4000 : 2000) });
  } catch (e) { if (signal) { signal = false; paint(); } throw e; }
  if (!signal) { signal = true; paint(); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.detail || data.error || r.statusText), { status: r.status, error: data.error });
  return data;
}
const el = (tag, cls, text) => Object.assign(document.createElement(tag), cls ? { className: cls } : {}, text != null ? { textContent: text } : {});
const sign = () => { const s = el('p', 'sign'); s.innerHTML = 'THE NUTPU<span class="nb">₿</span><span class="sr">B</span>'; return s; };

// ---- The gig, as its ticket page shows it, and the door's state.
let gig = { show: {}, info: {} };
let front = { state: 'before', on: true, practice: false };
const adults = () => gig.show.age === 18;
const free = () => isFree(gig.show); // a free ticket (wn15): the same door, no money words
const artistPlain = () => gig.show.artist || 'the artist';
const shortDay = (date) => dayShort(date).replace(/Sep$/, 'Sept');
const artistName = () => String(gig.show.artist || 'Tonight').toUpperCase();
const stateEl = () => {
  const s = el('span', `st ${front.state}`);
  s.append(el('i'), document.createTextNode(STATE_WORDS[front.state]?.(clock(gig.show.doors || gig.show.streams)) || ''));
  return s;
};
async function loadGig() {
  const [show, f] = await Promise.all([fetch('/api/show').then((r) => r.json()), fetch('/api/door/front').then((r) => r.json()).catch(() => null)]);
  gig = { show: show.show || {}, info: show };
  if (f) front = f;
}

// ---- Screen 1.
let screen = 'one'; // 'one' | 'ready' | 'sell'
function screenOne(said = '') {
  stopCamera();
  closeAnswer();
  screen = 'one';
  root.className = 'dkf tk';
  const show = gig.show;
  const hero = el('header', 'hero');
  const img = el('img');
  img.src = gigPhoto(show, gig.info).url; img.alt = ''; img.style.objectPosition = focusOf(show);
  hero.append(img, el('i'));
  const main = el('main', 'main');
  const name = el('div', 'name');
  name.append(el('h1', `poster${artistName().length > 7 ? ' long' : ''}`, artistName()));
  if (adults()) name.append(el('span', 'chip', '18+'));
  // No venue: the door staff are standing in it (Rajesh, 16 Dec). The date and times on one small line, then the
  // state: who, when, what's happening; the button on its own below.
  const when = el('p', 'small', [shortDay(show.date), show.streams && `Stage ${clock(show.streams)}`, show.lastOrders && `Ends ${clock(show.lastOrders)}`].filter(Boolean).join(' · '));
  const bottom = el('div', 'bottom');
  if (front.state === 'closed') bottom.append(el('p', 'shut', SAY.closed));
  else {
    const go = el('button', 'btn-amber', SAY.open);
    go.type = 'button';
    go.onclick = () => openDoor(go);
    bottom.append(go);
  }
  const say = el('p', 'said', said);
  say.id = 'said';
  say.setAttribute('role', 'status');
  bottom.append(say, sign());
  main.append(name, when, stateEl(), bottom);
  root.replaceChildren(hero, main);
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
const warm = () => fetch('/api/passkey/challenge', { method: 'POST' }).then((r) => r.json()).then((c) => { challenge = c.challenge; warmAt = Date.now(); }).catch(() => {});
const stale = () => !challenge || Date.now() - warmAt > CHALLENGE_OLD;
async function openDoor(btn) {
  const said = (t) => { const s = document.getElementById('said'); if (s) s.textContent = t; };
  btn.disabled = true;
  try {
    if (!session && !artist && !pass()) {
      if (!window.PublicKeyCredential) { said(SAY.noPasskeys); return; }
      if (stale()) { challenge = null; await warm(); }
      if (!challenge) { said(SAY.noAnswer); return; }
      const ch = challenge;
      let cred;
      try {
        cred = await navigator.credentials.get({ publicKey: { challenge: dec(ch), rpId: parentSite(), userVerification: 'preferred', timeout: 120000 } });
      } catch (e) { if (e?.name === 'NotAllowedError' || e?.name === 'AbortError') return; throw plain(e); } finally { challenge = null; warm(); }
      const r = cred.response;
      const out = await api('POST', '/api/door/open', { challenge: ch, id: cred.id, clientDataJSON: enc(r.clientDataJSON), authenticatorData: enc(r.authenticatorData), signature: enc(r.signature) });
      session = out.key;
      store.set(KEY, session);
    }
    await ready();
  } catch (e) {
    // A saved key the server no longer takes (a removed producer's, a replaced pass): forgotten, and the passkey asked for.
    if (e.status === 403 && !session && (artist || pass())) { artist = null; store.set('nutpub-door', null); await openDoor(btn); return; }
    said(e.error === 'not_yours' ? SAY.notYours : e.status === 403 ? SAY.locked : e.message);
  } finally { btn.disabled = false; }
}

// ---- Ready: the camera and the count.
let scanner = null;
let counted = { inside: 0, came: 0, sold: 0, limit: null };
let paint = () => {};
let skew = 0; // the server's clock less this phone's
const nowMs = () => Date.now() + skew;
let told = 0; // the last use of this phone the server has heard of: Sell a ticket is use too, so both idle clocks agree
async function count() {
  const used = lastAt();
  const c = await api('GET', `/api/door/count${used > told ? '?used=1' : ''}`);
  told = used;
  counted = c;
  if (c.now) skew = c.now - Date.now();
  if (c.state && c.state !== front.state) { front.state = c.state; }
  paint();
  return c;
}
// ---- No signal (wn14 Part B): what this phone let in or counted out while nothing got through, each with its own id,
// kept in this browser through a reload, sent once when the signal's back. And this phone's own list of tickets let in
// tonight, so it can say Already in by itself.
const QUEUE = 'nutpub-door-queue';
const MINE = 'nutpub-door-in';
const load = (k, d) => { try { return JSON.parse(store.get(k)) ?? d; } catch { return d; } };
let queue = load(QUEUE, []);
const keepQueue = () => store.set(QUEUE, queue.length ? JSON.stringify(queue) : null);
const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
const tonight = () => `${location.host} ${gig.show.date || ''}`;
const mine = () => { const m = load(MINE, null); return m?.gig === tonight() ? m.in : {}; };
const noteIn = (proof, at) => store.set(MINE, JSON.stringify({ gig: tonight(), in: { ...mine(), [ticketId(proof)]: at } }));
const later = (item) => { queue.push({ id: newId(), at: nowMs(), ...item }); keepQueue(); paint(); };
let sending = null;
const flush = () => (sending ??= (async () => {
  while (queue.length) {
    const out = await api('POST', '/api/door/late', { items: queue.slice(0, 50) });
    const done = new Set(out.done);
    if (!done.size) break;
    queue = queue.filter((i) => !done.has(i.id));
    keepQueue();
    counted = { ...counted, inside: out.inside, came: out.came, sold: out.sold };
    paint();
    if (out.full && !busy) answer('full');
  }
})().catch((e) => { if (e.status === 403) lock(SAY.locked); }).finally(() => { sending = null; }));
const refresh = async () => { await flush(); if (screen !== 'one' && !queue.length) await count().catch(() => {}); };
addEventListener('online', () => refresh());

let held = null; // the wake lock
let sleepy = false; // refused: this phone may turn its own screen off
let asleep = false; // the camera was stopped because the page was hidden: Ready starts it again
let cameraTurn = 0; // which start of the camera is the live one: a page that moved on while it was starting stops it
function stopCamera() { cameraTurn += 1; scanner?.stop(); scanner = null; }
async function ready() {
  touch();
  const c = await count(); // also the check that this phone may open the door
  front.on = c.on;
  awake(); // asked again here: a phone that was locked while put away has lost it
  drawReady();
  import('./door-offline.js').catch(() => {}); // here before the signal goes
  flush();
  if (pending) { const p = pending; pending = null; await scan(p); return; }
  if (oldPage) answer('retry');
}
function drawReady() {
  screen = 'ready';
  root.className = 'dkf';
  const top = el('div', 'top');
  const r1 = el('div', 'r1');
  if (adults()) r1.append(el('span', 'chip', '18+'));
  const who = el('b', '', artistName());
  r1.append(who);
  const m = el('button', 'menu', '☰'); m.type = 'button'; m.setAttribute('aria-label', 'Menu'); m.onclick = menu;
  r1.append(m);
  const st = stateEl();
  const r2 = el('div', 'r2'); r2.append(st, sign()); // the sign up here on this screen only: the foot is for thumbs (Rajesh, 20 Dec)
  top.append(r1, r2);
  const band = el('p', 'band cream'); // No signal · 3 to send
  const drink = el('p', 'band'); // the artist announced the drink: until it ends
  const tip = el('p', 'band', SAY.keepOn);
  const cam = el('div', 'cam');
  const video = el('video');
  const frame = el('div', 'frame'); frame.append(el('i'), el('i'), el('i'), el('i'));
  const aim = el('div', 'aim'); aim.append(el('p', '', SAY.aim));
  cam.append(video, frame, aim);
  const foot = el('div');
  const cnt = el('div', 'cnt');
  const a = el('div'); const bIn = el('b'); a.append(bIn, el('small', '', SAY.inside));
  // Out and In, the clicker (Rajesh, 20 Dec). Once in, a fan's phone shows no QR, so back in is a press, by their stamp. In
  // works only while someone's out, so it never lets in a person with no ticket; it also puts right an Out pressed by mistake.
  const press = (word, say, go) => { const b = el('button', '', word.toUpperCase()); b.type = 'button'; b.setAttribute('aria-label', say); b.onclick = go; return b; };
  const out = press(SAY.out, SAY.outSay, oneOut);
  const inn = press(SAY.in, SAY.inSay, oneIn);
  const z = el('div'); const bTo = el('b'); const sTo = el('small'); z.append(bTo, sTo);
  cnt.append(a, z);
  const tools = el('div', 'tools');
  const pair = el('div', 'pair'); pair.append(out, inn);
  tools.append(pair);
  foot.append(cnt, tools);
  if (gig.show.ticket?.on && (gig.show.ticket.price || free())) {
    const s = el('button', 'btn-quiet', sayFor(free()).sell); s.type = 'button'; s.onclick = () => sell();
    tools.append(s);
  }
  root.replaceChildren(band, top, tip, drink, cam, foot);
  fitLine(who);
  paint = () => {
    const was = [bIn.textContent, bTo.textContent];
    bIn.textContent = String(counted.inside ?? 0);
    const { limit } = counted;
    const room = limit ? Math.max(0, limit - (counted.inside ?? 0)) : null;
    bTo.textContent = room === null ? String(Math.max(0, (counted.sold ?? 0) - (counted.came ?? 0))) : room ? String(room) : SAY.full.toUpperCase();
    sTo.textContent = room === null ? SAY.toCome : room === 1 ? SAY.oneRoom : room ? SAY.room : SAY.limit.replace('{n}', limit);
    z.classList.toggle('full', room === 0);
    out.disabled = !(counted.inside > 0);
    inn.disabled = !((counted.came ?? 0) > (counted.inside ?? 0));
    band.hidden = signal;
    tip.hidden = !sleepy;
    band.textContent = [SAY.noSignal, queue.length && SAY.toSend.replace('{n}', queue.length)].filter(Boolean).join(' · ');
    drink.hidden = !counted.drink;
    if (counted.drink) drink.replaceChildren(SAY.drink.replace('{artist}', artistPlain()), el('small', '', counted.drink.until ? SAY.drinkUntil.replace('{until}', clock(counted.drink.until)) : ''));
    for (const [n, w] of [[bIn, was[0]], [bTo, was[1]]]) if (w && w !== n.textContent) { n.classList.remove('tick'); void n.offsetWidth; n.classList.add('tick'); }
    st.className = `st ${front.state}`; st.lastChild.textContent = STATE_WORDS[front.state]?.(clock(gig.show.doors || gig.show.streams)) || '';
  };
  paint();
  startCamera(video, aim);
  import('./pour.js').then(({ warmPour }) => warmPour()).catch(() => {}); // so the first scan's pour rises at once
}
// One out, one back in: each press counted at once here and sent in order with its own id. At a full room the server holds
// the one coming back (flush), unless they're one of the people counted already.
function step(kind, by) {
  touch();
  later({ kind });
  counted = { ...counted, inside: counted.inside + by };
  paint();
  flush();
}
const oneOut = () => { if (counted.inside > 0) step('out', -1); };
const oneIn = () => { if (counted.came > counted.inside) step('back', 1); };
// Sell a ticket (wn14b): the gig's own ticket page as a QR, in the ticket's frame. The fan pays on their own phone; no
// money and no card on this one. No 10-second ring: a buy code doesn't change.
async function sell() {
  touch();
  stopCamera();
  screen = 'sell';
  await loadGig().catch(() => {}); // the price as it is now
  const { show } = gig;
  const { pence, sats } = priceOf(show, 'room');
  root.className = 'dkf sell';
  const strip = el('div', 'strip');
  const img = el('img'); img.src = gigPhoto(show, gig.info).url; img.alt = ''; img.style.objectPosition = focusOf(show);
  strip.append(img, el('i'));
  const main = el('div', 'main');
  const h = el('h1', 'poster', sayFor(free()).sell.toUpperCase());
  const price = el('p', 'price');
  const qf = el('div', 'qf');
  const code = el('div', 'qf-code');
  const foot = el('span', 'qf-foot'); foot.innerHTML = 'THE NUTPU<i>₿</i>';
  const named = el('b', 'qf-name', artistName());
  qf.append(named, code, foot);
  const back = el('button', 'btn-quiet', SAY.backToDoor); back.type = 'button'; back.onclick = () => drawReady();
  main.append(h, price, qf, back);
  root.replaceChildren(strip, main);
  fitLine(named);
  paint = () => {
    const left = show.capacity ? Math.max(0, show.capacity - (counted.sold ?? 0)) : null;
    qf.hidden = left === 0;
    price.textContent = (left === 0 ? sayFor(free()).soldOut : [free() ? '' : pence ? pounds(pence) : satsText(sats), left === null ? '' : SAY.left.replace('{n}', left), sayFor(free()).scanToBuy].filter(Boolean).join(' · ')).toUpperCase();
  };
  paint();
  const { qrSvg } = await import('./qr.js');
  code.innerHTML = await qrSvg(`${location.origin}/ticket`);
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
const ticketId = (proof) => String(proof).slice(0, 43); // the ticket's own bytes come first; the time and signature after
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
let pour = null;
let ov = null;
const GO = '#3cc2aa';
function layer(cls) {
  if (!ov) { ov = el('div'); document.body.append(ov); }
  ov.className = `dkf ans ${cls}`;
  ov.setAttribute('role', 'status');
  return ov;
}
function closeAnswer() {
  clearTimeout(back);
  pour?.stop(); pour = null;
  ov?.remove(); ov = null;
  busy = false;
}
async function scan(proof) {
  busy = true;
  scanner?.pause();
  touch();
  // The pour starts grey the moment the code is read; the answer gives it its colour (or takes it away).
  const o = layer('wait');
  o.replaceChildren();
  pour = await import('./pour.js').then(({ startPour }) => startPour({ drink: !!counted.drink })).catch(() => null); // never loaded, and no signal now: the answer without it
  let key = 'wait';
  let more = {};
  const id = newId();
  try {
    const out = await api('POST', '/api/door/scan', { proof, id });
    key = scanAnswer(out, mine()[ticketId(proof)]);
    more = { first: out.at, date: out.date };
    if ('inside' in out) counted = { ...counted, inside: out.inside, came: out.came, sold: out.sold };
    if (key === 'in') noteIn(proof, Date.now());
  } catch (e) {
    if (e.status === 403) { lock(SAY.locked); return; }
    if (!e.status) [key, more] = await alone(proof, id).catch(() => ['wait', {}]);
  }
  lastTicket = { id: ticketId(proof), until: Infinity };
  answer(key, more);
  refresh();
}
// No signal: this phone's own answer (client/door-offline.js). The scan keeps its id, so if the first try did get
// through and only the answer was lost, it still counts once.
async function alone(proof, id) {
  const { checkAlone } = await import('./door-offline.js');
  const no = checkAlone(proof, nowMs());
  if (no) return [no, {}];
  const was = mine()[ticketId(proof)];
  if (was) return [Date.now() - was < 30_000 ? 'in' : 'already', { first: was }];
  if (counted.limit && counted.inside >= counted.limit) return ['full', {}];
  later({ id, kind: 'scan', proof });
  noteIn(proof, Date.now());
  counted = { ...counted, inside: (counted.inside ?? 0) + 1, came: (counted.came ?? 0) + 1 };
  paint();
  return ['in', {}];
}
// Back in, by their stamp or wristband: the helper looked, then pressed it on Already in.
async function backByStamp(first) {
  touch();
  const id = newId();
  let key = 'back';
  try {
    const out = await api('POST', '/api/door/back', { id });
    key = answerOf(out.result);
    counted = { ...counted, inside: out.inside, came: out.came, sold: out.sold };
  } catch (e) {
    if (e.status === 403) { lock(SAY.locked); return; }
    if (e.status) key = 'wait';
    else { later({ id, kind: 'back' }); counted = { ...counted, inside: Math.min(counted.came ?? 0, (counted.inside ?? 0) + 1) }; }
  }
  paint();
  answer(key, { first });
}
// practice: the menu's Practice scan, each answer in turn, nothing asked of the server.
const PRACTICE = ['in', 'already', 'retry', 'nope'];
function answer(key, { first = null, date = '', practice = -1 } = {}) {
  busy = true;
  scanner?.pause();
  clearTimeout(back);
  const a = answersFor(free())[key];
  const o = layer(a.colour);
  if (a.colour === 'go') {
    if (pour) pour.colour(GO);
    else import('./pour.js').then(({ startPour }) => { if (ov !== o) return; pour = startPour({ drink: !!counted.drink }); pour.colour(GO); }).catch(() => {});
  } else { pour?.stop(); pour = null; }
  const who = el('p', 'gigtop');
  who.append(document.createTextNode(artistName()));
  if (adults()) who.append(el('span', 'chip', '18+'));
  if (practice >= 0) who.append(el('span', 'chip', SAY.practiceTag));
  const reentry = counted.reentry || gig.show.door?.reentry || 'stamp';
  const body = el('div', 'body');
  body.append(el('div', 'ring', a.mark), el('p', `poster word${a.word.length > 7 ? ' long' : ''}`, a.word.toUpperCase()));
  const fill = (t) => t.replace('{first}', first ? clock(new Date(first).toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })) : 'earlier').replace('{day}', date ? shortDay(date) : 'another night').replace('{reentry}', REENTRY[reentry]);
  if (a.line) body.append(el('p', 'why', fill(a.line)));
  if (a.next) body.append(el('p', 'next', fill(a.next)));
  if (a.colour === 'go' && adults()) body.append(el('p', 'poster id', CHECK_ID)); // Come in and Back in at an 18+ gig
  if (a.colour === 'go' && counted.drink && practice < 0) body.append(el('p', 'next', SAY.drinkIn.replace('{artist}', artistPlain())));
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
    if (asleep && !document.hidden) drawReady(); else scanner?.resume();
  };
  o.onclick = done;
  back = setTimeout(done, stamped ? 12_000 : HOLD[a.colour] || 5000);
}

// ---- The menu: a line to the artist, the room's limit, practice, the camera app's way, Lock now.
function menu() {
  const dim = el('div', 'dim');
  const sheet = el('div', 'sheet');
  const item = (w, small, fn) => { const b = el('button', '', w); b.type = 'button'; if (small) b.append(el('small', '', small)); b.onclick = (e) => { e.stopPropagation(); fn(); }; return b; };
  const close = () => { dim.remove(); sheet.remove(); };
  dim.onclick = close;
  const lines = () => {
    const say = el('p', 'sheet-say', SAY.messageSay);
    say.setAttribute('role', 'status');
    const send = async (which) => {
      for (const b of sheet.querySelectorAll('button')) b.disabled = true;
      try { await api('POST', '/api/door/message', { which, id: newId() }); say.textContent = SAY.sent.replace('{artist}', artistPlain()); setTimeout(close, 1500); } catch (e) {
        if (e.status === 403) { lock(SAY.locked); return; }
        say.textContent = SAY.notSent;
        for (const b of sheet.querySelectorAll('button')) b.disabled = false;
      }
    };
    sheet.replaceChildren(say, ...Object.entries(MESSAGES).map(([k, w]) => item(w, '', () => send(k))), item(SAY.close, '', close));
  };
  sheet.append(item(SAY.message, Object.values(MESSAGES).join(' · '), lines));
  if (counted.limit) { const p = el('p', 'sheet-row', SAY.roomLimit.replace('{n}', counted.limit)); p.append(el('small', '', SAY.roomLimitSay)); sheet.append(p); }
  sheet.append(item(SAY.practice, SAY.practiceSay, () => { close(); answer(PRACTICE[0], { practice: 0 }); }),
    item(SAY.cameraApp, SAY.cameraAppSay, close), item(SAY.lockNow, '', () => lock()), item(SAY.close, '', close));
  root.append(dim, sheet);
}

// ---- The lock: back to screen 1, the session ended here and on the server.
function touch() { store.set(AT, String(Date.now())); }
function lock(said = '') {
  if (session) fetch('/api/door/lock', { method: 'POST', headers: { 'X-Door': session } }).catch(() => {});
  session = null;
  store.set(KEY, null);
  screenOne(said);
}
const locks = () => !artist && !pass(); // the artist's own browser and a demo's pass don't lock
setInterval(() => {
  if (screen === 'one') { if (!document.hidden && stale()) warm(); return; }
  if (locks() && session && Date.now() - lastAt() > IDLE_MS) { lock(); return; }
  if (!document.hidden) refresh(); // the count (another door's scans too), the state, the drink line; what's still to send
}, 10_000);
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); asleep = true; stopCamera(); return; }
  if (locks() && session && Date.now() - hiddenAt > AWAY_MS) { lock(); return; }
  awake();
  if (screen === 'ready' && !ov) drawReady(); // the camera again
});
// A ticket's QR opened by the camera app while this page is open in the same tab.
addEventListener('hashchange', () => {
  const b = proofIn(new URLSearchParams(location.hash.slice(1)));
  history.replaceState(null, '', location.pathname + location.search);
  if (!b) return;
  if (screen === 'one') pending = b; else if (!busy) scan(b);
});
// The phone stays awake while the page is open (the browser's wake lock; asked again on coming back). An iPhone grants it
// only from a tap (a reload has none, and the passkey's wait outlasts the one on Start), so every tap asks if it isn't
// held, and until then the page says to tap (Rajesh's iPhone, 20 Dec).
async function awake() {
  if (document.hidden || !navigator.wakeLock || (held && !held.released)) return;
  try { held = await navigator.wakeLock.request('screen'); sleepy = false; } catch { sleepy = !(held && !held.released); }
  paint();
}
addEventListener('click', awake, true);

// ---- Start.
await loadGig().catch(() => {});
if (code) {
  try { const out = await api('POST', '/api/door/handoff', { code }); session = out.key; store.set(KEY, session); } catch {}
}
if (session) { try { await ready(); } catch { lock(); } } else screenOne();
awake();
warm();
