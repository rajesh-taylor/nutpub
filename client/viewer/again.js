// After End night, with a replay (session sp01, drawn in design/sp01): the show page as it was, and on the picture what it costs or
// that it's theirs already. One press pays and plays, sats to add or not (player.js buyReplay). Gone, it says so. Looks: public/watch.css (.rp, .after).
import { show, replay, door } from '../viewer.js';
import { $ } from './base.js';
import { el } from './nostr-sign-in.js';
import { replayWords } from './who.js';
import { addFor, walletHolds, endedIs } from './watch.js';
import { play, letGo } from './player.js';

let box = null; let was = ''; let bye = null;
// on: the night's over and there's a replay, or there was one.
export function again(on) {
  const words = on ? replayWords({ replay, mine: !!(replay?.free || replay?.bought || door.ticket), artist: show.artist }) : null;
  document.body.classList.toggle('after', !!words);
  document.body.classList.toggle('after-pay', !!words?.press);
  document.body.classList.toggle('after-gone', !!words?.gone);
  endedIs(!!words, !words?.press);
  if (words) talkIs(!!words.mine);
  const now = JSON.stringify(words);
  if (now === was) return;
  was = now;
  box?.remove(); box = null;
  if (!words) return;
  const press = words.press && el('button', { type: 'button', className: 'btn primary' }, words.press, el('span', { textContent: words.cash }));
  // Not enough: Add sats, over the picture, and it plays by itself once they're in. The press was the yes.
  if (press) press.onclick = () => { if (walletHolds(replay.price)) return play(); letGo(); addFor(replay.price); };
  box = el('div', { className: `rp${words.mine ? ' low' : ''}` }, ...[words.title && el('h2', { textContent: words.title }), press, el('p', { textContent: words.small })].filter(Boolean));
  $('player').append(box);
}
// The comments, left to read by whoever paid, and the artist's cheers where the comment box was. Nobody else gets them, so there the
// picture and the wallet have the page to themselves.
function talkIs(read) {
  document.body.classList.toggle('after-talk', read);
  if (!bye) {
    bye = el('p', { className: 'w-bye' }, 'Cheers for coming!', el('b', { textContent: show.artist }));
    document.querySelector('.w-say').after(bye);
    document.querySelector('.chat-head').textContent = 'The chat';
  }
  if (!read && document.body.dataset.tab === 'chat') document.body.dataset.tab = 'wallet'; // a phone: no tabs, the wallet under the picture
}
