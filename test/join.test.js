// Artists by invite (session 70): an invite made in the NutPub's own Cellar works once, for 7 days; the artist picks an
// address from what's free (no site words, nothing held for someone else, nothing taken); their stage is kept (no 7-day
// close, outside the practice stages' cap), and their passkey signs them in from the home page. Run: npm test
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { useDb } from '../server/db.js';
import { b64u, makeChallenge } from '../server/passkey.js';
import { mountStageDoor, closeOldStages, makeRoom, stageIdOf, maxStages } from '../server/stages.js';
import { mountJoin, INVITE_MS, MAX_ARTISTS, CHECKS_EACH } from '../server/join.js';
import { reservedWord, addressShape } from '../server/reserved.js';
import { configure } from '../server/config.js';

const utf8 = new TextEncoder();
const sha256 = async (b) => new Uint8Array(await crypto.subtle.digest('SHA-256', b));
const cat = (...p) => Uint8Array.from(p.flatMap((x) => [...x]));
const rawToDer = (raw) => {
  const int = (b) => { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; b = b.slice(i); if (b[0] & 0x80) b = cat([0], b); return cat([0x02, b.length], b); };
  const body = cat(int(raw.slice(0, 32)), int(raw.slice(32)));
  return cat([0x30, body.length], body);
};
// A phone's password manager, ES256, for thenutpub.com.
async function phone() {
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const credId = crypto.getRandomValues(new Uint8Array(20));
  const publicKey = b64u.enc(await crypto.subtle.exportKey('spki', keys.publicKey));
  const auth = async (withId) => {
    const head = cat(await sha256(utf8.encode('thenutpub.com')), [0x01 | 0x04 | 0x08 | 0x10 | (withId ? 0x40 : 0)], [0, 0, 0, 0]);
    return withId ? cat(head, new Uint8Array(16), [0, credId.length], credId, [0xa0]) : head;
  };
  const cd = (type, challenge) => b64u.enc(utf8.encode(JSON.stringify({ type, challenge, origin: 'https://thenutpub.com', crossOrigin: false })));
  return {
    id: b64u.enc(credId),
    create: async (challenge) => ({ challenge, id: b64u.enc(credId), alg: -7, publicKey, clientDataJSON: cd('webauthn.create', challenge), authenticatorData: b64u.enc(await auth(true)) }),
    get: async (challenge) => {
      const ad = await auth(false);
      const c = cd('webauthn.get', challenge);
      const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, cat(ad, await sha256(b64u.dec(c)))));
      return { challenge, id: b64u.enc(credId), clientDataJSON: c, authenticatorData: b64u.enc(ad), signature: b64u.enc(rawToDer(sig)) };
    },
  };
}

