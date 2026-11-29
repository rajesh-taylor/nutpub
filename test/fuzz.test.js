// What comes in from outside (session 68): every route, read from server/*.js, sent the wrong thing: no lock, the
// setup key and a fan pass; bodies empty, null, a list, half-written, the wrong types, too long; every header the
// server reads too long or malformed; with the mint down and the mint answering nonsense. None may answer 500 or show
// a JavaScript error. Then the 402 gate with coins made up on the spot: too many, too much, the same twice.
// Nothing here signs or encrypts anything of the NutPub's. Run: npm test
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { getEncodedToken, blindMessage, createBlindSignature, createDLEQProof, unblindSignature, getPubKeyFromPrivKey } from '@cashu/cashu-ts';
import { configure } from '../server/config.js';
import { sqliteStage, withStage, useDb, d1Stage } from '../server/db.js';
import { serve } from '../server/app.js';
import { MAX_COINS } from '../server/gate.js';

const schema = readFileSync('schema.sql', 'utf8');
const SETUP = 'a'.repeat(64);
const STAGE = 'k3f9x2';
const MINT = 'https://mint.test';
const KEYSET = '00ad268c4d1f5826';
// The test mint's keys, one per amount as a real mint's: TEST ONLY. Its coins carry real DLEQ proofs (NUT-12), so the
// gate's check runs.
const PRIVS = Object.fromEntries(Array.from({ length: 42 }, (_, i) => [String(2 ** i), Uint8Array.from(Buffer.from(`${'6d'.repeat(31)}${(i + 1).toString(16).padStart(2, '0')}`, 'hex'))]));
const KEYS = Object.fromEntries(Object.entries(PRIVS).map(([amount, k]) => [amount, Buffer.from(getPubKeyFromPrivKey(k)).toString('hex')]));

