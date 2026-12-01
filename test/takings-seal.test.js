// The takings key kept with the artist's passkey (session 76, client/takings-seal.js and server/takings-seal.js). Known
// answers worked out with node:crypto (not WebCrypto, so the two check each other); then the global rule's checks: its
// own key (not the ticket seal's), a fresh nonce per seal, and a copy that opens only with its own passkey, on its own
// stage. Then the stage's routes: the setup key, the artist's own passkeys only, set once, cleared by the 12 words.
// Session 77: a copy is kept only with a real press of its passkey, checked by the stage; and the stage's own page signs
// the artist in with one press (thenutpub.com's passkey asked from <id>.thenutpub.com), giving back that passkey's copy.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { hkdfSync, createCipheriv } from 'node:crypto';
import { sealTakings, openTakings, sealAad, isTakingsSeal, TAKINGS_INPUT, MAX_KEYS } from '../client/takings-seal.js';
import { derive } from '../server/hkdf.js';
import { mountTakingsSeal } from '../server/takings-seal.js';
import { mountRecover } from '../server/recover.js';
import { withStage, kv } from '../server/db.js';
import { makeChallenge, b64u } from '../server/passkey.js';
import { recoverPublic, signRecover } from '../client/recover.js';

const bytes = (n, f) => Uint8Array.from({ length: n }, (_, i) => f(i));
const PRF = bytes(32, (i) => i); // 00 01 … 1f
const SEED = bytes(64, (i) => 0x40 + i);
const K1 = bytes(32, (i) => 0x90 + i);
const K2 = bytes(32, (i) => 0xe0 - i);
const NONCE = bytes(12, (i) => 0xc0 + i);
const CRED = 'cred-AAAAAAAAAAAAAAAA';
const AAD = sealAad('x7k2p9', CRED);
const hex = (b) => Buffer.from(b).toString('hex');
const unb64u = (t) => new Uint8Array(Buffer.from(t, 'base64url'));

test('the seal key: HKDF-SHA256, info "refueler.nutpub.takings-seal.v1" ‖ 0x00; not the ticket seal’s key', async () => {
  const info = Buffer.concat([Buffer.from('refueler.nutpub.takings-seal.v1'), Buffer.from([0])]);
  assert.equal(hex(hkdfSync('sha256', PRF, Buffer.alloc(0), info, 32)), KEY_HEX);
  assert.equal(hex(await derive(PRF, 'takings-seal')), KEY_HEX);
  assert.notEqual(hex(await derive(PRF, 'ticket-seal')), KEY_HEX); // one key per job, even from one answer
  assert.equal(new TextDecoder().decode(TAKINGS_INPUT), 'refueler.nutpub.takings-seal.v1');
});

test('the AAD: tag ‖ 0 ‖ stage ‖ 0 ‖ passkey id', () => {
  assert.equal(hex(AAD), hex(Buffer.from('refueler.nutpub.takings-seal.v1\0x7k2p9\0cred-AAAAAAAAAAAAAAAA')));
});

test('known answer: the sealed copy, byte for byte (and node:crypto’s AES-GCM agrees)', async () => {
  const text = await sealTakings(PRF, { seed: SEED, keys: [K1, K2] }, AAD, NONCE);
  assert.equal(hex(unb64u(text)), SEALED_HEX);
  const c = createCipheriv('aes-256-gcm', Buffer.from(KEY_HEX, 'hex'), NONCE);
  c.setAAD(AAD);
  const ct = Buffer.concat([c.update(Buffer.concat([SEED, K1, K2])), c.final(), c.getAuthTag()]);
  assert.equal(`01${hex(NONCE)}${ct.toString('hex')}`, SEALED_HEX);
  assert.ok(isTakingsSeal(text));
  const back = await openTakings(PRF, text, AAD);
  assert.deepEqual(back.seed, SEED);
  assert.deepEqual(back.keys, [K1, K2]);
});

test('every seal takes a new nonce', async () => {
  const a = unb64u(await sealTakings(PRF, { seed: SEED, keys: [K1] }, AAD));
  const b = unb64u(await sealTakings(PRF, { seed: SEED, keys: [K1] }, AAD));
  assert.notEqual(hex(a.slice(1, 13)), hex(b.slice(1, 13)));
  assert.notEqual(hex(a), hex(b));
});

