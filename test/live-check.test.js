// The live check (session 79): its addresses, what it fetches from a page, its kept stages' file, and its words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { placeOf, stageAt, partsOf, importsOf, readState, writeState, whyOf, heldLines, dayGone, ADVICE } from '../scripts/live-check.js';

test('live check: thenutpub.com and its stages; a local stage goes to 127.0.0.1 with its name', () => {
  const site = placeOf('https://thenutpub.com');
  assert.equal(site.local, false);
  assert.equal(stageAt(site, 'ab12cd').url('/api/show'), 'https://ab12cd.thenutpub.com/api/show');
  const local = stageAt(placeOf('http://localhost:8841'), 'ab12cd');
  assert.deepEqual([local.local, local.host, local.url('/x')], [true, 'ab12cd.localhost:8841', 'http://127.0.0.1:8841/x']);
  assert.equal(placeOf('longy.thenutpub.com').origin, 'https://longy.thenutpub.com');
});

test('live check: the page\'s own scripts and styles, and what those scripts import', () => {
  const html = '<link rel="stylesheet" href="/app.css?v=1"><script type="module" src="/js/viewer.js?v=1"></script>'
    + '<script src="https://other.example/x.js"></script><link rel="icon" href="/favicon.png">';
  assert.deepEqual(partsOf(html), ['/app.css?v=1', '/js/viewer.js?v=1']);
  const js = 'import{a as b}from"./chunks/chunk-AB.js";import"./chunks/chunk-CD.js";const x=()=>import("./words.js");';
  assert.deepEqual(importsOf(js, '/js/viewer.js'), ['/js/chunks/chunk-AB.js', '/js/chunks/chunk-CD.js', '/js/words.js']);
});

test('live check: the kept stages\' file is this user\'s alone, and a missing one is empty', () => {
  const file = `${mkdtempSync(`${tmpdir()}/lc-`)}/sub/live-check.json`;
  assert.deepEqual(readState(file), {});
  writeState({ 'https://thenutpub.com': { frankie: { id: 'ab12cd', key: 'k' } } }, file);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(readState(file)['https://thenutpub.com'].frankie.id, 'ab12cd');
});

test('live check: every problem says what it means and what to do, in plain words', () => {
  for (const [k, line] of Object.entries(ADVICE)) {
    assert.ok(line.length < 200 && /[.]$/.test(line), k);
    assert.doesNotMatch(line, /\bwe\b|\bour\b|\bus\b/i, k); // I or the NutPub, never we
  }
  assert.equal(whyOf(Object.assign(new Error('x'), { name: 'TimeoutError' })), 'no answer in 10 s');
  assert.equal(whyOf(new Error('fetch failed', { cause: { code: 'ENOTFOUND' } })), 'no answer (ENOTFOUND)');
});

test('live check: the limits\u2019 numbers, a line a day, the newest first', () => {
  assert.deepEqual(heldLines([]), []);
  assert.deepEqual(heldLines([{ key: 'held:2027-01-03', value: '{"tickets":2,"ticketsWait":15}' }, { key: 'held:2027-01-14', value: '{"cards":1}' }]),
    ['Thu 14 Jan: 1 told to press again to pay by card', 'Sun 3 Jan: 15 told to wait for a free ticket, 2 refused a free ticket']);
});

test('a test gig kept from a day that has gone isn’t used again: it says Ended (UK days)', () => {
  const at = new Date('2026-12-25T00:30:00Z');
  assert.deepEqual(['2026-12-24', '2026-12-25', '2026-12-26', '', undefined].map((d) => dayGone(d, at)), [true, false, false, false, false]);
  assert.equal(dayGone('2027-06-30', new Date('2027-06-30T23:30:00Z')), true, 'past midnight in London in summer');
});
