// wn14's A/B (design only, localhost only): the door phone's night drawn with made-up numbers, no server, no key.
// /door.html?look=a|b|c&say=lock|ready|admit|stop|night|back|retry|offline|keypad|walkup
//   a: today's Doorman's List with today's words; b: Flood (the answer fills the screen); c: Night (black, the colour
//   round the screen's edge and in one big ring: less light thrown at the queue and the doorman's eyes).
// Not built: the passkey, the in-page camera, the buzz and the lists are drawn, not working.
const q = new URLSearchParams(location.search);
const look = q.get('look');
const NIGHT = look === 'c' || look === 'e'; // c, e: Night; b, d: Flood
const PAL = look === 'd' || look === 'e'; // d, e: palette C's own colours, the artist's photo, a ripple
const say = q.get('say') || 'ready';
const GIG = { artist: 'Longy', venue: 'The Fickle Pickle', doors: '7:30pm', inside: 42, left: 18, adults: true };
const el = (tag, cls, text) => Object.assign(document.createElement(tag), cls ? { className: cls } : {}, text != null ? { textContent: text } : {});

// The answers: [colour, mark, big word, reason, next step].
const SAYS = {
  admit: ['go', '✓', 'ADMIT', '', ''],
  stop: ['stop', '✕', 'STOP', 'Already in · 9:14pm', 'They haven’t stepped out.'],
  night: ['stop', '✕', 'STOP', 'For Sat 19 Dec', 'Not tonight’s ticket.'],
  back: ['go', '↺', 'BACK IN', 'First in 9:14pm', 'Stepped out 10:02pm.'],
  retry: ['retry', '↻', 'SCAN AGAIN', 'Ask them to open their ticket.', ''],
};

