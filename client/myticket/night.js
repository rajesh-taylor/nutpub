// Once the ticket's out (up01b): what the page says each day, and which button is amber. No page in here, so the tests can
// read it. A number always says of what, and a meetup is never a night, a gig or tonight. Nothing here says the doors are
// open: that's only ever somebody's press.
import { clock } from '../ticketview.js';
import { daysTo } from './steps.js';

const tickets = (n) => `${n} ticket${n === 1 ? '' : 's'}`;
export const ticketsOf = (n, cap) => (cap ? `${n} of ${tickets(cap)} taken` : `${tickets(n)} taken`);
export const isEvent = (S) => S.what === 'event';
// S: the page's own copy (steps.js). doors: '' until somebody's pressed Open the doors. here: this phone scans the tickets.
// amber and second: 'copy', 'poster', 'door' (set up a door phone), 'open' (the doors), 'scan', 'show', 'next' (plan it).
export function nightOf({ S, taken, came = 0, door, doors = '', here = false, fresh = false, over = false }) {
  const cap = Number(S.cap) || 0, full = !!cap && taken >= cap, days = daysTo(S.date), today = days <= 0, eve = days === 1, event = isEvent(S);
  if (over) return { amber: 'next', second: '', lab: '', top: '', head: event ? 'That’s your event' : 'That’s your night', say: came ? (taken ? `${came} came, of ${tickets(taken)}.` : `${came} came.`) : taken ? `${ticketsOf(taken)}.` : '' };
  const [amber, second] = today ? [doors ? (here ? 'scan' : 'show') : 'open', 'copy'] : (eve || full) && !door.any ? ['door', 'copy'] : ['copy', 'poster'];
  const top = days > 1 ? (fresh ? '' : `${days} days to go`) : eve ? 'Tomorrow' : `${event ? 'Today' : 'Tonight'}, ${S.doors ? `doors ${clock(S.doors)}` : clock(S.time)}`;
  const [head, say] = full ? ['Sold out', taken === 1 ? '1 ticket taken.' : `All ${tickets(taken)} taken.`] : taken ? [ticketsOf(taken, cap), '']
    : amber === 'copy' ? ['Send your link', 'Nobody has a ticket yet.'] : ['Nobody has a ticket yet', ''];
  return { amber, second, top, head, say, lab: event ? 'Before the day' : 'Before the night' };
}
