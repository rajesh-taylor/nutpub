// What the phone on Your ticket shows, and when (up01b; drawn in up01): what the ticket link opens until the day before; then
// what a guest shows at the door; after, that ticket torn, with how many came. Built from the page's own copy, so what's typed
// is there before it's saved (steps.js stateOf). No page in here, so the tests can read it.
import { daysTo, today } from './steps.js';

const KIND = { // as server/myticket.js has them, with a price that's only there to draw round: the frame says £
  room: { ticket: { on: true, free: true }, stream: { mode: 'off' } },
  both: { ticket: { on: true, free: false, price: 1000, fiat: 1 }, stream: { mode: 'ticket' }, online: { price: 1000, fiat: 1 } },
  home: { ticket: { on: false, free: false }, stream: { mode: 'ticket' }, online: { price: 1000, fiat: 1 } },
};
// The night it's on: 'open' (days to go, or no date), 'eve', 'day', 'after'.
export const stageOf = ({ view, S }) => { if (view === 'after') return 'after'; const n = daysTo(S.date); return !S.date || n > 1 ? 'open' : n === 1 ? 'eve' : 'day'; };

// The words over it: which of the guest's two pages it is. None while it's being made, nor after.
export const capOf = ({ view, S }) => (view === 'made' ? 'What your link opens' : view !== 'sale' ? '' : stageOf({ view, S }) === 'open' ? 'What your link opens' : 'What they show at the door');

// view: Your ticket's own screen. draft: not out yet. Out: v (what's shown), show and its pictures, blank (parts not answered,
// said faintly), hole (an empty box where the picture goes, only while the questions are asked), live (its parts can be pressed).
export function guestOf({ S, info, view, draft, taken = 0, came = 0 }) {
  const making = ['start', 'q', 'made'].includes(view); const stage = making || view === 'off' ? 'open' : stageOf({ view, S });
  const kind = KIND[S.kind] || KIND.room; const was = info.show;
  const show = {
    artist: S.name.trim(), meetup: S.what === 'event', description: S.expect, age: S.over18 ? 18 : null,
    date: S.date || today(), streams: S.time, doors: S.doors, lastOrders: S.ends, // no date yet: any one does, the frame says The date
    venue: S.kind === 'home' ? '' : S.place.trim(), town: S.town, postcode: S.post, capacity: Number(S.cap) || null, poster: was.poster,
    ticket: { ...was.ticket, ...kind.ticket }, stream: { ...was.stream, ...kind.stream }, online: { ...was.online, ...kind.online }, door: { ...was.door, on: true },
  };
  const blank = [
    !S.kind && 'who', !S.name.trim() && 'name', !S.date && 'date', S.kind !== 'home' && !S.place.trim() && 'place',
    (S.kind && S.kind !== 'room' ? true : S.free !== true) && 'price',
  ].filter(Boolean);
  const pictures = info.pictures || {}; const bare = !Object.values(pictures).some(Boolean);
  return {
    v: stage === 'after' ? 'torn' : stage === 'open' ? 'before' : 'after', show, blank, pictures, colours: info.colours || null, bare,
    testMoney: !!info.mint?.test && !show.ticket.free, // the Demo mark: with a price only, as the server has it
    called: making ? null : info.called || null, hole: bare && ['start', 'q'].includes(view) && !!draft, live: ['made', 'sale'].includes(view), taken, came,
    full: !making && !!show.capacity && taken >= show.capacity,
  };
}