const css = `
.dk { position: fixed; inset: 0; z-index: 50; display: flex; flex-direction: column; background: var(--deep); color: var(--cream); font: 17px/1.4 var(--body); text-align: center; }
.dk * { box-sizing: border-box; }
.dk .poster { font-family: var(--poster); font-weight: 400; letter-spacing: .04em; line-height: .9; margin: 0; }
.dk p { margin: 0; }
.dk .sign { font: 400 15px/1 var(--poster); letter-spacing: .14em; color: var(--smoke); padding: 14px 0 calc(14px + env(safe-area-inset-bottom)); }
.dk .btn-amber { display: block; width: 100%; height: 64px; border: 0; border-radius: 14px; background: var(--amber); color: var(--deep); font: 600 20px/1 var(--body); }
.dk .btn-quiet { flex: 1; height: 52px; border: 1px solid rgb(239 227 200 / .35); border-radius: 12px; background: none; color: var(--cream); font: 600 16px/1 var(--body); }
/* Opening */
.dk-lock { padding: 0 24px; justify-content: space-between; }
.dk-lock .top { padding-top: 22vh; }
.dk-lock .door { font-size: 112px; letter-spacing: .1em; }
.dk-lock .dk-who { margin-top: 26px; font-size: 44px; }
.dk-lock .where { margin-top: 10px; color: var(--smoke); font-size: 18px; }
.dk-lock .how { margin-top: 12px; color: var(--smoke); font-size: 15px; }
/* Ready: the camera */
.dk-cam { position: relative; flex: 1; overflow: hidden; background: radial-gradient(120% 80% at 50% 40%, #1d2230 0%, #0a0c12 70%); }
.dk-cam .frame { position: absolute; left: 50%; top: 46%; width: 240px; height: 240px; transform: translate(-50%, -50%); }
.dk-cam .frame i { position: absolute; width: 44px; height: 44px; border: 5px solid var(--cream); }
.dk-cam .frame i:nth-child(1) { left: 0; top: 0; border-right: 0; border-bottom: 0; border-top-left-radius: 14px; }
.dk-cam .frame i:nth-child(2) { right: 0; top: 0; border-left: 0; border-bottom: 0; border-top-right-radius: 14px; }
.dk-cam .frame i:nth-child(3) { left: 0; bottom: 0; border-right: 0; border-top: 0; border-bottom-left-radius: 14px; }
.dk-cam .frame i:nth-child(4) { right: 0; bottom: 0; border-left: 0; border-top: 0; border-bottom-right-radius: 14px; }
.dk-cam .aim { position: absolute; left: 0; right: 0; top: calc(46% + 140px); font-size: 18px; color: var(--cream); }
.dk-cam .gig { position: absolute; left: 16px; right: 16px; top: calc(12px + env(safe-area-inset-top)); display: flex; justify-content: space-between; align-items: center; }
.dk-cam .gig b { font: 400 22px/1 var(--poster); letter-spacing: .08em; }
.dk .chip { padding: 5px 10px 3px; border: 2px solid var(--cream); border-radius: 8px; font: 400 20px/1 var(--poster); letter-spacing: .08em; }
.dk .last { position: absolute; left: 50%; top: calc(56px + env(safe-area-inset-top)); transform: translateX(-50%); padding: 6px 14px; border-radius: 999px; background: rgb(5 9 20 / .7); font: 15px/1.2 var(--body); color: var(--smoke); white-space: nowrap; }
.dk .band { padding: 12px 16px; background: var(--cream); color: var(--deep); font: 600 17px/1.2 var(--body); }
.dk-count { display: flex; justify-content: center; gap: 0; padding: 16px 16px 6px; }
.dk-count div { flex: 1; }
.dk-count div + div { border-left: 1px solid var(--line); }
.dk-count b { display: block; font: 400 64px/.9 var(--poster); letter-spacing: .02em; font-variant-numeric: tabular-nums; }
.dk-count small { font: 600 14px/1 var(--body); letter-spacing: .12em; color: var(--smoke); text-transform: uppercase; }
.dk-tools { display: flex; gap: 10px; padding: 10px 16px 0; }
/* The answer: Flood (b) */
.dk-flood { justify-content: center; align-items: center; gap: 18px; padding: 24px; }
.dk-flood.go { background: #1c7a46; }
.dk-flood.stop { background: #a8281e; }
.dk-flood.retry { background: #2b5297; }
.dk-flood .mark { width: 128px; height: 128px; border: 8px solid currentColor; border-radius: 50%; display: grid; place-items: center; font: 700 72px/1 var(--body); }
.dk-flood .word { font-size: 180px; }
.dk-flood .word.long { font-size: 120px; }
.dk-flood .why { font: 600 28px/1.25 var(--body); }
.dk-flood .next { font: 400 20px/1.35 var(--body); opacity: .92; }
.dk-flood .id { position: absolute; left: 0; right: 0; bottom: 96px; padding: 18px 0 12px; background: var(--cream); color: var(--deep); font: 400 54px/1 var(--poster); letter-spacing: .06em; }
.dk-flood .at { position: absolute; bottom: calc(28px + env(safe-area-inset-bottom)); left: 0; right: 0; font: 600 16px/1 var(--body); opacity: .85; }
/* The answer: Night (c) */
.dk-night { justify-content: center; align-items: center; gap: 22px; padding: 24px; box-shadow: inset 0 0 0 16px var(--c); }
.dk-night.go { --c: #2fa862; } .dk-night.stop { --c: #d8392b; } .dk-night.retry { --c: #4f86e0; }
.dk-night .ring { width: 250px; height: 250px; border-radius: 50%; border: 16px solid var(--c); display: grid; place-items: center; color: var(--c); font: 700 120px/1 var(--body); }
.dk-night .word { font-size: 120px; color: var(--c); }
.dk-night .word.long { font-size: 96px; }
.dk-night .why { font: 600 28px/1.25 var(--body); }
.dk-night .next { font: 400 20px/1.35 var(--body); color: var(--smoke); }
.dk-night .id { margin-top: 6px; padding: 12px 22px 8px; border: 3px solid var(--cream); border-radius: 12px; font: 400 46px/1 var(--poster); letter-spacing: .06em; }
.dk-night .at { position: absolute; bottom: calc(34px + env(safe-area-inset-bottom)); left: 0; right: 0; font: 600 16px/1 var(--body); color: var(--smoke); }
/* c's ready: the camera full screen, the count laid over it */
.dk.c .dk-cam { flex: 1; }
.dk.c .over { position: absolute; left: 0; right: 0; bottom: 0; background: linear-gradient(transparent, rgb(5 9 20 / .92) 30%); padding-top: 40px; }
.dk-pad > .btn-quiet, .dk-walk > .btn-quiet { flex: none; width: 100%; margin: auto 0 calc(20px + env(safe-area-inset-bottom)); }
/* Keypad (dead phone) */
.dk-pad { padding: 20px 20px 0; gap: 16px; }
.dk-pad h2 { font-size: 44px; margin-top: 8px; }
.dk-pad .digits { display: flex; justify-content: center; gap: 8px; }
.dk-pad .digits span { width: 48px; height: 64px; border: 2px solid rgb(239 227 200 / .4); border-radius: 10px; display: grid; place-items: center; font: 400 44px/1 var(--poster); }
.dk-pad .keys { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.dk-pad .keys button { height: 66px; border: 0; border-radius: 12px; background: var(--raised); color: var(--cream); font: 400 38px/1 var(--poster); }
/* Walk-up */
.dk-walk { padding: 24px 20px 0; gap: 14px; align-items: center; }
.dk-walk h2 { font-size: 52px; }
.dk-walk .price { font: 400 30px/1 var(--poster); letter-spacing: .04em; color: var(--smoke); }
.dk-walk .qr { width: 300px; height: 300px; padding: 16px; border-radius: 18px; background: var(--cream); }
.dk-walk .qr svg { width: 100%; height: 100%; display: block; }
.dk-walk .then { font-size: 18px; max-width: 30ch; }
/* d, e: palette C's own colours, softer than b and c; told apart by lightness too (green light, brick dark), so a
   doorman who can't tell red from green still can. The artist's photo under the answer, never brighter than 15%. */
.dk.pal.dk-flood.go { background: #3f7a55; }
.dk.pal.dk-flood.stop { background: #6b2d20; }
.dk.pal.dk-flood.retry { background: #2c3b5e; }
.dk.pal.dk-night.go { --c: #8cc49a; }
.dk.pal.dk-night.stop { --c: #e2603f; }
.dk.pal.dk-night.retry { --c: #9fb3de; }
.dk.pal .nb { color: #f7931a; }
.dk-photo { position: absolute; inset: 0; z-index: -1; background: url(/img/longy-tall.jpg) center 20% / cover; }
.dk-lock .dk-photo { opacity: .38; filter: saturate(.7); }
.dk-lock .dk-photo::after { content: ""; position: absolute; inset: 0; background: linear-gradient(rgb(5 9 20 / .2), rgb(5 9 20 / .55) 45%, var(--deep) 78%); }
.dk.pal.dk-lock { z-index: 0; }
.dk-lock .dk-venue { margin-top: 14px; font-size: 30px; letter-spacing: .06em; }
.dk.pal.dk-flood, .dk.pal.dk-night { isolation: isolate; }
.dk-flood .dk-photo { opacity: .15; mix-blend-mode: luminosity; filter: grayscale(1) contrast(1.1); }
.dk-night .dk-photo { opacity: .12; filter: grayscale(1); }
/* The answer arrives as a ripple from the middle of the screen, where the ticket was (about a third of a second). */
.dk-ripple { position: absolute; inset: 0; z-index: -1; pointer-events: none; background: radial-gradient(circle, rgb(239 227 200 / .22) 0 30%, transparent 31%); animation: dk-ripple .9s ease-out forwards; }
@keyframes dk-ripple { from { transform: scale(.2); opacity: 1; } to { transform: scale(3); opacity: 0; } }
.dk.pal.dk-flood, .dk.pal.dk-night { animation: dk-in .32s ease-out; }
@keyframes dk-in { from { clip-path: circle(0% at 50% 46%); } to { clip-path: circle(120% at 50% 46%); } }
@media (prefers-reduced-motion: reduce) { .dk-ripple { display: none; } .dk.pal.dk-flood, .dk.pal.dk-night { animation: none; } }
`;

