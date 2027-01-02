// Your ticket (/my-ticket, or01b; drawn in ap01): a gig made there, a part at a time. kv 'making' says where it stands:
//   { said: [...] }  being made: the questions answered so far. No ticket is given until it's opened (shows.js notOpen)
//   { open: true }   the artist pressed Get my link, or Put it on sale
//   nothing          a gig from Plan gig: on sale once its boxes are full, as it always was
// Any night opens here since or01c (drawn in or01c): the room, people at home or both, free or at a price. A price comes in pounds, and its
// sats are worked out here (follow.js), never taken from the page. What isn't asked about here is left as Plan gig had it.
import { kv, run, stageDb } from './db.js';
import { json, body, now } from './http.js';
import { currentShow, saveShow, notOpen, calledOff, gigOver, ticketsOut, nextGig, replayPrice, replayMinPence } from './shows.js';
import { reprice, noSats, NO_RATE } from './follow.js';
import { saveRefunds, refundsInfo } from './refunds.js';
import { artistKey } from './takings.js';
import { plansFor } from './plans.js';
import { isFree } from '../client/ticketview.js';
import { sellsBoth, sellsMinutes, sellsWhole } from '../client/ways.js';
import { kindOf } from '../client/myticket/steps.js';
import { penceOf } from '../client/myticket/money.js';

export const QUESTIONS = ['who', 'name', 'when', 'price', 'home', 'pic'];
const TYPED = ['artist', 'description', 'meetup', 'age', 'date', 'streams', 'doors', 'lastOrders', 'venue', 'town', 'postcode', 'capacity', 'happened', 'newDate']; // the last two: what the page was told about the old date (shows.js saveShow)
// Who it's for. People at home start with the whole show at one price, until they're asked about; a stream that's there already stays as it is.
const home = (s) => (s.stream.mode !== 'off' ? { ...s.stream, mode: sellsBoth(s) ? 'pay' : s.stream.mode } : { ...s.stream, mode: 'ticket', whole: false });
const KIND = {
  room: (s) => ({ ticket: { ...s.ticket, on: true }, stream: { ...s.stream, mode: 'off' } }),
  both: (s) => ({ ticket: { ...s.ticket, on: true, free: false }, stream: home(s) }),
  home: (s) => ({ ticket: { ...s.ticket, on: false, free: false }, stream: home(s) }),
};
// A price as it's typed, in pounds. The same one again changes nothing, so a price from Plan gig keeps its own sats; a new one follows.
const inPounds = (was, typed) => { const pence = penceOf(typed), fiat = pence && pence / 100; return fiat === was.fiat ? was : { ...was, fiat, price: null, locked: false, follows: true }; };
// Watching at home. w: { pay: 'free' | 'paid', whole, pounds, minutes, each, again }. No minute is ever given free here (Rajesh, 1 Jan): a gig
// from Plan gig that gives some goes on doing so. Watch again costs what the show does, unless Plan gig gave it a price of its own.
function watching(s, w) {
  const was = s.stream.mode, off = { ...s.replay, mode: 'off' };
  if (w.pay === 'free') return { stream: { ...s.stream, mode: 'free', whole: false }, replay: off, ...(was === 'free' ? {} : { tipWords: true }) };
  const minutes = w.minutes === true, whole = w.whole === true || !minutes, each = Number(w.each);
  return {
    stream: { ...s.stream, mode: minutes ? 'pay' : 'ticket', whole: minutes && whole, ...(minutes ? { perMinute: Number.isInteger(each) ? each : null, freeMinutes: sellsMinutes(s) ? s.stream.freeMinutes : null } : {}) },
    online: whole ? inPounds(s.online, w.pounds) : s.online,
    replay: (w.again === true) === (s.replay.mode === 'on') ? s.replay : w.again === true ? { mode: 'on', price: null, fiat: null, locked: false, follows: true } : off,
    ...(was === 'free' ? { tipWords: false } : {}),
  };
}
const answer = async (s) => ({ ...s, draft: notOpen(s), called: plansFor(s.called), refunds: await refundsInfo(), least: replayMinPence(s.show), ...(s.show.replay.mode === 'on' ? { replay: await replayPrice(s.show) } : {}) });
const whole = (s) => s.problems.every((q) => q === 'date.past');

