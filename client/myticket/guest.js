// What the phone on Your ticket shows, and when (up01b; drawn in up01): what the ticket link opens until the day before; then
// what a guest shows at the door; after, that ticket torn, with how many came. Built from the page's own copy, so what's typed
// is there before it's saved (steps.js stateOf). No page in here, so the tests can read it.
import { daysTo, today, isNothing, OK } from './steps.js';
import { penceOf } from './money.js';
import { satsFrom } from '../../server/money.js';

// The prices as they're typed. One that's saved keeps its own sats; a new one's are worked out as the server will (server/follow.js).
// None typed yet: one that's only there to draw round, and the frame says £ (blank).
const some = (typed, was, wasTyped, gbp) => {
  const pence = penceOf(typed);
  if ((typed === wasTyped || !pence) && was?.price && (typed !== '' || !was.fiat)) return { fiat: was.fiat, price: was.price };
  return pence ? { fiat: pence / 100, price: satsFrom(pence / 100, gbp) || 1000 } : { fiat: 1, price: 1000 };
};
const pricesOf = (S, was, gbp) => {
  const room = S.kind !== 'home', free = S.kind !== 'both' && (S.free !== false || isNothing(S.room)), paid = S.pay !== 'free', minutes = paid && S.minutes;
  return {
    ticket: { on: room, free: room && free, ...(room && !free ? some(S.room, was.ticket, S.was?.room, gbp) : { fiat: null, price: null }) },
    stream: { ...was.stream, ...(S.kind === 'both' || S.kind === 'home' ? { mode: !paid ? 'free' : minutes ? 'pay' : 'ticket', whole: minutes && S.whole, perMinute: Number(S.each) || 300 } : { mode: 'off' }) },
    online: some(S.home, was.online, S.was?.home, gbp),
  };
};
// The night it's on: 'open' (days to go, or no date), 'eve', 'day', 'after'.
export const stageOf = ({ view, S }) => { if (view === 'after') return 'after'; const n = daysTo(S.date); return !S.date || n > 1 ? 'open' : n === 1 ? 'eve' : 'day'; };

// The words over it: which of the guest's two pages it is. None while it's being made, nor after.
export const capOf = ({ view, S }) => (view === 'made' ? 'What your link opens' : view !== 'sale' ? '' : S.kind === 'home' || stageOf({ view, S }) === 'open' ? 'What your link opens' : 'What they show at the door');

// view: Your ticket's own screen. draft: not out yet. Out: v (what's shown), show and its pictures, blank (parts not answered,
// said faintly), hole (an empty box where the picture goes, only while the questions are asked), live (its parts can be pressed).
// gbp: what a bitcoin costs, for the sats beside a price that isn't saved yet.
export function guestOf({ S, info, view, draft, taken = 0, came = 0, gbp = 0 }) {
  const making = ['start', 'q', 'made'].includes(view); const stage = making || view === 'off' ? 'open' : stageOf({ view, S });
  const was = info.show; const streamed = S.kind === 'both' || S.kind === 'home';
  const show = {
    artist: S.name.trim(), meetup: S.what === 'event', description: S.expect, age: S.over18 ? 18 : null,
    date: S.date || today(), streams: S.time, doors: S.doors, lastOrders: S.ends, // no date yet: any one does, the frame says The date
    venue: S.kind === 'home' ? '' : S.place.trim(), town: S.town, postcode: S.post, capacity: Number(S.cap) || null, poster: was.poster,
    ...pricesOf(S, was, gbp), replay: { ...was.replay, mode: streamed && S.pay === 'paid' && S.again ? 'on' : 'off' }, door: { ...was.door, on: true },
  };
  const blank = [
    !S.kind && 'who', !S.name.trim() && 'name', !S.date && 'date', S.kind !== 'home' && !S.place.trim() && 'place',
    S.kind !== 'home' && !OK.price({ ...S, kind: S.kind || 'room' }) && 'price', streamed && !OK.home(S) && 'home',
  ].filter(Boolean);
  const pictures = info.pictures || {}; const bare = !Object.values(pictures).some(Boolean);
  return {
    v: stage === 'open' || S.kind === 'home' ? 'before' : stage === 'after' ? 'torn' : 'after', show, blank, pictures, colours: info.colours || null, bare,
    refunds: S.refunds === 'none' ? { mode: 'none' } : { mode: 'until', days: Number(S.refunds) }, // the line under the two pays, as it's picked
    testMoney: !!info.mint?.test && !(show.ticket.free && show.stream.mode === 'off'), // the Demo mark: with a price only, as the server has it
    called: making ? null : info.called || null, hole: bare && ['start', 'q'].includes(view) && !!draft, live: ['made', 'sale'].includes(view), taken, came,
    full: !making && !!show.capacity && taken >= show.capacity,
  };
}
