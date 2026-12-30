// The night's rules (server/rules.js, session se27), each tried on every mix of facts or thousands of random ones, with no
// server: what a scan answers, places left, whether a door phone still opens the door, when the bar pours, who may write,
// and who sees the chat after End night. What two phones could do at the same moment is test/door-fuzz.test.js's.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { dayToCome, endsTooSoon, scanAnswer, againNow, isFull, doorPhoneIs, barIsShut, mayNotWrite, chatIsHushed, AGAIN_MS, IDLE_MS, ASLEEP_MS } from '../server/rules.js';

const NOW = Date.parse('2027-01-15T20:30:00Z');
const either = [false, true];
// Chance, from a seed, so a failure comes back: RULES_SEED=<seed> npm test.
let seed = Number(process.env.RULES_SEED) || 20261224;
const some = (n) => { seed = (seed * 1664525 + 1013904223) >>> 0; return Math.floor((seed / 2 ** 32) * n); };

test('a scan lets in only a ticket signed by this gig, on its day, fresh, and not in already', () => {
  for (const signed of either) for (const fresh of either) for (const early of either) for (const was of [null, { at: 'x' }]) for (const otherNight of [null, undefined, { date: '2027-01-08' }]) {
    const said = scanAnswer({ signed, fresh, early, was, otherNight });
    assert.equal(said === 'ok', signed && !early && fresh && !was);
    assert.equal(said, !signed ? (otherNight ? 'night' : 'unknown') : early ? 'night' : was ? 'already' : fresh ? 'ok' : 'stale');
  }
});

test('the gig’s day has come from midnight on its date, and a late night never goes back', () => {
  for (const [today, toCome] of [['2027-01-10', true], ['2027-01-14', true], ['2027-01-15', false], ['2027-01-16', false], ['2027-02-01', false]]) assert.equal(dayToCome('2027-01-15', today), toCome, today);
  for (const none of ['', null, undefined]) assert.equal(dayToCome(none, '2027-01-15'), false);
});

test('End night waits only while people hold tickets for a night still to come', () => {
  for (const tickets of [0, 1, 50]) for (const postponed of either) for (const [date, before] of [['', true], ['2027-01-16', true], ['2027-01-15', false], ['2027-01-14', false]]) {
    assert.equal(endsTooSoon({ tickets, postponed, date, today: '2027-01-15' }), tickets > 0 && (postponed || before), `${tickets} ${postponed} ${date}`);
  }
});

test('Come in again: only the ticket just let in, only from its own fresh QR, only for 30 seconds', () => {
  for (let i = 0; i < 5000; i += 1) {
    const ago = some(3 * AGAIN_MS);
    const at = new Date(NOW - ago).toISOString();
    for (const fresh of either) for (const result of ['already', 'stale', 'unknown', 'night', 'full']) {
      assert.equal(!!againNow({ result, fresh, at, now: NOW }), result === 'already' && fresh && ago < AGAIN_MS, `${result} ${fresh} ${ago}`);
    }
  }
  assert.equal(!!againNow({ result: 'unknown', fresh: undefined, at: undefined, now: NOW }), false);
});

test('places left: full at the limit and past it, never without a limit', () => {
  for (let i = 0; i < 5000; i += 1) { const cap = 1 + some(300), taken = some(400); assert.equal(isFull(cap, taken), taken >= cap); }
  for (const none of [null, undefined, 0, '']) assert.equal(isFull(none, 1000), false);
});

test('a door phone: a removed helper, an ended pass and a locked phone never open the door', () => {
  for (let i = 0; i < 20000; i += 1) {
    const helper = some(8) ? { id: 1, tonight: some(2) ? NOW + (some(3) - 1) * some(9_000_000) : null } : null;
    const session = { at: NOW - some(2 * ASLEEP_MS), ...(some(3) ? {} : { locked: 1 }) };
    const closed = !!some(2), late = !!some(2);
    const is = doorPhoneIs({ helper, session, now: NOW, closed, late });
    const idle = NOW - session.at;
    if (!helper) assert.equal(is, 'gone');
    else if (helper.tonight) assert.equal(is, closed || NOW >= helper.tonight ? 'ended' : session.locked ? 'locked' : 'open'); // no idle time of its own
    else if (idle > ASLEEP_MS) assert.equal(is, 'gone');
    else if (session.locked) assert.equal(is, 'locked');
    else assert.equal(is, idle > IDLE_MS && !late ? 'asleep' : 'open');
  }
});

test('the bar pours between Doors and the drink’s end, and never before a drink kept for the stage has been said', () => {
  const sec = NOW / 1000;
  for (let i = 0; i < 20000; i += 1) {
    const hours = { opens: some(5) ? sec + some(7200) - 3600 : 0, ends: some(5) ? sec + some(7200) - 3600 : 0, opensAt: '19:30', endsAt: '23:00' };
    const on = !!some(4), reveal = some(2) ? 'stage' : 'door', said = some(2) ? 'x' : null;
    const no = barIsShut({ on, hours: on ? hours : null, reveal, said, sec });
    const open = on && (!hours.opens || sec >= hours.opens) && (!hours.ends || sec < hours.ends) && (reveal === 'door' || !!said);
    assert.equal(no === null, open);
    if (!on) assert.deepEqual(no, { result: 'off' });
  }
});

test('writing in the chat: never with comments off, never free where a tip is asked, never twice inside the wait; a mod any time', () => {
  for (let i = 0; i < 20000; i += 1) {
    const mod = some(3) ? null : { name: 'Sam' }, comments = [true, undefined, false][some(3)], tipOnly = !!some(2);
    const wait = some(2) ? 30_000 : 10_000, ago = some(60_000), last = some(4) ? new Date(NOW - ago).toISOString() : undefined;
    const no = mayNotWrite({ mod, comments, tipOnly, last, now: NOW, wait });
    if (comments === false) assert.equal(no, 'comments_off');
    else if (mod) assert.equal(no, null);
    else assert.equal(no, tipOnly ? 'tip_words' : last && ago < wait ? 'too_soon' : null);
  }
});

test('after End night only the artist and their producer see the chat', () => {
  for (const stage of ['doors', 'open', 'on', 'closed']) for (const crew of either) assert.equal(chatIsHushed({ stage, crew }), stage === 'closed' && !crew);
  for (const [replay, reads] of [[{ state: 'on', free: true }, true], [{ state: 'on', bought: true }, true], [{ state: 'on', free: false, bought: false }, false], [{ state: 'on' }, false], [{ state: 'gone', bought: true }, false], [{ state: 'deleted', free: true }, false]]) assert.equal(chatIsHushed({ stage: 'closed', crew: false, replay }), !reads);
});
