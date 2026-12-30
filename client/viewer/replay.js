// The replay after End night (viewer.js): its badge and lines, and the strip at the top that says a judge's one next thing.
import { replay, replaying, door, show } from '../viewer.js';
import { $, AS, WATCH, TICKET_VIEW } from './base.js';
import { TODO, todoMark } from './judge-box.js';
import { stoppedAt } from './player.js';
import { body } from './layout.js';

// The strip at the top (gigs 1 and 2, the page of its own): the one next thing, or the way back to Show Time.
let FAN_STRIP = false; // set in replayStart()
const playAgainIn = () => Math.max(0, 10 - Math.floor((Date.now() - stoppedAt) / 1000));
// The replay's badge on the picture and its line on the closing card: free with a ticket, else the rate; or why it's gone.
function replayLines(closed) {
  const on = replaying();
  body.classList.toggle('replaying', on);
  // In the page under the picture while the replay's on (it's a screen of its own otherwise).
  if (on && !closingSpot.isConnected) { $('closing').before(closingSpot); $('when').after($('closing')); }
  if (!on && closingSpot.isConnected) closingSpot.replaceWith($('closing'));
  $('replay-badge').hidden = !on;
  if (on) $('replay-badge').textContent = `Replay · ${replay.days === 1 ? 'last day' : `${replay.days} days left`}`;
  const gone = closed && !TICKET_VIEW && replay && replay.state !== 'on';
  const line = $('replay-line');
  line.hidden = !on && !gone;
  line.classList.toggle('gone', !!gone);
  const who = show.artist?.split(' ')[0] || 'The artist';
  const until = on ? new Date(replay.until).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '';
  line.textContent = gone ? (replay.state === 'deleted' ? `${who} deleted the recording.` : 'The recording has gone. Recordings are kept for 7 days after the gig.')
    : !on ? '' : replay.free || door.ticket ? `Your ticket plays the replay free, twice through, until ${until}: press play.`
      : replay.bought ? `Your replay: watch it twice through, until ${until}. Press play.`
        // UK reg 37 (session 83): digital content keeps 14 days to cancel unless the fan agrees it starts at once.
        : `Watch the replay: ${replayPrice()}, twice through, until ${until}. Press play to pay. It starts at once, so you can’t cancel it.`;
  replayStrip();
}
const closingSpot = document.createComment('closing');
// "£4 (8,228 sats)": the artist's pounds and the sats the 402 asks for.
const replayPrice = () => `${replay.pence ? `£${(replay.pence / 100).toFixed(2).replace(/\.00$/, '')} ` : ''}(${replay.price.toLocaleString('en-GB')} sats)`.replace(/^\((.*)\)$/, '$1');
// Gig 2's judges (session 34): one line for the replay, in the fan's strip at the top.
function replayStrip() {
  if (!FAN_STRIP || !replaying() || replay.free || door.ticket) return false;
  body.classList.add('fan-strip');
  $('fan-line').hidden = false;
  $('fan-line-k').textContent = 'Judges · replay';
  $('fan-line-story').textContent = 'The night’s over, but the replay runs for 7 days.';
  $('fan-line-story').hidden = !!replay.bought;
  $('fan-line-text').textContent = replay.bought ? 'Now press Move sats out: the rest is yours. Send it to Cashu.me, then close that tab. Then back to Show Time.'
    : `Press play to watch it: ${replayPrice()}, paid once. It starts at once, so it can’t be cancelled.`;
  return true;
}
function fanStrip(items) {
  if (!FAN_STRIP || replayStrip()) return;
  body.classList.toggle('fan-strip', items.length > 0);
  $('fan-line').hidden = !items.length;
  if (!items.length) return;
  const at = items.findIndex((i) => !i.done);
  $('fan-line-k').textContent = at < 0 ? 'Judges · all done' : `Judges · ${(items.base || 0) + at + 1} of ${items.total || items.length}`;
  const next = items[at];
  $('fan-line-story').textContent = next?.story || '';
  $('fan-line-story').hidden = !next?.story;
  if (!next) $('fan-line-text').textContent = 'All done here. Go back to the Show Time tab.'; // Show Time says what's next (gig 1: the TV page first; session 45)
  else if (next.html) $('fan-line-text').innerHTML = next.html; // our own words and icon only
  else $('fan-line-text').textContent = `${next.text}.`;
}
export function replayStart() {
  FAN_STRIP = !WATCH && TODO && AS !== 'room' && top === self;
  // A step's own button in the strip (gig 2's Seen it): ticks that step.
  $('fan-line').addEventListener('click', (e) => { const k = e.target.closest('[data-todo]')?.dataset.todo; if (k) todoMark(k); });
}

export { playAgainIn, replayLines, fanStrip };
