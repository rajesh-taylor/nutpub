// The demos a stranger finishes alone (dg01a; fp01's plan): the date rule, and every word the ticket page adds for one. No
// DOM, no fetch: the server (setlist.js), the ticket page (ticketpage/try.js), the homepage later and the tests all read it.
import { ukTime, dayLong } from './ticketview.js';

// A demo's date: the first <weekday> (0 Sunday to 6 Saturday) at least three weeks from today. A demo stage closes 7 days
// after it's made, so its date is never nearer than two weeks, whatever the hour it was opened. today: UK "YYYY-MM-DD".
export const DEMO_WEEKS = 3;
export function demoDay(weekday, today = ukTime().slice(0, 10)) {
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + DEMO_WEEKS * 7);
  d.setUTCDate(d.getUTCDate() + ((weekday - d.getUTCDay() + 7) % 7));
  return d.toISOString().slice(0, 10);
}

export const INVITE_TO = 'support@refueler.io';
export const DEMO_WORDS = {
  after: 'A demo: a made-up night. No email, no account.', // under Get my ticket
  door: 'Check it in at the door',
  asIf: (date) => `Let’s say it’s ${dayLong(date)}.`, // the date is weeks away
  phone: 'The door’s phone',
  want: 'Want this for your night?',
  invite: 'The NutPub is by invite for now.',
  ask: 'Ask for an invite',
  opens: `Opens your email, to ${INVITE_TO}.`, // the address in words too: some computers open nothing
  code: 'Got a code?',
  again: 'Start again',
  noSignal: 'No signal. Press again.',
};
// The email, in the visitor's own mail app: nothing is asked for on the page, and they press send.
export const inviteMail = (name) => `mailto:${INVITE_TO}?subject=${encodeURIComponent('An invite to the NutPub')}&body=${encodeURIComponent([
  'Hello,', '', `I tried the ${name} demo and I’d like an invite.`, '', 'What my night’s called:', 'Where, and when:', 'How many people:', 'Free or paid:', '', ''].join('\r\n'))}`;
