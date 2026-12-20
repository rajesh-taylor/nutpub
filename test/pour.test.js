// The door's rise (client/pour.js): a head and bubbles only when the door phone says a drink is announced
// (wn14c-test, Rajesh: no pour for a fan with no drink coming). Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the pour’s foam and bubbles wait for an announced drink', () => {
  const door = readFileSync('client/door.js', 'utf8');
  const starts = door.match(/startPour\([^)]*\)/g).filter((s) => s !== 'startPour()');
  assert.equal(starts.length, 2);
  for (const s of starts) assert.equal(s, 'startPour({ drink: !!p.counted.drink })');
  const pour = readFileSync('client/pour.js', 'utf8');
  assert.match(pour, /startPour\(\{ drink = false \} = \{\}\)/);
  assert.equal(pour.match(/\* beer;/g).length, 2); // the bubbles and the head
});
