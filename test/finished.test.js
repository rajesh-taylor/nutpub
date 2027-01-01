// Finished watching (session ty01b): the last screen, the thanks while the show's still on, the wallet card's words, and Hide. client/viewer/finished.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cameIn, thanksFor, pictureIs, stillPaying, cardSays, cardIs, amberIs, WITHIN, PRIVATE, KEPT, WITHIN_FULL } from '../client/viewer/finished.js';
import { DEMO_KEYS } from '../client/demo.js';

const page = (f) => readFileSync(f, 'utf8');

test('Thanks for coming, Thanks for watching, or Ended: never the wrong one', () => {
  const room = { ticket: true, ticketKind: 'room' };
  assert.equal(cameIn({ as: 'room', door: { ...room, checkedAt: 5 }, checks: true }), true);
  assert.equal(cameIn({ as: 'room', door: room, checks: true }), false); // the door checks tickets, and never saw theirs
  assert.equal(cameIn({ as: 'room', door: room, checks: false }), true);
  assert.equal(cameIn({ as: 'home', door: { ticket: true, ticketKind: 'home', checkedAt: 5 }, checks: true }), false);
  assert.equal(cameIn({ as: 'room', door: {}, checks: false }), false); // no ticket
  assert.equal(thanksFor({ came: true, watched: true }), 'Thanks for coming');
  assert.equal(thanksFor({ came: false, watched: true }), 'Thanks for watching');
  assert.equal(thanksFor({ came: false, watched: false }), 'Ended');
});

test('Stop halfway only says Stopped; the thanks come once what’s left has gone, or Add sats was closed', () => {
  const stop = { closed: false, how: 'stopped' };
  assert.equal(pictureIs({ ...stop, sats: true }), 'stopped');
  assert.equal(pictureIs({ ...stop, sats: false }), 'stopped'); // a ticket holder with nothing in the wallet: they may only be putting the kettle on
  for (const done of ['moved', 'tipped']) {
    assert.equal(pictureIs({ ...stop, done }), 'thanks');
    assert.equal(pictureIs({ ...stop, done, sats: true }), 'stopped', `${done}: sats left are never behind the thanks`);
  }
  assert.equal(pictureIs({ closed: false, how: 'empty' }), 'stopped'); // Add sats is still there
  assert.equal(pictureIs({ closed: false, how: 'empty', done: 'out' }), 'thanks');
  assert.equal(pictureIs({ closed: false, how: 'empty', done: 'out', sats: true }), 'thanks'); // seven sats, not enough for another ten seconds
  assert.equal(pictureIs({ closed: false, how: 'empty', done: 'out', enough: true }), 'stopped'); // the payment landed after all
  assert.equal(pictureIs({ closed: false, playing: true, how: 'stopped', done: 'moved' }), '');
  assert.equal(pictureIs({ closed: false }), ''); // before Play
});

test('no thank-you while somebody is still paying: a minute, the whole show, a tip in its five seconds, Add sats with a payment out', () => {
  const ways = { minute: { minute: true }, 'the whole show': { kept: [{ what: 'ticket' }] }, 'a minute written down': { kept: [{ what: 'minute' }] }, 'ten seconds': { kept: [{ what: 'piece' }] },
    'the replay': { kept: [{ what: 'replay' }] }, 'a tip': { kept: [{ what: 'tip' }] }, 'its five seconds': { tip: 'giving' }, 'the tip going': { tip: 'going' }, 'a card tip': { card: true }, 'Add sats': { adding: true } };
  for (const [name, w] of Object.entries(ways)) {
    assert.equal(stillPaying(w), true, name);
    for (const done of ['moved', 'tipped', 'out']) assert.equal(pictureIs({ closed: false, how: 'stopped', done, paying: stillPaying(w) }), 'stopped', `${name}, ${done}`);
    assert.equal(pictureIs({ closed: true, paying: stillPaying(w) }), 'wait', `${name}, the night over`);
  }
  assert.equal(stillPaying({}), false); assert.equal(stillPaying({ tip: 'given' }), false);
  assert.equal(stillPaying({ kept: [{ what: 'gift' }, { what: 'crew' }] }), false); // the artist's own, which wait for a press
  // Asked of all of them, on the page.
  const js = page('client/viewer/watch.js');
  assert.match(js, /paying: stillPaying\(\{ minute: how === 'stopping' \|\| buying\(\), tip: remains\.state, card: cardGoing\(\), adding: adds\.on \|\| adds\.out, kept: kept\(`nutpub\$\{KEEP\}`\) \}\)/);
});

