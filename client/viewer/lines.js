// A comment on the new show page (dg01e3): a face, the name with the tip at its right, the words under it. Every word is set as
// text, never as HTML. No Nostr profile pictures: they'd load from strangers' servers, which would then see every fan's address.
import { show } from '../viewer.js';
import { inFiat, fiat } from './money.js';
import { CUP, WHISTLE, colourOf, glass, level } from './pints.js';
import { DEMO_WORDS as W } from '../demo.js';
import { pick } from '../badges.js';

const el = (tag, className, textContent = '') => Object.assign(document.createElement(tag), { className, textContent });
export const NUTZAPS = () => (show.nutzaps || [{ sats: 21, emoji: '⚡' }, { sats: 210, emoji: '⚡' }, { sats: 2100, emoji: '⚡' }]).filter((z) => z.sats >= 21).slice(0, 3);
const cardWords = (pence) => `£${pence % 100 ? (pence / 100).toFixed(2) : pence / 100}`;
export const tipWords = (n) => (inFiat() ? fiat(n).replace(/\.00$/, '') : `${n.toLocaleString('en-GB')} sat${n === 1 ? '' : 's'}`);
const BIG = { sats: 1000, pence: 200 }; // a soft tint from here

// m: one of the server's messages; words: its text, ready to go in (a mod's with its links).
export function line(m, words) {
  const li = el('li', 'fx');
  const mine = !!(m.mine && !m.nostr && !m.mod); // their own name says it's theirs already
  const who = mine ? W.you : m.who;
  const face = el('b', 'fc');
  const artist = m.mod && m.who === show.artist;
  if (artist) { face.className = 'fc ar'; face.append(pick()); } // a mic on a plectrum, in the gig's colour (as01c)
  else if (m.mod) { face.className = 'fc mm'; face.innerHTML = WHISTLE; }
  else if (m.nostr) { face.className = 'fc nn'; face.textContent = [...m.who][0].toUpperCase(); }
  else { face.innerHTML = CUP; face.style.background = colourOf(m.who); }
  const top = el('span', `n1${m.mod ? ' m' : m.nostr ? ' n' : ''}`);
  top.append(el('span', 'from', who));
  if (artist) top.firstChild.prepend(pick('by')); // full screen has no faces: beside the name there
  if (m.mod && !artist) top.lastChild.append(' ', el('i', 'md', 'Mod')); // the blue chip, as on the Mod page
  if (m.sats) {
    const amt = el('em', 'tp');
    const emoji = !m.gift && NUTZAPS().find((z) => z.sats === m.sats)?.emoji; // the artist's own picture for that amount
    if (emoji) amt.append(el('u', '', emoji), ' ');
    const n = el('b', 'amt', tipWords(m.sats));
    n.dataset.sats = m.sats; // the switch turns it over (money.js)
    amt.append(n);
    if (m.gift) amt.append(el('span', 'gv-on', ` on ${m.gift}`)); // one left for the chat
    top.append(amt);
  } else if (m.pence) top.append(el('em', 'tp c', cardWords(m.pence)));
  if (m.sats >= BIG.sats) li.classList.add('big');
  if (m.pence >= BIG.pence) li.classList.add('big', 'c');
  const said = el('span', 'words');
  said.append(...words);
  if (!said.textContent) li.classList.add('bare'); // a tip with no words: one line
  li.append(face, el('div', ''));
  li.lastElementChild.append(top, said);
  return li;
}
// The first goal met: a line of the page's own, once.
export function cheerLine(text) {
  const li = el('li', 'cheer');
  li.innerHTML = glass('mini');
  level(li.firstElementChild, 1);
  li.append(el('span', '', text));
  return li;
}
