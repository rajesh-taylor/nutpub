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
  after: 'No email, no account.', // under Get my ticket: the Demo tag says the rest
  door: 'Show at the door', // the words under the ticket's QR (Rajesh, 25 Dec: Check it in at the door doesn't read well)
  asIf: (date) => `Let’s say it’s ${dayLong(date)}.`, // the date is weeks away
  // The last screen (dg01c, Rajesh's pick of three, 25 Dec): the torn ticket for a fan, a blank one for whoever runs nights.
  asked: 'No name. No email. No account.', // under the torn ticket on a free demo: they've just done it
  straight: (who) => `Paid straight to ${who}.`, // the same place on a paid one
  tag: 'Demo', kind: 'Demo · venue ticket', // a real artist in a real place: nobody should turn up
  going: ['Going to one?', 'That’s all you do.'],
  running: ['Running one?', 'Now make yours.'], // Rajesh's words
  name: (meetup) => (meetup ? 'Your meetup' : 'Your night'),
  place: 'Type the address here',
  seeIt: ['See', 'it'],
  yours: (meetup) => (meetup ? 'That’s your meetup.' : 'That’s your night.'),
  // The phones on their last screen (dg01d): their page, a ticket to it, and their door. A name and a small line over each.
  page: ['Your page', 'one link to send'],
  ticket: ['Their ticket', 'no app, no wallet needed'],
  doorSees: ['Your door', 'if you want one'],
  scanning: 'Your door, scanning a ticket',
  addPic: 'Add a picture',
  lend: 'or use one of mine',
  another: 'Another picture',
  notPic: 'I can’t open that one. Try another.',
  invite: 'By invite for now.', // no email there (Rajesh, 25 Dec): a full room pressing it would all write to him
  change: 'Change my ticket',
  code: 'Got an invite?', // quiet, at the top: an invited person's own link opens it by itself
  again: 'Start again',
  noSignal: 'No signal. Press again.',
};
// A paid demo's two ways to pay (dg01b): neither asks for anything. Said on the button, and while it's being paid.
export const DEMO_PAY = {
  card: 'Demo card, nothing is charged', // under Pay by Card
  paying: 'Paying…',
  sats: 'A demo: test sats pay this for you.', // Pay in Bitcoin: the test mint pays its own invoice, in a few seconds
};
