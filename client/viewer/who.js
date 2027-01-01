// Who the new show page is for (session sp01), as rules alone: no page and no server in here, so test/show-page.test.js runs them.
// Somebody with a ticket, to the room or to watch online, never pays by the minute; nor does a mod.
import { clock, dayLong } from '../ticketview.js';
import { sellsBoth, sellsWhole } from '../ways.js';

export const byTheMinute = ({ show, ticket, mod }) => show.stream.mode === 'pay' && !ticket && !mod;

// Whether it's worth asking about this browser's other pass (the room's and watching online's are two).
export const otherCounts = ({ as, show, ticket, mod }) => !ticket && !mod && (as === 'home' ? ['ticket', 'pay'].includes(show.stream.mode) : sellsWhole(show));

// The page they belong on: 'ticket', 'room' (the gig's plain link), 'home' (watching online), or '' for here.
// Once the night's over, the goodbye, the replay and what's left are on the side they watched from: here, there: what this browser has on
// this side and on the other (left.js stakeIn). Sats first, then the ticket (its replay is free), then having watched.
// stage: the server's word. other: this browser's other pass holds a ticket. framed: Show Time's and the Mod page's pictures of it.
export function whereTo({ as, show, stage, live, today, ticket, other, mod, framed, here = 0, there = 0 }) {
  if (stage === 'closed') {
    if (ticket || mod || framed || show.stream.mode === 'off' || (as === 'home' && !show.ticket.on)) return '';
    return there > here || (other && here < 2) ? (as === 'home' ? 'room' : 'home') : '';
  }
  if (ticket) return !framed && stage === 'doors' && !live && show.date && show.date !== today ? 'ticket' : ''; // bought ahead: the ticket is the page until the day
  if (mod) return '';
  const both = sellsBoth(show); // two prices to choose from (ww01): they come first, and By the minute opens this page once it's on
  if (as === 'home') return other ? 'room' : show.stream.mode === 'ticket' || (both && stage === 'doors') ? 'ticket' : '';
  if (both && !other) return 'ticket';
  if (other || (stage !== 'doors' && ['free', 'pay'].includes(show.stream.mode))) return 'home'; // nothing to buy first: it plays at once
  return show.ticket.on ? 'ticket' : '';
}

// The words on the photo while there's nothing to play (null: there is). count: a countdown to opensAt goes in big's place.
// now: UK "YYYY-MM-DDTHH:MM". opened: its time has come, or the artist pressed Start show.
// dropped: the stream was on, on this page, and isn't: no word on the picture (the line under it says so), and no Play (sp01b).
export function waitingWords({ as, show, stage, opened, live, now, opensAt, venue, dropped = false }) {
  const off = show.stream.mode === 'off';
  if (off && stage === 'on') return { big: 'On stage now', small: venue ? `At ${venue} only.` : 'At the venue only.' };
  if (!off && live) return null;
  if (dropped) return {};
  if (as !== 'home' && stage === 'on') return { big: 'On stage now', small: '' }; // streamed too, and the stream isn't in yet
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

// ---- After End night, with a replay (again.js): the button's words and the line beside it.
const pounds = (pence) => `£${(pence / 100).toFixed(2).replace(/\.00$/, '')}`;
// mine: a ticket's, or paid for. seen: they watched the show. Its last day is the UK's. r.price, r.pence: what's left to pay, as the
// minutes come off it (ty01b). r.through: how many times through they've been: the limit is twice, and only said after the first.
export function replayWords({ replay: r, mine, seen = true, artist = '' }) {
  if (!r) return null;
  if (r.state !== 'on') return { small: r.state === 'deleted' ? `${artist || 'The artist'} took the replay down.` : 'The replay has gone.' };
  if (mine && r.through >= 2) return { mine: true, small: 'You’ve watched it twice through.' };
  const day = new Date(r.until).toLocaleDateString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'long' });
  const until = `Until ${day}`;
  const press = seen ? 'Watch it again' : 'Watch it';
  return mine ? { mine: true, press, cost: '', small: r.through ? `Once more, until ${day}.` : until } : { press, cost: ` · ${r.price.toLocaleString('en-GB')} sats${r.pence ? ` · ${pounds(r.pence)}` : ''}`, small: `${until}. No refunds.` };
}
// The gig's plain link, opened afterwards by somebody with sats left on this side: what they paid to watch is on the other (ty01b). a, b: the
// replay as this side's pass and the other's have it. Is the other's the one to go by? It's theirs there, or there's less left to pay.
const theirs = (r) => !!(r.free || r.bought);
export const lendsTo = (a, b) => a?.state === 'on' && b?.state === 'on' && !theirs(a) && (theirs(b) || b.price < a.price);
