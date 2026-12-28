// Your ticket (/my-ticket, or01b; drawn in ap01): where an invite opens. Five questions make the ticket, one press opens it,
// and pressing any part of it changes that part. What's typed is saved as it's typed until it's open; after that, a change
// waits for Done, as people are looking at it. server/myticket.js keeps it and holds the tickets back until the press.
// Once it's out: how many are taken, the link, who's on the door (myticket/door.js), plans changed (myticket/plans.js), and
// after the night, the next one: the same ticket with no date.
import { el } from './paper.js';
import { clock, dayBefore, dayShort, isFree, EXPECT_MAX } from './ticketview.js';
import { ORDER, OK, FIELDS, stateOf, nextOf, priced, doorsLate, daysTo, today } from './myticket/steps.js';
import { drawTicket } from './myticket/ticket.js';
import { dateField, timeField, typed } from './myticket/when.js';
import { putPicture, mainPhoto, TYPES, FACE } from './myticket/picture.js';
import { doorScreens, doorSays } from './myticket/door.js';
import { plansScreens, offNow } from './myticket/plans.js';
import { newId } from './newid.js';

const $ = (id) => document.getElementById(id);
const PHONE = matchMedia('(max-width: 760px)');
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
let key = '';
try { key = localStorage.getItem('nutpub-admin') || ''; } catch {}
const ask = async (method, path, data, more = {}) => {
  const r = await fetch(path, { method, headers: { 'X-Admin': key, ...(data ? { 'Content-Type': 'application/json' } : {}) }, body: data ? JSON.stringify(data) : undefined, signal: more.keepalive ? undefined : AbortSignal.timeout(12_000), ...more });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error([out.detail, out.error].find((t) => / /.test(t || '')) || 'That didn’t work. Try again.'), { status: r.status, ...out });
  return out;
};

// ---- What's here already. Only the artist, and only a night this page can make: a priced one from Plan gig is Plan gig's.
let tipping;
const tip = (text, stay = false) => { clearTimeout(tipping); $('tip').textContent = text; $('tip').hidden = !text; if (text && !stay) tipping = setTimeout(() => { $('tip').hidden = true; }, 2400); };
const leave = async (to) => { location.replace(to); await new Promise(() => {}); };
// A phone signed in by the code on the laptop (Who's on the door?): the code is spent, and never stays in the address.
const code = new URLSearchParams(location.hash.slice(1)).get('h');
if (code) {
  history.replaceState(null, '', location.pathname);
  const got = await fetch('/api/handoff', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) }).then((r) => r.json()).catch(() => null);
  if (got?.key) { key = got.key; try { localStorage.setItem('nutpub-admin', key); } catch {} } else if (!key) {
    $('desk').className = 'desk solo';
    $('ask').replaceChildren(el('h1', { textContent: 'That code has run out' }), el('p', { className: 'say', textContent: 'Press Me again on your laptop, and point this phone at the new one.' }));
    await new Promise(() => {});
  }
}
let info; let sold;
for (let tries = 0; ; tries++) {
  if (!key) await leave('/');
  try { [info, sold] = await Promise.all([ask('GET', '/api/show'), ask('GET', '/api/admin/sold')]); break; } catch (e) {
    if (e.status === 403) await leave('/');
    tip('No signal. Trying again.', true);
    await wait(Math.min(8000, 1500 * (tries + 1)));
  }
}
tip('');
if (info.role !== 'artist' || info.judge) await leave(info.role ? '/setup' : '/');
if (info.updated && !info.making && !isFree(info.show)) await leave('/setup');
await Promise.race([document.fonts.load('400 40px "Bebas Neue"').catch(() => {}), wait(1500)]);

let S = stateOf(info);
// A free night from Plan gig is out already, called off or its date gone too (server/myticket.js).
const held = () => info.draft || !info.updated || (!info.making && !offNow(info) && info.problems.some((q) => q !== 'date.past'));
let draft = held();
const after = () => !draft && !offNow(info) && !!sold.over;
let view = 'start'; let part = ''; let editing = false; let open = ''; let busy = ''; let wrong = ''; let taken = sold.room || 0; let justOpened = false;
const fixed = () => taken > 0;

