// What tripped Rajesh on the door (rh01, 29 Dec, a meetup run alone with the card): a real ticket shown in Try it first counted;
// a laptop's QR taken for a ticket; finished with the door left open; "I'm on it" and "1 to send later" said nothing to whoever
// stands there. The screens themselves, both engines and every size: scripts/door-open.js. Run: npm test
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { kit, people, gig, PEOPLE, KEY, sha } from './stage-kit.js';
import { kv, run } from '../server/db.js';
import { doorPhone } from '../client/door-phone.js';
import { SAY, sayFor, answersFor } from '../client/door-words.js';
import { FREE_WORDS, insideWords } from '../client/ticketview.js';
import { ticketFrom, signBlind, unblind, doorProof, makeGigKey } from '../server/blind.js';
import { stepAt } from '../server/totp.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const door = read('client/door.js');
const words = (t) => t.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;

// ---- 1. Starting the door.
const NIGHT = Date.parse('2026-12-29T14:00:00Z');
function phone({ signal = true } = {}) {
  const kept = new Map(); const asked = [];
  const store = { get: (k) => kept.get(k) ?? null, set: (k, v) => (v == null ? kept.delete(k) : kept.set(k, v)), keys: () => [...kept.keys()] };
  const fetch = async (path) => { asked.push(path); if (!signal) throw new Error('none'); return new Response(JSON.stringify({ result: 'in', inside: 1, came: 1, sold: 2, now: NIGHT })); };
  const p = doorPhone({ store, fetch, host: 'h', now: () => NIGHT }); p.setGig('h 2026-12-29');
  return { p, kept, asked };
}
async function qr(at = NIGHT) {
  const key = makeGigKey(); const t = await ticketFrom(new Uint8Array(32).fill(7));
  return doorProof(t, unblind(t, signBlind(t.B_, key), key.pub), stepAt(at));
}

test('a real ticket in Try it first: read, and nothing counted, kept or sent, with a signal or without', async () => {
  for (const signal of [true, false]) {
    const { p, kept, asked } = phone({ signal });
    const proof = await qr();
    assert.deepEqual([p.tryOut(proof), p.tryOut(proof)], ['good', 'good'], 'the same ticket twice: still a good one');
    assert.equal(p.tryOut(await qr(NIGHT - 10 * 60_000)), 'retry', 'an old picture of one');
    assert.equal(p.tryOut('nonsense'), 'nope');
    assert.deepEqual([asked, p.queue, p.counted.inside, p.counted.came], [[], [], 0, 0]);
    assert.ok([...kept.keys()].every((k) => k === 'nutpub-door-at'), [...kept.keys()].join()); // only when it was last used
    if (signal) assert.equal((await p.scan(proof))[0], 'in', 'and the ticket still lets them in');
  }
});

test('its answer is never green, and says what to press', () => {
  for (const free of [true, false]) for (const meetup of [true, false]) {
    const a = answersFor(free, meetup).good;
    assert.deepEqual([a.colour, a.word, a.line], ['check', 'Good ticket', 'Open the doors, then scan it again.']);
  }
  assert.equal(SAY.practiceNote, 'Nothing counts until the doors open.');
});

test('until somebody opens the doors every scan here is a practice one, and the screen doesn’t say Doors open', () => {
  const scan = door.slice(door.indexOf('async function scan('), door.indexOf('\n}\n', door.indexOf('async function scan(')));
  assert.match(scan, /if \(unopened\(\)\)[^\n]*p\.tryOut\(proof\)[^\n]*return;/);
  assert.ok(scan.indexOf('tryOut') < scan.indexOf('p.scan('), 'before the site is asked');
  assert.match(door, /unopened\(\) \? SAY\.practiceTag : stateWord\(\)/);
});

test('the number on the first screen says what it counts', () => {
  assert.deepEqual([SAY.taken, SAY.takenNoLimit], ['of {n} tickets taken', 'tickets taken']);
});

// ---- 2. Somebody with no ticket.
test('No ticket? on a free door; the laptop’s QR says it isn’t one, and so does the door', () => {
  for (const meetup of [true, false]) { const s = sayFor(true, meetup); assert.deepEqual([s.sell, s.left, s.oneLeft, s.scanToBuy], ['No ticket?', '{n} tickets left', '1 ticket left', 'Scan for one']); } // tickets, not the spaces the door counts
  assert.equal(SAY.sell, 'Sell a ticket'); // a paid one, as it was
  assert.deepEqual([FREE_WORDS.scan, FREE_WORDS.opens], ['Not your ticket yet', 'Scan this QR with your phone. Your ticket opens there.']);
  for (const free of [true, false]) for (const meetup of [true, false]) {
    const a = answersFor(free, meetup).buycode;
    assert.deepEqual([a.colour, a.mark, a.word], ['check', '?', 'Not a ticket yet']);
    assert.equal(a.line, free ? 'Scan it with your own phone first.' : 'Buy on your phone, then show it.');
  }
});

