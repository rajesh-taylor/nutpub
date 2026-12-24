// The comment and its tip (Rajesh 24 Dec, session cb01): a comment is 120 letters at most, on the page and on the server, and an
// amount reads with its commas and is paid as the number it shows.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { useDb, one } from '../server/db.js';
import { addMessage, MOST_LETTERS } from '../server/messages.js';
import { tidy, plain } from '../client/viewer/words-box.js';

function d1(db) {
  const statement = (text, args = []) => ({
    bind: (...a) => statement(text, a),
    first: async () => db.prepare(text).get(...args) ?? null,
    all: async () => ({ results: db.prepare(text).all(...args) }),
    run: async () => { const r = db.prepare(text).run(...args); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
  });
  return { prepare: (text) => statement(text) };
}
const lineOf = async (...args) => (await one('SELECT text FROM messages WHERE id = ?', await addMessage(...args))).text;

test('a comment is 120 letters at most on the server, with a tip, by card or from a mod too', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync('schema.sql', 'utf8'));
  useDb(d1(db));
  assert.equal(MOST_LETTERS, 120);
  const long = 'x'.repeat(400);
  for (const [what, ...rest] of [['free'], ['with sats', 2100], ['from a mod', 0, { name: 'Bill' }], ['by card', 0, null, null, 500]]) {
    assert.equal(await lineOf('a'.repeat(32), long, ...rest), 'x'.repeat(120), what);
    assert.equal(await lineOf('a'.repeat(32), 'y'.repeat(120), ...rest), 'y'.repeat(120), what);
  }
  assert.equal(await lineOf('a'.repeat(32), 'two\nlines\r\n pasted'), 'two lines  pasted');
});

test('the pages stop at the same number of letters as the server', () => {
  for (const page of ['index', 'mod']) {
    const box = readFileSync(`public/${page}.html`, 'utf8').match(/<(?:input|textarea)[^>]*id="say-text"[^>]*>/)[0];
    assert.equal(Number(box.match(/maxlength="(\d+)"/)[1]), MOST_LETTERS, page);
  }
});

test('sats read with their commas and are paid as the number shown', () => {
  for (const [typed, shown, paid] of [['', '', 0], ['21', '21', 21], ['2100', '2,100', 2100], ['2,1000', '21,000', 21000], ['1000000', '1,000,000', 1e6], ['0021', '21', 21], ['21 sats', '21', 21], ['-50', '50', 50]]) {
    assert.equal(tidy(typed, false), shown, typed);
    assert.equal(Number(plain(shown)), paid, typed);
  }
});

test('pounds keep their pence, and a comma typed for the pence is a point, never ten times more', () => {
  for (const [typed, shown, paid] of [['', '', 0], ['5', '5', 5], ['2.50', '2.50', 2.5], ['2,50', '2.50', 2.5], ['2,5', '2.5', 2.5], ['2.505', '2.50', 2.5], ['2.5.0', '2.50', 2.5], ['£20', '20', 20], ['.5', '.5', 0.5], ['0.5', '0.5', 0.5]]) {
    assert.equal(tidy(typed, true), shown, typed);
    assert.equal(Number(plain(shown)), paid, typed);
  }
});