// ---- Saving. Being made: 700 ms after the last letter, at every Next, and as the page closes. Open: at Done only.
let pending = {}; let timer; let line = Promise.resolve();
let told = {}; // what the server's told about the old date with a new one: { newDate } after Postpone, { happened } once it's asked
const took = (out) => { info = { ...info, ...out, making: out.making }; draft = out.draft; taken = out.tickets ?? taken; };
const fresh = () => { S = { ...stateOf({ ...info, making: null }), said: [...ORDER] }; }; // out: as the server has it, all five answered
const count = async () => { sold = await ask('GET', '/api/admin/sold'); taken = sold.room || 0; };
async function again() { // called off, undone, or the next one: all of it read again
  [info] = await Promise.all([ask('GET', '/api/show'), count()]);
  draft = held(); pending = {}; told = {}; justOpened = false;
  if (draft) S = stateOf(info); else fresh();
}
function change(k, v) {
  S[k] = v;
  Object.assign(pending, FIELDS[k](S));
  if (draft) { clearTimeout(timer); timer = setTimeout(() => save().catch(() => {}), 700); }
}
const save = (more = {}) => { clearTimeout(timer); return (line = line.catch(() => {}).then(() => sendNow(more))); }; // one at a time, in order
async function sendNow(more) {
  const fields = { ...pending, ...more, ...(draft ? { said: S.said } : {}) };
  pending = {};
  try {
    const out = await ask('PUT', '/api/admin/ticket', fields);
    if ($('tip').dataset.off) { delete $('tip').dataset.off; tip(''); }
    took(out);
    return out;
  } catch (e) {
    const { said, ...typedOnes } = fields;
    pending = { ...typedOnes, ...pending };
    if (e.happened) throw e; // asked on the page (plans.js), not said
    if (e.status) { tip(e.error === 'plan_gig' ? 'This night is on Plan gig.' : e.message); throw e; }
    $('tip').dataset.off = '1';
    tip('Not saved: no signal. Trying again.', true);
    if (draft) { clearTimeout(timer); timer = setTimeout(() => save().catch(() => {}), 3000); }
    throw e;
  }
}
addEventListener('pagehide', () => { if (draft && Object.keys(pending).length) ask('PUT', '/api/admin/ticket', { ...pending, said: S.said }, { keepalive: true }).catch(() => {}); });

// ---- Small parts
const h1 = (text) => el('h1', { textContent: text, tabIndex: -1 });
const p = (cls, text) => el('p', { className: cls, textContent: text });
const btn = (text, cls, onclick, more = {}) => el('button', { type: 'button', className: cls, textContent: text, onclick, ...more });
const link = (text, cls, href, more = {}) => el('a', { className: cls, textContent: text, href, ...more });
const nav = (...kids) => el('div', { className: 'nav' }, ...kids);
const choice = (cls) => (k, v, text, { small = '', off = false, press } = {}) => {
  const b = el('button', { type: 'button', className: cls, disabled: off, ariaPressed: String(S[k] === v) }, text, small ? el('small', { textContent: small }) : null);
  b.dataset.pick = `${k}:${v}`;
  b.onclick = () => { if (press) return press(); change(k, v); draw(`[data-pick="${k}:${v}"]`); };
  return b;
};
const opt = choice('opt'); const chip = choice('chip');
const pick = (text, small, onclick) => el('button', { type: 'button', className: 'opt', onclick }, text, small ? el('small', { textContent: small }) : null); // one of two ways on
const box = (k, label, more = {}) => {
  const i = el('input', { type: 'text', autocomplete: 'off', value: S[k], ...more });
  i.dataset.k = k;
  i.addEventListener('input', () => { if (k === 'cap') { const d = i.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 6); if (d !== i.value) i.value = d; } change(k, i.value); typing(); });
  return el('label', { className: 'f' }, label, i);
};
const fold = (id, label, now, ...kids) => {
  const d = el('details', { open: open === id }, el('summary', {}, label, el('small', { textContent: now() })), el('div', { className: 'in' }, ...kids));
  d.addEventListener('toggle', () => { if (d.open) { open = id; for (const x of $('ask').querySelectorAll('details[open]')) if (x !== d) x.open = false; } else if (open === id) open = ''; });
  d.now = () => { d.querySelector('summary small').textContent = now(); };
  return d;
};
const folds = (...list) => el('div', { className: 'more' }, ...list.filter(Boolean));
const moment = (k, label, after) => timeField({ label, k, value: S[k], after, set: (v) => { change(k, v); typing(); }, wrong: () => tip('A time looks like 7:30pm.') });

