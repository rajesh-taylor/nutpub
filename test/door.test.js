// The door phone (wn14a): a door helper's own passkey opens it, by the artist's invite in Cellar (crew role 'door');
// the DOOR pass link alone opens it on a demo's practice stage only; a removed helper is out at once; the doorman's
// double scan within 30 s says Come in again, counted once; bt02's practice tickets only on a door demo stage.
// Run: npm test
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { configure } from '../server/config.js';
import { sqliteStage, withStage, useDb, kv, run, one } from '../server/db.js';
import { serve } from '../server/app.js';
import { inviteInfo, joinCrew, crewCode, clearCrew } from '../server/crew.js';
import { mountStageDoor } from '../server/stages.js';
import { b64u, makeChallenge } from '../server/passkey.js';
import { blank, clearGig, saveShow, currentShow, DOOR_CLOSES_MS, OLD_KEY_DAYS } from '../server/shows.js';
import { gigKey, IDLE_MS, AGAIN_MS } from '../server/door.js';
import { ticketFrom, signBlind, unblind, doorProof, makeGigKey } from '../server/blind.js';
import { stepAt } from '../server/totp.js';
import { answerOf } from '../client/door-words.js';

const schema = readFileSync('schema.sql', 'utf8');
const utf8 = new TextEncoder();
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const sha = async (t) => hex(await crypto.subtle.digest('SHA-256', utf8.encode(t)));
const SETUP = 'a'.repeat(64);
const STAGE = 'k3f9x2';
const realNow = Date.now;

