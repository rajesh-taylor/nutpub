// The door phone's answers in one table (wn14a, from look f, Rajesh's picks in wn14b). The screen faces the fan as well
// as the door helper, so the words are for both: what happened and what to do, in plain words, never how it works.
// Solid colours by what the helper does next (tp09, Rajesh 23 Dec: read as well in daylight): go (green) let them in, check
// (cream) look again, no (rust) not this one. They never change with the gig: the picture's own colour is only a thin edge
// round the first screen and the scanner. {first}: when the ticket first came in ("at 9:14pm", Rajesh 20 Dec), or "earlier".
// Tested: test/door-words.test.js (under 12 words, no "we", no clock time, only go pours, 18+ adds CHECK ID).
export const ANSWERS = {
  in: { colour: 'go', mark: '✓', word: 'Come in', line: '', next: '', warm: 'Enjoy the night!' }, // dg01d (Rajesh, 25 Dec); at an 18+ gig CHECK ID stands there instead
  back: { colour: 'go', mark: '↺', word: 'Back in', line: 'First in {first}.', next: '' }, // by their stamp or wristband
  already: { colour: 'check', mark: '?', word: 'Already in', line: 'First in {first}.', next: '{reentry}' },
  other: { colour: 'check', mark: '?', word: 'Already in', line: 'Just scanned in on another door phone.', next: '' }, // within 30 s, at the other door phone: too soon to have been out, so no stamp and no Back in (Rajesh, 20 Dec)
  night: { colour: 'check', mark: '?', word: 'Not tonight', line: 'This ticket is for {day}.', next: '' }, // another night on this stage
  retry: { colour: 'check', mark: '↻', word: 'Try again', line: 'Open your ticket again, please.', next: '' },
  full: { colour: 'check', mark: '⏸', word: 'Full', line: 'The room’s full.', next: 'In when someone leaves.' }, // the ticket isn't used up
  buycode: { colour: 'check', mark: '?', word: 'Not a ticket yet', line: 'Buy on your phone, then show it.', next: '' }, // a laptop's QR, or a poster's, held up as the ticket (rh01, 29 Dec)
  good: { colour: 'check', mark: '✓', word: 'Good ticket', line: 'Open the doors, then scan it again.', next: '' }, // rh01: a real one in Try it first. Never green: it isn't used up, and nobody's let in
  shut: { colour: 'check', mark: '⏸', word: 'Door closed', line: 'Nobody else gets in now.', next: '' }, // dr01: Close door entry, pressed on another phone a moment ago; the ticket isn't used up
  off: { colour: 'check', mark: '⏸', word: 'Door off', line: 'The artist hasn’t turned the door on.', next: '' },
  postponed: { colour: 'check', mark: '⏸', word: 'Postponed', line: 'Tickets work on the new date.', next: '' }, // mo36a: a door phone already open when the artist pressed it
  cancelled: { colour: 'no', mark: '✕', word: 'Cancelled', line: 'This one isn’t happening.', next: '' },
  demo: { colour: 'no', mark: '✕', word: 'Demo ticket', line: 'Only for trying things out.', next: 'The artist can help.' }, // fr01: never a way in, at any door
  wait: { colour: 'check', mark: '↻', word: 'Try again', line: 'No answer just now.', next: 'Scan again.' },
  nope: { colour: 'no', mark: '✕', word: 'Sorry', line: 'Not a ticket for this gig.', next: 'The artist can help.' },
};
// Already in, by how this venue does re-entry (Plan gig); stamp and wristband also get the Back in button. No re-entry says
// nothing more (tp09): Already in, and when, is the whole answer.
export const REENTRY = { stamp: 'Check their stamp.', wrist: 'Check their wristband.', none: '' };
export const CHECK_ID = 'CHECK ID · 18+'; // on Come in at an 18+ gig
// A free ticket's door (session wn15): the same screens, with no word of money. The rest of the table stands as it is.
const FREE_ANSWERS = { ...ANSWERS, buycode: { ...ANSWERS.buycode, line: 'Scan it with your own phone first.' } };
// A meetup (tp09) is as often in the daytime: today, never tonight, and never a gig; whoever runs it is the organiser, never
// the artist (rh01b).
const byDay = (t) => t.replace(/([Tt]h(?:is|e)) (gig|night)/g, '$1 meetup').replace(/onight/g, 'oday').replace(/([Tt]he) artist/g, '$1 organiser');
const DAY_ANSWERS = [ANSWERS, FREE_ANSWERS].map((all) => Object.fromEntries(Object.entries(all).map(([k, a]) => [k, { ...a, word: byDay(a.word), line: byDay(a.line), next: byDay(a.next), ...(a.warm && { warm: 'Good to see you!' }) }])));
export const answersFor = (free, meetup = false) => (meetup ? DAY_ANSWERS[free ? 1 : 0] : free ? FREE_ANSWERS : ANSWERS);
// The server's answer (POST /api/door/scan) → the table's.
export const answerOf = (result) => ({ in: 'in', back: 'back', already: 'already', night: 'night', full: 'full', unknown: 'nope', stale: 'retry', old: 'retry', off: 'off', shut: 'shut', postponed: 'postponed', cancelled: 'cancelled', demo: 'demo' })[result] || 'nope';
// A ticket let in under 30 s ago is Come in again on the phone that let it in (the double scan); on any other door phone the
// helper is told. Only the phone knows which it was (its own list, hereAt): the server never keeps which phone scanned whom.
export const scanAnswer = (out, hereAt, now = Date.now()) => (out.again && !(now - hereAt < 60_000) ? 'other' : answerOf(out.result));
// The show's state in words anyone at a venue gets (Rajesh, wn14); before doors, the doors time.
export const STATE_WORDS = { before: (doors) => (doors ? `Doors ${doors}` : 'Doors soon'), doors: () => 'Doors open', live: () => 'Stage is live', ended: () => 'Show ended', closed: () => 'Door closed', postponed: () => 'Postponed', cancelled: () => 'Cancelled' };
// A meetup has no stage and no show (rh01b).
const DAY_STATES = { ...STATE_WORDS, live: () => 'Started', ended: () => 'Meetup ended' };
export const statesFor = (meetup = false) => (meetup ? DAY_STATES : STATE_WORDS);
// Each screen's other words, counted in the test too.
export const SAY = {
  open: 'Start scanning tickets',
  closed: 'The door’s closed for tonight.',
  aim: 'Point at the ticket',
  keepOn: 'Tap once to keep the screen on',
  inside: 'inside',
  toCome: 'to come',
  notYours: 'That passkey doesn’t open this door. Ask the artist for an invite.',
  noPasskeys: 'This browser can’t use passkeys. Open the link in Safari or Chrome.',
  noAnswer: 'No signal. Try again in a moment.',
  noCamera: 'No camera here. Use the phone’s camera app: the answer shows here.',
  cameraOff: 'Allow the camera, then press Start the camera.',
  startCamera: 'Start the camera',
  locked: 'Locked. Press the button again.',
  lockNow: 'Lock now',
  cameraApp: 'Camera not working?',
  cameraAppSay: 'Use the phone’s camera app on the ticket. The answer shows here.',
  close: 'Close',
  // Part B
  out: 'Out',
  in: 'In',
  outSay: 'One person out',
  inSay: 'One person back in',
  backIn: 'Back in',
  room: 'spaces left',
  oneRoom: 'space left',
  full: 'Full',
  limit: 'limit {n}',
  noSignal: 'No signal',
  siteDown: 'Site down',
  signalSay: 'Keep scanning. It catches up by itself.', // in the menu, under either of those: the door's own screen never says them (Rajesh, 22 Dec)
  stillCount: 'Your scans still count.', // the cream strip, after No signal or Site down, only while something waits (rh01: never what the phone sends, or when)
  later: '{n} to send when the signal’s back.', // on the first screen, locked
  again: 'Signal’s back. Press the button to send {n}.',
  openOnce: 'No signal. This phone needs it once to open tonight’s door.',
  ended: 'This phone is off the door now. Thanks for helping.',
  passGone: 'That pass has run out. Ask the artist for a new one.',
  // The end of this helper's shift, never of the gig (rh01b, Rajesh 24 Dec): the menu's button, then the last screen.
  finish: 'Finish ticket scanning',
  finishSay: 'Only on this phone. The gig carries on.',
  finishWait: 'Once everything’s sent.',
  finishSure: 'All done on this phone?',
  finishYes: 'Yes, finish',
  finishDoor: 'Close the door too?', // rh01: he finished, and the door was still open
  finishBoth: 'Close it and finish',
  finishMe: 'Just me',
  finishMeSay: 'Others are still scanning.',
  finishLater: 'No signal. Finish when it’s back.',
  finished: 'Scanning finished',
  cameIn: 'came in',
  thanks: 'Thanks for helping.',
  closePage: 'This page can be closed now.',
  startAgain: 'Start again',
  drink: 'Drink on {artist} at the bar',
  drinkUntil: 'Until {until}',
  drinkIn: 'A drink on {artist} at the bar.',
  sell: 'Sell a ticket',
  left: '{n} left',
  oneLeft: '1 left',
  scanToBuy: 'Scan to buy',
  soldOut: 'Sold out',
  backToDoor: 'Back to the door',
  // dr01: opened, closed, and help
  openDoors: 'Open the doors',
  tryFirst: 'Try it first',
  doors: 'Doors {at}',
  starts: 'Starts {at}',
  onStage: 'On stage {at}',
  taken: 'of {n} tickets taken', // rh01: "2 of 15 taken" was read as two already in
  takenNoLimit: 'tickets taken',
  closeDoor: 'Close door entry',
  closeSay: 'Nobody else gets in. The show carries on.',
  notYet: 'Not yet',
  doorClosed: 'Door closed',
  openAgain: 'Open it again',
  closedBy: '{who} closed it at {at}.',
  thanksName: 'Thanks for helping, {name}.',
  tell: 'Tell {who}',
  sentTo: 'Sent to {who}: {what}',
  onWay: '{who} is on the way: {what}', // rh01: "on it" didn't say if anybody was coming
  coming: 'Somebody’s coming: {what}',
  organiser: 'the organiser',
  notSent: 'No signal. Try again in a moment.',
  roomLimit: 'Room limit: {n}',
  roomLimitSay: 'Set by the artist.',
  practice: 'Practice scan',
  practiceSay: 'See each answer. Nothing is counted.',
  practiceTag: 'Practice',
  practiceNote: 'Nothing counts until the doors open.', // Try it first (rh01)
  seeEach: 'See each answer',
};
const FREE_SAY = { ...SAY, sell: 'No ticket?', left: '{n} tickets left', oneLeft: '1 ticket left', scanToBuy: 'Scan for one', soldOut: 'All tickets taken' };
const DAY_SAY = [SAY, FREE_SAY].map((all) => ({ ...Object.fromEntries(Object.entries(all).map(([k, t]) => [k, byDay(t)])), onStage: SAY.starts, closeSay: 'Nobody else gets in.' })); // a meetup has no show to carry on
export const sayFor = (free, meetup = false) => (meetup ? DAY_SAY[free ? 1 : 0] : free ? FREE_SAY : SAY);
// The three set lines to whoever runs the night (Show Time), help two presses away (dr01); and as the door phone's own strip
// says them back, from what it kept: the site's answers never carry one.
export const MESSAGES = { queue: 'Queue outside', help: 'Need help at the door', full: 'Nearly full' };
export const DOOR_PHONE = 'the door phone'; // the name of a phone let on by Show Time's code (doorsrow.js): nobody's
export const MESSAGE_SAID = { queue: 'queue outside', help: 'help at the door', full: 'nearly full' };
