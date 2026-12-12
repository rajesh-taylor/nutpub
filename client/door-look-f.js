// wn14b part 2: look f, the door phone with Rajesh's calls (design only, localhost and the home Wi-Fi only; no server).
// /door.html?look=f&say=…&case=a|b&state=before|doors|live|ended|closed&inside=<n>&drink=1&newpass=1&at=<ms>
//   Colours by what the staff do next: teal = let them in, slate = check, ember = no (Not a ticket only).
//   The big word in Bebas capitals (Rajesh's pick over small letters). at: freeze the pour at that moment (screenshots).
//   Only Come in and Back in pour (teal fills the screen: the welcome); every other answer is a ring on navy.
//   The pour: a small WebGL liquid (rising surface, bubbles, a foam head that settles), tinted by the answer, never
//   brighter than 0.2; it starts neutral when the code is read and takes its colour when the answer comes.
const q = new URLSearchParams(location.search);
const say = q.get('say') || 'ready';
const CASE = 'a'; // capitals only (Rajesh, wn14b)
const STATE = ['before', 'doors', 'live', 'ended', 'closed'].includes(q.get('state')) ? q.get('state') : 'doors';
const LIMIT = 60;
let inside = Math.min(LIMIT, Math.max(0, Number(q.get('inside') ?? 42)));
const GIG = { artist: 'Longy', doors: '7:30pm', adults: true, drinkUntil: '9:30pm' };
const COL = { go: '#3cc2aa', check: '#9db4e8', no: '#d65230', neutral: '#8a8578' };
const el = (tag, cls, text) => Object.assign(document.createElement(tag), cls ? { className: cls } : {}, text != null ? { textContent: text } : {});
const big = (w) => (CASE === 'a' ? w.toUpperCase() : w);

// [colour, mark, word, line, second line]: the screen faces the fan too, so the words are for them as well.
const SAYS = {
  admit: ['go', '✓', 'Come in', '', ''],
  back: ['go', '↺', 'Back in', 'First in 9:14pm.', ''],
  already: ['check', '?', 'Already in', 'First in 9:14pm.', 'Check their stamp.'],
  night: ['check', '?', 'Not tonight', 'This ticket is for Sat 19 Dec.', ''],
  retry: ['check', '↻', 'Try again', 'Open your ticket again, please.', ''],
  full: ['check', '⏸', 'Full', 'The room’s full right now.', 'In as soon as someone’s out.'],
  buycode: ['check', '↻', 'Buy code', 'Buy on your phone, then show your ticket.', ''],
  nope: ['no', '✕', 'Sorry', 'Not a ticket for this gig.', 'The artist can help.'],
};
const STATES = { before: `Doors ${GIG.doors}`, doors: 'Doors open', live: 'Stage live', ended: 'Show ended', closed: 'Door closed' };

