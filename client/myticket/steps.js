// Your ticket's questions: which are answered, and what comes next. Five, or six with people at home: the room's price, then theirs
// (or01c). No page in here, so the tests can read it.
import { ukTime } from '../ticketview.js';
import { sellsMinutes, sellsWhole } from '../ways.js';
import { mayCost, asTyped } from './money.js';

export const ORDER = ['who', 'name', 'when', 'price', 'home', 'pic'];
const streamed = (s) => s.kind === 'both' || s.kind === 'home';
export const orderOf = (s) => ORDER.filter((q) => (q === 'price' ? s.kind !== 'home' : q === 'home' ? streamed(s) : true));
export const kindOf = (show) => (!show.ticket?.on ? 'home' : show.stream?.mode !== 'off' ? 'both' : 'room');
export const today = () => ukTime().slice(0, 10);

// What a night saved earlier has answered: the page's own list, or (one from Plan gig) what its boxes hold.
export function saidOf({ show, updated, making, pictures = {} }) {
  if (making?.said) return making.said;
  if (!updated) return [];
  const { ticket = {}, stream = {}, online = {} } = show, kind = kindOf(show);
  const has = { who: true, name: !!show.artist, when: !!(show.date && (show.venue || kind === 'home')), price: !!(ticket.free || ticket.fiat || ticket.price),
    home: stream.mode === 'free' || ((sellsWhole(show) || sellsMinutes(show)) && (!sellsWhole(show) || !!(online.fiat || online.price)) && (!sellsMinutes(show) || !!stream.perMinute)), pic: Object.values(pictures).some(Boolean) || !!making?.open };
  return orderOf({ kind }).filter((q) => has[q]);
}
// The page's own copy of the night, as it's typed. '' and null: not answered yet. room, home: pounds, as typed; roomSats, homeSats: a
// price from Plan gig in sats alone. pay: 'free' | 'paid', watching at home; whole, minutes: the two ways to; again: Watch again. was: the prices
// as they're saved, which may be any.
export function stateOf(info) {
  const { show, pictures = {} } = info, { ticket, stream = {}, online = {}, replay = {} } = show;
  const said = saidOf(info), answered = said.includes('home') || !!online.fiat || !!online.price || !!stream.perMinute;
  const room = asTyped(ticket.fiat), home = asTyped(online.fiat);
  return {
    said, kind: said.includes('who') ? kindOf(show) : '', what: show.meetup ? 'event' : 'gig', name: show.artist, expect: show.description, over18: show.age === 18,
    date: show.date, time: show.streams || '20:00', doors: show.doors, ends: show.lastOrders, place: show.venue, town: show.town, post: show.postcode, cap: show.capacity ? String(show.capacity) : '',
    free: ticket.free ? true : ticket.fiat || ticket.price || (said.includes('price') && ticket.on !== false) ? false : null, room, roomSats: room ? 0 : ticket.price || 0, // typed, and the page shut before Next: still there
    pay: stream.mode === 'free' ? 'free' : (stream.mode === 'ticket' || stream.mode === 'pay') && answered ? 'paid' : '', whole: sellsMinutes(show) ? sellsWhole(show) : true, minutes: sellsMinutes(show),
    home, homeSats: home ? 0 : online.price || 0, each: stream.perMinute ? String(stream.perMinute) : '', again: replay.mode === 'on',
    refunds: info.refunds?.mode === 'until' ? String(info.refunds.days) : 'none', was: { room, home },
    pic: pictures.phone || pictures.laptop ? 'photo' : pictures.logo ? 'logo' : '',
  };
}
// As the server's own rule (shows.js, doors.late): doors at 11pm for a start past midnight are fine.
export const doorsLate = (s) => !!(s.doors && s.time && s.doors > s.time && !(s.doors >= '18:00' && s.time < '06:00'));
const costs = (v, was, sats) => (v === '' ? !!sats : v === was || mayCost(v));
export const isNothing = (v) => String(v).trim() !== '' && Number(String(v).replace(',', '.')) === 0; // £0
export const OK = {
  who: (s) => !!s.kind,
  name: (s) => !!s.name.trim(),
  when: (s) => !!(s.date && s.date >= today() && s.time && (s.kind === 'home' || s.place.trim()) && (!streamed(s) || (s.ends && s.ends !== s.time)) && !doorsLate(s)), // streamed: when it ends, which Watch again's price goes by
  price: (s) => (s.kind === 'room' && (s.free === true || (s.free === false && isNothing(s.room)))) || ((s.kind === 'both' || s.free === false) && costs(s.room, s.was?.room, s.roomSats)), // a free room beside a stream: fr02
  home: (s) => s.pay === 'free' || (s.pay === 'paid' && (s.whole || s.minutes) && (!s.whole || costs(s.home, s.was?.home, s.homeSats)) && (!s.minutes || Number(s.each) >= 1)),
  pic: () => true, // it can wait
};
export const paidFor = (s) => s.kind === 'both' || (s.kind === 'room' && s.free === false) || (s.kind === 'home' && s.pay === 'paid'); // somebody pays something: Put it on sale
// Where the page opens: 'start', a question, or 'made' (all of them there).
export function nextOf(s) {
  if (!s.said.length) return 'start';
  return orderOf(s).find((k) => !s.said.includes(k) || !OK[k](s)) || 'made';
}
// What the server's told, a part at a time (server/myticket.js). Prices in pounds, and never sats but for a minute's. Back to the room:
// free again, if it was.
const watch = (s) => (s.pay ? { watch: { pay: s.pay, whole: s.whole, pounds: s.home, minutes: s.minutes, each: s.each, again: s.again } } : {});
export const FIELDS = {
  kind: (s) => ({ kind: s.kind, ...(s.kind === 'room' && s.free !== null ? { free: s.free } : {}) }), free: (s) => (s.free === null ? {} : { free: s.free }), room: (s) => (s.free === false || s.kind === 'both' ? { free: false, pounds: s.room } : {}),
  pay: watch, whole: watch, home: watch, minutes: watch, each: watch, again: watch, refunds: (s) => ({ refunds: s.refunds === 'none' ? { mode: 'none' } : { mode: 'until', days: Number(s.refunds) } }),
  name: (s) => ({ artist: s.name }), what: (s) => ({ meetup: s.what === 'event' }),
  expect: (s) => ({ description: s.expect }), over18: (s) => ({ age: s.over18 ? 18 : null }), date: (s) => ({ date: s.date, streams: s.time }), time: (s) => ({ streams: s.time }),
  doors: (s) => ({ doors: s.doors }), ends: (s) => ({ lastOrders: s.ends }), place: (s) => ({ venue: s.place }), town: (s) => ({ town: s.town }), post: (s) => ({ postcode: s.post }), cap: (s) => ({ capacity: s.cap }),
};
export const daysTo = (date, from = today()) => Math.round((Date.parse(`${date}T12:00Z`) - Date.parse(`${from}T12:00Z`)) / 86_400_000);