function fakeStorage() {
  const db = new DatabaseSync(':memory:');
  return {
    db,
    sql: { exec: (text, ...args) => {
      if (!args.length && text.trim().replace(/;\s*$/, '').includes(';')) { db.exec(text); return { toArray: () => [] }; }
      const st = db.prepare(text);
      const rows = st.columns().length ? st.all(...args) : (st.run(...args), []);
      return { toArray: () => rows.map((r) => ({ ...r })) };
    } },
    transactionSync: (fn) => { db.exec('BEGIN'); try { const out = fn(); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } },
    setAlarm: async () => {},
  };
}
function d1(front) {
  const statement = (text, args = []) => ({
    text, args, bind: (...a) => statement(text, a),
    first: async () => front.prepare(text).get(...args) ?? null,
    all: async () => ({ results: front.prepare(text).all(...args) }),
    run: async () => { const r = front.prepare(text).run(...args); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
  });
  return { prepare: (text) => statement(text), batch: async (list) => { const out = []; for (const s of list) out.push(await s.run()); return out; } };
}
// A Durable Object or KV namespace that answers every call with nothing.
const nothing = () => new Proxy({}, { get: (_, k) => (k === 'then' ? undefined : async () => null) });

// Every route, from the source: the regex ones filled in with a likely value and an unlikely one.
function routes() {
  const list = [];
  for (const f of readdirSync('server').filter((n) => n.endsWith('.js'))) {
    for (const [, method, plain, rx, name] of readFileSync(`server/${f}`, 'utf8').matchAll(/route\('(GET|POST|PUT|DELETE)',\s*(?:'([^']+)'|\/\^(.*?)\$\/|(\w+))/g)) {
      if (plain) { list.push([method, plain]); continue; }
      if (name === 'one') { list.push([method, '/api/admin/photo/wide1']); continue; }
      if (!rx) continue;
      const base = rx.replace(/\\\//g, '/').replace(/\\\./g, '.');
      const fill = (v) => base.replace(/\(\?<\w+>([^)]*)\)/g, (_, p) => v(p));
      const likely = (p) => (p.includes('{12}') ? 'abcdefabcdef' : p.includes('{32}') ? 'a'.repeat(32) : p === '\\d+' ? '1' : p.startsWith('tall') ? 'tall1' : p.includes('html') ? 'nope.html' : '21');
      list.push([method, fill(likely)], [method, fill((p) => (p === '\\d+' ? '9'.repeat(30) : p === '[^/]+' ? '-5' : likely(p)))]);
      if (base.includes('[^/]+')) for (const s of ['NaN', '1e400', '%ZZ', 'x'.repeat(3000), '0.5']) list.push([method, fill((p) => (p === '[^/]+' ? s : likely(p)))]);
    }
  }
  for (const q of ['/api/tick?after=-1', '/api/tick?after=abc&id=x', '/api/fan-qr.svg?id=1e400', `/api/door/ticket.pkpass?code=${'z'.repeat(5000)}`,
    '/api/door/ticket.gwallet?code=%00', `/api/stages/open?ids=${'abcde1,'.repeat(500)}`, '/api/live/token?start=1', '/longy', '/longy/screen', '/set-media/a.mp3']) list.push(['GET', q]);
  return list;
}

const wrong = Object.fromEntries(['text', 'name', 'words', 'show', 'token', 'code', 'step', 'moved', 'pass', 'event', 'sats', 'n', 'id', 'ids', 'key',
  'pubkey', 'on', 'challenge', 'credential', 'signature', 'gig', 'by', 'proof', 'slot', 'icon', 'role', 'content', 'tags', 'sig', 'list'].map((k, i) => [k, [123, {}, 'x', [], -1, true][i % 6]]));
const BODIES = [undefined, '', 'null', '[]', '"s"', '7', '{"a":', '{"__proto__":{"x":1},"constructor":{"prototype":{"y":1}}}', JSON.stringify(wrong),
  JSON.stringify(Object.fromEntries(Object.keys(wrong).map((k) => [k, 'x'.repeat(400)]))), JSON.stringify({ show: { artist: [], splits: 'x', lightning: 5, price: 'x', tip: 'x' } }),
  JSON.stringify({ event: { kind: 'x', tags: 'x', content: {}, pubkey: 'zz', sig: 1 } }), 'x'.repeat(17000)];
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const HEADERS = [{ 'X-Pass': 'z'.repeat(5000) }, { 'X-Cashu': 'cashuBgarbage' }, { 'X-Cashu': `cashuA${b64({ token: [{ mint: 'x', proofs: 'y' }] })}` },
  { 'X-Cashu': `cashuB${'A'.repeat(8000)}` }, { 'X-Cashu': 'cashuB' }, { 'X-Mod': 'z'.repeat(5000) }, { 'X-Door': 'z'.repeat(5000) }, { 'X-Screen': 'z'.repeat(5000) },
  { 'X-Blind': 'a'.repeat(5000) }, { 'X-Message': '%E0%A4%A' }, { 'X-Artist-Link': 'z'.repeat(5000) }, { Origin: 'null' }, { Origin: 'garbage' },
  { 'Content-Length': 'abc' }, { 'X-Admin': 'b'.repeat(64) }];
const JS_ERROR = /Cannot read|is not a function|is not iterable|Unexpected token|SQLITE|TypeError|RangeError/;

let env; let stage; let stageDb; let apex; let mint;
const realFetch = globalThis.fetch;
beforeEach(() => {
  configure({ MINT_URL: MINT, SITE_URL: 'https://thenutpub.com', ADMIN_KEY: 'longys-key', UPFRONT: '1' });
  const storage = fakeStorage();
  storage.sql.exec(schema);
  stageDb = storage.db;
  stage = sqliteStage(storage, { id: STAGE, adminKey: SETUP, made: new Date().toISOString() });
  const front = new DatabaseSync(':memory:');
  front.exec(schema);
  env = { DB: d1(front), STAGES: { idFromName: (id) => id, get: () => nothing() }, PHOTOS: nothing(), ASSETS: { fetch: async () => new Response('', { status: 404 }) },
    MINT_URL: MINT, SITE_URL: 'https://thenutpub.com', ADMIN_KEY: 'longys-key', UPFRONT: '1' };
  useDb(env.DB);
  apex = d1Stage(env.DB);
  mint = 'down';
  globalThis.fetch = async (url, init) => {
    url = String(url);
    if (mint === 'down') throw new TypeError('fetch failed');
    if (mint === 'junk') return new Response('not json', { status: 200 });
    if (url.endsWith('/v1/keysets')) return Response.json({ keysets: [{ id: KEYSET, unit: 'sat', active: true }] });
    if (url.endsWith(`/v1/keys/${KEYSET}`) && mint !== 'keyless') return Response.json({ keysets: [{ id: KEYSET, unit: 'sat', keys: KEYS }] });
    if (url.endsWith('/v1/checkstate')) return Response.json({ states: JSON.parse(init.body).Ys.map((Y) => ({ Y, state: 'UNSPENT' })) }); // a real mint, to a coin it never signed
    return Response.json({ keysets: 'x', keys: null, state: [], name: 1 });
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

async function call(where, method, path, data, headers = {}) {
  const host = where === 'stage' ? `${STAGE}.thenutpub.com` : 'thenutpub.com';
  const init = { method, headers: { 'Content-Type': 'application/json', ...headers } };
  if (data !== undefined && method !== 'GET') init.body = data;
  const res = await withStage(where === 'stage' ? stage : apex, () => serve(new Request(`https://${host}${path}`, init), env));
  return { status: res.status, text: await res.text() };
}
const quiet = async (fn) => { const log = console.log; console.log = () => {}; try { return await fn(); } finally { console.log = log; } };

test('every route, sent the wrong thing, answers without a 500 or a JavaScript error', { timeout: 120_000 }, async () => {
  const list = routes();
  assert.ok(list.length > 150, `${list.length} routes read from server/`);
  const bad = [];
  await quiet(async () => {
    for (mint of ['down', 'junk', 'odd']) {
      for (const where of ['stage', 'apex']) {
        const pass = JSON.parse((await call(where, 'POST', '/api/pass')).text).pass;
        const locks = [{}, { 'X-Admin': where === 'stage' ? SETUP : 'longys-key' }, { 'X-Pass': pass }];
        for (const [method, path] of list) {
          const check = (r, what) => { if (r.status >= 500 && r.status !== 502 && r.status !== 503 || JS_ERROR.test(r.text)) bad.push(`${mint} ${where} ${method} ${path.slice(0, 50)} ${what}: ${r.status} ${r.text.slice(0, 100)}`); };
          for (const lock of locks) for (const b of BODIES) check(await call(where, method, path, b, lock), String(b).slice(0, 20));
          for (const h of HEADERS) for (const lock of locks) check(await call(where, method, path, '{}', { ...lock, ...h }), Object.keys(h)[0]);
        }
      }
    }
  });
  assert.deepEqual([...new Set(bad)], []);
});

test('a judge’s stage from a browser that sends Origin: null gets the address the request came to', async () => {
  const r = await quiet(() => call('apex', 'POST', '/api/stages/judge', JSON.stringify({ gig: 'longy' }), { Origin: 'null' }));
  assert.equal(r.status, 200);
  assert.match(JSON.parse(r.text).url, /^https:\/\/[a-z0-9]+\.thenutpub\.com\/#h=/);
});

test('the setup key: right opens, wrong, empty or another length is refused', async () => {
  for (const [key, status] of [[SETUP, 200], ['b'.repeat(64), 403], ['', 403], [SETUP.slice(1), 403], [`${SETUP}a`, 403]]) {
    assert.equal((await call('stage', 'GET', '/api/admin/chat-words', undefined, key ? { 'X-Admin': key } : {})).status, status, key.slice(0, 4));
  }
});

// Coins signed here by the test mint's key, with their DLEQ proofs; made-up ones beside them, never signed by any mint.
// Before the mint's signature is checked: never more than asked, never more than 64 coins, never the same coin twice.
test('the 402 gate: too many coins, too much, the same coin twice, forged coins, refused before anything is kept', async () => {
  mint = 'odd';
  const sk = secp256k1.utils.randomSecretKey();
  const artist = Buffer.from(secp256k1.getPublicKey(sk, true)).toString('hex');
  assert.equal((await call('stage', 'PUT', '/api/admin/artist-key', JSON.stringify({ pubkey: artist }), { 'X-Admin': SETUP })).status, 200);
  const pass = JSON.parse((await call('stage', 'POST', '/api/pass')).text).pass;
  const hex = (b) => Buffer.from(b).toString('hex');
  const hex32 = () => hex(crypto.getRandomValues(new Uint8Array(32)));
  const point = () => hex(secp256k1.getPublicKey(secp256k1.utils.randomSecretKey(), true));
  const coin = (amount) => {
    const secret = JSON.stringify(['P2PK', { nonce: hex32(), data: artist, tags: [['sigflag', 'SIG_INPUTS']] }]);
    const { B_, r } = blindMessage(new TextEncoder().encode(secret));
    const { C_ } = createBlindSignature(B_, PRIVS[amount], KEYSET);
    const { e, s } = createDLEQProof(B_, PRIVS[amount]);
    const C = unblindSignature(C_, r, secp256k1.Point.fromHex(KEYS[amount])).toHex(true);
    return { id: KEYSET, amount, secret, C, dleq: { e: hex(e), s: hex(s), r: r.toString(16).padStart(64, '0') } };
  };
  const token = (proofs) => getEncodedToken({ mint: MINT, unit: 'sat', proofs });
  const tip = async (t, sats = 21) => { const r = await quiet(() => call('stage', 'GET', `/api/tip/${sats}`, undefined, { 'X-Pass': pass, 'X-Cashu': t })); return { status: r.status, ...JSON.parse(r.text) }; };
  const kept = () => stageDb.prepare('SELECT COUNT(*) AS n FROM locked').get().n;

  assert.equal((await tip(token([coin(2 ** 40)]))).error, 'too_much');
  assert.equal((await tip(token([coin(16), coin(8)]))).error, 'too_much'); // 24 for 21: more than a sat a coin over
  assert.equal((await tip(token(Array.from({ length: MAX_COINS + 1 }, () => coin(1))), MAX_COINS + 1)).error, 'too_many_coins');
  // The mint's keys missing or junk: it isn't answering, never a JavaScript error. First in this file to need the keys
  // (they're kept once fetched).
  mint = 'keyless';
  const r = await tip(token([coin(16), coin(4), coin(1)]));
  assert.equal(r.status, 502);
  assert.ok(!JS_ERROR.test(r.detail), r.detail);
  mint = 'odd';
  const twice = coin(16);
  assert.equal((await tip(token([twice, twice]), 32)).error, 'reused');
  // Forged: a made-up C with a real coin's proof, a real coin's C under another amount, a coin without its proof. Each
  // among real coins, last, so the good ones before it are checked first.
  const made = { ...coin(16), C: point() };
  assert.equal((await tip(token([coin(4), coin(1), made]))).error, 'bad_dleq');
  assert.equal((await tip(token([coin(4), coin(1), { ...coin(8), amount: 16 }]))).error, 'bad_dleq');
  const { dleq, ...bare } = coin(16);
  assert.equal((await tip(token([coin(4), coin(1), bare]))).error, 'no_dleq');
  assert.equal(kept(), 0);

  const once = token([coin(16), coin(4), coin(1)]);
  assert.equal((await tip(once)).tipped, 21);
  assert.equal((await tip(once)).error, 'reused');
  assert.equal((await tip(token([coin(16), coin(4), coin(2)]))).tipped, 22); // a sat over, for the mint's fee
  assert.equal((await tip(token(Array.from({ length: MAX_COINS }, () => coin(1))), MAX_COINS)).tipped, MAX_COINS);
  assert.equal(kept(), 3);

  // DLEQ=0 with the test mint: forged coins get through (Collect refuses them later); a real mint always checks.
  env.DLEQ = '0';
  assert.equal((await tip(token([coin(4), coin(1), { ...coin(16), C: point() }]))).tipped, 21);
  env.MINT_TEST = '0';
  assert.equal((await tip(token([coin(4), coin(1), { ...coin(16), C: point() }]))).error, 'bad_dleq');
});