function fakeStorage() {
  const db = new DatabaseSync(':memory:');
  return {
    sql: { exec: (text, ...args) => {
      if (!args.length && text.trim().replace(/;\s*$/, '').includes(';')) { db.exec(text); return { toArray: () => [] }; }
      const st = db.prepare(text);
      const rows = st.columns().length ? st.all(...args) : (st.run(...args), []);
      return { toArray: () => rows.map((r) => ({ ...r })) };
    } },
    transactionSync: (fn) => { db.exec('BEGIN'); try { const out = fn(); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } },
  };
}
let front;
function d1() {
  const statement = (text, args = []) => ({
    text, args, bind: (...a) => statement(text, a),
    first: async () => front.prepare(text).get(...args) ?? null,
    all: async () => ({ results: front.prepare(text).all(...args) }),
    run: async () => { const r = front.prepare(text).run(...args); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
  });
  return { prepare: (text) => statement(text), batch: async (list) => { const out = []; for (const s of list) out.push(await s.run()); return out; } };
}

let stage; let env; let door;
beforeEach(() => {
  Date.now = realNow;
  configure({ MINT_URL: 'https://mint.test', SITE_URL: 'https://thenutpub.com', ADMIN_KEY: 'longys-key' });
  const storage = fakeStorage();
  storage.sql.exec(schema);
  stage = sqliteStage(storage, { id: STAGE, adminKey: SETUP });
  front = new DatabaseSync(':memory:');
  front.exec(schema);
  const D1 = d1();
  const stub = {
    invite: (code) => withStage(stage, () => inviteInfo(code)),
    joinCrew: (code, who) => withStage(stage, () => joinCrew(code, who)),
    welcome: (who) => withStage(stage, async () => { const c = await crewCode(who); return c ? { gig: null, artist: 'Longy', venue: 'The Fickle Pickle', state: 'soon', crew: c.code, role: c.role } : null; }),
  };
  env = { DB: D1, STAGES: { idFromName: (id) => id, get: () => stub }, ASSETS: { fetch: async () => new Response('', { status: 404 }) } };
  front.prepare('INSERT INTO stages (id, created) VALUES (?, ?)').run(STAGE, new Date().toISOString());
  useDb(D1);
  const table = {};
  mountStageDoor((method, path, ...steps) => { table[`${method} ${path}`] = async (c) => { for (const s of steps) { const r = await s(c); if (r) return r; } }; });
  door = async (method, path, data) => {
    const req = new Request(`https://thenutpub.com${path}`, { method, headers: { Origin: 'https://thenutpub.com' }, body: data ? JSON.stringify(data) : undefined });
    const res = await table[`${method} ${path}`]({ req, url: new URL(req.url), params: {}, env });
    return { status: res.status, ...(await res.json()) };
  };
});
afterEach(() => { Date.now = realNow; });

// The stage's own API, as <id>.thenutpub.com: the artist's browser (X-Admin), or the door phone (X-Door).
async function call(method, path, data, { admin = SETUP, doorKey = '' } = {}) {
  const req = new Request(`https://${STAGE}.thenutpub.com${path}`, { method, headers: { 'X-Admin': admin || '', 'X-Door': doorKey, 'Content-Type': 'application/json' }, body: data ? JSON.stringify(data) : undefined });
  const res = await withStage(stage, () => serve(req, env));
  return { status: res.status, ...(await res.json().catch(() => ({}))) };
}
const asDoor = (method, path, data, doorKey) => call(method, path, data, { admin: '', doorKey });

// A phone's password manager, ES256, for thenutpub.com; made on thenutpub.com, pressed on the page at `origin`.
const cat = (...p) => Uint8Array.from(p.flatMap((x) => [...x]));
const rawToDer = (raw) => {
  const int = (b) => { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; b = b.slice(i); if (b[0] & 0x80) b = cat([0], b); return cat([0x02, b.length], b); };
  const body = cat(int(raw.slice(0, 32)), int(raw.slice(32)));
  return cat([0x30, body.length], body);
};
async function phone() {
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const credId = crypto.getRandomValues(new Uint8Array(20));
  const publicKey = b64u.enc(await crypto.subtle.exportKey('spki', keys.publicKey));
  const sha256 = async (b) => new Uint8Array(await crypto.subtle.digest('SHA-256', b));
  const auth = async (withId) => {
    const head = cat(await sha256(utf8.encode('thenutpub.com')), [0x01 | 0x04 | 0x08 | 0x10 | (withId ? 0x40 : 0)], [0, 0, 0, 0]);
    return withId ? cat(head, new Uint8Array(16), [0, credId.length], credId, [0xa0]) : head;
  };
  const cd = (type, challenge, origin) => b64u.enc(utf8.encode(JSON.stringify({ type, challenge, origin, crossOrigin: false })));
  return {
    create: async (challenge) => ({ challenge, id: b64u.enc(credId), alg: -7, publicKey, clientDataJSON: cd('webauthn.create', challenge, 'https://thenutpub.com'), authenticatorData: b64u.enc(await auth(true)) }),
    press: async (challenge, origin = `https://${STAGE}.thenutpub.com`) => {
      const ad = await auth(false);
      const c = cd('webauthn.get', challenge, origin);
      const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, cat(ad, await sha256(b64u.dec(c)))));
      return { challenge, id: b64u.enc(credId), clientDataJSON: c, authenticatorData: b64u.enc(ad), signature: b64u.enc(rawToDer(sig)) };
    },
  };
}
const stageChallenge = () => withStage(stage, () => makeChallenge());
// The artist invites a door helper in Cellar; they say yes with a new passkey on thenutpub.com/crew.
async function helper(name = 'Sam') {
  const inv = await call('POST', '/api/admin/crew', { role: 'door', name });
  assert.equal(inv.role, 'door', JSON.stringify(inv));
  const p = await phone();
  const yes = await door('POST', '/api/crew', { stage: STAGE, code: inv.code, ...(await p.create(await makeChallenge())), name: 'The NutPub · Door · 12 Dec ’26' });
  assert.equal(yes.status, 200, JSON.stringify(yes));
  return { inv, p, yes };
}
const openDoor = async (p, origin) => asDoor('POST', '/api/door/open', await p.press(await stageChallenge(), origin), '');
// Tonight's gig, tickets and the door on.
const gigOn = (more = {}) => withStage(stage, async () => {
  const s = blank();
  Object.assign(s, { artist: 'Longy', venue: 'The Fickle Pickle', date: new Date().toISOString().slice(0, 10), doors: '00:00', streams: '23:00', capacity: 120 });
  s.ticket = { on: true, price: 88900, fiat: 35, locked: false };
  s.door = { on: true };
  Object.assign(s, more);
  await run("INSERT OR REPLACE INTO shows (id, settings, updated) VALUES ('current', ?, ?)", JSON.stringify(s), new Date().toISOString());
});
// A fan's venue ticket, bought and unblinded on their phone; qr() is its door QR now. by: another gig's key (a forgery).
const bought = (fill, by = null) => withStage(stage, async () => {
  const t = await ticketFrom(new Uint8Array(32).fill(fill));
  const key = by || await gigKey();
  await run("INSERT INTO tickets (pass, sats, at, kind) VALUES (?, 88900, ?, 'room')", `p${fill}`, new Date().toISOString());
  const C = unblind(t, signBlind(t.B_, key), key.pub);
  return { qr: () => doorProof(t, C, stepAt(Date.now())) };
});

