// Your ticket (/my-ticket, or01b; drawn in ap01): a gig made there, a part at a time. kv 'making' says where it stands:
//   { said: [...] }  being made: the questions answered so far. No ticket is given until it's opened (shows.js notOpen)
//   { open: true }   the artist pressed Get my link
//   nothing          a gig from Plan gig: on sale once its boxes are full, as it always was
// Only a free night in a room opens here. A price or a stream may be picked, and goes on to Plan gig with whatever's been
// typed; no price is ever written here.
import { kv, run, stageDb } from './db.js';
import { json, body, now } from './http.js';
import { currentShow, saveShow, notOpen, calledOff, gigOver, ticketsOut, nextGig } from './shows.js';
import { plansFor } from './plans.js';
import { isFree } from '../client/ticketview.js';
import { sellsBoth } from '../client/ways.js';

export const QUESTIONS = ['who', 'name', 'when', 'price', 'pic'];
const TYPED = ['artist', 'description', 'meetup', 'age', 'date', 'streams', 'doors', 'lastOrders', 'venue', 'town', 'postcode', 'capacity', 'happened', 'newDate']; // the last two: what the page was told about the old date (shows.js saveShow)
const KIND = {
  room: (s) => ({ ticket: { ...s.ticket, on: true }, stream: { ...s.stream, mode: 'off' } }),
  // Both ways to watch, picked on Plan gig (ww01): they stay.
  both: (s) => ({ ticket: { ...s.ticket, on: true, free: false }, stream: { ...s.stream, mode: sellsBoth(s) ? 'pay' : 'ticket' } }),
  home: (s) => ({ ticket: { ...s.ticket, on: false, free: false }, stream: { ...s.stream, mode: sellsBoth(s) ? 'pay' : 'ticket' } }),
};
const answer = (s) => ({ ...s, draft: notOpen(s), called: plansFor(s.called) });

export async function saveTicket(b = {}) {
  const was = await currentShow();
  const { show, making } = was;
  // On sale from Plan gig, with a price or a stream: that page's to change.
  if (!making && was.updated && !isFree(show) && !was.problems.length) throw Object.assign(new Error('This night is on Plan gig.'), { code: 'plan_gig' });
  const input = structuredClone(show);
  for (const k of TYPED) if (k in b) input[k] = b[k];
  if (Object.hasOwn(KIND, b.kind)) Object.assign(input, KIND[b.kind](input));
  if (typeof b.free === 'boolean' && input.stream.mode === 'off') input.ticket = { ...input.ticket, free: b.free };
  if (typeof b.reentry === 'string') input.door = { ...input.door, reentry: b.reentry }; // going out and back in, beside who's on the door
  if (b.poster) input.poster = { ...show.poster, ...b.poster };
  // Out already: pressed here, or a free one from Plan gig that's giving tickets, or did until it was called off or its date
  // went. Otherwise its address still follows its name.
  const out = making ? !!making.open : isFree(show) && (!!calledOff(was) || !was.problems.some((q) => q !== 'date.past'));
  if (!out) input.page = '';
  const said = (Array.isArray(b.said) ? b.said : making?.said || []).filter((q, i, list) => QUESTIONS.includes(q) && list.indexOf(q) === i);
  if (!out) await kv.set('making', { said }); // held before it's saved, so it's never out for a moment
  const night = await kv.get('nightStart', '');
  const next = await saveShow(input, { here: true });
  const cleared = (await kv.get('nightStart', '')) !== night; // a finished one, given a new date: this is the next one, and it isn't open yet
  if (cleared && !said.length) said.push(...QUESTIONS);
  if (out && !cleared && isFree(next.show)) return answer(next);
  await kv.set('making', { said }); // and after: a new date on a finished gig cleared it
  return answer(await currentShow());
}

export async function openTickets() {
  const now_ = await currentShow();
  if (now_.making?.open || (!now_.making && isFree(now_.show) && !now_.problems.length)) return answer(now_); // open already
  if (!isFree(now_.show)) throw Object.assign(new Error('Only a free ticket for the room opens here.'), { code: 'not_free' });
  if (calledOff(now_) || await gigOver(now_)) throw Object.assign(new Error('This night is over.'), { code: 'over', extra: { problems: ['date.past'] } });
  if (now_.problems.length) throw Object.assign(new Error('Something’s still to fill in.'), { code: 'not_ready', extra: { problems: now_.problems } });
  await kv.set('making', { open: true, at: now() });
  await run("UPDATE shows SET updated = ? WHERE id = 'current'", now()); // a ticket page that's open somewhere asks again
  return answer(await currentShow());
}

// Plan the next one: the same ticket with no date, not open until it's pressed. A free night only: a priced one's money is
// Takings' to settle first.
export async function nextTicket() {
  const was = await currentShow();
  if (!isFree(was.show)) throw Object.assign(new Error('This night is on Plan gig.'), { code: 'plan_gig' });
  if (!(await gigOver(was))) throw Object.assign(new Error('This night isn’t over yet.'), { code: 'not_over' });
  return answer(await nextGig({ here: true }));
}

export function mountMyTicket(route, admin) {
  const stage = () => (stageDb().id ? null : json({ error: 'not_found' }, 404));
  const doing = (fn) => async (c) => { try { return json({ ...(await fn(c)), tickets: await ticketsOut((await currentShow()).show) }); } catch (e) { return json({ error: e.code || String(e.message || e), detail: String(e.message || e), ...e.extra }, e.code ? 409 : 400); } };
  route('PUT', '/api/admin/ticket', admin, stage, doing(async (c) => saveTicket((await body(c)) || {})));
  route('POST', '/api/admin/open', admin, stage, doing(() => openTickets()));
  route('POST', '/api/admin/next-ticket', admin, stage, doing(() => nextTicket()));
}