test('the night over: the last screen for everybody, and a tip from it doesn’t take it away', () => {
  assert.equal(pictureIs({ closed: true }), 'end');
  assert.equal(pictureIs({ closed: true, sats: true }), 'end'); // the sats are on the card beside it, said there
  assert.equal(pictureIs({ closed: true, how: 'stopped' }), 'end');
  assert.equal(pictureIs({ closed: true, playing: true }), ''); // the replay, or the last seconds of the stream
  assert.equal(pictureIs({ closed: true, how: 'stopped', half: true }), 'stopped'); // the replay, stopped halfway
  assert.equal(pictureIs({ closed: true, paying: true, shown: true }), 'end');
});

test('sats left are said on the card whenever there are any, and what’s hidden says no amount', () => {
  for (const over of [true, false]) for (const note of [true, false]) for (const sats of [true, false]) for (const had of [true, false]) {
    const w = { over, sats, note, had };
    if (sats || note) assert.equal(cardIs(w), true, JSON.stringify(w));
    if (!over) assert.equal(cardIs(w), true); // empty too, all through the show
    const shy = cardSays({ ...w, shy: true });
    if (sats || note) assert.deepEqual(shy, { line: 'You have sats left.' });
    assert.doesNotMatch(JSON.stringify(shy), /\d/);
  }
  assert.equal(cardIs({ over: true, sats: false, had: false }), false); // no sats ever: no card
  assert.equal(cardIs({ over: true, sats: false, had: true }), true);
  assert.deepEqual(cardSays({ over: true, sats: true }), { line: '', seven: [WITHIN, PRIVATE] });
  assert.deepEqual(cardSays({ over: true, sats: false, note: true }).seven, [WITHIN, PRIVATE]);
  assert.deepEqual(cardSays({ over: false, sats: true }), { line: 'These sats are yours.' }); // halfway: not a word of 7 days
  assert.equal(WITHIN, 'Move them within 7 days.');
  assert.equal(PRIVATE, 'For private browser windows, move them now before closing the window.');
  assert.deepEqual(WITHIN_FULL, [KEPT, PRIVATE]); assert.equal(KEPT, 'You have sats left in the browser. Open this link again within 7 days to move them.');
});

test('one amber press at most: moving the sats, else Watch it again', () => {
  assert.equal(amberIs({ sats: true }), 'move');
  assert.equal(amberIs({ sats: false }), 'watch');
  assert.equal(amberIs({ sats: false, note: true }), ''); // their note is the next press, on the card
  assert.equal(amberIs({ sats: true, shy: true }), ''); // Show them isn't amber
});

test('hidden stays hidden: kept in the browser, off the tab too, and a demo forgets it', () => {
  const js = page('client/viewer/watch.js');
  assert.match(js, /const HID = `nutpub-hide\$\{KEEP\}`;\nlet shy = false; try \{ shy = !!localStorage\.getItem\(HID\); \} catch \{\}/);
  assert.match(js, /\$\('tab-balance'\)\.textContent = have && !hid \?/);
  assert.ok(DEMO_KEYS.includes('nutpub-hide-home'));
});

test('the last screen is worked out in one place, which also puts the words under Play', () => {
  const calls = (f) => page(f).replace(/^\s*\/\/.*$/gm, '').match(/(?<!function )\bfinish\(/g)?.length || 0;
  assert.deepEqual([calls('client/viewer/again.js'), calls('client/viewer/watch.js'), calls('client/viewer.js')], [0, 1, 0]);
});

test('the wallet never comes to full screen: nothing there draws it', () => {
  const css = page('public/watch.css'), js = page('client/viewer/full.js');
  assert.doesNotMatch(css, /purse-out/); assert.doesNotMatch(css.replaceAll('body:not(.full)', ''), /\.full[^{}]*\.w-purse/); assert.doesNotMatch(css, /\[data-look[^{}]*\.w-purse/);
  assert.doesNotMatch(js, /purse/);
});

test('a link stays up after the show: said in each place it’s pinned', () => {
  for (const f of ['public/setup.html', 'public/mod.html', 'client/viewer/modtools.js']) assert.match(page(f), /A link stays up after the show\./, f);
});
