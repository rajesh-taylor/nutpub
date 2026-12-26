// A demo's last steps, on a demo's stage only (dg01a; the last screens dg01c to dg01e2). After Get my ticket, one press shows it at
// the door; after Watch online that press is Watch now instead: the show itself. A ticket for the room then has a screen of its
// own: how it works. Until then they're the fan. Then the demo's own night opens in phones, as whoever runs it has it: the page
// people get and a ticket to it, which are this real ticket page, its show if it's online too, and its door. That's the end, and
// there's nothing to fill in (Rajesh, 26 Dec: the blank ticket stood in the way twice). Make your own ticket goes on to a blank
// one: their night's name and place, its prices where the demo has two, a picture of theirs or one that's lent, and one press has
// the same phones with their words on them.
// Nothing they write or add leaves the browser (yours.js). A real gig's page never loads this file.
// Words: client/demo.js. Looks: public/try.css, public/paper.css.
import { DEMO_WORDS as W, SHOW_STILL } from '../demo.js';
import { answersFor, answerOf, sayFor, statesFor } from '../door-words.js';
import { proofAt } from '../ticket.js';
import { stepAt } from '../../server/totp.js';
import { dayShort, clock } from '../ticketview.js';
import { el, paper, night, admit, nameSize } from '../paper.js';
import { keepYours, written, pound, MOST, keepPic, forget, picHere, lend } from './yours.js';
import { $, body, PHONE, info, show, skew, post, myDoor, door, setDoor, forgetDemo, FREE, BOTH, kind, path, YOURS } from './base.js';
import { render } from '../ticketpage.js';

const site = () => `${location.protocol}//${location.host.split('.').slice(1).join('.') || location.host}`; // thenutpub.com, whose stage this is

const HOME = kind === 'home'; // Watch online: the show, not the door (dg01e2)
const go = el('button', { type: 'button', className: 'tp-go', textContent: HOME ? W.watch : W.door });
const said = el('p', { className: 'tp-small', textContent: HOME ? '' : W.asIf(show.date) });
said.setAttribute('role', 'status');
const before = el('div', { className: 'try-before' }, go, said);
const place = el('section', { className: 'try', id: 'try' }, before);
// On a laptop it's on the ticket itself, beside the QR, always in sight (Rajesh's window cut it off below, 25 Dec); a phone, under it.
// Watch now is on the stub, where a room ticket has its QR and a real gig has it on the night (26 Dec).
const seat = () => (HOME ? document.querySelector('.tk-say') : PHONE.matches ? $('tp-keep') : document.querySelector('.tk-top')).append(place);
seat();
PHONE.addEventListener('change', seat);

let end = null; // the last screen, once it's there
export function drawTry() {
  before.hidden = HOME ? watchedHere() : !!door.night?.inAt;
  if (before.hidden && !end) finish();
  if (HOME && !before.hidden) ready();
}