const counts = (parent) => {
  const c = el('div', 'dk-count');
  for (const [n, w] of [[GIG.inside, 'in'], [GIG.left, 'left']]) { const d = el('div'); d.append(el('b', '', String(n)), el('small', '', w)); c.append(d); }
  parent.append(c);
};
const tools = (parent) => {
  const t = el('div', 'dk-tools');
  t.append(el('button', 'btn-quiet', 'Type a number'), el('button', 'btn-quiet', 'Sell a ticket'));
  parent.append(t);
};

// THE NUTPU₿, with the ₿ in Bitcoin orange in d and e (as the home page's wordmark).
const sign = () => { const s = el('p', 'sign'); s.innerHTML = PAL ? 'THE NUTPU<span class="nb">₿</span>' : 'THE NUTPU₿'; return s; };
// d, e: the artist's tall photo from Cellar (the ticket page's), dark enough that the words always win.
const photo = (root) => root.prepend(el('div', 'dk-photo'));

function lockScreen(root) {
  root.classList.add('dk-lock');
  if (PAL) photo(root);
  const top = el('div', 'top');
  top.append(el('h1', 'poster door', 'DOOR'), el('p', 'poster dk-who', GIG.artist.toUpperCase()));
  if (PAL) top.append(el('p', 'poster dk-venue', GIG.venue.toUpperCase()), el('p', 'where', `Doors ${GIG.doors} · Sat 12 Dec`));
  else top.append(el('p', 'where', `${GIG.venue} · Doors ${GIG.doors}`));
  const bottom = el('div');
  bottom.append(el('button', 'btn-amber', 'Open the door'), el('p', 'how', 'Your passkey opens it.'), sign());
  root.append(top, bottom);
}

function readyScreen(root, { offline = false } = {}) {
  if (offline) root.append(el('p', 'band', 'No signal · 3 to send'));
  const cam = el('div', 'dk-cam');
  const frame = el('div', 'frame');
  frame.append(el('i'), el('i'), el('i'), el('i'));
  const gig = el('div', 'gig');
  gig.append(el('b', '', `${GIG.artist.toUpperCase()} · DOORS ${GIG.doors.toUpperCase()}`), ...(GIG.adults ? [el('span', 'chip', '18+')] : []));
  cam.append(gig, el('p', 'last', '✓ Admit · 9:41pm'), frame, el('p', 'aim', 'Point at the ticket'));
  root.append(cam);
  const foot = NIGHT ? el('div', 'over') : el('div');
  counts(foot); tools(foot); foot.append(sign());
  if (NIGHT) cam.append(foot); else root.append(foot);
}

function answerScreen(root, key) {
  const [colour, mark, word, why, next] = SAYS[key];
  root.classList.add(NIGHT ? 'dk-night' : 'dk-flood', colour);
  if (PAL) { photo(root); root.append(el('div', 'dk-ripple')); }
  const id = key === 'admit' && GIG.adults ? el('p', 'id', 'CHECK ID · 18+') : null;
  if (NIGHT) root.append(el('div', 'ring', mark));
  else root.append(el('div', 'mark', mark));
  root.append(el('p', `poster word${word.length > 5 ? ' long' : ''}`, word));
  if (why) root.append(el('p', 'why', why));
  if (next) root.append(el('p', 'next', next));
  if (id) root.append(id);
  root.append(el('p', 'at', key === 'admit' ? '9:41pm · 43 in · 17 left' : '9:41pm'));
}

