// The door phone (wn14a, look f from wn14b; /door.html). Screen 1 is the gig's own ticket page (the photo, the artist,
// the day and times, the show's state) with one button, Start scanning tickets: a door helper presses their own passkey (they
// were invited in Cellar, crew role 'door', server/door.js); the artist's or producer's own browser, or a demo's DOOR
// pass (#k=), opens it without one. Then Ready: the camera in the page reads each ticket's QR (client/scan.js) and the
// answer fills the screen: Come in pours teal; Already in, Try again and the rest are a slate ring on navy; Sorry an
// ember one. Words: client/door-words.js. The phone locks itself after 10 minutes with no scan, or 2 minutes put away.
// Blind-signed tickets (session 39): the door sees that tonight's gig signed the ticket, that its QR is fresh and that
// it's the first time in; never which purchase it came from. The phone's own camera app still works: a ticket's QR is
// a link to /door.html#b=<proof>, which this page scans once it's open.
import { ANSWERS, CHECK_ID, answerOf, STATE_WORDS, SAY } from './door-words.js';
import { clock, dayShort, gigPhoto, focusOf } from './ticketview.js';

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
const artist = store.get('nutpub-admin'); // the artist's (or producer's) own browser
const pass = () => store.get('nutpub-door');
let session = store.get(KEY);
const lastAt = () => Number(store.get(AT) || 0);
if (session && Date.now() - lastAt() > IDLE_MS) { session = null; store.set(KEY, null); }
let pending = hash.get('b') || null; // a ticket's QR opened by the camera app
const oldPage = !!hash.get('t');
const code = hash.get('c'); // straight from the invite: a one-time sign-in code
if (location.hash) history.replaceState(null, '', location.pathname + location.search); // nothing stays in the address bar