// ---- Watch online (dg01e2): the show's own page in a frame over this one (client/viewer/try.js), loaded while they look at
// their ticket, so the one press here starts it, sound and all. It says when it's over, or stopped: then the last screen.
const WATCHED = 'nutpub-watched'; // base.js forgetDemo clears it
const watchedHere = () => { try { return !!sessionStorage.getItem(WATCHED); } catch { return false; } };
let frame = null; let loaded = false;
function ready() {
  if (frame) return;
  loaded = false;
  frame = el('iframe', { className: 'try-show', ariaLabel: W.show[0], src: `${path}?live&as=home`, allow: 'autoplay; fullscreen', inert: true });
  body.append(frame);
}
function leave() {
  frame.remove(); frame = null;
  body.classList.remove('tp-watching');
}
addEventListener('message', (e) => {
  if (e.origin !== location.origin || !frame || e.source !== frame.contentWindow) return;
  if (e.data?.nutpub === 'ready') { loaded = true; if (go.disabled) watch(); }
  if (e.data?.nutpub === 'over') {
    try { sessionStorage.setItem(WATCHED, '1'); } catch {}
    leave();
    finish();
  }
  if (e.data?.nutpub === 'cut') { leave(); said.textContent = W.noSignal; ready(); } // it stopped by itself: back on the ticket, to press again
});
function watch() {
  go.disabled = !loaded; // still loading: it starts as soon as it's there
  if (!loaded) return;
  frame.inert = false;
  body.classList.add('tp-watching');
  frame.contentWindow.nutpubPlay();
  frame.focus();
}
go.onclick = async () => {
  if (HOME) return watch();
  go.disabled = true;
  try {
    const out = await post('/api/door/try', { proof: proofAt(door.mine, stepAt(Date.now() + skew)) });
    if (!out.ok) throw new Error('down');
    if (answerOf(out.result) !== 'in' && out.result !== 'already') { said.textContent = answersFor(FREE, !!show.meetup)[answerOf(out.result)].line || W.noSignal; return; }
    finish();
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
// The show (dg01e2): a still of one under way, one of Rajesh's own photos of Longy with the chat down its right side, on theirs
// too (Rajesh, 26 Dec).
function showPhone(name) {
  const s = SHOW_STILL;
  const line = ([who, text, tip, kind = '']) => `<li><b>${safe(who)}${tip ? ` <i class="${kind}">${safe(tip)}</i>` : ''}</b>${safe(text)}</li>`;
  return doorFrame(W.show[0], `<style>
    body.dp{margin:0;background:#050914}.ys{position:relative;height:100vh;overflow:hidden;color:#f2e5ca;font:400 14.5px/1.3 var(--body);text-align:left;background:linear-gradient(rgb(5 9 20/.62),transparent 15%,transparent 48%,rgb(5 9 20/.86) 88%),#050914 url(/img/fp-32.jpg) 46% 30%/auto 104%}
    .ys p,.ys ul{margin:0;padding:0}.yt{position:absolute;left:14px;right:14px;top:22px;display:flex;align-items:center;gap:10px}.yt strong{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:400 25px/1.1 var(--poster);letter-spacing:.03em}.yt em{flex:none;padding:5px 8px 4px;border-radius:4px;background:#e4572e;font:600 13px/1 var(--body);color:#fff}.yt span{flex:none;margin-left:auto;display:flex;gap:20px}.yt svg{width:23px;height:23px;fill:none;stroke:#f2e5ca;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
    .yc{position:absolute;right:12px;bottom:146px;width:170px;display:grid;gap:13px;list-style:none;text-shadow:0 1px 4px rgb(0 0 0/.95),0 0 12px rgb(0 0 0/.75)}.yc b{display:block;font-weight:400;font-size:13.5px;color:#d5ccb9}.yc i{margin-left:5px;font-style:normal;font-weight:600;color:#86cbb0}.yc i.btc{color:#f7931a}
    .yg{position:absolute;left:14px;right:14px;bottom:88px}.yg p{display:flex;justify-content:space-between;margin-right:46px;font:400 21px/1.2 var(--poster);letter-spacing:.04em}.yg u{display:block;height:9px;margin:6px 46px 0 0;border-radius:5px;background:linear-gradient(90deg,#d99539 calc(var(--at)*100%),rgb(242 229 202/.22) 0)}.yg svg{position:absolute;right:2px;bottom:-4px;width:28px;height:44px}
    .yb{position:absolute;left:14px;right:14px;bottom:22px;display:flex;gap:10px}.yb span{flex:1;height:48px;padding:0 18px;border:1px solid rgb(242 229 202/.4);border-radius:24px;background:rgb(5 9 20/.55);font:400 16px/48px var(--body);color:#d5ccb9}.yb span+span{flex:none;width:86px;padding:0;text-align:center;font-weight:600;color:#f2e5ca}.yb i{font-style:normal;color:#f7931a}
    </style><div class="ys"><div class="yt"><strong>${safe(name)}</strong><em>${s.live}</em><span><svg viewBox="0 0 24 24"><path d="M4 5h16v11H11l-4 4v-4H4z"/></svg><svg viewBox="0 0 24 24"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg></span></div>
    <ul class="yc">${s.chat.map(line).join('')}</ul>
    <div class="yg"><p><span>${s.goal}</span><span>${s.far}</span></p><u style="--at:${s.part}"></u><svg viewBox="0 0 28 44"><path d="M4 13 6.4 40Q14 42.500 21.600 40L24 13Z" fill="#d99539"/><path d="M2 3 5 41Q14 44 23 41L26 3" fill="none" stroke="#f2e5ca" stroke-width="1.8" stroke-linejoin="round"/><path d="M3 8H25L24 14H4Z" fill="#f2e5ca"/></svg></div>
    <div class="yb"><span>${s.box}</span><span><i>₿</i> ${s.tip}</span></div></div>`);
}
// The page, on a phone: this same ticket page, with their words or the demo's own (?own), in a frame, for looking at only (as
// Plan gig's phone is).
function pagePhone(own, saved = false) {
  const frame = el('iframe', { src: `${location.pathname}${own || saved ? '?' : ''}${[own && 'own', saved && 'saved'].filter(Boolean).join('&')}`, title: (saved ? W.ticket : W.page)[0], tabIndex: -1, inert: true });
  frame.onload = () => { frame.className = 'here'; };
  return el('div', { className: 'try-phone try-page' }, frame);
}

// ---- The last screens. They take the page's place.
const day = () => night(dayShort(show.date), clock(show.streams));
const quiet = (text, press) => el('button', { type: 'button', className: 'tp-link', textContent: text, onclick: press });
const pile = (cls, ...kids) => el('section', { className: `pt-pile ${cls}` }, ...kids);
const deck = (ticket) => el('div', { className: 'pt-deck' }, ticket);
// This page again, from its top: a new ticket for the demo's night, their words gone.
function afresh() {
  forget(); forgetDemo();
  try { history.scrollRestoration = 'manual'; } catch {}
  location.replace(location.pathname);
}
let refit = null; // the name again as big as it goes, when the window's width changes
const again = () => quiet(W.again, afresh);

// What's on the blank ticket: nothing yet but the demo's prices, to write over. Kept from one screen to the next.
let mine = YOURS || { name: '', place: '', room: String(show.ticket?.fiat || ''), home: String(show.online?.fiat || '') };

function finish() {
  if (!end) {
    end = el('div', { className: 'try-end' });
    document.querySelector('.tp-foot').before(end); // the quiet footer stays, as on every page
    body.classList.add('tp-ended');
  }
  if (YOURS || HOME) phones(YOURS); else works(); // a reload comes back to theirs, once they've made one; Watch online has no QR to tell about
}
// How the ticket works: the ticket itself, saved, in a phone, its line going round; beside it what each part does for them.
function works() {
  const phone = pagePhone(true, true);
  const told = el('ul', {}, ...W.works.map(([what, why]) => el('li', {}, el('b', { textContent: what }), el('small', { textContent: why }))));
  put(W.how, [el('div', { className: 'try-how' }, phone, el('div', { className: 'try-told' }, told, el('button', { type: 'button', className: 'tp-go try-on', textContent: W.on, onclick: () => phones(null) })))], 'try-works');
  refit = null; // it goes by the window's height too, so it watches itself
  new ResizeObserver(() => { if (phone.clientWidth) phone.style.setProperty('--k', phone.clientWidth / 412); }).observe(phone);
}
function put(title, kids, look = '') {
  const h1 = el('h1', { className: 'bb', tabIndex: -1 }, ...(Array.isArray(title) ? title.flatMap((t) => [el('span', { textContent: t }), ' ']) : [title]));
  end.replaceChildren(
    el('header', {}, el('a', { className: 'try-mark-top', href: `${site()}/` }, 'THE NUTPU', el('span', { className: 'nb', textContent: '₿', ariaHidden: 'true' }), el('span', { className: 'sr', textContent: 'B' })),
      el('a', { className: 'try-invite', href: `${site()}/join`, textContent: W.code })),
    el('main', { className: look }, h1, ...kids));
  scrollTo(0, 0);
  h1.focus({ preventScroll: true });
}
// A name as big as its ticket holds. Important: app.css holds every text box on a phone to 16px, so the page doesn't zoom.
const sized = (e, text, room) => e.style.setProperty('font-size', `${nameSize(text, room, PHONE.matches ? { one: 56, two: 42 } : innerWidth <= 1100 ? { one: 56, two: BOTH ? 32 : 38 } : { one: 72, two: BOTH ? 40 : 48 })}px`, 'important');

// The blank ticket, in the order it's filled in: the name, the place, the prices, a picture; then the one press, under it all.
function blank() {
  const words = mine;
  const nm = el('textarea', { className: 'pt-name', rows: 2, maxLength: MOST, placeholder: W.name(show.meetup), value: words.name === W.name(show.meetup) ? '' : words.name, autocomplete: 'off', spellcheck: false, enterKeyHint: 'next', ariaLabel: W.name(show.meetup) });
  const pl = el('textarea', { className: 'pt-place', rows: 1, maxLength: MOST, placeholder: W.place, value: words.place, autocomplete: 'off', spellcheck: false, enterKeyHint: BOTH ? 'next' : 'go', ariaLabel: W.place });
  // Two prices where the demo has two (dg01e2): the room's, and watching online. None for online: a night in a room only.
  const price = (label, value) => el('input', { className: 'pt-pound', inputMode: 'numeric', maxLength: 3, value, autocomplete: 'off', enterKeyHint: label === W.home ? 'go' : 'next', ariaLabel: `${label}, in pounds` });
  const room = BOTH ? price(W.room, words.room) : null; const home = BOTH ? price(W.home, words.home) : null;
  const caret = el('span', { className: 'pt-caret' });
  const no = el('span', { className: 'pt-no', textContent: 'N° 001', ariaHidden: 'true' });
  const form = paper({ tag: 'form', face: [caret, nm, el('span', { className: 'pt-bits' }, ...day(), pl, BOTH
    ? el('span', { className: 'pt-prices' }, ...[[W.room, room], [W.home, home]].map(([name, box]) => el('label', {}, el('small', { textContent: name }), el('span', {}, '£', box))))
    : el('span', { className: 'pt-big', textContent: 'Free' }))], stub: [admit(), no] });
  form.classList.toggle('pt-two', BOTH);
  // Their picture, on the paper as Longy's is on his; a square one is a logo, printed at the right as the Bakers' is.
  const face = form.querySelector('.pt-b');
  const file = el('input', { type: 'file', accept: 'image/*', hidden: true });
  const add = el('button', { type: 'button', className: 'try-pic', onclick: () => file.click() });
  const borrow = el('button', { type: 'button', className: 'try-pic try-lend', textContent: W.lend, onclick: () => { lend(info.demo); dress(); } });
  const pics = el('p', { className: 'try-under' }, file, add, borrow);
  const logo = el('img', { className: 'pt-art', alt: '', hidden: true });
  face.firstElementChild.append(logo);
  function dress() {
    const p = picHere();
    for (const [name, on] of [['gig', p && !p.logo], ['pt-logo', p?.logo], ['pt-tall', p?.tall], ['pt-mask', p?.look === 'pt-mask']]) form.classList.toggle(name, !!on);
    if (p && !p.logo) face.style.setProperty('--photo', `url("${p.url}")`); else face.style.removeProperty('--photo');
    face.style.setProperty('--wide', p?.ratio || 0.7);
    logo.hidden = !p?.logo; if (p?.logo) logo.src = p.url;
    add.textContent = p && !p.lent ? W.another : W.addPic; borrow.hidden = !!p;
    fit();
  }
  file.onchange = async () => {
    if (!file.files[0]) return;
    try { await keepPic(file.files[0]); dress(); } catch { add.textContent = W.notPic; }
    file.value = '';
  };
  const sale = el('button', { type: 'button', className: 'tp-go try-on', textContent: W.sale, onclick: () => form.requestSubmit() });
  const fit = () => {
    const w = written(nm.value, pl.value, room?.value, home?.value);
    sized(nm, w.name || nm.placeholder, nm.clientWidth);
    // The address on one line, or two; a long one a little smaller, so it never reaches the date or the price.
    for (let size = 16; size >= 12; size -= 1) {
      pl.style.setProperty('font-size', `${size}px`, 'important'); pl.style.lineHeight = `${size + 2}px`; pl.style.height = '0';
      const high = pl.scrollHeight; pl.style.height = `${high}px`;
      if (high <= size * 2 + 9) break;
    }
    caret.hidden = !!nm.value;
    mine = w;
    return w;
  };
  nm.oninput = pl.oninput = fit;
  for (const box of [room, home]) if (box) { box.oninput = () => { box.value = pound(box.value); fit(); }; box.onfocus = () => box.select(); } // typed over, never beside
  // Enter goes on: the name, the place, the two prices, then their phones. The press works with nothing written too: it's
  // "Your night" then.
  const boxes = [nm, pl, room, home].filter(Boolean);
  boxes.forEach((box, i) => { box.onkeydown = (e) => { if (e.key !== 'Enter' || e.isComposing) return; e.preventDefault(); if (boxes[i + 1]) boxes[i + 1].focus(); else form.requestSubmit(); }; });
  form.onclick = (e) => { if (!e.target.closest('textarea, input, button')) nm.focus(); }; // anywhere on the paper
  form.onsubmit = (e) => { e.preventDefault(); const w = fit(); w.name ||= nm.placeholder; if (w.home && !w.room) return room.focus(); keepYours(w); phones(w); }; // home alone isn't one of the two: the room's price first
  put(W.turn, [el('div', { className: 'pt-pair pt-one' }, pile('pt-write', deck(form), pics)), sale, el('p', { className: 'try-links' }, quiet(W.back, () => phones(null)))], 'try-turn');
  document.fonts.load('400 60px "Bebas Neue"').catch(() => {}).then(fit);
  dress();
  refit = fit;
  // A laptop's cursor waits on the blank ticket; a phone's keyboard stays down until it's tapped.
  if (words.name || matchMedia('(pointer: fine) and (min-width: 761px)').matches) nm.focus({ preventScroll: true });
}

// A night, finished: its page, a ticket to it as it's kept, its show if that's sold too, and its door. Only to look at. words: what
// they wrote; none: the demo's own, with the way on to theirs under it.
function phones(words) {
  const name = words ? words.name : show.artist;
  const called = (w) => (!words && W.its[w]) || W[w][0];
  const shown = BOTH && (!words || (!!words.room && !!words.home));
  const all = [['page', pagePhone(!words)], ['ticket', pagePhone(!words, true)], ...(shown ? [['show', showPhone(name)]] : []), ['doorSees', el('div', { className: 'try-two' }, scanPhone(name), inPhone(name))]];
  const row = el('div', { className: `try-phones${shown ? ' four' : ''}` }, ...all.map(([w, phone]) => el('figure', {}, el('figcaption', {}, el('b', { textContent: called(w) }), el('small', { textContent: W[w][1] })), phone)));
  // A phone shows one at a time, big enough to read, picked by its name.
  const tabs = el('div', { className: 'try-tabs' });
  const figs = [...row.children];
  const pick = (n) => { figs.forEach((f, i) => f.classList.toggle('on', i === n)); [...tabs.children].forEach((b, i) => b.setAttribute('aria-pressed', String(i === n))); };
  all.forEach(([w], n) => tabs.append(el('button', { type: 'button', textContent: called(w), onclick: () => { pick(n); refit?.(); } })));
  pick(0);
  put(words ? W.yours(show.meetup) : W.side, [tabs, row, ...(words
    ? [el('p', { className: 'try-links' }, quiet(W.back, blank))]
    : [el('button', { type: 'button', className: 'tp-go try-on', textContent: W.make, onclick: blank }), el('p', { className: 'try-links' }, again())])], words ? 'try-three' : 'try-three try-side');
  refit = () => { for (const box of row.querySelectorAll('.try-page')) if (box.clientWidth) box.style.setProperty('--k', box.clientWidth / 412); };
  refit(); requestAnimationFrame(refit);
}
let width = innerWidth;
addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; refit?.(); } }); // the width only: a phone's keyboard changes the height