const css = `
.dkf { --go: ${COL.go}; --check: ${COL.check}; --no: ${COL.no}; position: fixed; inset: 0; z-index: 50; display: flex; flex-direction: column;
  background: var(--deep); color: var(--cream); font: 17px/1.4 var(--body); text-align: center; overflow: hidden; isolation: isolate; }
.dkf * { box-sizing: border-box; }
.dkf p { margin: 0; }
.dkf .poster { font-family: var(--poster); font-weight: 400; letter-spacing: .04em; line-height: .9; margin: 0; }
.dkf .sign { font: 400 15px/1 var(--poster); letter-spacing: .14em; color: var(--smoke); padding: 12px 0 calc(12px + env(safe-area-inset-bottom)); }
.dkf .nb { color: #f7931a; }
.dkf .btn-amber { display: block; width: 100%; height: 64px; border: 0; border-radius: 14px; background: var(--amber); color: var(--deep); font: 600 20px/1 var(--body); }
.dkf .btn-quiet { width: 100%; height: 56px; border: 1px solid rgb(239 227 200 / .35); border-radius: 12px; background: none; color: var(--cream); font: 600 17px/1 var(--body); }
/* The show's state: a dot and the words, a sign rather than a button. */
.dkf .st { display: inline-flex; align-items: center; gap: 10px; font: 600 16px/1 var(--body); color: var(--cream); }
.dkf .st i { width: 12px; height: 12px; border-radius: 50%; flex: none; background: var(--ok); }
.dkf .st.live i { background: var(--live); animation: dkf-beat 2s ease-in-out infinite; }
.dkf .st.before i, .dkf .st.ended i, .dkf .st.closed i { background: none; box-shadow: inset 0 0 0 2px var(--smoke); }
@keyframes dkf-beat { 50% { opacity: .35; } }
/* Ready's top: 18+ · the artist · the menu; under it the show's state. */
.dkf .top { position: relative; z-index: 3; padding: calc(14px + env(safe-area-inset-top)) 16px 0; text-align: left; }
.dkf .top .r1 { display: flex; align-items: center; gap: 12px; }
.dkf .top b { flex: 1; font: 400 32px/1 var(--poster); letter-spacing: .06em; padding-top: 3px; }
.dkf .chip { padding: 6px 9px 3px; border: 2px solid var(--cream); border-radius: 8px; font: 400 22px/1 var(--poster); letter-spacing: .06em; }
.dkf .menu { width: 48px; height: 44px; margin-right: -8px; border: 0; background: none; color: var(--cream); font: 400 28px/1 var(--body); padding: 0; }
.dkf .top .st { margin-top: 10px; }
.dkf .band { position: relative; z-index: 3; margin: 12px 16px 0; padding: 12px 14px; border-radius: 12px; background: var(--raised); text-align: left; font: 600 16px/1.3 var(--body); display: flex; align-items: center; gap: 12px; }
.dkf .band.cream { background: var(--cream); color: var(--deep); }
.dkf .band span { flex: 1; }
.dkf .band small { display: block; font-weight: 400; color: var(--smoke); }
.dkf .band button { flex: none; height: 40px; padding: 0 16px; border: 0; border-radius: 10px; background: var(--amber); color: var(--deep); font: 600 16px/1 var(--body); }
/* The camera */
.dkf .cam { position: relative; flex: 1; }
.dkf .frame { position: absolute; left: 50%; top: 44%; width: 230px; height: 230px; transform: translate(-50%, -50%); }
.dkf .frame i { position: absolute; width: 44px; height: 44px; border: 5px solid var(--cream); }
.dkf .frame i:nth-child(1) { left: 0; top: 0; border-right: 0; border-bottom: 0; border-top-left-radius: 14px; }
.dkf .frame i:nth-child(2) { right: 0; top: 0; border-left: 0; border-bottom: 0; border-top-right-radius: 14px; }
.dkf .frame i:nth-child(3) { left: 0; bottom: 0; border-right: 0; border-top: 0; border-bottom-left-radius: 14px; }
.dkf .frame i:nth-child(4) { right: 0; bottom: 0; border-left: 0; border-top: 0; border-bottom-right-radius: 14px; }
.dkf .aim { position: absolute; left: 0; right: 0; top: calc(44% + 134px); font-size: 17px; color: var(--smoke); }
.dkf .cnt { display: flex; align-items: center; padding: 8px 16px 4px; }
.dkf .cnt > div { flex: 1; }
.dkf .cnt b { display: block; font: 400 72px/.9 var(--poster); letter-spacing: .02em; font-variant-numeric: tabular-nums; }
.dkf .cnt small { font: 600 15px/1.2 var(--body); color: var(--smoke); }
.dkf .cnt .full b, .dkf .cnt .full small { color: var(--no); }
.dkf .out { flex: none; width: 80px; height: 80px; border-radius: 50%; border: 2px solid rgb(239 227 200 / .5); background: none; color: var(--cream); font: 400 28px/1 var(--poster); letter-spacing: .06em; }
.dkf .out:active { background: rgb(239 227 200 / .12); }
.dkf .tick { animation: dkf-tick .25s ease-out; }
@keyframes dkf-tick { from { transform: translateY(-6px); opacity: .4; } }
.dkf .tools { padding: 12px 16px 0; }
/* The answer: the pour (a canvas behind), the artist's name small, the mark, the word, a line or two. */
.dkf.ans { --c: var(--go); }
.dkf.ans.check { --c: var(--check); } .dkf.ans.no { --c: var(--no); }
.dkf.ans.check::after, .dkf.ans.no::after { box-shadow: inset 0 0 0 6px var(--c); }
.dkf .pour { position: absolute; inset: 0; z-index: -1; width: 100%; height: 100%; display: block; }
.dkf .pour.css { background: color-mix(in srgb, var(--c) 30%, var(--deep)); animation: dkf-pour .34s cubic-bezier(.25,.75,.35,1) both; }
@keyframes dkf-pour { from { transform: translateY(100%); } }
.dkf.ans::after { content: ""; position: absolute; inset: 0; z-index: 4; pointer-events: none; box-shadow: inset 0 0 0 12px var(--c); animation: dkf-edge .18s .2s ease-out both; }
@keyframes dkf-edge { from { opacity: 0; } }
.dkf .dkf-who { position: relative; z-index: 3; padding: calc(24px + env(safe-area-inset-top)) 28px 0; text-align: left; font: 400 22px/1 var(--poster); letter-spacing: .08em; opacity: .8; }
.dkf .body { flex: 1; display: flex; flex-direction: column; justify-content: center; align-items: center; gap: 18px; padding: 0 28px 60px; animation: dkf-rise .22s .16s ease-out both; }
@keyframes dkf-rise { from { opacity: 0; transform: translateY(14px); } }
.dkf .ring { width: 200px; height: 200px; border-radius: 50%; border: 14px solid var(--c); display: grid; place-items: center; color: var(--c); font: 700 98px/1 var(--body); }
.dkf .word { font-size: 120px; }
.dkf .word.long { font-size: 96px; }
.dkf .word.case-b { font: 700 72px/1 var(--body); letter-spacing: -.01em; }
.dkf .word.case-b.long { font-size: 60px; }
.dkf .why { font: 600 26px/1.25 var(--body); }
.dkf .next { font: 400 21px/1.35 var(--body); opacity: .85; }
.dkf .id { padding: 12px 22px 8px; border: 3px solid var(--cream); border-radius: 12px; font: 400 44px/1 var(--poster); letter-spacing: .06em; }
.dkf .id.case-b { font: 700 30px/1 var(--body); padding: 14px 22px; }
.dkf .drinkline { font: 600 21px/1.3 var(--body); }
/* Screen 1: the phone ticket page; the show's state big, just above Open the door. */
.dkf.tk { background: #1c1611; text-align: left; }
.dkf.tk .hero { position: relative; height: min(400px, 44svh); flex: none; overflow: hidden; background: #000; }
.dkf.tk .hero img { width: 100%; height: 100%; object-fit: cover; object-position: 50% 24%; display: block; }
.dkf.tk .hero i, .dkf .strip i { position: absolute; inset: 0; background: linear-gradient(rgb(28 22 17 / 0) 55%, rgb(28 22 17 / .55) 78%, #1c1611), radial-gradient(90% 40% at 0% 100%, rgb(28 22 17 / .8), rgb(28 22 17 / 0) 70%); }
.dkf main { max-width: none; width: auto; margin-left: 0; margin-right: 0; }
.dkf.tk .main { position: relative; margin: 44px 0 0; padding: 0 20px; display: flex; flex-direction: column; align-items: flex-start; gap: 10px; flex: 1; }
.dkf.tk .name { align-self: stretch; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; }
.dkf.tk .dkf-when { align-self: stretch; }
.dkf.tk .dkf-dayrow { display: flex; align-items: center; gap: 12px; }
.dkf.tk .dkf-dayrow .st { margin-left: auto; white-space: nowrap; font-size: 17px; gap: 8px; }
.dkf.tk .dkf-dayrow .st i { width: 14px; height: 14px; }
.dkf.tk .dkf-dayrow .st.doors i { animation: dkf-beat 2.4s ease-in-out infinite; }
.dkf.tk .name .chip { margin-top: -4px; }
.dkf.tk .venue { font: 400 30px/1.1 var(--poster); letter-spacing: .06em; margin-top: 10px; }
.dkf.tk .bottom { align-self: stretch; }
.dkf.tk h1 { font-size: 100px; letter-spacing: .06em; line-height: .85; }
.dkf.tk .day { white-space: nowrap; font: 400 28px/1.1 var(--poster); letter-spacing: .06em; margin-top: 6px; }
.dkf.tk .small { color: var(--cream); font-size: 19px; margin-top: 4px; }
.dkf.tk .small { font-size: 14px; }
.dkf.tk .where { font-size: 14px; color: var(--smoke); }
.dkf.tk .bottom { margin-top: auto; text-align: center; }
.dkf.tk .bottom .st { font-size: 21px; gap: 12px; margin-bottom: 18px; }
.dkf.tk .bottom .sign { margin-top: 6px; }
.dkf.tk .bottom .st i { width: 16px; height: 16px; }
.dkf.tk .shut { font: 600 20px/1.3 var(--body); margin: 8px 0 18px; }
.dkf.tk .how { margin-top: 10px; color: var(--smoke); font-size: 15px; }
/* Sell a ticket: the ticket page's look, its QR in the ticket's own cream frame (no 10-second ring: the buy code stays). */
.dkf.sell { background: #1c1611; }
.dkf .strip { position: relative; height: 250px; flex: none; overflow: hidden; }
.dkf .strip img { width: 100%; height: 100%; object-fit: cover; object-position: 50% 24%; display: block; }
.dkf.sell .main { position: relative; margin: 0; padding: 18px 20px 0; display: flex; flex-direction: column; align-items: center; justify-content: space-evenly; gap: 12px; flex: 1; }
.dkf.sell h1 { font-size: 64px; letter-spacing: .06em; }
.dkf.sell .price { margin-top: 8px; font: 400 26px/1 var(--poster); letter-spacing: .06em; color: var(--smoke); }
.dkf.sell .qf { margin-top: 4px; }
.dkf.sell .qf-code svg { width: 236px; height: 236px; display: block; }
.dkf.sell .main > .btn-quiet { margin: 8px 0 calc(18px + env(safe-area-inset-bottom)); }
.dkf.sell .head { text-align: center; }
/* Ticket number, the menu */
.dkf .page { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 14px; padding: 18px 20px 0; }
.dkf .page h2 { font-size: 48px; margin-top: 6px; }
.dkf .digits { display: flex; justify-content: center; gap: 8px; }
.dkf .digits span { width: 48px; height: 64px; border: 2px solid rgb(239 227 200 / .4); border-radius: 10px; display: grid; place-items: center; font: 400 44px/1 var(--poster); }
.dkf .keys { width: 100%; display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.dkf .keys button { height: 62px; border: 0; border-radius: 12px; background: var(--raised); color: var(--cream); font: 400 38px/1 var(--poster); }
.dkf .page > .btn-quiet { margin: auto 0 calc(20px + env(safe-area-inset-bottom)); }
.dkf .sheet { position: absolute; left: 0; right: 0; bottom: 0; z-index: 5; padding: 8px 16px calc(16px + env(safe-area-inset-bottom)); background: var(--raised); border-radius: 18px 18px 0 0; box-shadow: 0 -20px 60px rgb(0 0 0 / .6); text-align: left; }
.dkf .sheet button { display: block; width: 100%; padding: 17px 4px; border: 0; border-bottom: 1px solid var(--line); background: none; color: var(--cream); font: 600 18px/1.2 var(--body); text-align: left; }
.dkf .sheet button:last-child { border: 0; color: var(--smoke); font-weight: 400; }
.dkf .sheet small { display: block; margin-top: 4px; font: 400 14px/1.3 var(--body); color: var(--smoke); }
.dkf .dim { position: absolute; inset: 0; z-index: 4; background: rgb(5 9 20 / .6); }
@media (prefers-reduced-motion: reduce) { .dkf *, .dkf.ans::after { animation: none !important; } }
`;

