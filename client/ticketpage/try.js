// A demo's last steps, on a demo's stage only (dg01a; the last screens dg01c). After Get my ticket, one press shows it at the
// door: the stub tears off, and there are two tickets, the torn one (a fan is done) and a blank one for whoever runs nights.
// They write their night's name and place on it, add a picture or borrow one, and one press shows it finished (dg01d): the
// page people get and a ticket to it, which are this real ticket page with their words on it, and their door. Nothing they
// write or add leaves the browser (yours.js). A real gig's page never loads this file.
// Words: client/demo.js. Looks: public/try.css, public/paper.css.
import { DEMO_WORDS as W } from '../demo.js';
import { answersFor, answerOf, sayFor, statesFor } from '../door-words.js';
import { proofAt } from '../ticket.js';
import { stepAt } from '../../server/totp.js';
import { dayShort, clock, insideWords } from '../ticketview.js';
import { el, paper, printed, night, admit, inTick, nameSize } from '../paper.js';
import { keepYours, written, MOST, keepPic, dropPic, picHere, lend } from './yours.js';
import { $, body, PHONE, info, show, skew, post, myDoor, door, setDoor, dropPass, FREE, YOURS } from './base.js';
import { priceText } from './gig.js';
import { render } from '../ticketpage.js';

const site = () => `${location.protocol}//${location.host.split('.').slice(1).join('.') || location.host}`; // thenutpub.com, whose stage this is
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const go = el('button', { type: 'button', className: 'tp-go', textContent: W.door });
const said = el('p', { className: 'tp-small', textContent: W.asIf(show.date) });
said.setAttribute('role', 'status');
const before = el('div', { className: 'try-before' }, go, said);
const place = el('section', { className: 'try', id: 'try' }, before);
// On a laptop it's on the ticket itself, beside the QR, always in sight (Rajesh's window cut it off below, 25 Dec); a phone, under it.
const seat = () => (PHONE.matches ? $('tp-keep') : document.querySelector('.tk-top')).append(place);
seat();
PHONE.addEventListener('change', seat);

let end = null; // the last screen, once it's there
export function drawTry() {
  before.hidden = !!door.night?.inAt;
  if (before.hidden && !end) finish();
}
go.onclick = async () => {
  go.disabled = true;
  try {
    const out = await post('/api/door/try', { proof: proofAt(door.mine, stepAt(Date.now() + skew)) });
    if (!out.ok) throw new Error('down');
    if (answerOf(out.result) !== 'in' && out.result !== 'already') { said.textContent = answersFor(FREE, !!show.meetup)[answerOf(out.result)].line || W.noSignal; return; }
    finish(true);
    myDoor().then((d) => { setDoor(d); render(); }).catch(() => {}); // the ticket underneath: let in, so a reload comes back here
  } catch { said.textContent = W.noSignal; } finally { go.disabled = false; }
};

// The door's phone, twice: the camera on a ticket, then its answer. The door page's own look (public/door.css) and words
// (client/door-words.js), in a frame.
const safe = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
function doorFrame(title, inside) {
  const frame = el('iframe', { title, tabIndex: -1, inert: true, className: 'here', srcdoc: `<!doctype html><html lang="en"><link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/door.css"><style>*{animation:none!important}.dkf{--edge:transparent}.cam{background:radial-gradient(90% 70% at 50% 44%,#4a3d31,#17120d)}.seen{position:absolute;left:50%;top:44%;width:236px;padding:12px;box-sizing:border-box;border-radius:14px;background:#efe3c8;transform:translate(-50%,-50%) rotate(-3deg);box-shadow:0 18px 40px rgb(0 0 0/.5)}.seen img{display:block;width:100%}</style><body class="dp">${inside}` });
  return el('div', { className: 'try-phone try-page' }, frame);
}
function scanPhone(name) {
  const s = sayFor(true, !!show.meetup);
  return doorFrame(W.scanning, `<div class="dkf"><div class="top"><div class="r1"><p class="sign">THE NUTPU<span class="nb">₿</span></p><b class="${name.length > 14 ? 'two' : ''}">${safe(name)}</b><span class="menu">☰</span></div><div class="r2"><span class="st doors"><i></i>${safe(statesFor(!!show.meetup).doors())}</span></div></div><div class="cam"><div class="seen"><img src="/api/show/qr.svg" alt=""></div><div class="frame"><i></i><i></i><i></i><i></i></div><div class="aim"><p>${safe(s.aim)}</p></div></div><div><div class="cnt"><div><b>41</b><small>${safe(s.inside)}</small></div><div><b>59</b><small>${safe(s.room)}</small></div></div><div class="tools"><div class="pair"><button>OUT</button><button>IN</button></div></div></div></div>`);
}
function inPhone(name) {
  const a = answersFor(true, !!show.meetup).in;
  return doorFrame(W.doorSees[0], `<div class="dkf ans ${a.colour}"><p class="gigtop">${safe(name)}</p><div class="body"><div class="ring">${a.mark}</div><p class="poster word">${safe(a.word.toUpperCase())}</p><p class="poster warm">${safe(a.warm.toUpperCase())}</p></div></div>`);
}
// Their page, on a phone: this same ticket page with their words, in a frame, for looking at only (as Plan gig's phone is).
function pagePhone(saved = false) {
  const frame = el('iframe', { src: `${location.pathname}${saved ? '?saved' : ''}`, title: (saved ? W.ticket : W.page)[0], tabIndex: -1, inert: true });
  frame.onload = () => { frame.className = 'here'; };
  return el('div', { className: 'try-phone try-page' }, frame);
}