test('a door helper’s invite: their passkey goes straight to the door phone, and its code opens it once', async () => {
  const { yes } = await helper();
  const u = new URL(yes.url);
  assert.equal(u.pathname, '/door.html');
  const code = u.hash.match(/^#c=([0-9a-f]{32})$/)[1];
  assert.equal((await call('POST', '/api/crew/handoff', { code }, { admin: '' })).status, 403); // not a producer's key
  const { key, name } = await asDoor('POST', '/api/door/handoff', { code }, '');
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal(name, 'Sam');
  assert.equal((await asDoor('POST', '/api/door/handoff', { code }, '')).status, 403); // once
  assert.equal((await asDoor('GET', '/api/door/count', null, key)).status, 200);
  // The door session is the door's only: nothing of the artist's.
  for (const path of ['/api/admin/setlist', '/api/admin/sold', '/api/admin/door']) assert.equal((await asDoor('GET', path, null, key)).status, 403, path);
});

test('a doorman’s passkey opens the door; a removed doorman’s doesn’t, and their open phone locks at once', async () => {
  const { inv, p } = await helper();
  const other = await phone(); // a passkey of thenutpub.com's, but not this door's
  assert.equal((await openDoor(other)).status, 403);
  assert.equal((await openDoor(p, 'https://other1.thenutpub.com')).status, 400); // pressed on another stage's page
  const o = await openDoor(p);
  assert.equal(o.status, 200, JSON.stringify(o));
  assert.equal((await asDoor('GET', '/api/door/count', null, o.key)).status, 200);
  assert.equal((await call('DELETE', `/api/admin/crew/${inv.id}`)).ok, true);
  assert.equal((await asDoor('GET', '/api/door/count', null, o.key)).error, 'locked');
  assert.equal((await openDoor(p)).status, 403);
});

test('a removed helper’s session never passes to the next one invited, though their number is used again', async () => {
  await gigOn();
  const bob = await helper('Bob');
  const { key } = await openDoor(bob.p);
  await call('DELETE', `/api/admin/crew/${bob.inv.id}`); // Bob's phone is asleep: it asks nothing meanwhile
  const ann = await helper('Ann');
  assert.equal(ann.inv.id, bob.inv.id); // the number is used again
  assert.equal((await asDoor('GET', '/api/door/count', null, key)).status, 403);
  const open = await openDoor(ann.p);
  await withStage(stage, () => clearCrew()); // the 12 words' lock-out
  await helper('Cat');
  assert.equal((await asDoor('GET', '/api/door/count', null, open.key)).status, 403);
});

test('the door locks: after the idle time, or Lock now', async () => {
  const { p } = await helper();
  const o = await openDoor(p);
  const t = Date.now();
  Date.now = () => t + IDLE_MS + 1000;
  assert.equal((await asDoor('GET', '/api/door/count', null, o.key)).error, 'locked');
  Date.now = () => t;
  const sells = await openDoor(p); // no scans, but the phone is in use (Sell a ticket)
  const waits = await openDoor(p); // left alone: it asks the count every 10 seconds all the same
  for (let min = 5; min <= 20; min += 5) {
    Date.now = () => t + min * 60_000;
    assert.equal((await asDoor('GET', '/api/door/count?used=1', null, sells.key)).status, 200);
    assert.equal((await asDoor('GET', '/api/door/count', null, waits.key)).status, min * 60_000 > IDLE_MS ? 403 : 200);
  }
  Date.now = realNow;
  const o2 = await openDoor(p);
  await asDoor('POST', '/api/door/lock', null, o2.key);
  assert.equal((await asDoor('GET', '/api/door/count', null, o2.key)).error, 'locked');
});

test('the door pass link alone no longer opens a real gig’s door; on a demo’s practice stage it does', async () => {
  const k = 'b'.repeat(32);
  await withStage(stage, () => kv.set('doorKey', '')); // made the old way, by the artist on Show Time
  const made = await call('POST', '/api/admin/door-link');
  const pass = made.pass || made.key || made.link?.match(/#k=([0-9a-f]{32})/)?.[1] || k;
  if (pass === k) await withStage(stage, async () => kv.set('doorKey', await sha(k)));
  assert.equal((await asDoor('GET', '/api/door/count', null, pass)).error, 'locked');
  assert.equal((await asDoor('GET', '/api/door/front', null, '')).practice, false);
  await withStage(stage, async () => kv.set('setlist', { at: 'door', only: true })); // a demo's stage
  assert.equal((await asDoor('GET', '/api/door/count', null, pass)).status, 200);
});

test('the doorman’s double scan: within 30 s Come in again, counted once; after, Already in', async () => {
  await gigOn();
  const { p } = await helper();
  const { key } = await openDoor(p);
  const fan = await bought(7);
  const first = await asDoor('POST', '/api/door/scan', { proof: fan.qr() }, key);
  assert.equal(first.result, 'in', JSON.stringify(first));
  const again = await asDoor('POST', '/api/door/scan', { proof: fan.qr() }, key);
  assert.deepEqual([again.result, again.again], ['in', true]);
  assert.equal((await withStage(stage, () => one('SELECT COUNT(*) AS n FROM door_in'))).n, 1);
  const t = Date.now();
  Date.now = () => t + AGAIN_MS + 1000;
  const later = await asDoor('POST', '/api/door/scan', { proof: fan.qr() }, key);
  assert.equal(later.result, 'already');
});

test('a screenshot shown within 30 s of the real scan is Already in, never Come in again', async () => {
  await gigOn();
  const { p } = await helper();
  const { key } = await openDoor(p);
  const t = await bought(61);
  const shot = t.qr();
  const at = realNow();
  Date.now = () => at + 25_000; // the picture is two steps old by now
  assert.equal((await asDoor('POST', '/api/door/scan', { proof: t.qr() }, key)).result, 'in');
  assert.equal((await asDoor('POST', '/api/door/scan', { proof: t.qr() }, key)).result, 'in'); // the double scan
  const out = await asDoor('POST', '/api/door/scan', { proof: shot }, key);
  assert.equal(out.result, 'already');
  assert.equal(out.inside, 1);
});

test('the door’s state follows the show: before, doors, live (Show Time’s press), ended, then closed an hour after', async () => {
  await gigOn();
  const state = async () => (await asDoor('GET', '/api/door/front', null, '')).state;
  await withStage(stage, async () => { const r = await one("SELECT settings FROM shows WHERE id = 'current'"); const g = JSON.parse(r.settings); g.doors = '23:59'; g.streams = '23:59'; await run("UPDATE shows SET settings = ? WHERE id = 'current'", JSON.stringify(g)); });
  assert.equal(await state(), 'before');
  assert.equal((await call('POST', '/api/admin/stage', { stage: 'doors' })).status, 200);
  assert.equal((await call('POST', '/api/admin/stage', { stage: 'open' })).status, 200);
  assert.equal(await state(), 'doors');
  assert.equal((await call('POST', '/api/admin/stage', { stage: 'on' })).status, 200);
  assert.equal(await state(), 'live');
  assert.equal((await call('POST', '/api/admin/stage', { stage: 'closed' })).status, 200);
  assert.equal(await state(), 'ended');
  const t = Date.now();
  Date.now = () => t + DOOR_CLOSES_MS + 60_000;
  assert.equal(await state(), 'closed');
});

test('practice tickets only on a door demo stage', async () => {
  assert.equal((await asDoor('GET', '/api/door/practice', null, '')).status, 404);
  await withStage(stage, async () => kv.set('setlist', { at: 'buy', only: true }));
  assert.equal((await asDoor('GET', '/api/door/practice', null, '')).status, 404); // Buy a ticket's demo: no
  await withStage(stage, async () => kv.set('setlist', { at: 'door', only: true }));
  const r = await asDoor('GET', '/api/door/practice', null, '');
  assert.match(r.pass, /^[0-9a-f]{32}$/);
  const t = await ticketFrom(new Uint8Array(32).fill(3));
  const s = await asDoor('POST', '/api/door/practice', { B_: t.B_ }, '');
  assert.ok(s.sig);
  assert.equal((await withStage(stage, () => one("SELECT sats FROM tickets WHERE kind = 'room'"))).sats, 0); // nothing taken
});

// ---- wn14, item 5: another night or another gig.
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const doorKey = async () => (await openDoor((await helper()).p)).key;
const scan = (fan, key, id) => asDoor('POST', '/api/door/scan', { proof: fan.qr(), ...(id ? { id } : {}) }, key);
const id = (n) => String(n).padStart(32, '0');
const tallies = async (key) => { const c = await asDoor('GET', '/api/door/count', null, key); return [c.inside, c.came]; };

test('a ticket for another night names its date', async () => {
  const key = await doorKey();
  await gigOn({ date: day(-7) });
  const fan = await bought(7);
  await withStage(stage, () => clearGig()); // the next gig on this stage
  await gigOn();
  const tonight = await bought(8);
  const out = await scan(fan, key);
  assert.deepEqual([out.result, out.date], ['night', day(-7)]);
  assert.equal(answerOf(out.result), 'night');
  assert.equal((await scan(tonight, key)).result, 'in');
  assert.deepEqual(await tallies(key), [1, 1]); // last week's ticket let nobody in
  // Its key only checks: it's kept on the server, 31 days, and no page is ever given it.
  const front = JSON.stringify([await asDoor('GET', '/api/door/count', null, key), await asDoor('GET', '/api/door/gig', null, ''), out]);
  const [old] = await withStage(stage, () => kv.get('oldGigs'));
  assert.ok(!front.includes(old.priv));
  const t = Date.now();
  Date.now = () => t + (OLD_KEY_DAYS - 5) * 86_400_000;
  const late = await openDoor((await helper('Jo')).p);
  assert.equal((await scan(fan, late.key)).result, 'unknown');
});

test('another stage’s ticket says not for this gig', async () => {
  await gigOn();
  const key = await doorKey();
  const out = await scan(await bought(9, makeGigKey()), key);
  assert.equal(out.result, 'unknown');
  assert.equal(answerOf(out.result), 'nope');
});

// ---- wn14 Part B.
test('out lowers inside now, never below 0', async () => {
  await gigOn();
  const key = await doorKey();
  assert.equal((await asDoor('POST', '/api/door/out', { id: id(1) }, key)).inside, 0);
  await scan(await bought(1), key); await scan(await bought(2), key);
  assert.equal((await asDoor('POST', '/api/door/out', { id: id(2) }, key)).inside, 1);
  assert.equal((await asDoor('POST', '/api/door/out', { id: id(2) }, key)).inside, 1); // the same press, sent twice
  assert.equal((await asDoor('POST', '/api/door/out', { id: id(2), undo: true }, key)).inside, 2); // a thumb slipped
  for (const n of [3, 4, 5]) await asDoor('POST', '/api/door/out', { id: id(n) }, key);
  assert.deepEqual(await tallies(key), [0, 2]); // two came in, nobody's inside
  await scan(await bought(3), key);
  assert.deepEqual(await tallies(key), [1, 3]);
});

test('room left uses inside now: a full room holds the next ticket up, unused, until someone leaves', async () => {
  await gigOn({ capacity: 2 });
  const key = await doorKey();
  await scan(await bought(1), key); await scan(await bought(2), key);
  const next = await bought(3);
  const full = await scan(next, key);
  assert.deepEqual([full.result, full.limit, full.inside], ['full', 2, 2]);
  assert.equal(answerOf(full.result), 'full');
  await asDoor('POST', '/api/door/out', {}, key);
  assert.equal((await scan(next, key)).result, 'in');
  assert.deepEqual(await tallies(key), [2, 3]);
});

test('going out and back in is the door’s call: Already in, then Back in by their stamp or wristband', async () => {
  await gigOn({ door: { on: true, reentry: 'none' }, capacity: 1 });
  const key = await doorKey();
  const fan = await bought(1);
  await scan(fan, key);
  const t = Date.now();
  Date.now = () => t + AGAIN_MS + 1000;
  assert.equal((await scan(fan, key)).result, 'already');
  assert.equal((await asDoor('POST', '/api/door/back', {}, key)).status, 409); // no re-entry at this venue
  await gigOn({ capacity: 1 }); // a hand stamp, what it is unless the artist says otherwise
  await asDoor('POST', '/api/door/out', {}, key);
  assert.equal((await scan(fan, key)).result, 'already');
  for (let i = 0; i < 2; i++) { // twice: Out not pressed the second time they left, the room sold out; still Back in, counted once
    assert.equal((await asDoor('POST', '/api/door/back', {}, key)).result, 'back');
    assert.deepEqual(await tallies(key), [1, 1]);
  }
});

test('In beside Out: counts one back in, never more than came; a full room holds them, and that press never counts later', async () => {
  await gigOn({ capacity: 2 });
  const key = await doorKey();
  const press = (kind, n, ago = 0) => asDoor('POST', '/api/door/late', { items: [{ id: id(n), kind, at: Date.now() - ago }] }, key);
  await scan(await bought(1), key); await scan(await bought(2), key);
  await press('back', 1);
  assert.deepEqual(await tallies(key), [2, 2]); // nobody was out
  await press('out', 2);
  assert.equal((await scan(await bought(3), key)).result, 'in'); // the place went to someone else
  const held = await press('back', 3);
  assert.deepEqual([held.full, held.done.length, held.inside, held.came], [true, 1, 2, 3]);
  await press('out', 4);
  assert.equal((await press('back', 3)).full, true); // the same press sent again, with room now: still not counted
  assert.deepEqual(await tallies(key), [1, 3]);
  assert.deepEqual([(await press('back', 5)).full, ...(await tallies(key))], [undefined, 2, 3]);
  assert.equal((await press('back', 6, 60_000)).full, undefined); // pressed a minute ago with no signal: they're inside
  assert.deepEqual(await tallies(key), [3, 3]);
});

test('the same scan sent twice counts once', async () => {
  await gigOn();
  const key = await doorKey();
  const fan = await bought(1);
  // The answer was lost on the way back: the phone sends the same scan again later, with its own id.
  assert.equal((await scan(fan, key, id(1))).result, 'in');
  const items = [{ id: id(1), kind: 'scan', proof: fan.qr(), at: Date.now() }, { id: id(2), kind: 'scan', proof: (await bought(2)).qr(), at: Date.now() }, { id: id(3), kind: 'out', at: Date.now() }];
  for (let i = 0; i < 2; i++) {
    const out = await asDoor('POST', '/api/door/late', { items }, key);
    assert.deepEqual([out.done.length, out.flagged, out.inside, out.came], [3, 0, 1, 2]);
  }
});

// Found by the random nights (door-fuzz.test.js, session wn14-check).
test('a late list sent twice changes nothing, even an Out that did nothing the first time', async () => {
  await gigOn();
  const key = await doorKey();
  const items = [{ id: id(1), kind: 'out', at: Date.now() }, { id: id(2), kind: 'scan', proof: (await bought(1)).qr(), at: Date.now() }];
  for (let i = 0; i < 2; i++) {
    const out = await asDoor('POST', '/api/door/late', { items }, key);
    assert.deepEqual([out.done.length, out.inside, out.came], [2, 1, 1]);
  }
});

test('Undo kept with no signal: sent late, once, and only for an Out that counted', async () => {
  await gigOn();
  const key = await doorKey();
  await scan(await bought(1), key); await scan(await bought(2), key);
  const at = Date.now();
  const items = [{ id: id(1), kind: 'out', at }, { id: id(2), kind: 'undo', of: id(1), at }, { id: id(3), kind: 'out', at }];
  for (let i = 0; i < 2; i++) {
    await asDoor('POST', '/api/door/late', { items }, key);
    assert.deepEqual(await tallies(key), [1, 2]);
  }
  // Somebody came back in by that Out before it was undone: the next Out still counts.
  await asDoor('POST', '/api/door/back', { id: id(4) }, key);
  await asDoor('POST', '/api/door/out', { id: id(3), undo: true }, key);
  assert.deepEqual(await tallies(key), [2, 2]);
  await asDoor('POST', '/api/door/out', { id: id(5) }, key);
  assert.deepEqual(await tallies(key), [1, 2]);
});

test('scans kept with no signal on a called-off night don’t count on the new one once the gig has moved', async () => {
  const day = (d) => new Date(Date.now() + d * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
  await gigOn({ date: day(-1) });
  const { p } = await helper();
  const { key } = await openDoor(p);
  const t = await bought(62);
  const late = { id: 'e'.repeat(32), at: Date.now() - 60_000, kind: 'scan', proof: t.qr() };
  await withStage(stage, async () => { await kv.set('drinkSaid', 'x'); await saveShow({ ...(await currentShow()).show, date: day(0), happened: 'no' }); });
  const out = await asDoor('POST', '/api/door/late', { items: [late] }, key);
  assert.deepEqual([out.done, out.came], [[late.id], 0]);
  assert.equal((await asDoor('POST', '/api/door/scan', { proof: t.qr() }, key)).result, 'in'); // the fan comes in on the new night
  assert.equal(await withStage(stage, () => kv.get('drinkSaid')), null); // and the drink is the artist's to announce again
});

test('a forged ticket sent late is flagged, the count corrected', async () => {
  await gigOn();
  const key = await doorKey();
  const real = await bought(1);
  await scan(real, key);
  const items = [{ id: id(1), kind: 'scan', proof: (await bought(2, makeGigKey())).qr(), at: Date.now() }, // signed by nobody here
    { id: id(2), kind: 'scan', proof: real.qr(), at: Date.now() }]; // let in by another door phone already
  const out = await asDoor('POST', '/api/door/late', { items }, key);
  assert.deepEqual([out.flagged, out.inside, out.came], [2, 1, 1]);
  const { flags } = await call('GET', '/api/admin/door');
  assert.deepEqual(flags.map((f) => f.kind).sort(), ['forged', 'twice']);
  await call('POST', '/api/admin/door/seen', { ids: flags.map((f) => f.id) });
  assert.equal((await call('GET', '/api/admin/door')).flags.length, 0);
  assert.equal((await asDoor('POST', '/api/door/late', { items }, key)).flagged, 0); // flagged once
  assert.equal((await asDoor('POST', '/api/door/late', { items }, '')).status, 403);
});

test('a door message reaches Show Time, never the door screen', async () => {
  await gigOn();
  const key = await doorKey();
  assert.equal((await asDoor('POST', '/api/door/message', { which: 'help' }, key)).ok, true);
  await asDoor('POST', '/api/door/message', { which: 'help' }, key); // pressed again: one line, the newest
  assert.equal((await asDoor('POST', '/api/door/message', { which: 'anything else' }, key)).status, 400);
  const { messages } = await call('GET', '/api/admin/door');
  assert.deepEqual(messages.map((m) => [m.kind, m.who]), [['help', 'Sam']]);
  for (const path of ['/api/door/count', '/api/door/front']) assert.doesNotMatch(JSON.stringify(await asDoor('GET', path, null, key)), /help|message/i);
  await call('POST', '/api/admin/door/seen', { ids: messages.map((m) => m.id) });
  assert.equal((await call('GET', '/api/admin/door')).messages.length, 0);
});

test('the drink line shows only between the announce and its end time', async () => {
  await gigOn({ drink: { mode: 'artist', reveal: 'stage', until: '21:30' }, date: '2027-01-14', doors: '19:30', streams: '20:00', lastOrders: '23:00' });
  const at = (t) => { Date.now = () => Date.parse(`2027-01-14T${t}:00Z`); };
  at('20:30');
  const key = await doorKey();
  const drink = async () => (await asDoor('GET', '/api/door/count', null, key)).drink;
  assert.equal(await drink(), null);
  await call('POST', '/api/admin/bar/say');
  assert.deepEqual(await drink(), { until: '21:30' });
  at('20:40');
  assert.deepEqual(await drink(), { until: '21:30' });
  at('21:30');
  assert.equal((await withStage(stage, () => kv.get('drinkSaid'))) !== null, true);
  const late = await openDoor((await helper('Jo')).p);
  assert.equal((await asDoor('GET', '/api/door/count', null, late.key)).drink, null);
});
