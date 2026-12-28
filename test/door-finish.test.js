// Finishing at the door (rh01b, Rajesh 24 Dec, from his solo run): Finish ticket scanning ends one helper's shift, never the
// gig; its last screen; a meetup's own words. In real pages, both engines: scripts/no-signal.js. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as W from '../client/door-words.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const door = read('client/door.js');
const KINDS = [[false, false], [true, false], [false, true], [true, true]]; // free, meetup

test('Finish ticket scanning, by one name at every gig and meetup, and nothing says Clear this any more', () => {
  for (const [free, meetup] of KINDS) {
    const say = W.sayFor(free, meetup);
    assert.equal(say.finish, 'Finish ticket scanning');
    assert.equal(say.finishSay, `Only on this phone. The ${meetup ? 'meetup' : 'gig'} carries on.`);
    for (const t of Object.values(say)) assert.doesNotMatch(t, /\bclears?\b/i, t);
  }
  assert.match(read('public/privacy.html'), /clear it with Finish ticket scanning or the next morning\./);
  for (const f of ['public/privacy.html', 'client/door.js', 'client/door-words.js', 'client/door-phone.js', 'scripts/no-signal.js']) assert.doesNotMatch(read(f), /Clear this (night|meetup)|Yes, clear it/, f);
});

test('the last screen: finished, how many came in, thanks, and the page can be closed; no amber on it', () => {
  const { finished, cameIn, thanks, closePage, startAgain } = W.SAY;
  assert.deepEqual([finished, cameIn, thanks, closePage, startAgain], ['Scanning finished', 'came in', 'Thanks for helping.', 'This page can be closed now.', 'Start again']);
  const i = door.indexOf('function lastScreen(');
  assert.ok(i > 0, 'a last screen of its own');
  assert.doesNotMatch(door.slice(i, door.indexOf('\n}\n', i)), /btn-amber|store\.|localStorage|keepGig/); // nothing amber, and nothing kept
});

test('a meetup’s door never says tonight, stage or artist, nor gig; a gig’s words are as they were', () => {
  for (const free of [false, true]) {
    const all = [...Object.values(W.sayFor(free, true)), ...Object.values(W.answersFor(free, true)).flatMap((a) => [a.word, a.line, a.next]), ...Object.values(W.statesFor(true)).map((f) => f('1pm'))];
    for (const t of all) assert.doesNotMatch(t.replace(/\{artist\}/g, ''), /tonight|\bstage\b|artist|\bgigs?\b|show ended/i, t);
  }
  assert.deepEqual([W.sayFor(true, true).onStage, W.sayFor(true, true).closeSay], ['Starts {at}', 'Nobody else gets in.']); // dr01
  assert.deepEqual([W.SAY.onStage, W.SAY.closeSay], ['On stage {at}', 'Nobody else gets in. The show carries on.']);
  assert.equal(W.answersFor(true, true).nope.next, 'The organiser can help.');
  assert.deepEqual([W.statesFor(true).live(), W.statesFor(true).ended()], ['Started', 'Meetup ended']);
  assert.equal(W.statesFor(false), W.STATE_WORDS);
  assert.deepEqual([W.STATE_WORDS.live(), W.STATE_WORDS.ended(), W.ANSWERS.nope.next], ['Stage is live', 'Show ended', 'The artist can help.']);
});

test('the strip over a meetup’s own pages says Today, a gig’s Tonight', () => {
  const stub = read('public/gig-stub.js');
  assert.match(stub, /import \{ clock, todayWord \} from '\/js\/ticketview\.js'/);
  assert.match(stub, /today \? todayWord\(s\) :/);
});

test('Plan gig’s Set up the door phones opens Door phones, and Stripe’s way back opens Card payments: only a key leaves the address', () => {
  const html = read('public/setup.html');
  const main = read('public/setup/main.js');
  assert.match(html, /<a href="\/cellar#door-card">Set up the door phones in Cellar<\/a>/); // says where before it's pressed (Rajesh, 24 Dec)
  assert.match(html, /id="door-card"[^>]*>\s*<h2>Door phones<\/h2>/);
  assert.match(read('server/stripe.js'), /\/cellar#stripe`/);
  // The page's own line, run: a key or a one-time code is wiped, a card's name stays for the shelf.
  const line = main.split('\n').find((l) => l.includes('history.replaceState(null'));
  const after = (hash) => { const location = { hash, pathname: '/cellar' }; const a = new URLSearchParams(hash.slice(1)); new Function('location', 'history', 'key', 'handoff', line)(location, { replaceState: () => { location.hash = ''; } }, a.get('k'), a.get('h')); return location.hash; };
  assert.deepEqual(['#door-card', '#stripe', '#k=secret', '#h=code', ''].map(after), ['#door-card', '#stripe', '', '', '']);
});
