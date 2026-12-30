// Before there's anything to play (session sp01, drawn in design/sp01): on the gig's photo, low and to the left, clear of a face.
// At home the countdown; in the room when it starts and whether the doors are open; and at the venue only, who's on now. The words
// and the sums: who.js. Looks: public/watch.css (.b4, .waiting).
import { show, stage, opened, opensAt, skew, ukNow, dropped } from '../viewer.js';
import { $, AS } from './base.js';
import { el } from './nostr-sign-in.js';
import { venueName } from './ticket.js';
import { waitingWords, countParts } from './who.js';
import { clock, dayLong, ukTime } from '../ticketview.js';

let box = null; const part = {};
let timer = 0;
function build() {
  part.top = el('p', { className: 'k', textContent: 'Live in' });
  part.big = el('p', { className: 'd' });
  part.small = el('p', { className: 'w' });
  box = el('div', { className: 'b4' }, part.top, part.big, part.small);
  $('player').append(box);
}
// When, in the UK's own words; and on a phone set to another country's time, theirs, said to be theirs.
function whenWords() {
  const ms = opensAt * 1000; const at = new Date(ms); const pad = (v) => String(v).padStart(2, '0');
  const here = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}`;
  return `${dayLong(here.slice(0, 10))}, ${clock(here.slice(11))}${here === ukTime(ms) ? '' : ' your time'}`;
}
function count() {
  const left = opensAt - (Date.now() + skew) / 1000;
  if (left <= 0) { put({ big: 'Starting now', small: '' }); return; }
  const parts = countParts(left);
  const shape = parts.map((p) => p[1]).join();
  if (part.big.dataset.shape !== shape) { // built once, then only the figures change
    part.big.dataset.shape = shape;
    part.big.replaceChildren(...parts.map(([, unit]) => el('span', {}, el('b'), el('i', { textContent: unit }))));
  }
  part.big.querySelectorAll('b').forEach((b, i) => { const v = String(parts[i][0]); if (b.textContent !== v) b.textContent = v; });
  part.big.setAttribute('role', 'timer');
  part.big.setAttribute('aria-label', `Live in ${parts.map(([v, u]) => `${v} ${{ h: v === 1 ? 'hour' : 'hours', m: v === 1 ? 'minute' : 'minutes', s: v === 1 ? 'second' : 'seconds' }[u] || u}`).join(' ')}`);
}
function put({ big, small }) {
  delete part.big.dataset.shape;
  part.big.removeAttribute('role'); part.big.removeAttribute('aria-label');
  if (part.big.textContent !== big) part.big.textContent = big;
  part.small.textContent = small;
  part.top.hidden = true; part.small.hidden = !small;
}
export function waiting({ closed, live }) {
  const words = closed ? null : waitingWords({ as: AS, show, stage, opened, live, now: ukNow(), opensAt, venue: venueName(), dropped });
  document.body.classList.toggle('waiting', !!words);
  clearInterval(timer); timer = 0;
  if (!words?.big && !words?.count) { if (box) box.hidden = true; return; }
  if (!box) build();
  box.hidden = false;
  if (!words.count) return put(words);
  part.top.hidden = part.small.hidden = false;
  part.small.textContent = whenWords();
  count();
  timer = setInterval(count, 250);
}
