// A ticket to the room, on the show page (session sp01, drawn in design/sp01): one line by the artist's name until it's done with, and
// the ticket itself over the whole window at a press. It opens by itself for somebody who comes in late, as the door is what's next.
// Let in, the line goes, or it's the drink on the artist until the bar has poured it. Looks: public/watch.css (.tk, .big-tk).
import { asDemo, door, show, pass, colours, skew, stage, opened, ukNow, setDoor, render } from '../viewer.js';
import { $, KEEP, PLAYER } from './base.js';
import { el } from './nostr-sign-in.js';
import { myDoor, venueName, shortDay } from './ticket.js';
import { stepAt, STEP } from '../../server/totp.js';
import { opens, proofAt, doorLink } from '../ticket.js';
import { openSealed } from '../passkey.js';
import { clock, todayWord, insideWords, SHOW_AT } from '../ticketview.js';
import { frameSay, frameRun } from '../qframe.js';
import { qrArtSrc } from '../qr-art.js';
import { pint, level } from './pints.js';

const BAR_FOR = 20_000; // the drink's code goes back to the chat by itself (Rajesh, 26 Dec)
let line = null; let win = null; let on = ''; // on: what the window shows, or ''
let qf = null; let img = null; let drawn = ''; let leaving = 0; let met = false; let word = null;
const drink = () => (door.drink && !door.drink.poured ? door.drink : null);
const btn = (textContent, onclick, more = '') => el('button', { type: 'button', className: `btn${more}`, textContent, onclick });
const link = (textContent, onclick) => el('button', { type: 'button', className: 'linkish', textContent, onclick });

// ---- The line by the name.
function drawLine() {
  if (!line) {
    line = el('div', { className: 'tk' }, el('span', {}, el('b'), el('small')), btn('Show my ticket', press, ' primary'));
    document.querySelector('.w-who').append(line);
  }
  const d = door.checkedAt ? drink() : null;
  line.querySelector('b').textContent = d ? `A drink on ${show.artist || 'the artist'}` : 'Your ticket';
  line.querySelector('small').textContent = d ? `At the bar${d.by ? ` by ${clock(d.by)}` : ''}` : SHOW_AT.door.replace('Show', 'Show it');
}
async function press() {
  if (door.mine) return open(door.checkedAt ? 'bar' : 'qr');
  try { // sealed: its passkey opens it in this tab first (session 59)
    const seed = await openSealed(door.sealed);
    if (!seed) return;
    opens(pass, seed, KEEP);
    setDoor(await myDoor());
    render();
    if (door.mine) open(door.checkedAt ? 'bar' : 'qr');
  } catch (e) { $('status').textContent = e.message; }
}

// ---- The whole window.
function frame(say) {
  img = el('img', { alt: 'Your ticket’s QR code' });
  qf = el('div', { className: 'qf' }, el('div', { className: 'qf-code' }, img), el('span', { className: 'qf-foot' }, el('b', { className: 'qf-say' }), el('span', { className: 'qf-sign' }, 'THE NUTPU', el('i', { textContent: '₿' }))));
  qf.insertAdjacentHTML('beforeend', '<svg class="qf-ring" aria-hidden="true"><rect class="qf-track"/><rect class="qf-run"/></svg>');
  frameSay(qf, say, colours?.edge);
  drawn = '';
  code();
  return qf;
}
// New every ten seconds on the site's clock, drawn here: no signal needed.
function code() {
  if (!img) return;
  const step = stepAt(Date.now() + skew);
  if (!door.mine || drawn === `${door.mine.t.y}.${step}`) return;
  drawn = `${door.mine.t.y}.${step}`;
  img.src = qrArtSrc(doorLink(door.mine, step), { eye: colours?.eye, peanut: true, quiet: 1.4 });
}
setInterval(() => { if (on && qf && !document.hidden) { code(); if (on === 'word' && word && word.until <= Date.now() + skew) open('qr'); } }, 1000);
const ring = () => { if (!on) return; if (qf?.isConnected) frameRun(qf, (((Date.now() + skew) / 1000) % STEP) / STEP); requestAnimationFrame(ring); };