const stateEl = () => { const s = el('span', `st ${STATE}`); s.append(el('i'), document.createTextNode(STATES[STATE])); return s; };
const sign = () => { const s = el('p', 'sign'); s.innerHTML = 'THE NUTPU<span class="nb">₿</span>'; return s; };
const drinkOn = q.get('drink') === '1';

function top(root) {
  const t = el('div', 'top');
  const r1 = el('div', 'r1');
  if (GIG.adults) r1.append(el('span', 'chip', '18+'));
  r1.append(el('b', '', GIG.artist.toUpperCase()));
  const m = el('button', 'menu', '☰'); m.setAttribute('aria-label', 'Menu'); m.dataset.go = 'menu';
  r1.append(m);
  t.append(r1, stateEl());
  root.append(t);
}

function lock(root) {
  root.classList.add('tk');
  const hero = el('header', 'hero');
  const img = el('img'); img.src = '/img/pickle-wide.jpg'; img.alt = '';
  hero.append(img, el('i'));
  const main = el('main', 'main');
  const when = el('div', 'dkf-when');
  const dayrow = el('div', 'dkf-dayrow'); dayrow.append(el('p', 'day', 'SATURDAY 12 DECEMBER'), stateEl());
  when.append(dayrow, el('p', 'small', 'Stage 8:30pm · Ends 11pm 🇬🇧'), el('p', 'venue', 'THE FICKLE PICKLE'));
  const name = el('div', 'name');
  name.append(el('h1', 'poster', GIG.artist.toUpperCase()));
  if (GIG.adults) name.append(el('span', 'chip', '18+'));
  const bottom = el('div', 'bottom');
  if (STATE === 'closed') bottom.append(el('p', 'shut', 'The door’s closed for tonight.'));
  else bottom.append(el('button', 'btn-amber', 'Open the door'));
  bottom.append(sign());
  main.append(name, when, bottom);
  root.append(hero, main);
}

