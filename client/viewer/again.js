// Finished watching (session ty01b, drawn in ty01): one last screen for everybody, on the artist's own photo. Their thanks, the replay if
// there is one, and the artist's own pinned link; the sats are on the wallet card (watch.js). While the show's still on, the same thanks
// come over Play instead, once what's left has gone. The rules: finished.js. Looks: public/watch.css (.ty, .after).
import { show, replay, replaying, door, spentHere, tippedHere, TRY } from '../viewer.js';
import { $, AS, KEEP } from './base.js';
import { el } from './nostr-sign-in.js';
import { replayWords } from './who.js';
import { cameIn, thanksFor, pictureIs, amberIs, WITHIN_FULL } from './finished.js';
import { KEEPS, nightKey, markSaw, sawOn } from '../left.js';
import { addFor, walletHolds, endedIs, restIs, choose, wordIs } from './watch.js';
import { play, letGo, playing } from './player.js';
import { cover } from './layout.js';

const b = document.body;
const NARROW = matchMedia('(max-width: 759px)');
let over = false; let box = null; let was = ''; let shown = false; let turned = false; let again_ = 0;

// This browser has watched tonight: kept, for whoever opens the page again afterwards.
export function saw() { if (!TRY) markSaw(KEEP, nightKey(show)); }
const watched = () => KEEPS.some((keep) => sawOn(keep, nightKey(show))) || spentHere > 0 || tippedHere > 0;
export const thanks = () => { const came = cameIn({ as: AS, door, checks: !!show.door?.on }); return thanksFor({ came, watched: watched() || !!TRY }); };

const mine = () => !!(replay?.free || replay?.bought || door.ticket);
// on: the night's over (viewer.js render).
export function again(on) {
  over = on;
  b.classList.toggle('after', on);
  const talk = on && replaying() && mine(); // the comments, left to read by whoever the replay is for
  b.classList.toggle('after-talk', talk);
  endedIs(on, !(replaying() && !mine()));
  if (on) document.querySelector('.chat-head').textContent = 'The chat';
  pinSpot(on, talk);
  wordIs();
}
// Drawn again whenever what's left, or what's being paid for, changes. Only ever asked by watch.js wordIs, which puts the words under Play:
// asked from anywhere else, the thanks would be due and nobody would say them.
export function finish() {
  const rest = restIs();
  const is = pictureIs({ closed: over, playing, shown, ...rest });
  shown = is === 'end';
  b.classList.toggle('ty-end', shown);
  b.classList.toggle('ty-wait', is === 'wait');
  if (shown || is === 'wait') $('player').style.backgroundImage = cover ? `url("${cover}")` : 'none'; // the artist's own photo, not the film it stopped on
  clearTimeout(again_);
  if (is === 'wait' || (is === 'stopped' && rest.done)) again_ = setTimeout(wordIs, 1000); // answered soon, one way or the other, and nothing else may say so
  if (!over && box) { box.remove(); box = null; was = ''; turned = false; }
  if (shown) last(rest);
  return is;
}
function last(rest) {
  const seen = thanks() !== 'Ended';
  const words = replayWords({ replay, mine: mine(), seen, artist: show.artist });
  const now = JSON.stringify([thanks(), words]);
  if (now !== was) {
    was = now;
    const press = words?.press && el('button', { type: 'button', className: 'btn' }, words.press, ...(words.cost ? [el('span', { textContent: words.cost })] : []));
    // Not enough: Add sats, over the picture, and it plays by itself once they're in. The press was the yes.
    if (press) press.onclick = () => { if (mine() || walletHolds(replay.price)) return play(); letGo(); addFor(replay.price, seen); };
    box?.remove();
    box = el('div', { className: 'ty' }, el('b', { textContent: thanks() }), el('p', { className: 'ty-who', textContent: show.artist }),
      ...(words ? [el('div', { className: 'ty-re' }, ...(press ? [press] : []), el('small', { textContent: words.small }))] : []),
      el('p', { className: 'ty-kept' }, ...WITHIN_FULL.map((textContent) => el('span', { textContent }))));
    $('player').append(box);
  }
  box.querySelector('.btn')?.classList.toggle('primary', amberIs({ ...rest, sats: rest.here }) === 'watch');
  box.querySelector('.ty-kept').hidden = !rest.sats;
  // A phone opens the tab with something in it, once: what they press after that is theirs.
  if (!turned && NARROW.matches && !b.classList.contains('after-talk')) choose('wallet'); // no comments, so no tabs: what's under the picture is the wallet's
  if (!turned && rest.known && NARROW.matches) { turned = true; if (b.classList.contains('after-talk')) choose(rest.sats ? 'wallet' : 'chat'); }
}
// The artist's own link stays up: straight under their name, or on top of the comments where they stay on a laptop.
let spot = null;
function pinSpot(on = over, talk = b.classList.contains('after-talk')) {
  const pin = $('pin'); const out = on && (!talk || NARROW.matches);
  if (!spot) { spot = document.createComment('pin'); pin.before(spot); }
  if (out === pin.classList.contains('ty-pin')) return;
  pin.classList.toggle('ty-pin', out);
  if (out) document.querySelector('.w-who').after(pin); else spot.after(pin);
}
NARROW.addEventListener('change', () => { if (over) { pinSpot(); wordIs(); } });