// ---- The last screen. It takes the page's place.
const day = () => night(dayShort(show.date), clock(show.streams)); // as the phone page prints it (Rajesh, 25 Dec)
// Each demo's own ticket, as the homepage has it (fp01): where its name breaks, its line, its logo or photo.
const wide = info.was?.pictures?.laptop;
const LOOKS = {
  bakers: { name: 'Pudding\nLane\nBakers', line: 'Bring a loaf', art: '/logos/pudding-lane-bakers.svg' },
  ravens: { look: 'raven', name: 'Late Night\nRavens', line: 'Support act: Ceremony of the Keys', sats: '39,000 sats', art: '/logos/late-night-ravens.svg' },
  ficklepickle: { look: 'gig', name: 'Longy', line: 'The Fickle Pickle', photo: wide?.small || wide?.url || '' },
  peggysues: { look: 'gig', name: 'Longy', line: 'Peggy Sue’s Music Bar', photo: wide?.small || wide?.url || '' },
};
const quiet = (text, press) => el('button', { type: 'button', className: 'tp-link', textContent: text, onclick: press });
const line = ([plain, bold]) => el('p', { className: 'try-who' }, `${plain} `, el('b', { textContent: bold }));
const pile = (cls, ...kids) => el('section', { className: `pt-pile ${cls}` }, ...kids);
const deck = (ticket) => el('div', { className: 'pt-deck' }, ticket);
// This page again, from its top: a new ticket for the demo's night, their words gone.
function afresh() {
  keepYours(null); dropPic();
  dropPass();
  try { history.scrollRestoration = 'manual'; } catch {}
  location.reload();
}
let refit = null; // the name again as big as it goes, when the window's width changes
const again = () => quiet(W.again, afresh);

function finish(torn = false) {
  if (!end) {
    end = el('div', { className: 'try-end' });
    document.querySelector('.tp-foot').before(end); // the quiet footer stays, as on every page
    body.classList.add('tp-ended');
  }
  if (YOURS) theirs(YOURS); else both(torn, { name: '', place: '' });
}
function put(title, kids, yours = false) {
  const h1 = el('h1', { className: 'bb', textContent: title, tabIndex: -1 });
  end.replaceChildren(
    el('header', {}, el('a', { className: 'try-mark-top', href: `${site()}/` }, 'THE NUTPU', el('span', { className: 'nb', textContent: '₿', ariaHidden: 'true' }), el('span', { className: 'sr', textContent: 'B' })),
      el('a', { className: 'try-invite', href: `${site()}/join`, textContent: W.code })),
    el('main', { className: yours ? 'try-three' : '' }, h1, ...kids));
  scrollTo(0, 0);
  h1.focus({ preventScroll: true });
}
// The stub comes away as the screen opens; at once for anybody who'd rather nothing moved.
function tear(box, torn) {
  if (!torn || still()) { box.classList.add('pt-torn'); return; }
  box.classList.add('pt-tearing');
  setTimeout(() => box.classList.add('pt-torn'), 260);
}

// A name as big as its ticket holds. Important: app.css holds every text box on a phone to 16px, so the page doesn't zoom.
const sized = (e, text, room) => e.style.setProperty('font-size', `${nameSize(text, room, PHONE.matches ? { one: 56, two: 44 } : innerWidth <= 1100 ? { one: 60, two: 54 } : {})}px`, 'important');

