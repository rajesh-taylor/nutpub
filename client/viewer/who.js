// Who the new show page is for (session sp01), as rules alone: no page and no server in here, so test/show-page.test.js runs them.
// Somebody with a ticket, to the room or to watch online, never pays by the minute; nor does a mod.
import { clock, dayLong } from '../ticketview.js';

export const byTheMinute = ({ show, ticket, mod }) => show.stream.mode === 'pay' && !ticket && !mod;

// Whether it's worth asking about this browser's other pass (the room's and watching online's are two).
export const otherCounts = ({ as, show, ticket, mod }) => !ticket && !mod && (as === 'home' ? ['ticket', 'pay'].includes(show.stream.mode) : show.stream.mode === 'ticket');

// The page they belong on: 'ticket', 'room' (the gig's plain link), 'home' (watching online), or '' for here.
// stage: the server's word. other: this browser's other pass holds a ticket. framed: Show Time's and the Mod page's pictures of it.
export function whereTo({ as, show, stage, live, today, ticket, other, mod, framed }) {
  if (stage === 'closed') return ''; // the goodbye and the replay are here
  if (ticket) return !framed && stage === 'doors' && !live && show.date && show.date !== today ? 'ticket' : ''; // bought ahead: the ticket is the page until the day
  if (mod) return '';
  if (as === 'home') return other ? 'room' : show.stream.mode === 'ticket' ? 'ticket' : '';
  if (other || (stage !== 'doors' && ['free', 'pay'].includes(show.stream.mode))) return 'home'; // nothing to buy first: it plays at once
  return show.ticket.on ? 'ticket' : '';
}

// The words on the photo while there's nothing to play (null: there is). count: a countdown to opensAt goes in big's place.
// now: UK "YYYY-MM-DDTHH:MM". opened: its time has come, or the artist pressed Start show.
export function waitingWords({ as, show, stage, opened, live, now, opensAt, venue }) {
  const off = show.stream.mode === 'off';
  if (off && stage === 'on') return { big: 'On stage now', small: venue ? `At ${venue} only.` : 'At the venue only.' };
  if (!off && live) return null;
  if (as === 'home' && !off) return opensAt && !opened ? { count: true } : { big: opensAt ? 'Starting now' : 'Starting soon', small: '' };
  if (opened || !show.streams) return { big: 'Starting soon', small: '' };
  const today = !show.date || show.date === now.slice(0, 10);
  return { big: `Starts ${clock(show.streams)}`, small: !today ? dayLong(show.date) : !show.doors || show.doors >= show.streams ? '' : now.slice(11) >= show.doors ? 'Doors are open.' : `Doors ${clock(show.doors)}.` };
}
// The countdown's figures: days, hours and minutes, then hours, minutes and seconds, then the last two.
export function countParts(left) {
  const t = Math.max(0, Math.ceil(left));
  const [d, h, m, s] = [Math.floor(t / 86400), Math.floor(t / 3600) % 24, Math.floor(t / 60) % 60, t % 60];
  return d ? [[d, d === 1 ? 'day' : 'days'], [h, 'h'], [m, 'm']] : h ? [[h, 'h'], [m, 'm'], [s, 's']] : [[m, 'm'], [s, 's']];
}

// A name too long for one line beside its place gets lines of its own (watch.css .w-who.long; the server draws it so too).
export const longName = (name) => String(name || '').length > 18;
