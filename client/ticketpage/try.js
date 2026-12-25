// A demo's last steps, on a demo's stage only (dg01a; the last screens dg01c). After Get my ticket, one press shows it at the
// door: the stub tears off, and there are two tickets, the torn one (a fan is done) and a blank one for whoever runs nights.
// They write their night's name and place on it, and one press shows it as theirs: the page people get, which is this real
// ticket page with their words on it, beside their door's phone. Then they keep a picture of it. Nothing they write leaves
// the browser (yours.js). A real gig's page never loads this file.
// Words: client/demo.js. Looks: public/try.css, public/paper.css.
import { DEMO_WORDS as W } from '../demo.js';
import { answersFor, answerOf } from '../door-words.js';
import { proofAt } from '../ticket.js';
import { stepAt } from '../../server/totp.js';
import { dayShort, clock, insideWords } from '../ticketview.js';
import { el, paper, printed, admit, inTick, nameSize } from '../paper.js';
import { keepYours, written, picture, MOST } from './yours.js';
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

// The door's phone, as it looks to whoever's on the door: its own colour, mark and word (client/door-words.js).
function doorPhone() {
  const a = answersFor(FREE, !!show.meetup).in;
  const phone = el('div', { className: 'try-phone' }, el('b', { className: 'try-mark', textContent: a.mark }), el('span', { className: 'bb', textContent: a.word }));
  phone.dataset.colour = a.colour;
  return phone;
}
// Their page, on a phone: this same ticket page with their words, in a frame, for looking at only (as Plan gig's phone is).
function pagePhone() {
  const frame = el('iframe', { src: location.pathname, title: W.page, tabIndex: -1, inert: true });
  frame.onload = () => { frame.className = 'here'; };
  return el('div', { className: 'try-phone try-page' }, frame);
}

// ---- The last screen. It takes the page's place.
const day = [dayShort(show.date), clock(show.streams)].filter(Boolean).join(', ');
// Each demo's own ticket, as the homepage has it (fp01): where its name breaks, its line, its logo or photo.
const wide = info.was?.pictures?.laptop;
const LOOKS = {
  bakers: { name: 'Pudding\nLane\nBakers', line: 'Bring a loaf', art: '/logos/pudding-lane-bakers.svg' },
  ravens: { look: 'raven', name: 'Late Night\nRavens', line: 'Support act: Ceremony of the Keys', sats: '39,000 sats', art: '/logos/late-night-ravens.svg' },
  ficklepickle: { look: 'gig', name: 'Longy', line: 'The Fickle Pickle', photo: wide?.small || wide?.url || '' },
};
const quiet = (text, press) => el('button', { type: 'button', className: 'tp-link', textContent: text, onclick: press });
const line = ([plain, bold]) => el('p', { className: 'try-who' }, `${plain} `, el('b', { textContent: bold }));
const pile = (cls, ...kids) => el('section', { className: `pt-pile ${cls}` }, ...kids);
const deck = (ticket) => el('div', { className: 'pt-deck' }, ticket);
// This page again, from its top: a new ticket for the demo's night, their words gone.
function afresh() {
  keepYours(null);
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
    el('main', { className: yours ? 'try-yours' : '' }, ...(yours ? [el('div', { className: 'try-say' }, h1, ...kids[0]), kids[1]] : [h1, ...kids])));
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
  const theirsTorn = pile('', line(W.going), deck(paper({ look, photo, face: printed({ name, lines: [day, under], big: priceText, sats, art }), stub: [admit(), inTick()] })));

  const nm = el('textarea', { className: 'pt-name', rows: 2, maxLength: MOST, placeholder: W.name(show.meetup), value: words.name, autocomplete: 'off', spellcheck: false, enterKeyHint: 'next', ariaLabel: W.name(show.meetup) });
  const pl = el('input', { maxLength: MOST, placeholder: W.place, value: words.place, autocomplete: 'off', spellcheck: false, enterKeyHint: 'go', ariaLabel: W.place });
  const caret = el('span', { className: 'pt-caret' });
  const press = el('button', { className: 'pt-go' }, W.seeIt[0], el('br'), W.seeIt[1]);
  const no = el('span', { className: 'pt-no', textContent: 'N° 001', ariaHidden: 'true' });
  const form = paper({ tag: 'form', face: [caret, nm, el('span', { className: 'pt-bits' }, pl, el('span', { className: 'pt-print' }, el('span', { textContent: day }), el('span', { className: 'pt-big', textContent: priceText })))], stub: [admit(), press, no] });
  const blank = pile('pt-right pt-write', line(W.running), deck(form));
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
  fit();
  refit = fit;
  // A laptop's cursor waits on the blank ticket; a phone's keyboard stays down until it's tapped.
  if (words.name || matchMedia('(pointer: fine) and (min-width: 761px)').matches) nm.focus({ preventScroll: true });
}

// Their night: the page people get beside what their door sees, and a picture of it to keep.
function theirs(words) {
  const keep = el('button', { type: 'button', className: 'tp-go try-keep', textContent: W.keep });
  const note = el('p', { className: 'tp-small' });
  note.setAttribute('role', 'status');
  const phones = el('div', { className: 'try-phones' },
    el('figure', {}, el('figcaption', { textContent: W.page }), pagePhone()),
    el('figure', {}, el('figcaption', { textContent: W.doorSees }), doorPhone()));
  put(W.yours(show.meetup), [[el('p', { className: 'try-note' }, W.invite), keep, note, el('p', { className: 'try-links' }, quiet(W.change, () => both(false, words)), again())], phones], true);
  refit = () => { const box = phones.querySelector('.try-page'); box.style.setProperty('--k', box.clientWidth / 412); }; // a 412 phone, drawn as big as its frame
  refit();
  // Drawn before the press, so a phone's Save or Send opens straight from the tap.
  const file = document.fonts.load('400 40px "IBM Plex Sans"').catch(() => {}).then(() => picture({ ...words, word: answersFor(FREE, !!show.meetup).in.word }))
    .then((b) => new File([b], `${words.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'my'}-sample.jpg`, { type: 'image/jpeg' }));
  let ready = null;
  file.then((f) => { ready = f; }).catch(() => {});
  keep.onclick = async () => {
    note.textContent = '';
    try {
      const f = ready || await file;
      if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [f] })) {
        try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') return; } // closed again: nothing to say
      }
      const a = el('a', { href: URL.createObjectURL(f), download: f.name });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      note.textContent = W.kept;
    } catch { note.textContent = W.notKept; }
  };
}
let width = innerWidth;
addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; refit?.(); } }); // the width only: a phone's keyboard changes the height