function keypad(root) {
  root.classList.add('dk-pad');
  root.append(el('h2', 'poster', 'TICKET NUMBER'), el('p', '', 'The 6 numbers on their saved ticket. Used once.'));
  const d = el('div', 'digits');
  for (const n of ['4', '8', '1', '', '', '']) d.append(el('span', '', n));
  const keys = el('div', 'keys');
  for (const k of ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫']) keys.append(el('button', '', k));
  root.append(d, keys, el('button', 'btn-quiet', 'Back to the door'));
}

async function walkup(root) {
  root.classList.add('dk-walk');
  root.append(el('h2', 'poster', 'SELL A TICKET'), el('p', 'price', `£35 · ${GIG.left} LEFT`));
  const box = el('div', 'qr');
  root.append(box, el('p', 'then', 'Scan to buy on your phone. Then scan their ticket.'), el('button', 'btn-quiet', 'Back to the door'));
  const { qrSvg } = await import('./qr.js');
  box.innerHTML = await qrSvg(`${location.origin}/ticket`);
}

// a: today's page, filled with today's words, no server.
function today() {
  const $ = (id) => document.getElementById(id);
  $('gig').textContent = 'Longy · The Fickle Pickle · Sat 12 Dec';
  $('inside').textContent = GIG.inside; $('sold').textContent = GIG.inside + GIG.left; $('count').hidden = false;
  $('result').hidden = false;
  const T = {
    admit: ['go', '✓', 'Let the Nutter in', 'Authorised ticket.', true],
    stop: ['stop', '✕', 'Already in', 'This ticket came in at 21:14, 27 minutes ago.', true],
    night: ['stop', '✕', 'Not a ticket', 'Not signed by tonight’s gig.', false],
    retry: ['retry', '↻', 'Old QR', 'A real ticket, but a screenshot or a sleeping phone. Ask them to open the ticket page, then scan again.', false],
  }[say];
  if (!T) return;
  const [lookName, mark, big, small, checks] = T;
  $('result').dataset.look = lookName; $('mark').textContent = mark; $('big').textContent = big; $('small').textContent = small;
  if (checks) {
    $('checks').replaceChildren(...[['✓', 'Signed by tonight’s gig'], ['✓', 'QR fresh'], [say === 'stop' ? '✕' : '✓', 'First time in']].map(([m, w]) => el('li', m === '✓' ? 'ok' : 'no', `${m} ${w}`)));
    $('checks').hidden = false;
  }
  $('when').textContent = 'Scanned 21:41'; $('when').hidden = false;
}

export async function drawLook() {
  if (look === 'a') { today(); return; }
  if (look === 'e') { await drawE(); return; }
  if (look === 'f') { await (await import('./door-look-f.js')).drawF(); return; }
  document.head.append(el('style', '', css));
  const root = el('div', `dk ${NIGHT ? 'c' : 'b'}${PAL ? ' pal' : ''}`);
  document.body.append(root);
  if (say === 'lock') lockScreen(root);
  else if (say === 'offline') readyScreen(root, { offline: true });
  else if (say === 'keypad') keypad(root);
  else if (say === 'walkup') await walkup(root);
  else if (SAYS[say]) answerScreen(root, say);
  else readyScreen(root);
  // For the phone test in a dark room: a tap anywhere goes to the next moment, round and round.
  const ORDER = ['lock', 'ready', 'admit', 'stop', 'night', 'back', 'retry', 'offline', 'keypad', 'walkup'];
  root.addEventListener('click', () => {
    const next = new URLSearchParams(location.search);
    next.set('say', ORDER[(ORDER.indexOf(say) + 1) % ORDER.length]);
    location.search = next;
  });
}

// ---- wn14b: look e finished (Night in palette C). /door.html?look=e&say=…&set=1|2|3&words=come|admit&state=doors|live|ended
//   set: the door's signal colours (go · sorry · check again), each tested on navy, for red-green colour blindness and
//   for a dark room (design/wn14b). words: COME IN / SORRY or ADMIT / STOP. state: the show's state on every screen.
//   inside=<n>: the count (60 = full). The answer pours in from the bottom like a pint (a third of a second, a thin foam
//   line); Ready drifts slowly, dim. Motion off when the phone asks for less.
const SET = { 1: ['#4cb873', '#e2603f', '#efe3c8'], 2: ['#3cc2aa', '#d65230', '#9db4e8'], 3: ['#62d3bd', '#d0492b', '#efe3c8'] }[q.get('set') || '2'] || ['#3cc2aa', '#d65230', '#9db4e8'];
const COME = (q.get('words') || 'come') === 'come';
const STATE = { doors: 'Doors open', live: 'Stage live', ended: 'Show ended' }[q.get('state') || 'doors'] ? (q.get('state') || 'doors') : 'doors';
const LIMIT = 60;
let inside = Math.min(LIMIT, Math.max(0, Number(q.get('inside') ?? 42)));

const W = COME
  ? { admit: 'COME IN', sorry: 'SORRY', back: 'BACK IN', retry: 'TRY AGAIN', full: 'FULL' }
  : { admit: 'ADMIT', sorry: 'STOP', back: 'BACK IN', retry: 'SCAN AGAIN', full: 'FULL' };
// [colour, mark, word, reason, next]: the screen faces the fan, so the words are for them too.
const E_SAYS = {
  admit: ['go', '✓', W.admit, '', ''],
  stop: ['sorry', '✕', W.sorry, 'Already in at 9:14pm.', 'Stepped out? Check their hand stamp.'],
  night: ['sorry', '✕', W.sorry, 'This ticket is for Sat 19 Dec.', 'See you then.'],
  back: ['go', '↺', W.back, 'First in 9:14pm.', 'Stepped out 10:02pm.'],
  retry: ['again', '↻', W.retry, 'Open your ticket again, please.', ''],
  full: ['again', '⏸', W.full, 'The room’s full right now.', 'In as soon as someone’s out.'],
};

const cssE = `
.dke { --go: ${SET[0]}; --sorry: ${SET[1]}; --again: ${SET[2]}; position: fixed; inset: 0; z-index: 50; display: flex; flex-direction: column;
  background: var(--deep); color: var(--cream); font: 17px/1.4 var(--body); text-align: center; overflow: hidden; isolation: isolate; }
.dke * { box-sizing: border-box; }
.dke p { margin: 0; }
.dke .poster { font-family: var(--poster); font-weight: 400; letter-spacing: .04em; line-height: .9; margin: 0; }
.dke .sign { font: 400 15px/1 var(--poster); letter-spacing: .14em; color: var(--smoke); padding: 12px 0 calc(12px + env(safe-area-inset-bottom)); }
.dke .sign .nb { color: #f7931a; }
.dke .btn-amber { display: block; width: 100%; height: 64px; border: 0; border-radius: 14px; background: var(--amber); color: var(--deep); font: 600 20px/1 var(--body); }
.dke .btn-quiet { flex: 1; height: 52px; border: 1px solid rgb(239 227 200 / .35); border-radius: 12px; background: none; color: var(--cream); font: 600 16px/1 var(--body); }
/* The gig line and the show's state, on every screen (two rooms or two gigs at one venue). */
.dke .gl { position: relative; z-index: 3; padding: calc(12px + env(safe-area-inset-top)) 16px 0; text-align: left; }
.dke .gl .r1 { display: flex; align-items: center; gap: 10px; }
.dke .gl b { flex: 1; font: 400 22px/1 var(--poster); letter-spacing: .08em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dke .chip { padding: 5px 9px 3px; border: 2px solid var(--cream); border-radius: 8px; font: 400 20px/1 var(--poster); letter-spacing: .08em; }
.dke .menu { width: 40px; height: 36px; border: 0; background: none; color: var(--cream); font: 400 26px/1 var(--body); padding: 0; }
.dke .st { display: inline-flex; align-items: center; gap: 8px; margin-top: 6px; font: 600 14px/1 var(--body); letter-spacing: .02em; color: var(--smoke); }
.dke .st i { width: 10px; height: 10px; border-radius: 50%; background: var(--ok); }
.dke .st.live i { background: var(--live); animation: dke-beat 2s ease-in-out infinite; }
.dke .st.ended i { background: none; box-shadow: inset 0 0 0 2px var(--smoke); }
@keyframes dke-beat { 50% { opacity: .35; } }
/* Ready: the camera, the count, a slow dim drift at the foot like a settling pint (never brighter than 8%). */
.dke .cam { position: relative; flex: 1; }
.dke .frame { position: absolute; left: 50%; top: 40%; width: 230px; height: 230px; transform: translate(-50%, -50%); }
.dke .frame i { position: absolute; width: 44px; height: 44px; border: 5px solid var(--cream); }
.dke .frame i:nth-child(1) { left: 0; top: 0; border-right: 0; border-bottom: 0; border-top-left-radius: 14px; }
.dke .frame i:nth-child(2) { right: 0; top: 0; border-left: 0; border-bottom: 0; border-top-right-radius: 14px; }
.dke .frame i:nth-child(3) { left: 0; bottom: 0; border-right: 0; border-top: 0; border-bottom-left-radius: 14px; }
.dke .frame i:nth-child(4) { right: 0; bottom: 0; border-left: 0; border-top: 0; border-bottom-right-radius: 14px; }
.dke .aim { position: absolute; left: 0; right: 0; top: calc(40% + 132px); font-size: 17px; }
.dke .last { position: absolute; left: 50%; top: 10px; transform: translateX(-50%); padding: 6px 14px; border-radius: 999px; background: rgb(239 227 200 / .08); font: 15px/1.2 var(--body); color: var(--smoke); white-space: nowrap; }
.dke .last b { color: var(--go); font-weight: 600; }
.dke .drift { position: absolute; left: 0; right: 0; bottom: 0; height: 44%; z-index: -1; overflow: hidden; pointer-events: none; }
.dke .drift::before, .dke .drift::after { content: ""; position: absolute; left: 50%; top: 0; width: 260vw; height: 260vw; margin-left: -130vw; border-radius: 43%;
  background: color-mix(in srgb, var(--go) 7%, transparent); animation: dke-drift 26s linear infinite; }
.dke .drift::after { border-radius: 46%; top: 10px; background: color-mix(in srgb, var(--go) 5%, transparent); animation-duration: 38s; animation-direction: reverse; }
@keyframes dke-drift { to { transform: rotate(360deg); } }
.dke .cnt { display: flex; align-items: center; padding: 8px 16px 4px; }
.dke .cnt > div { flex: 1; }
.dke .cnt b { display: block; font: 400 68px/.9 var(--poster); letter-spacing: .02em; font-variant-numeric: tabular-nums; }
.dke .cnt small { font: 600 13px/1.2 var(--body); letter-spacing: .1em; color: var(--smoke); text-transform: uppercase; }
.dke .cnt .full b, .dke .cnt .full small { color: var(--sorry); }
.dke .out { flex: none; width: 76px; height: 76px; border-radius: 50%; border: 2px solid rgb(239 227 200 / .5); background: none; color: var(--cream); font: 400 26px/1 var(--poster); letter-spacing: .06em; }
.dke .out:active { background: rgb(239 227 200 / .12); }
.dke .tick { animation: dke-tick .25s ease-out; }
@keyframes dke-tick { from { transform: translateY(-6px); opacity: .4; } }
.dke .tools { display: flex; gap: 10px; padding: 12px 16px 0; }
.dke .band { position: relative; z-index: 3; padding: 10px 16px; background: var(--cream); color: var(--deep); font: 600 16px/1.2 var(--body); }
/* The answer: a pint poured from the bottom in a third of a second, a thin foam line riding up and settling; the colour
   round the edge and in one ring. The pour stays dark (a 30% tint on navy: 2–5% brightness) for a dark room. */
.dke.ans { --c: var(--go); }
.dke.ans.sorry { --c: var(--sorry); } .dke.ans.again { --c: var(--again); }
.dke .pour { position: absolute; inset: 0; z-index: -1; background: color-mix(in srgb, var(--c) 30%, var(--deep)); animation: dke-pour .34s cubic-bezier(.25,.75,.35,1) both; }
.dke .pour .foam { position: absolute; left: 0; right: 0; top: -3px; height: 16px; background: linear-gradient(rgb(239 227 200 / .95) 0 3px, rgb(239 227 200 / .3) 3px, rgb(239 227 200 / 0)); animation: dke-foam 1.1s ease-out both; }
@keyframes dke-pour { from { transform: translateY(100%); } }
@keyframes dke-foam { 0%, 35% { opacity: 1; } 100% { opacity: 0; } }
.dke.ans::after { content: ""; position: absolute; inset: 0; z-index: 4; pointer-events: none; box-shadow: inset 0 0 0 14px var(--c); animation: dke-edge .2s .22s ease-out both; }
@keyframes dke-edge { from { opacity: 0; } }
.dke .body { flex: 1; display: flex; flex-direction: column; justify-content: center; align-items: center; gap: 18px; padding: 0 28px; animation: dke-rise .22s .16s ease-out both; }
@keyframes dke-rise { from { opacity: 0; transform: translateY(14px); } }
.dke .ring { width: 210px; height: 210px; border-radius: 50%; border: 14px solid var(--c); display: grid; place-items: center; color: var(--c); font: 700 104px/1 var(--body); }
.dke .word { font-size: 124px; }
.dke .word.long { font-size: 96px; }
.dke .why { font: 600 26px/1.25 var(--body); }
.dke .next { font: 400 20px/1.35 var(--body); opacity: .85; }
.dke .id { padding: 12px 22px 8px; border: 3px solid var(--cream); border-radius: 12px; font: 400 44px/1 var(--poster); letter-spacing: .06em; }
.dke .at { padding: 0 0 calc(34px + env(safe-area-inset-bottom)); font: 600 16px/1 var(--body); opacity: .8; }
/* Screen 1: the phone ticket page (brown, the gig's photo, the name, when and where), DOOR where the price sits. */
.dke.tk { background: #1c1611; text-align: left; }
.dke.tk .hero { position: relative; height: min(540px, 60svh); flex: none; overflow: hidden; background: #000; }
.dke.tk .hero img { width: 100%; height: 100%; object-fit: cover; object-position: 50% 24%; display: block; }
.dke.tk .hero i { position: absolute; inset: 0; background: linear-gradient(rgb(28 22 17 / 0) 55%, rgb(28 22 17 / .55) 78%, #1c1611), radial-gradient(90% 40% at 0% 100%, rgb(28 22 17 / .8), rgb(28 22 17 / 0) 70%); }
.dke.tk .main { position: relative; margin-top: -96px; padding: 0 18px; display: flex; flex-direction: column; gap: 12px; flex: 1; }
.dke.tk h1 { font-size: 84px; letter-spacing: .06em; line-height: .85; }
.dke.tk .facts { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; }
.dke.tk .day { font: 400 22px/1.1 var(--poster); letter-spacing: .06em; }
.dke.tk .small { font-size: 14px; }
.dke.tk .where { font-size: 14px; color: var(--smoke); }
.dke.tk .doorchip { flex: none; padding: 7px 12px 4px; border: 2px solid var(--cream); border-radius: 8px; font: 400 30px/1 var(--poster); letter-spacing: .1em; }
.dke.tk .st { margin: 4px 0 0; padding: 6px 9px; border: 1px solid rgb(242 229 202 / .34); border-radius: 4px; font: 500 12px/1 var(--body); letter-spacing: .12em; text-transform: uppercase; }
.dke.tk .bottom { margin-top: auto; text-align: center; }
.dke.tk .how { margin-top: 10px; color: var(--smoke); font-size: 15px; }
/* Type ticket number, Sell a ticket, the menu */
.dke .page { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 14px; padding: 18px 20px 0; }
.dke .page h2 { font-size: 48px; margin-top: 6px; }
.dke .digits { display: flex; justify-content: center; gap: 8px; }
.dke .digits span { width: 48px; height: 64px; border: 2px solid rgb(239 227 200 / .4); border-radius: 10px; display: grid; place-items: center; font: 400 44px/1 var(--poster); }
.dke .keys { width: 100%; display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.dke .keys button { height: 62px; border: 0; border-radius: 12px; background: var(--raised); color: var(--cream); font: 400 38px/1 var(--poster); }
.dke .page > .btn-quiet { flex: none; width: 100%; margin: auto 0 calc(20px + env(safe-area-inset-bottom)); }
.dke .price { font: 400 30px/1 var(--poster); letter-spacing: .04em; color: var(--smoke); }
.dke .qr { width: 290px; height: 290px; padding: 16px; border-radius: 18px; background: var(--cream); }
.dke .qr svg { width: 100%; height: 100%; display: block; }
.dke .sheet { position: absolute; left: 0; right: 0; bottom: 0; z-index: 5; padding: 8px 16px calc(16px + env(safe-area-inset-bottom)); background: var(--raised); border-radius: 18px 18px 0 0; box-shadow: 0 -20px 60px rgb(0 0 0 / .6); text-align: left; }
.dke .sheet button { display: block; width: 100%; padding: 18px 4px; border: 0; border-bottom: 1px solid var(--line); background: none; color: var(--cream); font: 600 18px/1.2 var(--body); text-align: left; }
.dke .sheet button:last-child { border: 0; color: var(--smoke); font-weight: 400; }
.dke .sheet small { display: block; margin-top: 4px; font: 400 14px/1.3 var(--body); color: var(--smoke); }
.dke .dim { position: absolute; inset: 0; z-index: 4; background: rgb(5 9 20 / .6); }
@media (prefers-reduced-motion: reduce) {
  .dke *, .dke.ans::after { animation: none !important; }
  .dke .drift { display: none; }
}
`;

function gigLine(root, { menu = false } = {}) {
  const g = el('div', 'gl');
  const r1 = el('div', 'r1');
  r1.append(el('b', '', `${GIG.artist.toUpperCase()} · DOORS ${GIG.doors.toUpperCase()}`));
  if (GIG.adults) r1.append(el('span', 'chip', '18+'));
  if (menu) { const m = el('button', 'menu', '☰'); m.setAttribute('aria-label', 'Menu'); m.dataset.go = 'menu'; r1.append(m); }
  const st = el('span', `st ${STATE}`); st.append(el('i'), document.createTextNode({ doors: 'Doors open', live: 'Stage live', ended: 'Show ended' }[STATE]));
  g.append(r1, st);
  root.append(g);
}
const signE = () => { const s = el('p', 'sign'); s.innerHTML = 'THE NUTPU<span class="nb">₿</span>'; return s; };

function lockE(root) {
  root.classList.add('tk');
  const hero = el('header', 'hero');
  const img = el('img'); img.src = '/img/pickle-wide.jpg'; img.alt = '';
  hero.append(img, el('i'));
  const main = el('main', 'main');
  const facts = el('div', 'facts');
  const when = el('div');
  when.append(el('p', 'day', 'SAT 12 DEC · DOORS 7:30PM'), el('p', 'small', 'Stage 8:30pm · Ends 11pm 🇬🇧'), el('p', 'where', 'The Fickle Pickle, 228 London Road'));
  facts.append(when, el('span', 'doorchip', 'DOOR'));
  const st = el('span', `st ${STATE}`); st.append(el('i'), document.createTextNode({ doors: 'Doors open', live: 'Stage live', ended: 'Show ended' }[STATE]));
  const bottom = el('div', 'bottom');
  bottom.append(el('button', 'btn-amber', 'Open the door'), el('p', 'how', 'Your passkey opens it.'), signE());
  main.append(el('h1', 'poster', GIG.artist.toUpperCase()), facts, el('div', '', ''), bottom);
  main.children[2].append(st);
  root.append(hero, main);
}

function readyE(root, { offline = false, menu = false } = {}) {
  if (offline) root.append(el('p', 'band', 'No signal · 3 to send'));
  gigLine(root, { menu: true });
  const cam = el('div', 'cam');
  const frame = el('div', 'frame'); frame.append(el('i'), el('i'), el('i'), el('i'));
  const last = el('p', 'last'); last.innerHTML = `<b>✓</b> ${COME ? 'Come in' : 'Admit'} · 9:41pm`;
  cam.append(last, frame, el('p', 'aim', 'Point at the ticket'));
  root.append(cam);
  const foot = el('div', 'foot'); foot.style.position = 'relative';
  foot.append(el('div', 'drift'));
  const cnt = el('div', 'cnt');
  const a = el('div'), bIn = el('b', '', String(inside)); a.append(bIn, el('small', '', 'Inside now'));
  const out = el('button', 'out', 'OUT'); out.setAttribute('aria-label', 'One out');
  const z = el('div'), bRoom = el('b'), sRoom = el('small');
  const paint = () => {
    bIn.textContent = String(inside);
    const room = LIMIT - inside;
    bRoom.textContent = room > 0 ? String(room) : 'FULL';
    sRoom.textContent = room > 0 ? `Room · limit ${LIMIT}` : `Limit ${LIMIT}`;
    z.classList.toggle('full', room <= 0);
  };
  out.addEventListener('click', (e) => { e.stopPropagation(); if (inside > 0) inside -= 1; paint(); for (const n of [bIn, bRoom]) { n.classList.remove('tick'); void n.offsetWidth; n.classList.add('tick'); } });
  z.append(bRoom, sRoom); paint();
  cnt.append(a, out, z);
  const t = el('div', 'tools');
  const typ = el('button', 'btn-quiet', 'Type ticket number'); typ.dataset.go = 'keypad';
  const sell = el('button', 'btn-quiet', 'Sell a ticket'); sell.dataset.go = 'walkup';
  t.append(typ, sell);
  foot.append(cnt, t, signE());
  root.append(foot);
  if (menu) {
    root.append(el('div', 'dim'));
    const s = el('div', 'sheet');
    const item = (w, small) => { const b = el('button', '', w); if (small) b.append(el('small', '', small)); return b; };
    s.append(item('Message the artist', 'Nearly full · Need help at the door · Doors open'), item('Lock now'), item('Language', 'English'), item('Get the new door pass', 'The artist made new ones.'), item('Close'));
    root.append(s);
  }
}

function answerE(root, key) {
  const [colour, mark, word, why, next] = E_SAYS[key];
  root.classList.add('ans', colour);
  const pour = el('div', 'pour'); pour.append(el('i', 'foam'));
  root.append(pour);
  gigLine(root);
  const body = el('div', 'body');
  body.append(el('div', 'ring', mark), el('p', `poster word${word.length > 7 ? ' long' : ''}`, word));
  if (why) body.append(el('p', 'why', why));
  if (next) body.append(el('p', 'next', next));
  if (key === 'admit' && GIG.adults) body.append(el('p', 'id', 'CHECK ID · 18+'));
  root.append(body, el('p', 'at', key === 'admit' || key === 'back' ? `9:41pm · ${inside + 1} inside · ${LIMIT - inside - 1} room` : '9:41pm'));
  if ('vibrate' in navigator) navigator.vibrate(colour === 'sorry' ? [120, 80, 120, 80, 120] : 150);
}

function keypadE(root) {
  gigLine(root);
  const p = el('div', 'page');
  p.append(el('h2', 'poster', 'TICKET NUMBER'), el('p', '', 'The 6 numbers on their ticket.'));
  const d = el('div', 'digits'); for (const n of ['4', '8', '1', '', '', '']) d.append(el('span', '', n));
  const keys = el('div', 'keys'); for (const k of ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫']) keys.append(el('button', '', k));
  const back = el('button', 'btn-quiet', 'Back to the door'); back.dataset.go = 'ready';
  p.append(d, keys, back);
  root.append(p);
}

async function walkupE(root) {
  gigLine(root);
  const p = el('div', 'page');
  const box = el('div', 'qr');
  const back = el('button', 'btn-quiet', 'Back to the door'); back.dataset.go = 'ready';
  p.append(el('h2', 'poster', 'SELL A TICKET'), el('p', 'price', `£35 · ${LIMIT - inside} LEFT`), box, el('p', '', 'Scan to buy on your own phone.'), back);
  root.append(p);
  const { qrSvg } = await import('./qr.js');
  box.innerHTML = await qrSvg(`${location.origin}/ticket`);
}

async function drawE() {
  document.head.append(el('style', '', cssE));
  const root = el('div', 'dke');
  document.body.append(root);
  if (say === 'lock') lockE(root);
  else if (say === 'offline') readyE(root, { offline: true });
  else if (say === 'menu') readyE(root, { menu: true });
  else if (say === 'keypad') keypadE(root);
  else if (say === 'walkup') await walkupE(root);
  else if (E_SAYS[say]) answerE(root, say);
  else readyE(root);
  // A tap goes to the next moment (round and round); a button with data-go goes to its own screen.
  const ORDER = ['lock', 'ready', 'admit', 'stop', 'night', 'back', 'retry', 'full', 'offline', 'menu', 'keypad', 'walkup'];
  root.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]')?.dataset.go;
    const next = new URLSearchParams(location.search);
    next.set('say', go || ORDER[(ORDER.indexOf(say) + 1) % ORDER.length]);
    if (go === 'menu' && say === 'menu') next.set('say', 'ready');
    location.search = next;
  });
}
