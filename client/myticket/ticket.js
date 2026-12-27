// The paper ticket beside the questions (client/paper.js, public/paper.css): every part as it's typed, and once it's whole,
// each part a button that changes it.
import { el, paper, admit, nameSize } from '../paper.js';
import { clock, dayShort, shotOf } from '../ticketview.js';

const ADMIT = { room: 'Admit one', both: 'Room or sofa', home: 'Admit sofa' };
const SAYS = { who: 'Who it’s for', name: 'The name', when: 'When and where', price: 'The price', pic: 'The picture' };
const span = (cls, ...kids) => el('span', { className: cls }, ...kids);
const part = (go, node) => { node.dataset.go = go; return node; };
const ring = () => { // no picture yet
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 200 200'); s.setAttribute('class', 'pt-art');
  s.innerHTML = '<circle cx="100" cy="100" r="92" fill="none" stroke="#1a1408" stroke-opacity=".28" stroke-width="3" stroke-dasharray="9 9"/>';
  return s;
};

// S: the night as typed (steps.js stateOf). info: { pictures, colours }. live: its parts can be pressed.
export function drawTicket(deck, S, info, { live = false } = {}) {
  const name = S.name.trim();
  const shot = shotOf({ poster: info.poster }, { pictures: info.pictures || {}, bare: true }, 'phone');
  const photo = !shot.bare && !shot.logo;
  const small = innerWidth <= 760, mid = !small && innerWidth <= 1000;
  const pounds = () => span('faint', '£');
  const price = S.kind === 'room' || !S.kind ? part('price', span('pt-big', S.free ? 'Free' : pounds()))
    : S.kind === 'both' ? part('price', span('prices', el('span', {}, el('small', { textContent: 'Room' }), pounds()), el('span', {}, el('small', { textContent: 'Home' }), pounds()))) : part('price', span('pt-big', pounds()));
  const when = part('when', span('when', S.date ? span('pt-day', dayShort(S.date)) : span('pt-day faint', 'The date'),
    S.date && S.time ? span('pt-time', `Starts ${clock(S.time)}`) : null,
    S.kind === 'home' ? span('pt-place', 'Live stream only') : S.place.trim() ? span('pt-place', S.place.trim()) : span('pt-place faint', 'The place')));
  const title = part('name', span(`pt-name${name ? '' : ' blank'}`, name || 'Your night'));
  const art = photo ? part('pic', span('spot')) : part('pic', shot.logo ? el('img', { className: 'pt-art', src: shot.small, alt: '' }) : ring());
  const t = paper({ look: photo ? 'gig' : '', photo: photo ? shot.small : '', face: [span('words', title, span('pt-bits', when, price)), art], stub: [part('who', admit(ADMIT[S.kind])), span('pt-no', 'N° 001')] });
  if (photo) t.style.setProperty('--face', shot.focus);
  deck.replaceChildren(t);
  deck.classList.toggle('live', live);
  // A long venue: the picture gives way first (as drawn, a phone's is small), then the words end in dots.
  const place = when.querySelector('.pt-place'); const over = place.scrollWidth - place.clientWidth;
  if (!photo && over > 0) art.style.width = art.style.height = `${Math.max(56, parseFloat(getComputedStyle(art).width) - over - 2)}px`;
  // The biggest letters that fit beside the picture: two lines, or three smaller ones.
  const room = title.parentElement.clientWidth;
  title.style.fontSize = `${name ? nameSize(name, room, { ...(photo ? { one: small ? 58 : mid ? 60 : 74, two: small ? 40 : 54 } : { one: small ? 44 : 62, two: small ? 32 : 46 }), three: small ? 22 : mid ? 28 : 38, least: 19 }) : small ? 32 : 46}px`;
  if (live) for (const g of deck.querySelectorAll('[data-go]')) { g.tabIndex = 0; g.setAttribute('role', 'button'); g.setAttribute('aria-label', `Change ${SAYS[g.dataset.go].toLowerCase()}`); }
}
