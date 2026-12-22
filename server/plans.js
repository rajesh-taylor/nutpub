// If plans change (mo36a, Rajesh 21 Dec): Postpone and Cancel, on Plan gig. Free gigs only: a paid one waits for refunds
// (mo36b). The artist only, never a producer, with a passkey of theirs pressed again (a practice stage has none, so its
// setup key is enough). What the gig is now is kv 'called' (shows.js reads it with the show):
//   postponed: the date goes, the tickets stay, 90 days; then it cancels itself (closing.js); undone until the old date has passed
//   moved:     a new date; the page says what it was
//   cancelled: tickets stop at the door; kept 30 days, so everyone sees the notice; the artist can undo it for 24 hours
//   next:      the artist has gone on to the next gig: the page says the old night is off until that night has passed
import { kv, run } from './db.js';
import { json, body } from './http.js';
import { currentShow } from './shows.js';
import { isFree } from '../client/ticketview.js';
import { passkeysOf, pressed } from './takings-seal.js';

const DAY = 86_400_000;
export const POSTPONED_DAYS = 90;
export const WARN_DAYS = 60;
export const UNDO_MS = DAY;
const ukDay = (at) => new Date(at).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const lineOf = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 140);

async function ready() {
  const now = await currentShow();
  if (!isFree(now.show)) throw new Error('Postpone and Cancel are for free gigs for now.');
  if ((await kv.get('stage')) === 'closed') throw new Error('This gig is over.');
  return now;
}
const touch = (at, date) => (date === undefined ? run("UPDATE shows SET updated = ? WHERE id = 'current'", new Date(at).toISOString()) // an open ticket page asks again
  : run("UPDATE shows SET settings = json_set(settings, '$.date', ?), updated = ? WHERE id = 'current'", date, new Date(at).toISOString()));

export async function postpone(line, at = Date.now()) {
  const { show, called } = await ready();
  if (['postponed', 'cancelled'].includes(called?.state)) throw new Error(called.state === 'postponed' ? 'Already postponed.' : 'This gig is cancelled.');
  if (!show.date) throw new Error('This gig has no date yet.');
  await kv.set('called', { state: 'postponed', line: lineOf(line), was: show.date, at: new Date(at).toISOString(), before: called?.state === 'moved' ? called : null });
  await touch(at, '');
  return currentShow();
}

export async function cancel(line, at = Date.now()) {
  const { show, called } = await ready();
  if (called?.state === 'cancelled') throw new Error('Already cancelled.');
  const was = called?.state === 'postponed' ? called.was : show.date;
  if (!was) throw new Error('This gig has no date yet.');
  await kv.set('called', { state: 'cancelled', line: lineOf(line), was, at: new Date(at).toISOString(), before: called?.state === 'next' ? null : called ?? null });
  await touch(at);
  return currentShow();
}

// Postponed by mistake, or it's on after all: the old date again, while it's still to come (Rajesh 22 Dec).
const canGoBack = (c, at) => c?.state === 'postponed' && c.was >= ukDay(at);
export async function undoPostpone(at = Date.now()) {
  const { called } = await currentShow();
  if (!canGoBack(called, at)) throw new Error('This can’t be undone now.');
  if (called.before) await kv.set('called', called.before);
  else await run("DELETE FROM kv WHERE key = 'called'");
  await touch(at, called.was);
  return currentShow();
}

export async function undoCancel(at = Date.now()) {
  const { called } = await currentShow();
  if (called?.state !== 'cancelled' || called.auto || at > Date.parse(called.at) + UNDO_MS) throw new Error('This can’t be undone now.');
  if (called.before) await kv.set('called', called.before);
  else await run("DELETE FROM kv WHERE key = 'called'");
  await run("DELETE FROM kv WHERE key IN ('endedAt', 'clearedFor')");
  await touch(at);
  return currentShow();
}

// The nightly clean-up's: 90 days with no new date. Nobody pressed it, so there's no line and no Undo.
export async function cancelItself(called, at) {
  if (called?.state !== 'postponed' || at < Date.parse(called.at) + POSTPONED_DAYS * DAY) return false;
  await kv.set('called', { state: 'cancelled', line: '', was: called.was, at: new Date(at).toISOString(), auto: true, before: null });
  await touch(at);
  return true;
}

// What everyone sees, and what Plan gig adds for the artist and their crew.
export const calledForAll = (c) => (c ? { state: c.state, was: c.was, line: c.line || '' } : null);
export function plansFor(c, at = Date.now()) {
  if (!c) return null;
  const from = Date.parse(c.at);
  const out = { ...calledForAll(c), at: c.at };
  if (c.state === 'postponed') {
    const end = from + POSTPONED_DAYS * DAY;
    return { ...out, by: ukDay(end), days: Math.max(0, Math.ceil((end - at) / DAY)), warn: at >= from + WARN_DAYS * DAY, undo: canGoBack(c, at) };
  }
  if (c.state === 'cancelled') return { ...out, auto: !!c.auto, undo: !c.auto && at <= from + UNDO_MS ? new Date(from + UNDO_MS).toISOString() : null };
  return out;
}

export function mountPlans(route, admin) {
  const press = (fn) => async (c) => {
    const b = await body(c);
    const mine = await passkeysOf(c);
    if (mine.length) {
      if (!b?.press) return json({ error: 'passkey_needed', detail: 'Press your passkey to do this.' }, 403);
      const { no } = await pressed(c, b.press, mine);
      if (no) return no;
    }
    try { const now = await fn(b); return json({ ...now, called: plansFor(now.called) }); } catch (e) { return json({ error: String(e.message || e) }, 409); }
  };
  // The passkeys that may press (none on a practice stage: nothing is asked).
  route('GET', '/api/admin/plans', admin, async (c) => json({ passkeys: (await passkeysOf(c)).map((k) => k.id), called: plansFor((await currentShow()).called) }));
  route('POST', '/api/admin/postpone', admin, press((b) => postpone(b?.line)));
  route('POST', '/api/admin/cancel', admin, press((b) => cancel(b?.line)));
  route('POST', '/api/admin/undo-postpone', admin, press(() => undoPostpone()));
  route('POST', '/api/admin/undo-cancel', admin, press(() => undoCancel()));
}