function ready(root, { offline = false, menu = false } = {}) {
  if (offline) { const b = el('p', 'band cream'); b.append(el('span', '', 'No signal · 3 to send')); root.append(b); }
  top(root);
  if (drinkOn) { const b = el('div', 'band'); const s = el('span', '', `Drink on ${GIG.artist} at the bar`); s.append(el('small', '', `Until ${GIG.drinkUntil}`)); b.append(s); root.append(b); }
  if (q.get('newpass') === '1') { const b = el('div', 'band cream'); b.append(el('span', '', 'The artist made a new door pass.'), el('button', '', 'Get it')); root.append(b); }
  const cam = el('div', 'cam');
  const frame = el('div', 'frame'); frame.append(el('i'), el('i'), el('i'), el('i'));
  cam.append(frame, el('p', 'aim', 'Point at the ticket'));
  root.append(cam);
  const foot = el('div');
  const cnt = el('div', 'cnt');
  const a = el('div'), bIn = el('b'); a.append(bIn, el('small', '', 'inside'));
  const out = el('button', 'out', 'OUT'); out.setAttribute('aria-label', 'One out');
  const z = el('div'), bRoom = el('b'), sRoom = el('small');
  const paint = () => {
    bIn.textContent = String(inside);
    const room = LIMIT - inside;
    bRoom.textContent = room > 0 ? String(room) : 'FULL';
    sRoom.textContent = room > 0 ? 'room' : `limit ${LIMIT}`;
    z.classList.toggle('full', room <= 0);
  };
  out.addEventListener('click', (e) => { e.stopPropagation(); if (inside > 0) inside -= 1; paint(); for (const n of [bIn, bRoom]) { n.classList.remove('tick'); void n.offsetWidth; n.classList.add('tick'); } });
  z.append(bRoom, sRoom); paint();
  cnt.append(a, out, z);
  const t = el('div', 'tools');
  const sell = el('button', 'btn-quiet', 'Sell a ticket'); sell.dataset.go = 'walkup';
  t.append(sell);
  foot.append(cnt, t, sign());
  root.append(foot);
  if (menu) {
    root.append(el('div', 'dim'));
    const s = el('div', 'sheet');
    const item = (w, small, go) => { const b = el('button', '', w); if (small) b.append(el('small', '', small)); if (go) b.dataset.go = go; return b; };
    s.append(item('Type ticket number', 'For a phone that’s died.', 'keypad'), item('Message the artist', 'Nearly full · Need help at the door · Doors open'),
      item('Room limit: 60', 'Set by the artist.'), item('Language', 'English'), item('Practice scan', 'For a new helper.'), item('Lock now'), item('Close', '', 'ready'));
    root.append(s);
  }
}

