// Tips left for the chat (session as01c; drawn in as01): one for each fan, with one press. While there's one for this phone, a paper bar
// takes the place of the one-tap tips over the comment box, on the new show page and the older gig page; taken, or all gone, they come
// back. The fan pays nothing and never holds it: it isn't in their wallet, their minutes or anything that moves out. The server says
// whether there's one (the tick's `gift`) and gives it once (server/gifts.js); this only draws and presses. Looks: public/gifts.css.
import { TRY, show, pass, modH, colours } from '../viewer.js';
import { WATCH, $ } from './base.js';
import { el } from './nostr-sign-in.js';
import { nut } from '../badges.js';
import { GIFT, thisOnesOn } from '../gift-words.js';
import { unlockAudio } from './player.js';
import { sent, textHint } from './chat.js';
import { goalPlus } from './goal.js';
import { note } from './tiprow.js';
import { thank } from './tips.js';

let bar = null; let round = ''; let busy = false;
const had = new Set(); // the rounds this page has had one from: a tick that left before doesn't bring the bar back
const say = (text, ms) => (WATCH ? note(text, ms) : thank(text));
export const gifted = () => !!bar;
// Enter in the comment box, which says "Say something with it": the words and the tip together. True: it's seen to, and the box
// sends nothing itself. An amount of the fan's own typed is their own tip, and an empty box never takes one.
export function wordsWithIt() {
  if (!bar?.offsetParent) return false;
  if (busy) return true; // a second press while the first is on its way: never the same words twice
  if (!$('say-text').value.trim() || $('say-sats').value) return false;
  bar.querySelector('.nut-tip').click();
  return true;
}

function off() {
  if (!bar) return;
  bar.remove(); bar = null; round = '';
  document.body.classList.remove('gifted');
  textHint();
}
// g: { round, sats, on }, or nothing: none left, or this phone has had its one.
export function giftIs(g) {
  if (busy) return;
  if (!g || had.has(g.round)) return off();
  if (bar && round === g.round) return;
  off();
  round = g.round;
  if (colours?.eye) document.documentElement.style.setProperty('--gig', colours.eye);
  const tip = el('button', { type: 'button', className: 'nut-tip' }, nut('currentColor'), 'Tip');
  tip.onclick = () => (TRY ? TRY.during(take(tip)) : take(tip));
  bar = el('div', { className: 'ft', role: 'group', ariaLabel: `${g.sats} sats. ${thisOnesOn(g.on)}` }, el('span', { className: 'ft-words' }, el('b', { textContent: `${g.sats} sats` }), el('small', { textContent: thisOnesOn(g.on) })), tip);
  const taps = WATCH && $('say').querySelector('.taps');
  if (taps) taps.after(bar); else $('say').prepend(bar);
  document.body.classList.add('gifted');
  textHint();
}
async function take(b) {
  if (busy) return;
  busy = true; b.disabled = true;
  unlockAudio();
  const text = $('say-text').value.trim(); const mine = round;
  TRY?.keep(text); // a demo visitor's words are drawn here, never sent
  const flown = toss(b.querySelector('.nut'));
  let r = null; let out = {};
  try {
    r = await fetch('/api/gift', { method: 'POST', headers: { 'X-Pass': pass, ...modH(), 'Content-Type': 'application/json' }, body: JSON.stringify({ round: mine, text: TRY ? '' : text }) });
    out = await r.json().catch(() => ({}));
  } catch {}
  await flown;
  busy = false;
  if (out.tipped) {
    had.add(mine); off();
    if (WATCH) goalPlus(GIFT);
    sent();
    return say(`You tipped ${show.artist || 'the artist'} ${GIFT} sats. Cheers!`);
  }
  TRY?.keep('');
  if (r?.status === 410) { had.add(mine); off(); return say('They’ve all gone.'); }
  b.disabled = false;
  say(out.detail || 'No signal. Press again.'); // pressed again, it's still only the one
}
// The peanut goes in the glass (the goal's, on the new show page).
function toss(from) {
  const to = [...document.querySelectorAll('.gls')].find((g) => g.getBoundingClientRect().width);
  if (!to || !from.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
  const a = from.getBoundingClientRect(); const z = to.getBoundingClientRect();
  const fly = nut('#d9953a'); fly.classList.add('toss');
  Object.assign(fly.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px` });
  (document.fullscreenElement || document.body).append(fly);
  const dx = z.left + z.width / 2 - a.left - a.width / 2; const dy = z.top + z.height * .3 - a.top - a.height / 2; const up = Math.min(dy, 0) - 70;
  const run = fly.animate([{ transform: 'none' }, { transform: `translate(${dx * .5}px, ${up}px) rotate(200deg) scale(1.25)`, offset: .5, easing: 'ease-in' }, { transform: `translate(${dx}px, ${dy}px) rotate(400deg) scale(.6)`, opacity: .9 }], { duration: 850, easing: 'ease-out' });
  return Promise.race([run.finished.catch(() => {}), new Promise((ok) => setTimeout(ok, 1200))]).then(() => fly.remove());
}
