// The door phone's answers in one table (wn14a, from look f, Rajesh's picks in wn14b). The screen faces the fan as well
// as the door helper, so the words are for both: what happened and what to do, in plain words, never how it works.
// Colours by what the helper does next: go (teal) let them in, check (slate) look again, no (ember) not tonight.
// Only go pours (the welcome); check and no are a ring on navy. {first}: when the ticket first came in ("9:14pm").
// Tested: test/door-words.test.js (under 12 words, no "we", no clock time, only go pours, 18+ adds CHECK ID).
export const ANSWERS = {
  in: { colour: 'go', mark: '✓', word: 'Come in', line: '', next: '' },
  back: { colour: 'go', mark: '↺', word: 'Back in', line: 'First in {first}.', next: '' }, // Part B: after Step outside
  already: { colour: 'check', mark: '?', word: 'Already in', line: 'First in {first}.', next: 'Check their stamp.' },
  night: { colour: 'check', mark: '?', word: 'Not tonight', line: 'This ticket is for {day}.', next: '' }, // Part B: another night
  retry: { colour: 'check', mark: '↻', word: 'Try again', line: 'Open your ticket again, please.', next: '' },
  full: { colour: 'check', mark: '⏸', word: 'Full', line: 'The room’s full.', next: 'In when someone leaves.' }, // Part B
  buycode: { colour: 'check', mark: '↻', word: 'Buy code', line: 'Buy on your phone, then show your ticket.', next: '' },
  off: { colour: 'check', mark: '⏸', word: 'Door off', line: 'The artist hasn’t turned the door on.', next: '' },
  wait: { colour: 'check', mark: '↻', word: 'Try again', line: 'No answer just now.', next: 'Scan again.' },
  nope: { colour: 'no', mark: '✕', word: 'Sorry', line: 'Not a ticket for this gig.', next: 'The artist can help.' },
};
export const CHECK_ID = 'CHECK ID · 18+'; // on Come in at an 18+ gig
// The server's answer (POST /api/door/scan) → the table's.
export const answerOf = (result) => ({ in: 'in', already: 'already', unknown: 'nope', stale: 'retry', old: 'retry', off: 'off' })[result] || 'nope';
// The show's state in words anyone at a venue gets (Rajesh, wn14); before doors, the doors time.
export const STATE_WORDS = { before: (doors) => (doors ? `Doors ${doors}` : 'Doors soon'), doors: () => 'Doors open', live: () => 'Stage is live', ended: () => 'Show ended', closed: () => 'Door closed' };
// Each screen's other words, counted in the test too.
export const SAY = {
  open: 'Start scanning tickets',
  closed: 'The door’s closed for tonight.',
  aim: 'Point at the ticket',
  inside: 'inside',
  toCome: 'to come',
  notYours: 'That passkey doesn’t open this door. Ask the artist for an invite.',
  noPasskeys: 'This browser can’t use passkeys. Open the link in Safari or Chrome.',
  noCamera: 'No camera here. Use the phone’s camera app: the answer shows here.',
  cameraOff: 'Allow the camera, then press Start the camera.',
  startCamera: 'Start the camera',
  locked: 'Locked. Press Start scanning tickets.',
  lockNow: 'Lock now',
  cameraApp: 'Camera not working?',
  cameraAppSay: 'Use the phone’s camera app on the ticket. The answer shows here.',
  close: 'Close',
};