// ---- The pour: WebGL, one full-screen triangle; the CSS pour where WebGL isn't there.
const FRAG = `precision mediump float;
uniform vec2 r; uniform float t, lvl, foam, mixc, wob; uniform vec3 c0, c1, bg;
float h(float n) { return fract(sin(n * 127.1) * 43758.5453); }
vec2 h2(vec2 q) { return fract(sin(vec2(dot(q, vec2(127.1, 311.7)), dot(q, vec2(269.5, 183.3)))) * 43758.5453); }
// Soft bubble cells for the head: distance to the nearest jittered point (Worley), drifting slowly.
float cells(vec2 q) {
  vec2 i = floor(q), f = fract(q); float d = 1.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)); vec2 o = h2(i + g); o = 0.5 + 0.35 * sin(t * 0.6 + 6.2831 * o);
    d = min(d, length(g + o - f));
  }
  return d;
}
void main() {
  vec2 px = gl_FragCoord.xy, p = px / r;
  vec3 tint = mix(c0, c1, mixc);
  float wv = wob * (0.009 * sin(p.x * 7.0 + t * 6.5) + 0.004 * sin(p.x * 19.0 - t * 10.0));
  float surf = lvl + wv;
  float top = surf + foam + 0.6 * wv + 0.002 * sin(p.x * 31.0 + t * 3.0);
  vec3 col = bg;
  if (p.y < surf) {
    // The liquid: the answer's colour kept dim for a dark room; light through the glass from above, darker at the sides.
    float k = 0.20 + 0.12 * smoothstep(0.0, surf, p.y);
    k *= 1.0 - 0.35 * pow(abs(p.x - 0.5) * 2.0, 3.0);
    vec3 liq = mix(bg, tint, k);
    // Bubbles in a few rising streams: small, a bright rim, a darker middle.
    float b = 0.0;
    for (int i = 0; i < 36; i++) {
      float fi = float(i);
      float lane = floor(h(fi) * 7.0) / 7.0 + 0.07 + 0.02 * h(fi + 2.0);
      float sp = 0.05 + 0.10 * h(fi + 7.0);
      float y = fract(h(fi + 3.0) + t * sp) * surf;
      float x = lane + 0.006 * sin(t * 3.0 + fi * 1.7);
      float rad = (1.2 + 2.2 * h(fi + 11.0)) / r.y;
      float d = length(vec2((p.x - x) * r.x / r.y, p.y - y));
      b += smoothstep(rad + 1.2 / r.y, rad, d) * (0.5 + 0.5 * smoothstep(rad * 0.2, rad, d));
    }
    col = liq + vec3(0.95, 0.9, 0.8) * min(b, 1.0) * 0.16;
  }
  // The head: creamy, made of soft cells, brightest just under its top edge and thinning into the liquid below.
  float inFoam = smoothstep(surf - 0.004, surf + 0.003, p.y) * (1.0 - smoothstep(top - 0.003, top, p.y));
  if (inFoam > 0.0) {
    float c = cells(px / (7.0 * r.y / 915.0)) * 0.6 + cells(px / (3.5 * r.y / 915.0)) * 0.4;
    float shade = 0.84 + 0.16 * smoothstep(0.15, 0.75, c);
    float depth = clamp((top - p.y) / max(foam, 0.001), 0.0, 1.0);
    vec3 cream = vec3(0.93, 0.88, 0.77) * shade * (1.0 - 0.25 * depth);
    col = mix(col, cream, inFoam * (0.7 - 0.25 * depth));
  }
  gl_FragColor = vec4(col, 1.0);
}`;
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

