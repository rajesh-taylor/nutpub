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

// A pound is 2,600 sats on every demo, in every price and on the show page's switch: the homepage's own figures, whatever today's rate.
export const DEMO_POUND = 2600;
export const DEMO_RATE = 100_000_000 / DEMO_POUND; // what one bitcoin costs, in pounds
export const DEMO_WALLET = 50_000; // test sats in the wallet of a visitor who paid in Bitcoin, and what Add sats adds

export const DEMO_WORDS = {
  after: 'No email, no account.', // under Get my ticket: the Demo tag says the rest
  door: 'Show at the door', // the words under the ticket's QR (Rajesh, 25 Dec: Check it in at the door doesn't read well)
  watch: 'Watch now', // Watch online (dg01e2): the show, at once
  asIf: (date) => `Let’s say it’s ${dayLong(date)}.`, // the date is weeks away
  tag: 'Demo', kind: 'Demo · venue ticket', kindHome: 'Demo · watch online', // a real artist in a real place: nobody should turn up
  you: 'You', // their own line in the show's chat: it stays in the browser
  // The ticket on a screen of its own (dg01e2, Rajesh's idea, 26 Dec), once it's been shown at the door: what the code, saving,
  // the phone's wallet and no signal do for a fan. A demo's ticket leaves saving and wallets out, so it's said here, not pressed.
  how: 'How your ticket works.',
  works: [
    ['Save it with your face or fingerprint.', 'Then it opens on any of your phones.'],
    ['Add a reminder to your phone’s wallet.', 'Apple or Google. The ticket stays on its own page.'],
    ['No signal? It still works.', 'Once you’ve opened it on that phone.'],
    ['The line goes round, the code changes.', 'Updated every 10 seconds, so old screenshots can’t be scalped.'], // last: the first three matter most to a fan (his order and words)
  ],
  on: 'See the organiser’s side',
  // The last screens (dg01e2, Rajesh's order, 26 Dec): the demo's own night in phones, as whoever runs it has it; only then, and
  // only if they press for it, a blank ticket, and the same phones with their night on them.
  side: ['That’s the fan’s side.', 'Here’s the organiser’s.'], // Rajesh's words
  make: 'Make your own ticket', // the way on, amber (his: "Make yours" didn't say what)
  turn: 'Your turn.', // over the blank ticket
  sale: 'See demo ticket for sale', // Rajesh's words: the last press, under everything there is to do
  name: (meetup) => (meetup ? 'Your meetup' : 'Your night'),
  place: 'Type the address here',
  room: 'Room', home: 'Online', // over the two prices on Longy's blank ticket (dg01e2)
  yours: (meetup) => (meetup ? 'That’s your meetup.' : 'That’s your night.'),
  // The phones (dg01d, dg01e2): the page, a ticket to it, the show if it's online too, and the door. A name and a small line over
  // each. its: the names on the demo's own night.
  its: { page: 'The page', show: 'The show', doorSees: 'The door' },
  page: ['Your page', 'one link to send'],
  ticket: ['Fan’s ticket', 'no app, no wallet needed'],
  show: ['Your show', 'chat with fans, get tips'],
  doorSees: ['Your door', 'if you need one'],
  scanning: 'Your door, scanning a ticket',
  addPic: 'Add your own photo', // Rajesh's words
  lend: 'Use test picture',
  another: 'Another photo',
  notPic: 'I can’t open that one. Try another.',
  back: '‹ Go back', // under their phones, on its own: the blank ticket again, their words still on it; under that, the demo's phones (one arrow: two mean "to the very start")
  code: 'Got an invite?', // quiet, at the top: an invited person's own link opens it by itself
  again: 'Back to Demo', // Rajesh's words
  noSignal: 'No signal. Press again.',
};
// Your show, the phone on the last screen (dg01e2; drawn in dg01e, picture 7): a still of a show under way. who, words, a tip.
export const SHOW_STILL = {
  chat: [['guest 30aa', 'Evening all 👋'], ['guest 72e1', 'Hello from Leeds'], ['ludlow_lil', 'That solo! 🎸', '2,100 sats', 'btc'], ['guest 0e4f', 'My mum loves this one'],
    ['guest 55fd', 'Turn it up!'], ['guest b73c', 'Worth staying in for', '£5'], ['guest 9ea1', 'Glasgow says hello'], ['guest 6c70', 'One more song!', '£5']],
  goal: 'One more song', far: '£15 of £20', part: 0.75, live: 'Live', box: 'Your comment', tip: 'Tip',
};
// A paid demo's two ways to pay (dg01b): neither asks for anything. Said on the button, and while it's being paid.
export const DEMO_PAY = {
  card: 'Demo card, nothing is charged', // under Pay by Card
  paying: 'Paying…',
  sats: 'A demo: test sats pay this for you.', // Pay in Bitcoin: the test mint pays its own invoice, in a few seconds
};
