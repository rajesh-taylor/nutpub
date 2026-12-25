// The door phone's words (client/door-words.js, wn14a): short, for a door helper who isn't a bouncer and a fan
// reading over their shoulder. Under 12 words an answer; never "we"; no clock time in the table (only {first}, filled
// in); only Come in and Back in pour (go); Already in asks to look again (check), never no; 18+ adds CHECK ID on go.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ANSWERS, CHECK_ID, answerOf, answersFor, scanAnswer, STATE_WORDS, SAY } from '../client/door-words.js';

const words = (t) => t.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;
const all = [...Object.values(ANSWERS).flatMap((a) => [a.word, a.line, a.next, a.warm || '']), CHECK_ID, ...Object.values(SAY), ...Object.values(STATE_WORDS).map((f) => f('8pm'))];

test('each answer is under 12 words, all told', () => {
  for (const [k, a] of Object.entries(ANSWERS)) assert.ok(words(`${a.word} ${a.line} ${a.next} ${a.warm || ''}`) < 12, k);
  for (const [k, t] of Object.entries(SAY)) assert.ok(words(t) <= 14, k);
});

test('no "we", no "you" tags, no clock time written in', () => {
  for (const t of all) {
    assert.doesNotMatch(t, /\bwe\b|\bwe’|\bour\b|\bus\b/i, t);
    assert.doesNotMatch(t.replace('8pm', ''), /\d{1,2}[:.]\d{2}|\d\s?(am|pm)\b/i, t);
  }
});

test('only Come in and Back in pour; Already in is check, not no; a stranger’s QR is no', () => {
  assert.deepEqual(Object.entries(ANSWERS).filter(([, a]) => a.colour === 'go').map(([k]) => k).sort(), ['back', 'in']);
  assert.equal(ANSWERS.already.colour, 'check');
  assert.equal(ANSWERS.nope.colour, 'no');
  for (const a of Object.values(ANSWERS)) assert.ok(['go', 'check', 'no'].includes(a.colour));
  assert.equal(answerOf('in'), 'in');
  assert.equal(answerOf('already'), 'already');
  assert.equal(answerOf('who-knows'), 'nope');
});

test('18+ adds CHECK ID on Come in and Back in', () => {
  assert.match(CHECK_ID, /CHECK ID/);
  assert.match(CHECK_ID, /18\+/);
  const page = readFileSync('client/door.js', 'utf8');
  assert.match(page, /a\.colour === 'go' && adults\(\)\) body\.append\(el\('p', 'poster id', CHECK_ID\)\)/);
});

test('Come in has a warm line under it, a meetup its own; at an 18+ gig CHECK ID stands there instead (dg01d)', () => {
  for (const free of [true, false]) assert.deepEqual([answersFor(free).in.warm, answersFor(free, true).in.warm], ['Enjoy the night!', 'Good to see you!']);
  for (const meetup of [true, false]) for (const [k, a] of Object.entries(answersFor(true, meetup))) assert.equal('warm' in a, k === 'in', k);
  assert.match(readFileSync('client/door.js', 'utf8'), /if \(a\.warm && !adults\(\)\) body\.append/);
});

test('a ticket just let in: Come in again on the same phone, Already in on another', () => {
  const now = 1_000_000_000;
  assert.equal(scanAnswer({ result: 'in' }, undefined, now), 'in'); // the first scan
  assert.equal(scanAnswer({ result: 'in', again: true }, now - 12_000, now), 'in'); // the double scan, here
  assert.equal(scanAnswer({ result: 'in', again: true }, undefined, now), 'other'); // let in on another phone
  assert.equal(scanAnswer({ result: 'already' }, undefined, now), 'already'); // later on: as before
  assert.equal(ANSWERS.other.colour, 'check');
  assert.equal(ANSWERS.other.next, ''); // too soon to have been out: no stamp to check
});