// ---- The five questions. Each: its heading, what's asked, and the folds shown when its part of the ticket is pressed.
const Q = {
  who: {
    h: () => 'Who’s it for?',
    ask: () => [el('div', { className: 'opts' },
      opt('kind', 'room', 'People in the room'),
      opt('kind', 'both', 'The room, and people at home', { small: editing ? '' : 'You sell both. The night is streamed live.', off: fixed() }),
      opt('kind', 'home', 'People at home', { small: editing ? '' : 'No venue needed.', off: fixed() })),
    fixed() ? p('hint', 'Tickets are out, so this stays.') : null],
    folds: () => folds(fold('age', '18 and over', () => (S.over18 ? 'Yes' : 'No'), el('div', { className: 'chips' }, chip('over18', false, 'No'), chip('over18', true, 'Yes')))),
  },
  name: {
    h: () => 'What’s it called?',
    ask: () => [...(fixed() ? [p('say', S.name), p('hint', 'Tickets are out with this name on, so it stays.')] : [box('name', 'Your name, your band or your night', { maxLength: Math.max(40, S.name.length), placeholder: 'e.g. Longy' })]),
      Object.assign(el('div', { className: 'chips' }, chip('what', 'gig', 'A gig'), chip('what', 'event', 'An event')), { role: 'group', ariaLabel: 'It’s a' })],
    folds: () => folds(fold('expect', 'What to expect', () => (S.expect.trim() ? 'Written' : 'Nothing yet'), box('expect', `A few words, ${EXPECT_MAX} letters at most`, { maxLength: EXPECT_MAX }))),
  },
  when: {
    h: () => (S.kind === 'home' ? 'When is it?' : 'When and where?'),
    ask: () => [el('div', { className: 'row date' }, dateField({ label: 'Date', value: S.date, min: today(), set: (v) => { change('date', v); typing(); }, wrong: () => tip('A date looks like 11 March.') }), moment('time', 'Starts', () => S.doors)),
      S.kind === 'home' ? null : el('div', { className: 'row place' }, box('place', 'Venue', { maxLength: 60, placeholder: 'e.g. The Fickle Pickle' }), box('cap', 'Places', { inputMode: 'numeric', placeholder: 'No limit' })),
      Object.assign(p('wrong', ''), { id: 'gone', role: 'alert', hidden: true }),
      fixed() && told.happened !== 'yes' ? p('hint', 'A new date keeps every ticket good. The page says it moved.') : null],
    folds: () => folds(fold('times', S.kind === 'home' ? 'When it ends' : 'Doors, and when it ends', () => [S.doors, S.ends].filter(Boolean).map(clock).join(', ') || 'Not yet', el('div', { className: 'row' }, S.kind === 'home' ? null : moment('doors', 'Doors', () => ''), moment('ends', 'Ends', () => S.time))),
      S.kind !== 'home' && fold('addr', 'Town and postcode', () => S.town.trim() || S.post.trim() || 'Not yet', el('div', { className: 'row' }, box('town', 'Town', { maxLength: 60 }), box('post', 'Postcode', { maxLength: 12 })))),
  },
  price: {
    h: () => 'How much is a ticket?',
    ask: () => [S.kind === 'room' ? el('div', { className: 'opts' }, opt('free', true, 'Free'), opt('free', false, 'I’ll set a price', { off: fixed() })) : null,
      S.free && S.kind === 'room' ? p('hint', fixed() ? 'Tickets are out, so it stays free.' : 'Free tickets cost you nothing.') : null,
      priced(S) ? p('hint', `${info.freeOnly ? 'Demo for now. ' : ''}What you’ve typed goes with you.${draft ? '' : ' Your free tickets close.'}`) : null],
  },
  pic: {
    h: () => 'Got a picture?',
    ask: () => [el('div', { className: 'opts' }, ...['photo', 'logo'].map((what) => opt('pic', what, what === 'photo' ? 'A photo' : 'A logo', { small: busy === what ? sending : S.pic && S.pic !== what ? `Takes the ${S.pic}’s place.` : S.pic ? 'Press to change it.' : '', press: () => choose(what) }))),
      wrong ? Object.assign(p('wrong', wrong), { role: 'alert' }) : null],
    folds: () => {
      const main = mainPhoto(info.pictures);
      if (!main) return null;
      const other = main === 'phone' ? 'laptop' : 'phone';
      const both = !!(info.pictures.phone && info.pictures.laptop);
      return folds(fold('face', 'Keep the face in sight', () => 'Tap it', face(main)),
        fold('wide', 'Another one for laptops', () => (both ? '✓ Added' : 'Same picture'), p('', both ? 'Phones show one, laptops the other.' : 'One is enough.'), btn(busy === 'also' ? sending : both ? 'Change it' : `Add a ${other === 'laptop' ? 'wide' : 'tall'} one`, 'second small', () => choose('also'))));
    },
  },
};
// The face, tapped on the whole photo: each page keeps that point in sight.
function face(name) {
  const [kx, ky] = FACE[name];
  const b = el('button', { type: 'button', className: 'face' }, el('img', { src: info.pictures[name].small, alt: '' }), el('i'));
  b.ariaLabel = 'The face: tap it, or move it with the arrow keys';
  const at = () => ({ x: info.show.poster?.[kx] ?? 50, y: info.show.poster?.[ky] ?? 24 });
  const put = (x, y) => {
    const c = (v) => Math.round(Math.min(100, Math.max(0, v)) * 10) / 10;
    info.show = { ...info.show, poster: { ...info.show.poster, [kx]: c(x), [ky]: c(y) } };
    pending.poster = { ...pending.poster, [kx]: c(x), [ky]: c(y) };
    ringAt(); drawPaper();
    if (draft) { clearTimeout(timer); timer = setTimeout(() => save().catch(() => {}), 700); }
  };
  const ringAt = () => Object.assign(b.querySelector('i').style, { left: `${at().x}%`, top: `${at().y}%` });
  b.onclick = (e) => { if (!e.detail) return; const r = b.getBoundingClientRect(); put(((e.clientX - r.left) / r.width) * 100, ((e.clientY - r.top) / r.height) * 100); };
  b.onkeydown = (e) => { const d = { ArrowLeft: [-4, 0], ArrowRight: [4, 0], ArrowUp: [0, -4], ArrowDown: [0, 4] }[e.key]; if (d) { e.preventDefault(); put(at().x + d[0], at().y + d[1]); } };
  ringAt();
  return b;
}
// A picture: the press opens this device's own chooser.
let sending = '';
const file = el('input', { type: 'file', accept: TYPES, hidden: true });
let choosing = '';
document.body.append(file);
function choose(what) { if (busy) return; choosing = what; file.value = ''; file.click(); }
file.onchange = async () => {
  const f = file.files[0];
  if (!f || busy) return;
  const what = choosing;
  busy = what; wrong = ''; sending = 'Sending…';
  if (view === 'q' && part === 'pic') draw();
  try {
    const got = await putPicture({ key, what: what === 'logo' ? 'logo' : 'photo', also: what === 'also', file: f, pictures: info.pictures, say: (t) => { sending = t; const s = $('ask').querySelector(what === 'also' ? '.second.small' : `[data-pick="pic:${what}"] small`); if (s) s.textContent = t; } });
    info = { ...info, pictures: got.pictures, colours: got.colours };
    if (what !== 'also') S.pic = what;
    if (FACE[got.name]) { const [x, y] = FACE[got.name]; info.show = { ...info.show, poster: { ...info.show.poster, [x]: 50, [y]: 24 } }; pending.poster = { ...pending.poster, [x]: 50, [y]: 24 }; await save().catch(() => {}); }
  } catch (e) { wrong = e.message; }
  busy = ''; sending = '';
  if (view === 'q' && part === 'pic') draw('.next'); else drawPaper();
};

