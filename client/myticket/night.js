// Once the ticket's out (up01b): what the page says each day, and which button is amber. No page in here, so the tests can
// read it. A number always says of what, and a meetup is never a night, a gig or tonight. Nothing here says the doors are
// open: that's only ever somebody's press.
import { clock } from '../ticketview.js';
import { daysTo } from './steps.js';

const tickets = (n) => `${n} ticket${n === 1 ? '' : 's'}`;
// A free one's taken, one with a price is sold (Rajesh, 2 Jan).
export const ticketsOf = (n, cap, went = 'taken') => `${cap ? `${n} of ` : ''}${tickets(cap || n)} ${went}`;
export const isEvent = (S) => S.what === 'event';
// S: the page's own copy (steps.js). doors: '' until somebody's pressed Open the doors. here: this phone scans the tickets.
// atHome: tickets to watch online (or01c). Only at home there are no doors, and by the minute alone no ticket to count.
// amber and second: 'copy', 'poster', 'door' (set up a door phone), 'open' (the doors), 'scan', 'show', 'next' (plan it), 'takings'.
export function nightOf({ S, taken, atHome = 0, came = 0, door, doors = '', here = false, fresh = false, over = false }) {
  const room = S.kind !== 'home', free = S.kind === 'room' && S.free === true, minutes = !room && S.pay === 'paid' && !S.whole;
  const cap = room ? Number(S.cap) || 0 : 0, n = room ? taken : atHome, full = !!cap && taken >= cap, days = daysTo(S.date), today = days <= 0, eve = days === 1, event = isEvent(S), went = free ? 'taken' : 'sold';
  const more = (words) => (room && atHome ? `${atHome} ${words}` : ''), say = (...list) => list.filter(Boolean).join(' ');
  if (over) return { amber: free ? 'next' : 'takings', second: '', lab: '', top: '', head: event ? 'That’s your event' : 'That’s your night', say: say(room && came ? (taken ? `${came} came, of ${tickets(taken)}.` : `${came} came.`) : n ? `${ticketsOf(n, 0, went)}.` : '', more('had a ticket to watch online.')) }; // not free: its money's settled first, on Takings
  const [amber, second] = today ? [!room || doors ? (here && room ? 'scan' : 'show') : 'open', 'copy'] : (eve || full) && room && !door.any ? ['door', 'copy'] : ['copy', 'poster'];
  const top = days > 1 ? (fresh ? '' : `${days} days to go`) : eve ? 'Tomorrow' : `${event ? 'Today' : 'Tonight'}, ${room && S.doors ? `doors ${clock(S.doors)}` : clock(S.time)}`;
  const home = more('more will watch online.');
  const [head, words] = full ? ['Sold out', say(taken === 1 ? `1 ticket ${went}.` : `All ${tickets(taken)} ${went}.`, home)] : n ? [ticketsOf(n, cap, went), home]
    : minutes ? ['Send your link', 'They pay as they watch.'] : amber === 'copy' ? ['Send your link', home || 'Nobody has a ticket yet.'] : ['Nobody has a ticket yet', home];
  return { amber, second, top, head, say: words, lab: event ? 'Before the day' : 'Before the night' };
}