async function api(method, path, body) {
  const r = await fetch(path, { method, headers: { 'X-Door': session || pass() || '', 'X-Admin': artist || '', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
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
let screen = 'one'; // 'one' | 'ready'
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
  const when = el('p', 'small', [dayShort(show.date).replace(/Sep$/, 'Sept'), show.streams && `Stage ${clock(show.streams)}`, show.lastOrders && `Ends ${clock(show.lastOrders)}`].filter(Boolean).join(' · '));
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
let challenge = null;
const warm = () => fetch('/api/passkey/challenge', { method: 'POST' }).then((r) => r.json()).then((c) => { challenge = c.challenge; }).catch(() => {});
async function openDoor(btn) {
  const said = (t) => { const s = document.getElementById('said'); if (s) s.textContent = t; };
  btn.disabled = true;
  try {
    if (!session && !artist && !pass()) {
      if (!window.PublicKeyCredential) { said(SAY.noPasskeys); return; }
      if (!challenge) await warm();
      const ch = challenge;
      let cred;
      try {
        cred = await navigator.credentials.get({ publicKey: { challenge: dec(ch), rpId: parentSite(), userVerification: 'preferred', timeout: 120000 } });
      } catch (e) { if (e?.name === 'NotAllowedError' || e?.name === 'AbortError') return; throw e; } finally { challenge = null; warm(); }
      const r = cred.response;
      const out = await api('POST', '/api/door/open', { challenge: ch, id: cred.id, clientDataJSON: enc(r.clientDataJSON), authenticatorData: enc(r.authenticatorData), signature: enc(r.signature) });
      session = out.key;
      store.set(KEY, session);
    }
    await ready();
  } catch (e) {
    said(e.error === 'not_yours' ? SAY.notYours : e.status === 403 ? SAY.locked : e.message);
  } finally { btn.disabled = false; }
}

// ---- Ready: the camera and the count.
let scanner = null;
let counted = { inside: 0, sold: 0 };
let paint = () => {};
async function count() {
  const c = await api('GET', '/api/door/count');
  counted = c;
  if (c.state && c.state !== front.state) { front.state = c.state; }
  paint();
  return c;
}
function stopCamera() { scanner?.stop(); scanner = null; }
async function ready() {
  touch();
  const c = await count(); // also the check that this phone may open the door
  front.on = c.on;
  drawReady();
  if (pending) { const p = pending; pending = null; await scan(p); return; }
  if (oldPage) answer('retry');
}
function drawReady() {
  screen = 'ready';
  root.className = 'dkf';
  const top = el('div', 'top');
  const r1 = el('div', 'r1');
  if (adults()) r1.append(el('span', 'chip', '18+'));
  r1.append(el('b', '', artistName()));
  const m = el('button', 'menu', '☰'); m.type = 'button'; m.setAttribute('aria-label', 'Menu'); m.onclick = menu;
  r1.append(m);
  const st = stateEl();
  top.append(r1, st);
  const cam = el('div', 'cam');
  const video = el('video');
  const frame = el('div', 'frame'); frame.append(el('i'), el('i'), el('i'), el('i'));
  const aim = el('div', 'aim'); aim.append(el('p', '', SAY.aim));
  cam.append(video, frame, aim);
  const foot = el('div');
  const cnt = el('div', 'cnt');
  const a = el('div'); const bIn = el('b'); a.append(bIn, el('small', '', SAY.inside));
  const z = el('div'); const bTo = el('b'); z.append(bTo, el('small', '', SAY.toCome));
  cnt.append(a, z);
  foot.append(cnt, sign());
  root.replaceChildren(top, cam, foot);
  paint = () => {
    const was = [bIn.textContent, bTo.textContent];
    bIn.textContent = String(counted.inside ?? 0);
    bTo.textContent = String(Math.max(0, (counted.sold ?? 0) - (counted.inside ?? 0)));
    for (const [n, w] of [[bIn, was[0]], [bTo, was[1]]]) if (w && w !== n.textContent) { n.classList.remove('tick'); void n.offsetWidth; n.classList.add('tick'); }
    st.className = `st ${front.state}`; st.lastChild.textContent = STATE_WORDS[front.state]?.(clock(gig.show.doors || gig.show.streams)) || '';
  };
  paint();
  startCamera(video, aim);
  import('./pour.js').then(({ warmPour }) => warmPour()).catch(() => {}); // so the first scan's pour rises at once
}
async function startCamera(video, aim) {
  const { cameraWorks, startScanner, readDoorQr } = await import('./scan.js');
  const help = (text, retry) => {
    aim.replaceChildren(el('p', '', text));
    if (retry) { const b = el('button', 'btn-quiet', SAY.startCamera); b.type = 'button'; b.onclick = () => startCamera(video, aim); aim.append(b); }
  };
  if (!cameraWorks()) { help(SAY.noCamera); return; }
  stopCamera();
  try {
    scanner = await startScanner(video, (text) => onQr(readDoorQr(text)));
    aim.replaceChildren(el('p', '', SAY.aim));
  } catch (e) { help(e?.name === 'NotAllowedError' ? SAY.cameraOff : SAY.noCamera, e?.name === 'NotAllowedError'); }
}
let lastTicket = { id: '', until: 0 };
const ticketId = (proof) => String(proof).slice(0, 43); // the ticket's own bytes come first; the time and signature after
function onQr(q) {
  if (busy) return;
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
  const { startPour } = await import('./pour.js');
  pour = startPour(o);
  let key = 'wait';
  let at = null;
  try {
    const out = await api('POST', '/api/door/scan', { proof });
    key = answerOf(out.result);
    at = out.at;
    if ('inside' in out) counted = { ...counted, inside: out.inside, sold: out.sold };
  } catch (e) {
    if (e.status === 403) { lock(SAY.locked); return; }
  }
  lastTicket = { id: ticketId(proof), until: Infinity };
  answer(key, { first: at });
  count().catch(() => {});
}
function answer(key, { first = null } = {}) {
  busy = true;
  scanner?.pause();
  clearTimeout(back);
  const a = ANSWERS[key];
  const o = layer(a.colour);
  if (a.colour === 'go') {
    if (pour) pour.colour(GO);
    else import('./pour.js').then(({ startPour }) => { if (ov !== o) return; pour = startPour(o); pour.colour(GO); });
  } else { pour?.stop(); pour = null; }
  const who = el('p', 'gigtop');
  who.append(document.createTextNode(artistName()));
  if (adults()) who.append(el('span', 'chip', '18+'));
  const body = el('div', 'body');
  body.append(el('div', 'ring', a.mark), el('p', `poster word${a.word.length > 7 ? ' long' : ''}`, a.word.toUpperCase()));
  const fill = (t) => t.replace('{first}', first ? clock(new Date(first).toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })) : 'earlier');
  if (a.line) body.append(el('p', 'why', fill(a.line)));
  if (a.next) body.append(el('p', 'next', fill(a.next)));
  if (a.colour === 'go' && adults()) body.append(el('p', 'poster id', CHECK_ID)); // Come in and Back in at an 18+ gig
  o.replaceChildren(...[...o.querySelectorAll('canvas.pour')], who, body);
  if ('vibrate' in navigator) try { navigator.vibrate(a.colour === 'no' ? [120, 80, 120, 80, 120] : a.colour === 'check' ? [120, 80, 120] : 150); } catch {}
  const done = () => {
    closeAnswer();
    lastTicket.until = Date.now() + SAME_MS;
    if (screen === 'ready') scanner?.resume();
  };
  o.onclick = done;
  back = setTimeout(done, HOLD[a.colour] || 5000);
}

// ---- The menu: Lock now, and the camera app's way.
function menu() {
  const dim = el('div', 'dim');
  const sheet = el('div', 'sheet');
  const item = (w, small, fn) => { const b = el('button', '', w); b.type = 'button'; if (small) b.append(el('small', '', small)); b.onclick = (e) => { e.stopPropagation(); fn(); }; return b; };
  const close = () => { dim.remove(); sheet.remove(); };
  dim.onclick = close;
  sheet.append(item(SAY.cameraApp, SAY.cameraAppSay, close), item(SAY.lockNow, '', () => lock()), item(SAY.close, '', close));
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
  if (locks() && session && screen === 'ready' && Date.now() - lastAt() > IDLE_MS) lock();
  if (!document.hidden && screen === 'ready') count().catch(() => {});
}, 30_000);
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); stopCamera(); return; }
  if (locks() && session && Date.now() - hiddenAt > AWAY_MS) { lock(); return; }
  awake();
  if (screen === 'ready' && !ov) drawReady(); // the camera again
});
// A ticket's QR opened by the camera app while this page is open in the same tab.
addEventListener('hashchange', () => {
  const b = new URLSearchParams(location.hash.slice(1)).get('b');
  history.replaceState(null, '', location.pathname + location.search);
  if (!b) return;
  if (screen === 'one') pending = b; else if (!busy) scan(b);
});
// The phone stays awake while the page is open (the browser's wake lock; asked again on coming back).
async function awake() { if (!document.hidden) try { await navigator.wakeLock?.request('screen'); } catch {} }

// ---- Start.
await loadGig().catch(() => {});
if (code) {
  try { const out = await api('POST', '/api/door/handoff', { code }); session = out.key; store.set(KEY, session); } catch {}
}
if (session) { try { await ready(); } catch { lock(); } } else screenOne();
awake();
warm();
