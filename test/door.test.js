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
import { inviteInfo, joinCrew, crewCode } from '../server/crew.js';
import { mountStageDoor } from '../server/stages.js';
import { b64u, makeChallenge } from '../server/passkey.js';
import { blank, DOOR_CLOSES_MS } from '../server/shows.js';
import { gigKey, IDLE_MS, AGAIN_MS } from '../server/door.js';
import { ticketFrom, signBlind, unblind, doorProof } from '../server/blind.js';
import { stepAt } from '../server/totp.js';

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
const gigOn = () => withStage(stage, async () => {
  const s = blank();
  Object.assign(s, { artist: 'Longy', venue: 'The Fickle Pickle', date: new Date().toISOString().slice(0, 10), doors: '00:00', streams: '23:00', capacity: 120 });
  s.ticket = { on: true, price: 88900, fiat: 35, locked: false };
  s.door = { on: true };
  await run("INSERT OR REPLACE INTO shows (id, settings, updated) VALUES ('current', ?, ?)", JSON.stringify(s), new Date().toISOString());
});
// A fan's venue ticket, bought and unblinded on their phone; qr() is its door QR now.
const bought = (fill) => withStage(stage, async () => {
  const t = await ticketFrom(new Uint8Array(32).fill(fill));
  const key = await gigKey();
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

test('the door locks: after the idle time, or Lock now', async () => {
  const { p } = await helper();
  const o = await openDoor(p);
  const t = Date.now();
  Date.now = () => t + IDLE_MS + 1000;
  assert.equal((await asDoor('GET', '/api/door/count', null, o.key)).error, 'locked');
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

test('the show’s state on the door: before, doors, live (Show Time’s press), ended, then closed an hour after', async () => {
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