// D1 on node's SQLite, and stages that answer as the Durable Object does.
let db; let env; let call; let made; let shut;
function d1() {
  const statement = (text, args = []) => {
    const st = () => db.prepare(text);
    return {
      text, args, bind: (...a) => statement(text, a),
      first: async () => st().get(...args) ?? null,
      all: async () => ({ results: st().all(...args) }),
      run: async () => { const r = st().run(...args); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
    };
  };
  return { prepare: (text) => statement(text), batch: async (list) => { db.exec('BEGIN'); try { const out = []; for (const s of list) out.push(await s.run()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}
const stub = (id) => ({
  shut: async () => { shut.push(id); }, setup: async (...a) => { made.push([id, ...a]); return 'c'.repeat(32); }, passkey: async () => {},
  welcome: async () => ({ gig: null, artist: 'Sam', venue: '', state: 'soon', code: 'd'.repeat(32) }),
  invite: async (code) => (code === 'e'.repeat(32) ? { role: 'producer', name: 'Jo', artist: 'Sam', until: Date.now() + 1000 } : null),
});
let isAdmin = true;
beforeEach(() => {
  db = new DatabaseSync(':memory:');
  db.exec(readFileSync('schema.sql', 'utf8'));
  const D1 = d1();
  env = { DB: D1, STAGES: { idFromName: (id) => id, get: (id) => stub(id) } };
  useDb(D1);
  made = []; shut = []; isAdmin = true;
  const table = [];
  const route = (method, path, ...steps) => table.push({ method, path, run: async (c) => { for (const s of steps) { const r = await s(c); if (r) return r; } } });
  mountStageDoor(route);
  mountJoin(route, () => (isAdmin ? null : new Response(JSON.stringify({ error: 'forbidden' }), { status: 403 })));
  call = async (method, path, data) => {
    const req = new Request(`https://thenutpub.com${path}`, { method, headers: { Origin: 'https://thenutpub.com' }, body: data ? JSON.stringify(data) : undefined });
    const url = new URL(req.url);
    for (const r of table) {
      if (r.method !== method) continue;
      const params = typeof r.path === 'string' ? (r.path === url.pathname ? {} : null) : url.pathname.match(r.path)?.groups ?? null;
      if (!params) continue;
      const res = await r.run({ req, url, params, env });
      return { status: res.status, ...(await res.json()) };
    }
    throw new Error(`no route ${method} ${path}`);
  };
});
const invite = (name = 'Sam', hold = null) => call('POST', '/api/admin/artists', { name, hold });
const codeOf = (link) => link.code;
const join = async (code, address, p, how = 'make') => call('POST', '/api/join', { code, address, how, ...(how === 'use' ? await p.get(await makeChallenge()) : await p.create(await makeChallenge())), name: 'Sam · The NutPub · Artist · 29 Nov ’26' });
const free = (code, address) => call('POST', '/api/join/address', { code, address });
const kind = (id) => db.prepare('SELECT kind FROM stages WHERE id = ?').get(id)?.kind;

test('an invite works once: the artist picks an address, makes a passkey and gets a stage of their own, kept', async () => {
  const inv = await invite('Sam');
  assert.equal(inv.status, 200);
  assert.match(inv.code, /^[0-9A-HJKMNP-TV-Z]{10}$/); // typed on /join as K7QXM-3PAT2
  assert.equal((await call('POST', '/api/join/invite', { code: `${inv.code.slice(0, 5).toLowerCase()}-${inv.code.slice(5)}` })).name, 'Sam'); // any case, a dash
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM artist_invites WHERE invite = ?').get(inv.code).n, 0); // only its SHA-256
  assert.deepEqual(await call('POST', '/api/join/invite', { code: inv.code }), { status: 200, name: 'Sam', hold: null, until: inv.until });
  assert.equal((await free(inv.code, 'sam-sings')).free, true);
  const p = await phone();
  const out = await join(inv.code, 'sam-sings', p);
  assert.equal(out.status, 200);
  assert.equal(out.stage, 'sam-sings');
  assert.equal(out.url, `https://sam-sings.thenutpub.com/my-ticket?in#h=${'c'.repeat(32)}`); // straight onto Your ticket
  assert.match(out.link, /^[0-9a-f]{32}$/);
  assert.deepEqual(made, [['sam-sings', 'sam-sings', null, true, 'Sam', '']]); // kept: no example gigs; the test mint
  assert.equal(kind('sam-sings'), 'artist');
  assert.deepEqual(db.prepare('SELECT stage, role FROM key_stages WHERE key = ?').all(p.id).map((r) => ({ ...r })), [{ stage: 'sam-sings', role: 'artist' }]);
  // Spent: a second go, from this browser or another, gets nothing.
  assert.equal((await call('POST', '/api/join/invite', { code: inv.code })).status, 403);
  assert.equal((await join(inv.code, 'sam-two', await phone())).status, 403);
  // Rajesh's list shows the stage it made.
  const list = await call('GET', '/api/admin/artists');
  assert.deepEqual(list.artists.map((a) => [a.name, a.stage, a.until]), [['Sam', 'sam-sings', null]]);
});

test('a producer invite from an invited artist’s Cellar opens on /crew (the address isn’t a six-letter practice id)', async () => {
  const inv = await invite('Sam');
  await join(inv.code, 'sam-sings', await phone());
  const out = await call('POST', '/api/crew/invite', { stage: 'sam-sings', code: 'e'.repeat(32) });
  assert.equal(out.status, 200);
  assert.equal(out.role, 'producer');
  assert.equal((await call('POST', '/api/crew/invite', { stage: 'mint', code: 'e'.repeat(32) })).status, 403); // a site word: never a stage
  assert.deepEqual((await call('GET', '/api/stages/open?ids=sam-sings,nope-gone')).open, ['sam-sings']);
});

test('Sign in on the home page: the passkey brings the artist back to their own stage', async () => {
  const inv = await invite('Sam');
  const p = await phone();
  await join(inv.code, 'sam', p);
  const back = await call('POST', '/api/stages/back', await p.get(await makeChallenge()));
  assert.equal(back.status, 200);
  assert.deepEqual(back.stages.map((s) => [s.stage, s.role, s.url]), [['sam', 'artist', `https://sam.thenutpub.com/#h=${'d'.repeat(32)}`]]);
});

test('an artist with a NutPub passkey already can use it, and keeps their other gigs', async () => {
  const p = await phone();
  await call('POST', '/api/artist', { ...(await p.create(await makeChallenge())), name: 'The NutPub · Artist · 22 Nov ’26' });
  const inv = await invite('Sam');
  const out = await join(inv.code, 'sam', p, 'use');
  assert.equal(out.status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM artist_keys').get().n, 1); // no second passkey
  assert.deepEqual(db.prepare('SELECT stage FROM key_stages WHERE key = ?').all(p.id).map((r) => r.stage), ['sam']);
});

test('an invite runs out after 7 days, and a cancelled one stops at once', async () => {
  const inv = await invite('Sam');
  db.prepare('UPDATE artist_invites SET until = ?').run(Date.now() - 1);
  assert.equal((await call('POST', '/api/join/invite', { code: inv.code })).status, 403);
  assert.equal((await free(inv.code, 'sam')).status, 403);
  assert.equal((await join(inv.code, 'sam', await phone())).status, 403);
  assert.equal(INVITE_MS, 7 * 86_400_000);
  const two = await invite('Jo');
  assert.equal((await call('DELETE', `/api/admin/artists/${two.id}`)).status, 200);
  assert.equal((await call('POST', '/api/join/invite', { code: two.code })).status, 403);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM stages').get().n, 0);
});

test('two browsers with one invite: only one gets a stage', async () => {
  const inv = await invite('Sam');
  const [a, b] = await Promise.all([join(inv.code, 'sam-a', await phone()), join(inv.code, 'sam-b', await phone())]);
  assert.deepEqual([a.status, b.status].sort(), [200, 403]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM stages WHERE kind = 'artist'").get().n, 1);
});

test('addresses: the shape, the site’s own words, the NutPub’s name, taken and held ones', async () => {
  for (const ok of ['sam', 'sam-sings', 'dj-k9', 'a1b2c3', 'x'.repeat(20)]) assert.equal(addressShape(ok), true, ok);
  for (const no of ['', 'ab', 'x'.repeat(21), '-sam', 'sam-', 'sam--x', 'Sam', 'sam.x', 'sam_x', 'xn--sam', 'sä']) assert.equal(addressShape(no), false, no);
  for (const word of ['www', 'api', 'mint', 'relay', 'demo', 'judge', 'join', 'cellar', 'longy', 'frankie', 'admin', 'thenutpub', 'nutpub-official', 'the-nut-pub', 'refueler-labs']) assert.equal(reservedWord(word), true, word);
  assert.equal(reservedWord('sam'), false);
  const inv = await invite('Sam');
  const said = async (address) => { const r = await free(inv.code, address); return r.free ? 'free' : r.why; };
  assert.equal(await said('Sam!'), 'shape');
  assert.equal(await said('mint'), 'reserved');
  assert.equal(await said('nutpub-sam'), 'reserved');
  db.prepare("INSERT INTO stages (id, created) VALUES ('fhrhp8', ?)").run(new Date().toISOString()); // a judge's practice stage
  assert.equal(await said('fhrhp8'), 'taken');
  await invite('Jo', 'jojo'); // kept for Jo
  assert.equal(await said('jojo'), 'held');
  assert.equal((await join(inv.code, 'jojo', await phone())).error, 'held');
  assert.equal((await join(inv.code, 'mint', await phone())).error, 'reserved');
  assert.equal(await said('sam'), 'free');
});

test('a held address is free to its own invite, shown on open, and can’t be held twice', async () => {
  const jo = await invite('Jo', 'jojo');
  assert.equal(jo.hold, 'jojo');
  assert.equal((await call('POST', '/api/join/invite', { code: jo.code })).hold, 'jojo');
  assert.equal((await free(jo.code, 'jojo')).free, true);
  assert.equal((await invite('Joanne', 'jojo')).error, 'held');
  assert.equal((await invite('Mint', 'mint')).error, 'reserved');
  assert.equal((await join(jo.code, 'jojo', await phone())).status, 200);
  assert.equal((await invite('Joanne', 'jojo')).error, 'taken');
  // A hold that ran out frees the name.
  const sam = await invite('Sam', 'sam');
  db.prepare('UPDATE artist_invites SET until = ? WHERE id = ?').run(Date.now() - 1, sam.id);
  assert.equal((await invite('Samira', 'sam')).status, 200);
});

test('looking up addresses takes a live invite, and only so many times', async () => {
  assert.equal((await free('0'.repeat(10), 'sam')).status, 403);
  assert.equal((await free('not-a-code', 'sam')).status, 403);
  const inv = await invite('Sam');
  db.prepare('UPDATE artist_invites SET checks = ?').run(CHECKS_EACH);
  assert.equal((await free(inv.code, 'sam')).status, 429);
});

test('only the NutPub’s own Cellar makes invites, and no more than the cap', async () => {
  isAdmin = false;
  assert.equal((await invite('Sam')).status, 403);
  assert.equal((await call('GET', '/api/admin/artists')).status, 403);
  isAdmin = true;
  assert.equal((await call('POST', '/api/admin/artists', { name: '  ' })).error, 'no_name');
  for (let i = 0; i < MAX_ARTISTS; i++) assert.equal((await invite(`Artist ${i}`)).status, 200);
  assert.equal((await invite('One more')).status, 409);
  const list = await call('GET', '/api/admin/artists');
  assert.equal(list.n, MAX_ARTISTS);
  assert.equal(list.max, MAX_ARTISTS);
});

test('an invited artist’s stage is never closed by the 7 days nor to make room; practice stages still are', async () => {
  const inv = await invite('Sam');
  await join(inv.code, 'sam', await phone());
  const old = new Date(Date.now() - 8 * 86_400_000).toISOString();
  db.prepare('UPDATE stages SET created = ?').run(old);
  db.prepare("INSERT INTO stages (id, created) VALUES ('a1b2c3', ?)").run(old); // a judge's, 8 days old
  assert.deepEqual(await closeOldStages(env, Date.now(), stub), ['a1b2c3']);
  assert.equal(kind('sam'), 'artist');
  // Making room takes the oldest practice stage, never the artist's.
  for (let i = 0; i < 3; i++) db.prepare('INSERT INTO stages (id, created) VALUES (?, ?)').run(`p${i}aaa1`, new Date(Date.now() - 7_200_000 + i).toISOString());
  assert.equal(await makeRoom(env, Date.now(), stub), true);
  assert.equal(kind('sam'), 'artist');
  assert.equal(kind('p0aaa1'), undefined);
  // The cap counts practice stages only.
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM stages WHERE kind = 'demo'").get().n, 2);
  // No date: 15 came too soon on 1 Dec (judging still on). 500 is for our own checks, on localhost alone.
  for (const host of ['thenutpub.com', 'sam.thenutpub.com', 'localhost.thenutpub.com', 'notlocalhost', undefined]) assert.equal(maxStages(host), 50, host);
  for (const host of ['localhost', 'nutpub.localhost', '127.0.0.1']) assert.equal(maxStages(host), 500, host);
});

test('an invited artist’s address is a stage; the site’s own names under thenutpub.com are not', () => {
  const site = 'https://thenutpub.com';
  assert.equal(stageIdOf('sam-sings.thenutpub.com', site), 'sam-sings');
  assert.equal(stageIdOf('fhrhp8.thenutpub.com', site), 'fhrhp8');
  assert.equal(stageIdOf('sam.localhost', site), 'sam');
  for (const host of ['www.thenutpub.com', 'mint.thenutpub.com', 'relay.thenutpub.com', 'thenutpub.com', 'sam.example.com', 'a.b.thenutpub.com']) assert.equal(stageIdOf(host, site), null, host);
});

test('the join page and the invite routes are on thenutpub.com only', async () => {
  const { withStage } = await import('../server/db.js');
  const stageDb = { id: 'sam', prepare: () => { throw new Error('not here'); } };
  const r = await withStage(stageDb, () => call('POST', '/api/join/invite', { code: '0'.repeat(32) }));
  assert.equal(r.status, 404);
});

// Session 72: real sats. An invite made with `real` gives its stage the Worker's REAL_MINT_URL, kept in the stage for
// good; with no real mint set up it's refused, and every other invite stays on the test mint.
test('real sats: an invite can give its stage the real mint, only when one is set up', async () => {
  configure({ MINT_URL: 'https://testnut.cashu.space', MINT_TEST: '1' });
  const no = await call('POST', '/api/admin/artists', { name: 'Kat', real: true });
  assert.equal(no.status, 409);
  assert.equal(no.error, 'no_real_mint');
  assert.equal((await call('GET', '/api/admin/artists')).realMint, null);
  configure({ MINT_URL: 'https://testnut.cashu.space', MINT_TEST: '1', REAL_MINT_URL: 'https://mint.example/Bitcoin/' });
  const list = await call('GET', '/api/admin/artists');
  assert.equal(list.realMint, 'https://mint.example/Bitcoin');
  const inv = await call('POST', '/api/admin/artists', { name: 'Kat', real: true });
  assert.equal(inv.status, 200);
  assert.equal(inv.real, true);
  const test = await invite('Jo');
  assert.equal(test.real, false);
  assert.deepEqual((await call('GET', '/api/admin/artists')).artists.map((a) => [a.name, a.real]), [['Kat', true], ['Jo', false]]);
  // A later change to REAL_MINT_URL doesn't move an invite already made: it keeps the mint it was made with.
  configure({ MINT_URL: 'https://testnut.cashu.space', MINT_TEST: '1', REAL_MINT_URL: 'https://other.example' });
  assert.equal((await join(inv.code, 'kat-plays', await phone())).status, 200);
  assert.equal((await join(test.code, 'jo-plays', await phone())).status, 200);
  assert.deepEqual(made.map((m) => [m[0], m[5]]), [['kat-plays', 'https://mint.example/Bitcoin'], ['jo-plays', '']]);
  configure({ MINT_URL: 'https://testnut.cashu.space', MINT_TEST: '1' });
});
