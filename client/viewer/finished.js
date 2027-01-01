// Finished watching (session ty01b, drawn in ty01), as rules alone: no page and no server in here, so test/finished.test.js runs them.
// One last screen for everybody. Only three things change it, never how they paid: were they there, are any sats left, is there a replay.

// came: in the room, by the door's word where it checks tickets. watched: this browser has played it, paid for it or tipped.
export const cameIn = ({ as, door = {}, checks }) => as === 'room' && !!door.ticket && door.ticketKind === 'room' && (!checks || !!door.checkedAt);
export const thanksFor = ({ came, watched }) => (came ? 'Thanks for coming' : watched ? 'Thanks for watching' : 'Ended');

// What's on the picture while nothing plays: 'end' the last screen; 'thanks' over Play, as the show is still on; 'stopped' how it
// stopped; 'wait' the night's over and somebody is still paying; '' nothing.
// how: as watch.js stopIs has it, null while it plays ('through': a replay came to its own end). half: a replay stopped halfway. sats: some are left, or on their way out.
// done: 'moved', 'tipped', or 'out' (they ran out, and Add sats was closed). enough: there's enough to go on. paying: something's
// still being paid for. shown: the last screen is there already, so a tip from it doesn't take it away.
export function pictureIs({ closed, playing = false, how = null, half = false, sats = false, done = '', enough = false, paying = false, shown = false }) {
  if (playing) return '';
  if (closed) return half && how && how !== 'through' ? 'stopped' : shown || !paying ? 'end' : 'wait';
  if (!how) return '';
  if (how === 'stopping' || paying || !done) return 'stopped';
  return (done === 'out' ? enough : sats) ? 'stopped' : 'thanks';
}

// Still paying. minute: ten seconds or a minute on its way. tip: 'giving' (its five seconds) or 'going'. card: a card tip pressed.
// adding: Add sats is open, or closed with a payment out. kept: payments written down and not answered yet (paying.js), the whole
// show's from the ticket page in another tab among them. The artist's own never go by themselves, so they hold nobody up.
const FANS = ['minute', 'piece', 'ticket', 'tip', 'replay'];
export const stillPaying = ({ minute = false, tip = '', card = false, adding = false, kept = [] }) => !!(minute || tip === 'giving' || tip === 'going' || card || adding || kept.some((e) => FANS.includes(e.what)));

// What the wallet card says under the amount. sats: some can be moved. note: some are on their way out.
export const WITHIN = 'Move them within 7 days.';
export const PRIVATE = 'For private browser windows, move them now before closing the window.';
export const KEPT = 'You have sats left in the browser. Open this link again within 7 days to move them.'; // the big screen's: nobody can press there
export const WITHIN_FULL = [KEPT, PRIVATE];
export const YOURS = 'These sats are yours.';
export const SHY = 'You have sats left.';
export const cardSays = ({ over, sats, note = false, shy = false }) => (shy && (sats || note) ? { line: SHY } : over && (sats || note) ? { line: '', seven: [WITHIN, PRIVATE] } : { line: sats ? YOURS : '' });
// The card is there, empty too, all through the show. Afterwards only for somebody who had sats tonight.
export const cardIs = ({ over, sats, note = false, had }) => !over || !!(sats || note || had);

// Amber: moving the sats, else Watch it again, else nothing.
export const amberIs = ({ sats, note = false, shy = false }) => (shy && (sats || note) ? '' : sats ? 'move' : note ? '' : 'watch');