function pour(root, colour) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cv = el('canvas', 'pour');
  root.append(cv);
  const gl = cv.getContext('webgl', { antialias: false, alpha: false });
  if (!gl) { cv.className = 'pour css'; return; }
  const dpr = Math.min(2, devicePixelRatio || 1);
  const size = () => { cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; gl.viewport(0, 0, cv.width, cv.height); };
  size();
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }'));
  gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { cv.remove(); const d = el('div', 'pour css'); root.append(d); return; }
  gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  const u = (n) => gl.getUniformLocation(pr, n);
  gl.uniform3fv(u('c0'), rgb(COL.neutral)); gl.uniform3fv(u('c1'), rgb(COL[colour])); gl.uniform3fv(u('bg'), rgb('#050914'));
  const ease = (x) => 1 - (1 - x) ** 3;
  // The moment: 0 the code is read (the pour starts neutral); 0.18–0.30 s the answer's colour; 0.34 s full; then it settles.
  const draw = (s) => {
    const fill = reduce ? 1 : ease(Math.min(1, s / 0.34));
    const settle = reduce ? 1 : Math.min(1, Math.max(0, (s - 0.34) / 1.2));
    gl.uniform2f(u('r'), cv.width, cv.height);
    gl.uniform1f(u('t'), reduce ? 2 : s);
    gl.uniform1f(u('foam'), 0.03 - 0.016 * settle);
    gl.uniform1f(u('lvl'), fill * (0.93 - (0.03 - 0.016 * settle)) - (1 - fill) * 0.05);
    gl.uniform1f(u('mixc'), reduce ? 1 : Math.min(1, Math.max(0, (s - 0.18) / 0.12)));
    gl.uniform1f(u('wob'), reduce ? 0 : s < 0.34 ? 1 : Math.exp(-(s - 0.34) * 2.5));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const at = q.get('at');
  if (at != null) { draw(Number(at) / 1000); return; }
  if (reduce) { draw(9); return; }
  const t0 = performance.now();
  const frame = (now) => { draw((now - t0) / 1000); requestAnimationFrame(frame); };
  requestAnimationFrame(frame);
  addEventListener('resize', size);
}

