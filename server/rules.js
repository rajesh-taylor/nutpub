// The rules of the night, with no server in them: given the facts, the answer. Whoever asks reads the facts first (door.js,
// door-phones.js, tickets.js, bar.js, messages.js, night.js), so a test can try each rule thousands of times
// (test/rules.test.js). Three things are never decided here: one ticket, one entry; the last place in the room; one drink a
// ticket. Two phones may ask at the same moment, so each is one statement in the database (door-list.js, tickets.js, bar.js).
import { sellsWhole, sellsMinutes } from '../client/ways.js';

export const ASLEEP_MS = 12 * 3_600_000;
export const IDLE_MS = 12 * 60_000; // the phone's own lock is at 10 minutes: two minutes' grace for a slow clock
export const AGAIN_MS = 30_000; // a second scan of a ticket just let in shows Come in again (the doorman's double scan)

// Whether the gig's own day is still to come. date and today: UK "YYYY-MM-DD". From midnight on its date it isn't, nor after
// the next midnight (a late night). A gig with no date has no day to wait for.
export const dayToCome = (date, today) => !!date && today < date;
// When a gig whose day has gone ended, for the days its records are kept: the midnight after its date. closing.js, night.js.
export const midnightAfter = (date) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString();
// End night, while people hold tickets for a night that hasn't been: postponed, no date, or its day still to come. It
// waits, and so do Start stream and Start show (Show Time has no way back to before them): a closed night's tickets go
// with the next gig's date, or a week later. date: a cancelled gig's is the one it had.
export const endsTooSoon = ({ tickets, postponed = false, date, today }) => tickets > 0 && (postponed || !date || dayToCome(date, today));

// What a scan answers. signed: by this gig's key. otherNight: by the key of another of this stage's nights. early: this
// gig's day is still to come, so the ticket isn't used up. was: when this ticket came in, or null. fresh: the QR is from
// now, not a picture of one. demo: a Demo ticket (onsale.js), whatever else it is. 'ok': may come in, once it's marked.
export function scanAnswer({ signed, otherNight = null, early = false, was = null, fresh, demo = false }) {
  if (demo) return 'demo';
  if (!signed) return otherNight ? 'night' : 'unknown';
  if (early) return 'night';
  if (was) return 'already';
  return fresh ? 'ok' : 'stale';
}
// The doorman's double scan: the same ticket again within 30 s of letting it in says Come in again, counted once. Only
// a fresh QR: a friend's screenshot of it is Already in.
export const againNow = ({ result, fresh, at, now }) => result === 'already' && fresh && now - Date.parse(at) < AGAIN_MS;

// The door opened and closed (dr01). presses: { id, kind: 'open' | 'shut', at (ISO), who }, in whatever order they reached the
// server. In the order they were pressed, the same press again left out: two people closing it at once is one line with the
// first one's name. In the very same millisecond the door ends open: a closed one keeps somebody with a ticket outside.
export function doorLines(presses) {
  const inOrder = [...presses].sort((a, b) => (a.at === b.at ? (a.kind === b.kind ? (a.id < b.id ? -1 : 1) : a.kind === 'open' ? 1 : -1) : a.at < b.at ? -1 : 1));
  return inOrder.filter((p, i) => p.kind !== inOrder[i - 1]?.kind);
}
// 'open', 'shut', or '' where nobody has pressed. at: as it was at that moment; let in as the door was being closed is before it.
export const doorIs = (lines, at = null) => lines.filter((l) => at === null || l.at < at || (l.at === at && l.kind === 'open')).at(-1)?.kind || '';

// Places left in the room: venue tickets only. No capacity set: no limit.
export const isFull = (capacity, taken) => !!capacity && taken >= capacity;

// Whether a door phone's session still opens the door. helper: its crew row, or none. closed: the door has closed for the
// night. late: it's sending what it kept with no signal, which a sleeping session still may.
// 'gone' (removed, or left too long) · 'ended' (tonight's pass is over) · 'locked' · 'asleep' · 'open'.
export function doorPhoneIs({ helper, session, now, closed = false, late = false }) {
  if (!helper) return 'gone';
  if (helper.tonight) { if (now >= helper.tonight || closed) return 'ended'; }
  else if (now - session.at > ASLEEP_MS) return 'gone';
  if (session.locked) return 'locked';
  return !helper.tonight && now - session.at > IDLE_MS && !late ? 'asleep' : 'open';
}

// Whether the bar may pour now: null, or the no with its words' facts.
// on: a Bar collab on a gig with tickets. hours: barHours (shows.js). reveal, said: told on stage, and whether it has been.
// sec: now, in seconds.
export function barIsShut({ on, hours, reveal, said, sec }) {
  if (!on) return { result: 'off' };
  if (hours.opens && sec < hours.opens) return { result: 'early', opens: hours.opensAt };
  if (hours.ends && sec >= hours.ends) return { result: 'closed', ends: hours.endsAt };
  if (reveal === 'stage' && !said) return { result: 'wait' };
  return null;
}

// Whether this phone may write a free message now: null, or why not. last: when its last one went out. wait: slow mode's
// or the usual. Links and the word lists are checked before (messages.js noGuestLinks, wordlist.js).
export function mayNotWrite({ mod, comments, tipOnly, last, now, wait }) {
  if (comments === false) return 'comments_off';
  if (mod) return null;
  if (tipOnly) return 'tip_words';
  return last && now - Date.parse(last) < wait ? 'too_soon' : null;
}
// After End night the chat, the tips and the goals are for the artist and their producer only (pr01, session 75), and while there's a
// replay for whoever paid: a ticket, or the replay itself (Rajesh, 30 Dec). replay: as replayFor gives it for this phone.
export const chatIsHushed = ({ stage, crew, replay = null }) => stage === 'closed' && !crew && !(replay?.state === 'on' && (replay.free || replay.bought));

// ---- Prices while the show is on (session fx04): never up. show: a gig's settings (shows.js clean).
const up = (was, now) => !!was && !!now && now > was;
const PRICES = [['stream', 'perMinute'], ['ticket', 'price'], ['ticket', 'fiat'], ['online', 'price'], ['online', 'fiat'], ['tip', 'price'], ['replay', 'price'], ['replay', 'fiat']];
export const pricesOf = ({ stream, ticket, online, tip, replay }) => ({ stream, ticket, online, tip, replay });
// Would anybody watching or about to pay be asked for more? Fewer free minutes, a free stream or ticket turned paid, and a
// stream sold another way are more too. Turning the stream off, or free, isn't. The first that is, so Plan gig can say so
// beside it, or false.
export function dearer(was, show) {
  const price = PRICES.find(([a, b]) => up(was[a][b], show[a][b]) && !(a === 'online' && !sellsWhole(was) && sellsWhole(show))); // the whole show, only now on sale: nobody was asked its price before (ww01)
  if (price) return price.join('.');
  if (was.ticket.on && was.ticket.free && show.ticket.on && !show.ticket.free) return 'ticket.free';
  // The two ways to watch online (ww01): one may be added, never taken away. A free stream turned paid is more too.
  if (!['off', 'free'].includes(show.stream.mode)) {
    if (was.stream.mode === 'free' || (sellsMinutes(was) && !sellsMinutes(show))) return 'stream.mode';
    if (sellsWhole(was) && !sellsWhole(show)) return sellsMinutes(was) ? 'stream.whole' : 'stream.mode';
  }
  return was.stream.mode === 'pay' && show.stream.mode === 'pay' && (was.stream.freeMinutes || 0) > (show.stream.freeMinutes || 0) && 'stream.freeMinutes';
}
