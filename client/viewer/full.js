// Full screen on the new show page (dg01e4; drawn in dg01e, pictures 5, 6 and 9): the film fills the screen, the comments float up
// its right side, one press hides them, and the goal's line is along the foot beside the comment row. They're the page's own
// parts, moved over the picture and back again, so nothing written is lost on the way. Looks: public/watch.css.
import { $ } from './base.js';
import { el } from './nostr-sign-in.js';
import { comments } from './watch.js';
import { tipRow } from './tiprow.js';
import { fullLook } from './fulllook.js';
import { realFull } from './player.js';

const b = document.body;
const BUBBLE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H10l-5 4v-4H4z"/><path class="i-hush" d="M3 21 21 3"/></svg>';
let over = null; let film; let foot; let top; let name; let talk; let on = false;
const spots = new Map(); // where each part lives on the page
const goes = (part, to) => {
  if (!spots.has(part)) { const spot = document.createComment(''); part.before(spot); spots.set(part, spot); }
  if (to) to.append(part); else spots.get(part).after(part);
};
const parts = () => [[$('live-badge'), top], [document.querySelector('.feed-hold'), over], [document.querySelector('.w-goal'), foot], [document.querySelector('.w-say'), foot], [$('status'), document.querySelector('.w-say')]];

export function fullStart() {
  name = el('p', { className: 'f-name' });
  top = el('div', { className: 'f-top' }, name);
  foot = el('div', { className: 'f-foot' }, top);
  film = el('p', { className: 'f-count', hidden: true });
  over = el('div', { className: 'w-over', hidden: true }, film, foot);
  $('player').append(over);
  talk = el('button', { type: 'button', className: 'icon f-talk', innerHTML: BUBBLE, onclick: () => hush(!b.classList.contains('hush')) });
  $('full').before(talk);
  hush(false);
  addEventListener('resize', fit);
  fullIs(b.classList.contains('full')); // a phone that was sideways already
}
// By the minute (dg01f): what it has cost so far, one small line on the film, the comments hidden or not. Never a charge that isn't in sight.
export function filmSays(text) { if (film) { film.textContent = text; film.hidden = !text; } }
// Hidden: the film alone, as big as the window lets it be. The goal, the comment row and Tip go with the comments, and the buttons fade
// until the next tap; stopped, they're all back. A phone turned by hand never asked for real full screen, so this press does: Android,
// tablets and laptops lose the browser's bars. An iPhone gives that to a video alone: Apple's own, but by the minute or held upright (player.js).
function hush(off) {
  b.classList.toggle('hush', off);
  if (off) { if (over.contains(document.activeElement)) document.activeElement.blur(); realFull(() => hush(false)); }
  talk.setAttribute('aria-label', off ? 'Show the comments' : 'Hide the comments');
}
// The window's shape, or the film's, may have changed.
export function fit() {
  if (!on) return;
  const { look, turned, clear } = fullLook({ w: innerWidth, h: innerHeight, ratio: Number(b.style.getPropertyValue('--ratio')) || 1.893 });
  b.dataset.look = look;
  b.classList.toggle('turned', turned);
  b.classList.toggle('foot-clear', clear);
  b.classList.toggle('tight', look === 'side' && Math.max(innerWidth, innerHeight) < 760); // an iPhone SE
}
export function fullIs(now) {
  if (!over || now === on) return fit();
  on = now;
  tipRow(false);
  if (on) name.textContent = $('artist-line').textContent;
  else { hush(false); delete b.dataset.look; b.classList.remove('turned', 'foot-clear', 'tight'); if ($('received')) b.append($('received')); }
  over.hidden = !on;
  for (const [part, to] of parts()) goes(part, on ? to : null);
  fit();
  purseIs(b.classList.contains('stopped'));
  comments.settle();
}
// Stopped in full screen with sats in the wallet: the wallet comes over the film too, so moving them is one press away.
let had = false;
export function purseIs(stopped, has = had) {
  had = stopped && has;
  const out = on && had;
  goes(document.querySelector('.w-purse'), out ? over : null);
  b.classList.toggle('purse-out', out);
}
// The strip stays while somebody's using it (player.js wake).
export const busyFull = () => on && (b.classList.contains('stopped') || (!b.classList.contains('hush') && (b.classList.contains('tipping') || !!$('say-text').value || !!over.querySelector('.cardbox, .f-foot:hover'))));