function answer(root, key) {
  const [colour, mark, word, why, next] = SAYS[key];
  root.classList.add('ans', colour);
  if (colour === 'go') pour(root, colour);
  root.append(el('p', 'dkf-who', GIG.artist.toUpperCase()));
  const body = el('div', 'body');
  const w = big(word);
  body.append(el('div', 'ring', mark), el('p', `${CASE === 'a' ? 'poster ' : ''}word case-${CASE}${word.length > 7 ? ' long' : ''}`, w));
  if (why) body.append(el('p', 'why', why));
  if (next) body.append(el('p', 'next', next));
  if (key === 'admit' && GIG.adults) body.append(el('p', `${CASE === 'a' ? 'poster ' : ''}id case-${CASE}`, CASE === 'a' ? 'CHECK ID · 18+' : 'Check ID · 18+'));
  if (key === 'admit' && drinkOn) body.append(el('p', 'drinkline', `A drink on ${GIG.artist} at the bar.`));
  root.append(body);
  if ('vibrate' in navigator) try { navigator.vibrate(colour === 'no' ? [120, 80, 120, 80, 120] : colour === 'check' ? [120, 80, 120] : 150); } catch {}
}

function keypad(root) {
  top(root);
  const p = el('div', 'page');
  p.append(el('h2', 'poster', 'TICKET NUMBER'), el('p', '', 'The 6 numbers on their ticket.'));
  const d = el('div', 'digits'); for (const n of ['4', '8', '1', '', '', '']) d.append(el('span', '', n));
  const keys = el('div', 'keys'); for (const k of ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫']) keys.append(el('button', '', k));
  const back = el('button', 'btn-quiet', 'Back to the door'); back.dataset.go = 'ready';
  p.append(d, keys, back);
  root.append(p);
}

async function walkup(root) {
  root.classList.add('sell');
  const strip = el('div', 'strip'); const img = el('img'); img.src = '/img/pickle-wide.jpg'; img.alt = ''; strip.append(img, el('i'));
  const main = el('main', 'main');
  const qf = el('div', 'qf');
  const code = el('div', 'qf-code');
  const foot = el('p', 'qf-foot'); foot.innerHTML = 'THE NUTPU<i>₿</i>';
  qf.append(el('b', 'qf-name', GIG.artist.toUpperCase()), code, foot);
  const back = el('button', 'btn-quiet', 'Back to the door'); back.dataset.go = 'ready';
  const head = el('div', 'head'); head.append(el('h1', 'poster', 'SELL A TICKET'), el('p', 'price', `£35 · ${LIMIT - inside} LEFT · SCAN TO BUY`));
  const qbox = el('div', 'head'); qbox.append(qf);
  main.append(head, qbox, back);
  root.append(strip, main);
  const { qrSvg } = await import('./qr.js');
  code.innerHTML = await qrSvg(`${location.origin}/ticket`);
}

export async function drawF() {
  document.head.append(el('style', '', css));
  const root = el('div', 'dkf');
  document.body.append(root);
  if (say === 'lock') lock(root);
  else if (say === 'offline') ready(root, { offline: true });
  else if (say === 'menu') ready(root, { menu: true });
  else if (say === 'keypad') keypad(root);
  else if (say === 'walkup') await walkup(root);
  else if (SAYS[say]) answer(root, say);
  else ready(root);
  // A tap goes to the next moment, round and round; a button with data-go goes to its own screen.
  const ORDER = ['lock', 'ready', 'admit', 'already', 'night', 'back', 'retry', 'full', 'buycode', 'nope', 'menu', 'keypad', 'walkup'];
  root.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]')?.dataset.go;
    const next = new URLSearchParams(location.search);
    next.delete('at');
    next.set('say', go || ORDER[(ORDER.indexOf(say) + 1) % ORDER.length]);
    location.search = next;
  });
}