const demo = (text) => [asDemo && 'Demo', text].filter(Boolean).join(' · '); // an invited stage's paid gig says so over the code (fr01)
const today = () => !show.date || show.date === ukNow().slice(0, 10) || opened;
const FACES = {
  qr: () => [el('h2', {}, [today() ? todayWord(show) : shortDay(`${show.date}T12:00:00Z`), show.streams && clock(show.streams)].filter(Boolean).join(', '), el('small', { textContent: demo(venueName()) })),
    frame(SHOW_AT.door), link('No scanner? Show a word', askWord), btn('Close', shut)],
  word: () => [el('p', { className: 'word', textContent: word.word }), el('p', { textContent: 'Say it at the door. It’s good for 10 minutes.' }), btn('Back to my ticket', () => { word = null; open('qr'); })],
  in: () => [el('p', { className: 'in', textContent: 'You’re in' }), el('p', { textContent: drink() ? `A drink on ${show.artist}, at the bar${drink().by ? ` by ${clock(drink().by)}` : ''}.` : insideWords(show).big }), btn('Close', shut)],
  bar: () => [el('h2', {}, `A drink on ${show.artist || 'the artist'}`, el('small', { textContent: demo(drink()?.by ? `By ${clock(drink().by)}` : venueName()) })), frame(SHOW_AT.bar), btn('Close', shut)],
  cheers: () => { const glass = el('div', { className: 'pour' }); glass.innerHTML = pint('over now'); setTimeout(() => level(glass.firstChild, 1), 60); return [el('p', { className: 'word', textContent: 'Cheers!' }), glass, el('p', { textContent: `That one’s on ${show.artist || 'the artist'}.` })]; },
};
const STAYS = { in: () => (drink() ? 6000 : 3000), bar: () => BAR_FOR, cheers: () => 7000 }; // then the show again, by itself
function open(face) {
  if (!win) {
    win = el('div', { className: 'big-tk', tabIndex: -1, hidden: true });
    for (const [k, v] of [['role', 'dialog'], ['aria-modal', 'true'], ['aria-label', 'Your ticket']]) win.setAttribute(k, v);
    win.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); shut(); } });
    document.body.append(win);
  }
  const was = on;
  qf = img = null;
  on = face;
  win.dataset.face = face;
  win.replaceChildren(...FACES[face](), el('p', { className: 'tk-said', role: 'status' }));
  win.hidden = false;
  document.querySelector('main').inert = true; // the keyboard stays with the ticket
  (win.querySelector('.btn') || win).focus({ preventScroll: true });
  clearTimeout(leaving);
  if (STAYS[face]) leaving = setTimeout(shut, STAYS[face]());
  if (!was) ring();
}
function shut() {
  clearTimeout(leaving);
  if (!on) return;
  on = ''; qf = img = null;
  win.hidden = true; win.replaceChildren();
  document.querySelector('main').inert = false;
  if (line && !line.hidden) line.querySelector('.btn').focus({ preventScroll: true });
}
// No scanner: the phone sends the same proof as its code, with no pass, and the door gives it a word the artist can let in by hand.
async function askWord() {
  const said = (text) => { const p = win.querySelector('.tk-said'); if (p) p.textContent = text; };
  said('');
  try {
    const out = await fetch('/api/door/word', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ proof: proofAt(door.mine, stepAt(Date.now() + skew)) }) }).then((r) => r.json());
    if (on !== 'qr') return;
    if (out.result === 'word') { word = out; return open('word'); }
    said(out.result === 'already' ? 'This ticket is already in.' : out.result === 'off' ? 'Nobody’s checking tickets for this one.' : out.result === 'shut' ? 'The door’s closed.' : out.detail || 'That didn’t work. Press again.');
  } catch { said('No signal. Press again.'); }
}

// ---- Drawn with the page (viewer.js render). held: a room ticket here, for a night with the door check on, before it's over.
export function atDoor({ held }) {
  const mine = held && !!(door.mine || door.sealed);
  const wanted = mine && (!door.checkedAt || !!drink());
  if (wanted) drawLine();
  if (line) line.hidden = !wanted;
  document.body.classList.toggle('has-tk', wanted);
  if (!mine) { if (on && on !== 'cheers') shut(); return; }
  if (on === 'qr' || on === 'word') { if (door.checkedAt) open('in'); } else if (on === 'bar' && !drink()) shut();
  if (!met && door.mine && !PLAYER && (opened || stage === 'on')) { met = true; if (!door.checkedAt && !on) open('qr'); } // late: the door first, then the show
}
// The bar has poured it (ticket.js pint): this phone found its own pour in the night's list.
export const cheers = () => open('cheers');