// The demo's night: the torn ticket, and a blank one to write on.
function both(torn, words) {
  const { look, name, line: under, sats, art, photo } = LOOKS[info.demo] || { name: show.artist, line: '' };
  const theirsTorn = pile('', line(W.going), deck(paper({ look, photo, face: printed({ name, day: day(), lines: [under], big: priceText, sats, art }), stub: [admit(), inTick()] })), el('p', { className: 'try-under', textContent: FREE ? W.asked : W.straight(show.artist) }));

  const nm = el('textarea', { className: 'pt-name', rows: 2, maxLength: MOST, placeholder: W.name(show.meetup), value: words.name, autocomplete: 'off', spellcheck: false, enterKeyHint: 'next', ariaLabel: W.name(show.meetup) });
  const pl = el('input', { maxLength: MOST, placeholder: W.place, value: words.place, autocomplete: 'off', spellcheck: false, enterKeyHint: 'go', ariaLabel: W.place });
  const caret = el('span', { className: 'pt-caret' });
  const press = el('button', { className: 'pt-go' }, W.seeIt[0], el('br'), W.seeIt[1]);
  const no = el('span', { className: 'pt-no', textContent: 'N° 001', ariaHidden: 'true' });
  const form = paper({ tag: 'form', face: [caret, nm, el('span', { className: 'pt-bits' }, pl, el('span', { className: 'pt-print' }, day(), el('span', { className: 'pt-big', textContent: 'Free' })))], stub: [admit(), press, no] });
  // Their picture, on the paper as Longy's is on his; a square one is a logo, printed at the right as the Bakers' is.
  const face = form.querySelector('.pt-b');
  const file = el('input', { type: 'file', accept: 'image/*', hidden: true });
  const add = el('button', { type: 'button', className: 'try-pic', onclick: () => file.click() });
  const borrow = quiet(W.lend, () => { lend(); dress(); });
  const pics = el('p', { className: 'try-under' }, file, add, borrow);
  const logo = el('img', { className: 'pt-art', alt: '', hidden: true });
  face.firstElementChild.append(logo);
  function dress() {
    const p = picHere();
    for (const [name, on] of [['gig', p && !p.logo], ['pt-logo', p?.logo], ['pt-tall', p?.tall], ['pt-lent', p?.lent]]) form.classList.toggle(name, !!on);
    if (p && !p.logo) face.style.setProperty('--photo', `url("${p.url}")`); else face.style.removeProperty('--photo');
    logo.hidden = !p?.logo; if (p?.logo) logo.src = p.url;
    add.textContent = p && !p.lent ? W.another : W.addPic; borrow.hidden = !!p;
    fit();
  }
  file.onchange = async () => {
    if (!file.files[0]) return;
    try { await keepPic(file.files[0]); dress(); } catch { add.textContent = W.notPic; }
    file.value = '';
  };
  const blank = pile('pt-right pt-write', line(W.running), deck(form), pics);
  const fit = () => {
    const w = written(nm.value, pl.value);
    sized(nm, w.name || nm.placeholder, nm.clientWidth);
    caret.hidden = !!nm.value;
    press.hidden = !w.name;
    blank.classList.toggle('pt-named', !!w.name);
    return w;
  };
  nm.oninput = fit;
  nm.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); pl.focus(); } };
  form.onclick = (e) => { if (!e.target.closest('textarea, input, button')) nm.focus(); }; // anywhere on the paper
  form.onsubmit = (e) => { e.preventDefault(); const w = fit(); if (w.name) { keepYours(w); theirs(w); } else nm.focus(); };
  put(insideWords(show).big, [el('div', { className: 'pt-pair' }, theirsTorn, blank), el('p', { className: 'try-links' }, again())]);
  tear(theirsTorn, torn);
  document.fonts.load('400 60px "Bebas Neue"').catch(() => {}).then(fit);
  dress();
  refit = fit;
  // A laptop's cursor waits on the blank ticket; a phone's keyboard stays down until it's tapped.
  if (words.name || matchMedia('(pointer: fine) and (min-width: 761px)').matches) nm.focus({ preventScroll: true });
}

// Their night, finished: their page, a ticket to it as it's kept, and the door. Only to look at.
function theirs(words) {
  const fig = ([name, small], phone) => el('figure', {}, el('figcaption', {}, el('b', { textContent: name }), el('small', { textContent: small })), phone);
  const phones = el('div', { className: 'try-phones' }, 
    fig(W.page, pagePhone()), fig(W.ticket, pagePhone(true)), fig(W.doorSees, el('div', { className: 'try-two' }, scanPhone(words.name), inPhone(words.name))));
  // A phone shows one at a time, big enough to read, picked by its name.
  const tabs = el('div', { className: 'try-tabs' });
  const figs = [...phones.children];
  const pick = (n) => { figs.forEach((f, i) => f.classList.toggle('on', i === n)); [...tabs.children].forEach((b, i) => b.setAttribute('aria-pressed', String(i === n))); };
  [W.page, W.ticket, W.doorSees].forEach(([name], n) => tabs.append(el('button', { type: 'button', textContent: name, onclick: () => { pick(n); refit?.(); } })));
  pick(0);
  put(W.yours(show.meetup), [el('p', { className: 'try-note', textContent: W.invite }), tabs, phones, el('p', { className: 'try-links' }, quiet(W.change, () => both(false, words)), again())], true);
  refit = () => { for (const box of phones.querySelectorAll('.try-page')) if (box.clientWidth) box.style.setProperty('--k', box.clientWidth / 412); };
  refit(); requestAnimationFrame(refit);
}
let width = innerWidth;
addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; refit?.(); } }); // the width only: a phone's keyboard changes the height