// ---- 3. Finishing.
test('Finish ticket scanning asks about a door that’s still open, and Close it and finish closes it first', () => {
  assert.deepEqual([SAY.finishDoor, SAY.finishBoth, SAY.finishMe, SAY.finishMeSay], ['Close the door too?', 'Close it and finish', 'Just me', 'Others are still scanning.']);
  assert.match(door, /const finishLines = \(sheet, close\) => \(letsIn\(\) \?/);
  const f = door.slice(door.indexOf('async function closeAndFinish('), door.indexOf('\n}\n', door.indexOf('async function closeAndFinish(')));
  assert.ok(f.indexOf("p.press('shut')") > 0 && f.indexOf("p.press('shut')") < f.indexOf('finish()'), 'closed, then finished');
  assert.match(f, /doorsNow\(\)\.is !== 'shut'/, 'opened again meanwhile: not finished behind their back');
});

// ---- The small ones.
let k; const log = console.log;
const id = (n) => n.toString(16).padStart(32, '0');
beforeEach(async () => { console.log = () => {}; k = kit(); await k.on(async () => { await people(gig()); await kv.set(`door:${await sha(KEY.helper)}`, { crew: 2, at: Date.now() }); }); });
afterEach(() => { console.log = log; });

test('two answers from Show Time, I’m on my way or Somebody’s coming, and the phone that asked hears which', async () => {
  const ask = async (n, body) => {
    await k.call('POST', '/api/door/message', PEOPLE.helper, { which: 'queue', id: id(n) });
    await k.call('POST', '/api/admin/door/seen', PEOPLE.artist, { ids: [id(n)], ...body });
    const c = await k.call('GET', `/api/door/count?msg=${id(n)}`, PEOPLE.helper);
    assert.equal((await k.call('GET', '/api/admin/door', PEOPLE.artist)).messages.length, 0, 'and it’s gone from Show Time');
    return [c.seen, c.how];
  };
  assert.deepEqual(await ask(1, { how: 'way' }), [true, 'way']);
  assert.deepEqual(await ask(2, { how: 'coming' }), [true, 'coming']);
  assert.deepEqual(await ask(3, {}), [true, 'way']); // a Show Time page opened before this
  assert.deepEqual(await ask(4, { how: '<b>' }), [true, 'way']);
  const strip = read('client/barstrip.js');
  assert.match(strip, /I’m on my way/); assert.match(strip, /Somebody’s coming/); assert.doesNotMatch(strip, /textContent[^\n]*I’m on it|'I’m on it'/);
});

test('and says it: who’s on the way, or that somebody’s coming; kept through a reload', async () => {
  assert.deepEqual([SAY.onWay, SAY.coming], ['{who} is on the way: {what}', 'Somebody’s coming: {what}']);
  const { p, kept } = phone();
  await p.tell('queue');
  const again = (how) => { const q = doorPhone({ store: { get: (x) => kept.get(x) ?? null, set: (x, v) => (v == null ? kept.delete(x) : kept.set(x, v)), keys: () => [...kept.keys()] }, host: 'h', now: () => NIGHT,
    fetch: async () => new Response(JSON.stringify({ inside: 1, came: 1, sold: 2, now: NIGHT, seen: true, by: 'Jo', how })) }); q.setGig('h 2026-12-29'); return q; };
  const q = again('coming'); await q.count();
  assert.deepEqual([q.said().by, q.said().how], ['Jo', 'coming']);
  assert.equal(again().said().how, 'coming');
  await p.tell('help'); const r = again('<img>'); await r.count();
  assert.equal(r.said().how, 'way');
});

test('no signal: the strip says the scans count, and never “send”', () => {
  assert.equal(SAY.stillCount, 'Your scans still count.');
  assert.equal(SAY.toSend, undefined);
  assert.match(door, /band\.textContent = `\$\{p\.signal === 'down' \? SAY\.siteDown : SAY\.noSignal\}\. \$\{SAY\.stillCount\}`/);
});

test('a night with no stream never says Stream on; a meetup’s ticket says Welcome in and stops', () => {
  assert.match(read('client/showtime.js'), /if \(streamed && open && now\.stage !== 'doors'\)/);
  assert.deepEqual(insideWords({ meetup: true }), { big: 'Welcome in.', small: '' });
});

test('every new line is short', () => {
  for (const key of ['practiceNote', 'seeEach', 'finishDoor', 'finishBoth', 'finishMe', 'finishMeSay', 'finishLater', 'stillCount']) for (const all of [SAY, sayFor(true, true)]) assert.ok(typeof all[key] === 'string' && words(all[key]) <= 8, key);
});