test('only its own passkey opens it, on its own stage', async () => {
  const text = await sealTakings(PRF, { seed: SEED, keys: [K1] }, AAD);
  await assert.rejects(openTakings(bytes(32, () => 7), text, AAD), /bad_seal/); // another passkey's answer
  await assert.rejects(openTakings(PRF, text, sealAad('x7k2p9', 'cred-BBBBBBBBBBBBBBBB')), /bad_seal/); // another passkey's id
  await assert.rejects(openTakings(PRF, text, sealAad('q4m8z1', CRED)), /bad_seal/); // moved to another stage
  const b = unb64u(text); b[40] ^= 1; // a changed copy
  await assert.rejects(openTakings(PRF, Buffer.from(b).toString('base64url'), AAD), /bad_seal/);
  await assert.rejects(openTakings(PRF, 'short', AAD), /bad_seal/);
});

test('refuses what isn’t a seed, a key or a PRF answer', async () => {
  await assert.rejects(sealTakings(PRF, { seed: bytes(32, () => 1) }, AAD), /bad_seed/);
  await assert.rejects(sealTakings(PRF, { seed: SEED, keys: [bytes(31, () => 1)] }, AAD), /bad_keys/);
  await assert.rejects(sealTakings(PRF, { seed: SEED, keys: Array(MAX_KEYS + 1).fill(K1) }, AAD), /bad_keys/);
  await assert.rejects(sealTakings(bytes(16, () => 1), { seed: SEED }, AAD), /bad_prf/);
  await assert.rejects(sealTakings(PRF, { seed: SEED }, AAD, bytes(8, () => 1)), /bad_nonce/);
  assert.equal(isTakingsSeal('A'.repeat(124)), true); // 93 bytes: a seed and no keys
  assert.equal(isTakingsSeal('A'.repeat(125)), false);
  assert.equal(isTakingsSeal('A'.repeat(82)), false); // a ticket's seal isn't one
});

// ---- The stage's routes, on a stage (its own SQLite) beside thenutpub.com's D1 (as test/recover.test.js).
let stageSql; let frontSql; let stage; let call;
const fake = (sqlite) => {
  const statement = (text, args = []) => ({
    text, args, bind: (...a) => statement(text, a),
    first: async () => sqlite.prepare(text).get(...args) ?? null,
    all: async () => ({ results: sqlite.prepare(text).all(...args) }),
    run: async () => { const r = sqlite.prepare(text).run(...args); return { meta: { changes: Number(r.changes) } }; },
  });
  return { prepare: (text) => statement(text), batch: async (list) => { const out = []; for (const s of list) out.push(await s.run()); return out; } };
};
const MINE = 'cred-MINEmineMINEmine'; const SECOND = 'cred-SECONDsecond22'; const CREW = 'cred-PRODUCERprod33';
// A password manager's passkey (ES256) for `site`, pressed on the page at `origin` (as test/artist-passkey.test.js).
const utf8 = new TextEncoder();
const sha256 = async (b) => new Uint8Array(await crypto.subtle.digest('SHA-256', b));
const cat = (...p) => Uint8Array.from(p.flatMap((x) => [...x]));
const rawToDer = (raw) => {
  const int = (b) => { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; b = b.slice(i); if (b[0] & 0x80) b = cat([0], b); return cat([0x02, b.length], b); };
  const body = cat(int(raw.slice(0, 32)), int(raw.slice(32)));
  return cat([0x30, body.length], body);
};
async function passkey(id) {
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return {
    id,
    publicKey: b64u.enc(await crypto.subtle.exportKey('spki', keys.publicKey)),
    press: async (challenge, { site = 'thenutpub.com', origin = 'https://x7k2p9.thenutpub.com' } = {}) => {
      const ad = cat(await sha256(utf8.encode(site)), [0x01 | 0x04 | 0x08 | 0x10], [0, 0, 0, 0]);
      const cd = b64u.enc(utf8.encode(JSON.stringify({ type: 'webauthn.get', challenge, origin, crossOrigin: false })));
      const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, cat(ad, await sha256(b64u.dec(cd)))));
      return { challenge, id, clientDataJSON: cd, authenticatorData: b64u.enc(ad), signature: b64u.enc(rawToDer(sig)) };
    },
  };
}
const keys = {};
beforeEach(async () => {
  for (const id of [MINE, SECOND, CREW]) keys[id] = await passkey(id);
  stageSql = new DatabaseSync(':memory:');
  stageSql.exec(readFileSync('schema.sql', 'utf8'));
  frontSql = new DatabaseSync(':memory:');
  frontSql.exec(readFileSync('schema.sql', 'utf8'));
  stage = { id: 'x7k2p9', adminKey: 'setup-key', prefix: 'x7k2p9:', ...fake(stageSql) };
  stageSql.prepare("INSERT INTO kv (key, value) VALUES ('stage-self', ?)").run(JSON.stringify({ id: 'x7k2p9', adminKey: 'setup-key' }));
  // The artist's first passkey and one added on another device (artist = the first's id); a producer's passkey.
  const add = frontSql.prepare('INSERT INTO artist_keys (id, name, pubkey, alg, synced, created, artist) VALUES (?, ?, ?, -7, ?, ?, ?)');
  add.run(MINE, 'Longy · The NutPub · 1 Dec ’26', keys[MINE].publicKey, 1, '2026-12-01', MINE);
  add.run(SECOND, 'Longy · The NutPub · 1 Dec ’26 · 2', keys[SECOND].publicKey, 0, '2026-12-02', MINE); // a security key: this device only
  add.run(CREW, 'Jo · The NutPub', keys[CREW].publicKey, 1, '2026-12-01', CREW);
  frontSql.exec(`INSERT INTO key_stages (key, stage, role, created) VALUES ('${MINE}', 'x7k2p9', 'artist', '2026-12-01'), ('${CREW}', 'x7k2p9', 'producer', '2026-12-01')`);
  const env = { DB: fake(frontSql) };
  const table = {};
  const admin = (c) => (c.req.headers.get('X-Admin') === stage.adminKey ? null : new Response('{"error":"forbidden"}', { status: 403 }));
  const route = (method, path, ...steps) => { table[`${method} ${path}`] = async (c) => { for (const s of steps) { const r = await s(c); if (r) return r; } }; };
  mountTakingsSeal(route, admin);
  mountRecover(route, admin);
  call = (method, path, data, headers = {}, at = 'https://x7k2p9.thenutpub.com') => withStage(stage, async () => {
    const req = new Request(`${at}${path}`, { method, headers, body: data ? JSON.stringify(data) : undefined });
    const res = await table[`${method} ${path}`]({ req, url: new URL(req.url), params: {}, env });
    return { status: res.status, ...(await res.json()) };
  });
});
const KEY = { 'X-Admin': 'setup-key' };
const sealFor = (cred) => sealTakings(PRF, { seed: SEED, keys: [K1] }, sealAad('x7k2p9', cred));
const challenge = () => withStage(stage, () => makeChallenge());
const pressOf = async (cred, opts) => keys[cred].press(await challenge(), opts);
// Keep a copy as Keys does: the sealed bytes and a press of that passkey.
const keep = async (cred, sealed, headers = KEY, press) => call('PUT', '/api/admin/takings-seal', { sealed: sealed ?? await sealFor(cred), press: press ?? await pressOf(cred) }, headers);

