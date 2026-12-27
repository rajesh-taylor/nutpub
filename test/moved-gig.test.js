// A gig given a new date (19 Dec): tickets sold stand unless the artist says the gig happened. Run: npm test
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { configure } from '../server/config.js';
import { useDb, kv, run, one } from '../server/db.js';
import { saveShow, currentShow, saveTemplate, loadTemplate } from '../server/shows.js';

beforeEach(() => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync('schema.sql', 'utf8'));
  useDb({ batch: (list) => Promise.all(list.map((st) => st.run())), prepare: (text) => ({ bind: (...args) => {
    const st = db.prepare(text);
    return { first: async () => st.get(...args) ?? null, all: async () => ({ results: st.all(...args) }), run: async () => { const r = st.run(...args); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; } };
  } }) });
  configure({ MINT_URL: 'https://mint.test', MINT_TEST: '1' });
});

const day = (d) => new Date(Date.now() + d * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const count = async (table) => (await one(`SELECT COUNT(*) AS n FROM ${table}`)).n;
const dateNow = async () => (await currentShow()).show.date;
// A gig with tickets sold whose date went by the day before yesterday, End night never pressed.
async function gone({ sold = 2 } = {}) {
  await saveShow({ artist: 'A', date: day(1) });
  for (let i = 0; i < sold; i++) await run("INSERT INTO tickets (pass, sats, at) VALUES (?, 1, 'x')", `t${i}`);
  await run("UPDATE shows SET settings = json_set(settings, '$.date', ?) WHERE id = 'current'", day(-2));
}

test('its date gone, tickets sold: a new date asks whether it happened, and changes nothing until answered', async () => {
  await gone();
  await assert.rejects(saveShow({ artist: 'A', date: day(20) }), (e) => {
    assert.deepEqual(e.extra, { happened: { was: day(-2), sold: 2 } });
    assert.match(e.message, /Not saved yet/);
    return true;
  });
  assert.equal(await count('tickets'), 2);
  assert.equal(await dateNow(), day(-2));
  await assert.rejects(saveShow({ artist: 'A', date: day(20), happened: 'x' }));
  assert.equal(await count('tickets'), 2);
});

test('it moved: every ticket stands, and nobody is in already on the new night', async () => {
  await gone();
  await kv.set('gigKey', { id: 'k1', priv: 'p' });
  await run("INSERT INTO door_in (y, at) VALUES ('y1', 'x')");
  await run("INSERT INTO door_log (id, kind, at) VALUES ('l1', 'out', 'x')");
  await kv.set('stage', 'live');
  await saveShow({ artist: 'A', date: day(20), happened: 'no' });
  assert.equal(await count('tickets'), 2);
  assert.equal(await dateNow(), day(20));
  assert.equal((await kv.get('gigKey')).id, 'k1'); // the key that signed them: they still scan
  assert.equal(await count('door_in') + await count('door_log'), 0);
  assert.equal(await kv.get('stage'), 'doors');
  assert.equal((await kv.get('gigs', [])).length, 0); // not a past gig
});

test('it happened: the next gig starts clear, as before', async () => {
  await gone();
  await saveShow({ artist: 'B', date: day(20), happened: 'yes' });
  assert.equal(await count('tickets'), 0);
  assert.equal((await currentShow()).show.artist, 'B');
});

test('no question where there’s no doubt: nothing sold, End night pressed, or the same date saved again', async () => {
  await gone({ sold: 0 });
  await saveShow({ artist: 'B', date: day(20) });
  assert.equal(await dateNow(), day(20));
  await run("INSERT INTO tickets (pass, sats, at) VALUES ('t', 1, 'x')");
  await kv.set('stage', 'closed');
  await saveShow({ artist: 'B', date: day(30) });
  assert.equal(await count('tickets'), 0);
  await gone();
  await saveShow({ artist: 'A', date: day(-2), town: 'Leigh' });
  assert.equal((await currentShow()).show.town, 'Leigh');
  assert.equal(await count('tickets'), 2);
});

test('a year half typed (0002, 0202) never saves once tickets are sold, so a move before the gig keeps them', async () => {
  await saveShow({ artist: 'A', date: day(5) });
  await run("INSERT INTO tickets (pass, sats, at) VALUES ('t', 1, 'x')");
  for (const d of ['0002-01-08', '0202-01-08', day(-1)]) await assert.rejects(saveShow({ artist: 'A', date: d }), /passed/);
  assert.equal(await dateNow(), day(5));
  await saveShow({ artist: 'A', date: day(20) });
  assert.equal(await count('tickets'), 1);
});

test('a saved gig loaded over one with tickets sold keeps the date', async () => {
  await saveTemplate('old', { artist: 'A', title: 'Old', date: day(-60) });
  await saveShow({ artist: 'A', date: day(5) });
  await run("INSERT INTO tickets (pass, sats, at) VALUES ('t', 1, 'x')");
  await loadTemplate('old');
  assert.equal(await dateNow(), day(5));
  assert.equal(await count('tickets'), 1);
});
