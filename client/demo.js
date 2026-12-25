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

export const DEMO_WORDS = {
  after: 'A demo: a made-up night. No email, no account.', // under Get my ticket
  door: 'Check it in at the door',
  asIf: (date) => `Let’s say it’s ${dayLong(date)}.`, // the date is weeks away
  phone: 'The door’s phone',
  want: 'Want this for your night?',
  invite: 'The NutPub is by invite for now.',
  code: 'Got a code?', // the one button at the end. No email there (Rajesh, 25 Dec): a full room pressing it would all write to him
  again: 'Start again',
  noSignal: 'No signal. Press again.',
};
// A paid demo's two ways to pay (dg01b): neither asks for anything. Said on the button, and while it's being paid.
export const DEMO_PAY = {
  card: 'Demo card, nothing is charged', // under Pay by Card
  paying: 'Paying…',
  sats: 'A demo: test sats pay this for you.', // Pay in Bitcoin: the test mint pays its own invoice, in a few seconds
};