test('the setup key reads and writes; the artist’s own passkeys only, never a producer’s', async () => {
  const s = await sealFor(MINE);
  assert.equal((await call('GET', '/api/admin/takings-seal')).status, 403);
  assert.equal((await keep(MINE, s, {})).status, 403);
  const st = await call('GET', '/api/admin/takings-seal', null, KEY);
  assert.deepEqual(st.passkeys, [MINE, SECOND]);
  assert.deepEqual(st.about[SECOND], { name: 'Longy · The NutPub · 1 Dec ’26 · 2', synced: false });
  assert.equal((await keep(CREW)).status, 403);
  assert.equal((await keep(MINE, 'not a seal')).status, 400);
  assert.equal((await keep(MINE, s)).status, 200);
  assert.equal((await keep(SECOND)).status, 200); // a passkey that doesn't sync keeps its own
  const got = await call('GET', '/api/admin/takings-seal', null, KEY);
  assert.deepEqual(Object.keys(got.seals).sort(), [MINE, SECOND].sort());
  assert.deepEqual((await openTakings(PRF, got.seals[MINE], sealAad('x7k2p9', MINE))).keys, [K1]);
});

test('a copy is set once per passkey: the same again is fine, another is refused', async () => {
  const s = await sealFor(MINE);
  assert.equal((await keep(MINE, s)).status, 200);
  assert.equal((await keep(MINE, s)).status, 200);
  assert.equal((await keep(MINE)).status, 409);
});

test('a copy is kept only with a real press of its passkey (a stolen setup key alone stores nothing)', async () => {
  const s = await sealFor(MINE);
  assert.equal((await call('PUT', '/api/admin/takings-seal', { cred: MINE, sealed: s }, KEY)).status, 400); // no press
  const used = await pressOf(MINE);
  assert.equal((await keep(MINE, s, KEY, used)).status, 200);
  stageSql.exec("DELETE FROM kv WHERE key LIKE 'takings-seal:%'");
  assert.equal((await keep(MINE, s, KEY, used)).status, 400); // a press counts once
  const forged = await pressOf(MINE);
  assert.equal((await keep(MINE, s, KEY, { ...forged, signature: (await pressOf(SECOND)).signature })).status, 400); // another key's signature
  assert.equal((await keep(MINE, s, KEY, await pressOf(MINE, { origin: 'https://other1.thenutpub.com' }))).status, 400); // another stage's page
  assert.equal((await keep(MINE, s, KEY, await pressOf(MINE, { site: 'x7k2p9.thenutpub.com' }))).status, 400); // not thenutpub.com's passkey
  assert.deepEqual((await call('GET', '/api/admin/takings-seal', null, KEY)).seals, {});
});