export async function saveTicket(b = {}) {
  const was = await currentShow();
  const { show, making } = was;
  const input = structuredClone(show);
  for (const k of TYPED) if (k in b) input[k] = b[k];
  if (Object.hasOwn(KIND, b.kind) && (b.kind !== kindOf(show) || (b.kind !== 'room' && show.stream.mode === 'off'))) Object.assign(input, KIND[b.kind](input));
  if (typeof b.free === 'boolean') input.ticket = { ...input.ticket, free: b.free && input.stream.mode === 'off' }; // free in the room beside a stream: fr02
  if ('pounds' in b) input.ticket = inPounds(input.ticket, b.pounds);
  if (b.watch && input.stream.mode !== 'off') Object.assign(input, watching(input, b.watch));
  // Comments come with a stream, as on Plan gig: a gig's are on, a meetup's off until the organiser says.
  if (input.stream.mode !== 'off' && (show.stream.mode === 'off' || (show.meetup && b.meetup === false))) Object.assign(input, { comments: !input.meetup, tipWords: input.stream.mode === 'free' });
  if (typeof b.reentry === 'string') input.door = { ...input.door, reentry: b.reentry }; // going out and back in, beside who's on the door
  if (b.poster) input.poster = { ...show.poster, ...b.poster };
  // Out already: pressed here, or one from Plan gig that's giving tickets, or did until it was called off or its date went.
  // Otherwise its address still follows its name.
  const out = making ? !!making.open : !!was.updated && (!!calledOff(was) || whole(was));
  if (out && (await noSats(input, show))) throw no('no_rate', NO_RATE);
  if (!out) input.page = '';
  const said = (Array.isArray(b.said) ? b.said : making?.said || []).filter((q, i, list) => QUESTIONS.includes(q) && list.indexOf(q) === i);
  if (!out) await kv.set('making', { said }); // held before it's saved, so it's never out for a moment
  const night = await kv.get('nightStart', '');
  const next = await saveShow(input, { here: true });
  if (b.refunds) { const is = await refundsInfo(); if (is.mode !== b.refunds.mode || is.days !== b.refunds.days) await saveRefunds(b.refunds); }
  const cleared = (await kv.get('nightStart', '')) !== night; // a finished one, given a new date: this is the next one, and it isn't open yet
  // Out, and still something that can be sold: it stays out. A price half given, or no key for it to be paid to: held again until it's pressed.
  if (out && !cleared && (isFree(next.show) || (whole(next) && (await artistKey())))) return answer(next);
  if (out && !said.length) said.push(...QUESTIONS);
  await kv.set('making', { said }); // and after: a new date on a finished gig cleared it
  return answer(await currentShow());
}

const no = (code, text, extra) => Object.assign(new Error(text), { code, extra });
export async function openTickets() {
  let it = await currentShow();
  if (it.making?.open || (!it.making && it.updated && !it.problems.length)) return answer(it); // open already
  if (calledOff(it) || await gigOver(it)) throw no('over', 'This night is over.', { problems: ['date.past'] });
  it = await reprice(it);
  const { ticket, online } = it.show;
  if ((ticket.on && ticket.follows && !ticket.price) || (sellsWhole(it.show) && online.follows && !online.price)) throw no('no_rate', NO_RATE);
  if (it.problems.length) throw no('not_ready', 'Something’s still to fill in.', { problems: it.problems });
  if (!isFree(it.show) && !(await artistKey())) throw no('no_key', 'Your payments aren’t set up yet. Try again in a minute.'); // the page makes it (client/artist-key.js)
  await kv.set('making', { open: true, at: now() });
  await run("UPDATE shows SET updated = ? WHERE id = 'current'", now()); // a ticket page that's open somewhere asks again
  return answer(await currentShow());
}

// Plan the next one: the same ticket with no date, not open until it's pressed. A free night only: a priced one's money is
// Takings' to settle first.
export async function nextTicket() {
  const was = await currentShow();
  if (!isFree(was.show)) throw Object.assign(new Error('Finish this one on Takings first.'), { code: 'plan_gig' });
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
