// Your ticket's five questions: which are answered, and what comes next. No page in here, so the tests can read it.
import { ukTime } from '../ticketview.js';

export const ORDER = ['who', 'name', 'when', 'price', 'pic'];
export const kindOf = (show) => (!show.ticket?.on ? 'home' : show.stream?.mode !== 'off' ? 'both' : 'room');
export const today = () => ukTime().slice(0, 10);

// What a night saved earlier has answered: the page's own list, or (a free one begun on Plan gig) what its boxes hold.
export function saidOf({ show, updated, making, pictures = {} }) {
  if (making?.said) return making.said;
  if (!updated) return [];
  const has = { who: true, name: !!show.artist, when: !!(show.date && show.venue), price: !!show.ticket?.free, pic: Object.values(pictures).some(Boolean) || !!making?.open };
  return ORDER.filter((q) => has[q]);
}
// The page's own copy of the night, as it's typed. '' and null: not answered yet.
export function stateOf(info) {
  const { show, pictures = {} } = info;
  const said = saidOf(info);
  return {
    said, kind: said.includes('who') ? kindOf(show) : '', what: show.meetup ? 'event' : 'gig', name: show.artist, expect: show.description, over18: show.age === 18,
    date: show.date, time: show.streams || '20:00', doors: show.doors, ends: show.lastOrders, place: show.venue, town: show.town, post: show.postcode, cap: show.capacity ? String(show.capacity) : '',
    free: said.includes('price') || show.ticket.free ? show.ticket.free : null, pic: pictures.phone || pictures.laptop ? 'photo' : pictures.logo ? 'logo' : '',
  };
}
// As the server's own rule (shows.js, doors.late): doors at 11pm for a start past midnight are fine.
export const doorsLate = (s) => !!(s.doors && s.time && s.doors > s.time && !(s.doors >= '18:00' && s.time < '06:00'));
export const OK = {
  who: (s) => !!s.kind,
  name: (s) => !!s.name.trim(),
  when: (s) => !!(s.date && s.date >= today() && s.time && (s.kind === 'home' || s.place.trim()) && !doorsLate(s)),
  price: (s) => s.kind === 'room' && s.free !== null,
  pic: () => true, // it can wait
};
export const priced = (s) => (s.kind && s.kind !== 'room') || s.free === false; // goes on, on Plan gig
// Where the page opens: 'start', a question, or 'made' (all five there).
export function nextOf(s) {
  if (!s.said.length) return 'start';
  const q = ORDER.find((k) => !s.said.includes(k) || !OK[k](s) || (k === 'price' && priced(s)));
  return q || 'made';
}
// What the server's told, a part at a time. Back to the room: free again, if it was.
export const FIELDS = {
  kind: (s) => ({ kind: s.kind, ...(s.kind === 'room' && s.free !== null ? { free: s.free } : {}) }), free: (s) => (s.free === null ? {} : { free: s.free }), name: (s) => ({ artist: s.name }), what: (s) => ({ meetup: s.what === 'event' }),
  expect: (s) => ({ description: s.expect }), over18: (s) => ({ age: s.over18 ? 18 : null }), date: (s) => ({ date: s.date, streams: s.time }), time: (s) => ({ streams: s.time }),
  doors: (s) => ({ doors: s.doors }), ends: (s) => ({ lastOrders: s.ends }), place: (s) => ({ venue: s.place }), town: (s) => ({ town: s.town }), post: (s) => ({ postcode: s.post }), cap: (s) => ({ capacity: s.cap }),
};
export const daysTo = (date, from = today()) => Math.round((Date.parse(`${date}T12:00Z`) - Date.parse(`${from}T12:00Z`)) / 86_400_000);