// ---- The screens
const canGo = () => OK[part](S) && !busy;
// Open already, and pressed by mistake: everything as it was, nothing saved.
const undo = () => { pending = {}; fresh(); home(); };
const SCREENS = {
  start: () => ['home', [h1('Make your first ticket'), btn('Start', 'next', () => { editing = false; ask1('who'); })]],
  q: () => {
    const q = Q[part];
    const onward = part === 'price' && priced(S);
    const go = onward ? btn('Sell tickets or stream it', 'next', toPlanGig) : btn(editing ? 'Done' : 'Next', 'next', done, { disabled: !canGo() });
    go.id = 'go';
    return ['', [editing ? null : p('count', `${ORDER.indexOf(part) + 1} of 5`), h1(q.h()), ...q.ask(), editing && q.folds ? q.folds() : null,
      nav(go, !editing ? btn('Back', 'plain', back) : !draft ? btn('Back', 'plain', undo) : onward ? btn('Back', 'plain', () => ask1('who', true)) : null, part === 'pic' && !editing && !S.pic ? btn('Later', 'plain', done) : null)]];
  },
  made: () => ['done', [h1('That’s your ticket'), el('div', { className: 'nav flat' }, btn('Open for tickets', 'next', openNow, { id: 'open' })), p('hint', 'Press any part of the ticket to change it.')]],
  sale: () => {
    const cap = Number(S.cap) || 0, full = cap && taken >= cap, days = daysTo(S.date), night = days <= 0, eve = days === 1;
    const top = days > 1 ? (justOpened ? '' : `${days} days to go`) : eve ? 'Tomorrow' : `${S.what === 'event' ? 'Today' : 'Tonight'}, ${S.doors ? `doors ${clock(S.doors)}` : clock(S.time)}`;
    const head = full ? 'Sold out' : taken ? (cap ? `${taken} of ${cap} taken` : `${taken} taken`) : 'Open for tickets';
    const say = full ? `All ${taken} taken.` : taken ? '' : 'Nobody has one yet. Send them your link.';
    const d = door.state(), doorFirst = eve && !d.any, moved = info.called?.state === 'moved';
    const [now, look] = doorSays(d, night ? 'Now' : eve ? 'Today' : dayBefore(S.date));
    // The door on the artist's own phone, and this is it: straight to scanning. Otherwise Show Time, where the night is run.
    // Pressed once, wherever it's pressed: the door phone presses it there, a laptop here, and both are the same doors (dr01).
    const here = d.me && !typed(), to = here ? '/door.html' : '/show';
    const [amber, quiet] = night ? [sold.doors?.is ? link(here ? 'Scan tickets' : 'Show Time', 'next', to, { onclick: here ? pressedHere : null }) : btn('Open the doors', 'next', (e) => openDoors(e.currentTarget, to)), btn('Copy ticket link', 'second', copy)]
      : doorFirst ? [btn('Set up a door phone', 'next', door.open), btn('Copy ticket link', 'second', copy)]
        : [btn('Copy ticket link', 'next', copy), link('Make a poster', 'second', `${info.path}/poster`)];
    return ['done', [top ? p('count', top) : null, h1(head), say ? p('say', say) : null, el('div', { className: 'nav flat stack' }, amber, quiet),
      p('url', address().replace(/^https?:\/\//, '')),
      moved ? p('hint', `Was ${dayShort(info.called.was)}. The ticket page says so.`) : null,
      doorFirst ? null : el('div', {}, p('lab', 'Before the night'), el('ul', { className: 'jobs' }, el('li', {}, el('button', { type: 'button', id: 'door-job', onclick: door.open }, el('span', { textContent: 'Set up a door phone' }), el('small', { className: look, textContent: now }))))),
      el('div', { className: 'links' }, moved ? btn('Share the news', '', plans.news) : null, night && (here || !sold.doors?.is) ? link('Show Time', '', '/show') : null, btn('Plans changed?', '', plans.open))]];
  },
  // The night's over: how many came, and the next one. End night never pressed: it may have moved, so its tickets can still go with it.
  after: () => {
    const go = btn('Plan the next one', 'next', () => planNext(go));
    return ['done', [p('count', dayShort(info.show.date)), h1(sold.came ? `${sold.came} came` : taken ? `${taken} taken` : 'That’s the night over'),
      el('div', { className: 'nav flat' }, go), p('hint', 'The same ticket, with a new date.'),
      el('div', { className: 'links' }, link('The night’s numbers', '', '/takings'), !sold.closed && taken ? btn('It moved? Keep the tickets', '', () => newDate({ happened: 'no' })) : null)]];
  },
};
// The question about the date, from Plans changed?, a postponed night or one that moved without saying: the box is empty where
// the old date is no use.
function newDate(more = {}) {
  told = more;
  if (more.newDate || more.happened) S.date = '';
  ask1('when', true);
}
async function saidSo(happened) { // did it go ahead? (server/shows.js saveShow)
  told = { ...told, happened };
  try { await save(told); told = {}; await again(); home(); } catch { ask1('when', true); }
}
async function planNext(b) {
  b.disabled = true;
  try { await ask('POST', '/api/admin/next-ticket', {}); await again(); home(); } catch (e) { b.disabled = false; tip(e.status ? e.message : 'No signal. Press again.'); }
}
const address = () => `${location.origin}${info.path}`;
const P = { ask, el, h1, p, btn, link, nav, pick, fold, folds, tip, save, address, again, count, newDate, saidSo, planNext, info: () => info, taken: () => taken, view: () => view, show: (v) => show(v), draw: (f) => draw(f), home: () => home(), undo: () => undo() };
const door = doorScreens(P); const plans = plansScreens(P);
Object.assign(SCREENS, door.screens, plans.screens);
const drawPaper = () => drawTicket($('deck'), S, { pictures: info.pictures, poster: info.show.poster }, { live: ['made', 'sale'].includes(view) });
function draw(focus = '') {
  const [cls, kids] = SCREENS[view]();
  const at = $('ask').contains(document.activeElement) ? document.activeElement.textContent : ''; // drawn again under a finger: it stays where it was
  $('desk').className = `desk ${cls}`;
  $('ask').replaceChildren(...kids.filter(Boolean));
  $('set').hidden = view === 'start';
  if (view === 'sale') $('desk').dataset.seen = asSeen();
  typing();
  drawFan();
  const to = focus ? $('ask').querySelector(focus) : at ? [...$('ask').querySelectorAll('a, button, summary')].find((x) => x.textContent === at) : null;
  to?.focus({ preventScroll: true });
}
// While something's typed: the ticket, whether Next can be pressed, and what a fold says it holds. Never the box itself.
function typing() {
  drawPaper();
  if (view !== 'q') return;
  if (!(part === 'price' && priced(S))) $('go').disabled = !canGo();
  if ($('gone')) { const why = S.date && S.date < today() ? 'That date has gone.' : doorsLate(S) ? 'Doors come before the start.' : ''; $('gone').textContent = why; $('gone').hidden = !why; }
  for (const d of $('ask').querySelectorAll('details')) d.now?.();
}
// To a screen: at its top, with the place to type picked (a phone's own calendar isn't opened by itself).
function show(v, at = '') {
  view = v; part = at; open = ''; wrong = ''; fanOpen = false;
  draw();
  scrollTo(0, 0);
  const first = at === 'name' || (at === 'when' && typed()) ? $('ask').querySelector('input') : $('ask').querySelector('[data-first]');
  (first || $('ask').querySelector('h1')).focus({ preventScroll: true });
}
const ask1 = (q, edit = false) => { editing = edit; show('q', q); };
// Where the night is now. A question left on its own, with later ones answered (the next night's date), is asked on its own.
const home = () => {
  editing = false; told = {};
  const next = !draft ? (offNow(info) ? 'off' : after() ? 'after' : 'sale') : nextOf(S);
  if (ORDER.includes(next)) ask1(next, ORDER.slice(ORDER.indexOf(next) + 1).some((q) => S.said.includes(q))); else show(next);
};
const back = () => { const i = ORDER.indexOf(part); if (i) ask1(ORDER[i - 1]); else show('start'); };
async function done() {
  if (!canGo()) return;
  const was = part;
  if (!S.said.includes(was)) S.said.push(was);
  // Every answer goes with its Next, pressed or left as it was (8pm, People in the room).
  const own = { who: ['kind'], name: ['name', 'what'], when: ['date', 'time'], price: ['free'], pic: [] }[was];
  if (!fixed() || !['who', 'name', 'price'].includes(was)) for (const k of own) Object.assign(pending, FIELDS[k](S));
  if (was === 'who' && S.kind === 'room' && S.free === null) S.said = S.said.filter((q) => q !== 'price');
  if (draft) {
    save().catch(() => {}); // the next question never waits for the signal
    if (!editing && was !== 'pic') return ask1(ORDER[ORDER.indexOf(was) + 1]);
    return priced(S) ? ask1('price', true) : home();
  }
  $('go').disabled = true;
  try { await save(told); } catch (e) { if (e.happened) return plans.asked(e.happened); if (view === 'q') $('go').disabled = false; return; }
  if (Object.keys(told).length || sold.over) await again().catch(() => {}); // a night that was over, or called off: its count too
  fresh();
  if (draft) return priced(S) ? ask1('price', true) : home();
  home();
}
async function toPlanGig() {
  if (!S.said.includes('price')) S.said.push('price');
  Object.assign(pending, FIELDS.kind(S), S.kind === 'room' ? { free: false } : {});
  $('go').disabled = true;
  try { await save(); location.href = '/setup'; } catch { $('go').disabled = false; }
}
async function openNow() {
  $('open').disabled = true;
  try {
    await save();
    took(await ask('POST', '/api/admin/open', {}));
    plans.ready();
    justOpened = true;
    show('sale');
  } catch (e) {
    if ($('open')) $('open').disabled = false;
    if (e.problems) { tip(e.problems.includes('date.past') ? 'That date has gone.' : e.message); ask1(e.problems.includes('artist') ? 'name' : 'when', true); } else tip(e.status ? e.message : 'No signal. Press again.');
  }
}
const pressedHere = () => { try { sessionStorage.setItem('nutpub-open-doors', String(Date.now())); } catch {} }; // the door phone's page goes straight on (door.js)
async function openDoors(b, to) {
  b.disabled = true;
  if (to === '/door.html') { pressedHere(); location.href = to; return; }
  try { await ask('POST', '/api/door/doors', { to: 'open', id: newId() }); location.href = to; } catch (e) { b.disabled = false; tip(e.status ? e.message : 'No signal. Press again.'); }
}
async function copy() {
  try { await navigator.clipboard.writeText(address()); tip('Ticket link copied'); } catch { getSelection().selectAllChildren($('ask').querySelector('.url')); tip('Copy it from here.'); }
}

// ---- The fan's page itself, on a phone: the live one in a frame, where nothing can be pressed (ticketpage/base.js PREVIEW).
let fanOpen = false;
function drawFan() {
  const can = ['made', 'sale'].includes(view);
  if (!can) fanOpen = false;
  $('see').hidden = !can;
  $('see').textContent = fanOpen ? 'Back to the ticket' : PHONE.matches ? 'See the whole page' : 'See it on a phone';
  $('pile').hidden = fanOpen && !PHONE.matches;
  $('fan').hidden = !fanOpen;
  $('fan').style.setProperty('--k', Math.max(.5, Math.min(.68, (innerHeight - 240) / 915)));
  if (!fanOpen) $('fan').replaceChildren();
  else if (!$('fan').firstChild) $('fan').append(el('iframe', { src: '/ticket', title: 'Your ticket page, as it looks on a phone' }));
}
$('see').onclick = () => { fanOpen = !fanOpen; drawFan(); if (!fanOpen) drawPaper(); };
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && fanOpen) { fanOpen = false; drawFan(); drawPaper(); $('see').focus(); }
  if (e.key === 'Enter' && !e.isComposing && view === 'q' && e.target.tagName === 'INPUT' && $('ask').contains(e.target)) { e.preventDefault(); e.target.blur(); if (!$('go').disabled) $('go').click(); else e.target.focus(); }
});
const press = (e) => { const g = e.target.closest('[data-go]'); if (g && ['made', 'sale'].includes(view)) ask1(g.dataset.go, true); };
$('deck').addEventListener('click', press);
$('deck').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); press(e); } });
let width = innerWidth;
addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; drawFan(); drawPaper(); } });

// ---- How many are taken, and who's on the door, while it's open and looked at. The day moves on by itself too.
const asSeen = () => JSON.stringify([taken, today(), doorSays(door.state(), ''), !!sold.over, sold.doors?.is]);
setInterval(async () => {
  if (document.hidden || draft || view !== 'sale') return;
  const was = taken;
  try { await Promise.all([count(), door.load()]); } catch { return; }
  if (view !== 'sale' || asSeen() === $('desk').dataset.seen) return;
  if (taken !== was) justOpened = false;
  if (after()) home(); else draw();
}, 20_000);
$('mark').href = location.host.includes('.') && !/^[\d.:]+$/.test(location.host) ? `${location.protocol}//${location.host.split('.').slice(1).join('.')}/` : '/';
if (draft) door.load(); else { await door.load(); plans.ready(); }
if (code && !draft) { if (!door.state().me) await ask('PUT', '/api/admin/crew/me', { on: true }).then(door.load).catch(() => {}); door.ready(); } else home();