test('Sign in with your passkey, on the stage: one press, the setup key and that passkey’s copy back', async () => {
  assert.deepEqual(await call('GET', '/api/stage/passkey'), { status: 200, artist: true });
  const first = await call('POST', '/api/stage/passkey', await pressOf(MINE));
  assert.equal(first.status, 200);
  assert.equal(first.key, 'setup-key');
  assert.equal(first.sealed, null); // no spare yet: signed in all the same
  const s = await sealFor(MINE);
  await keep(MINE, s);
  const again = await call('POST', '/api/stage/passkey', await pressOf(MINE));
  assert.equal(again.sealed, s);
  assert.deepEqual((await openTakings(PRF, again.sealed, sealAad('x7k2p9', MINE))).keys, [K1]);
  assert.equal((await call('POST', '/api/stage/passkey', await pressOf(SECOND))).sealed, null); // its own copy, none yet
  assert.equal((await call('POST', '/api/stage/passkey', await pressOf(CREW))).status, 403); // a producer's: Show Time's way in, not this
  const used = await pressOf(MINE);
  assert.equal((await call('POST', '/api/stage/passkey', used)).status, 200);
  assert.equal((await call('POST', '/api/stage/passkey', used)).status, 400);
  assert.equal((await call('POST', '/api/stage/passkey', await pressOf(MINE, { origin: 'https://other1.thenutpub.com' }))).status, 400);
  assert.equal((await call('POST', '/api/stage/passkey', { ...(await pressOf(MINE)), signature: 'AAAA' })).status, 400);
  assert.equal(frontSql.prepare('SELECT used FROM artist_keys WHERE id = ?').get(MINE).used > '2026', true);
});

test('development: nutpub.localhost’s passkey from <id>.nutpub.localhost', async () => {
  const dev = { site: 'nutpub.localhost', origin: 'http://x7k2p9.nutpub.localhost:8838' };
  const r = await call('POST', '/api/stage/passkey', await pressOf(MINE, dev), {}, 'http://x7k2p9.nutpub.localhost:8838');
  assert.equal(r.key, 'setup-key');
  assert.equal((await call('POST', '/api/stage/passkey', await pressOf(MINE, { ...dev, origin: 'http://other1.nutpub.localhost:8838' }), {}, 'http://x7k2p9.nutpub.localhost:8838')).status, 400);
});

test('the 12 words opening the gig clear every copy', async () => {
  const WORDS = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
  assert.equal((await keep(MINE)).status, 200);
  await withStage(stage, async () => kv.set('recoverKey', await recoverPublic(WORDS)));
  const next = { recoverKey: 'cc'.repeat(32), artistKey: '03' + 'dd'.repeat(32) };
  const ch = await challenge();
  const r = await call('POST', '/api/recover', { challenge: ch, ...next, sig: await signRecover(WORDS, { stage: 'x7k2p9', challenge: ch, ...next }) });
  assert.equal(r.status, 200);
  const after = await call('GET', '/api/admin/takings-seal', null, { 'X-Admin': r.key });
  assert.deepEqual(after.seals, {});
  assert.deepEqual(after.passkeys, []); // off every passkey until the next one adds it again
  assert.equal((await call('POST', '/api/stage/passkey', await pressOf(MINE))).status, 403); // and no passkey signs in here
});

const KEY_HEX = '2b942a809607837910486f4f3fa57ab727e97350cb1443761aa99edd6c0e8732';
const SEALED_HEX = '01c0c1c2c3c4c5c6c7c8c9cacb28e6ca1e5bc9958aa7da16f3ee8b76f97a93a97955c811bdd05a614fee4faf8fecab67015f5e7e597516863c1fe81e1fab0fd6112994ac29416fb1c009674b9c15da156cb2171159922b8a89f7bb648b21fa3ee5334d3daad4aebceb2d06dc3587eda6eaf5cd96ed7fbbb64518081d9ff654c3029b0ef52aba5242c3cd9a8b0b111699e33128666df38b043dbe81fe10';
