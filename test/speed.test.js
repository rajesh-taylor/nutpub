// Session 73: page speed. The home page's passkey loads no Cashu maths, built pieces of script are kept by the browser,
// and a request answered without reading its body has it read first (a refused photo upload froze its stage).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { derive as small } from '../server/hkdf.js';
import { derive as fromBlind } from '../server/blind.js';
import { chain, json } from '../server/http.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the seal\'s key helper is the same function, and seal.js no longer imports blind.js (cashu-ts)', async () => {
  assert.equal(small, fromBlind);
  const seed = new Uint8Array(32).fill(7);
  assert.deepEqual(await small(seed, 'ticket-seal'), await fromBlind(seed, 'ticket-seal'));
  const seal = read('client/seal.js');
  assert.match(seal, /from '\.\.\/server\/hkdf\.js'/);
  assert.doesNotMatch(seal, /^import .*(blind\.js|cashu-ts)/m);
  assert.doesNotMatch(read('server/hkdf.js'), /^import /m);
});

test('a refused request with a body has it read before the answer; nothing read twice', async () => {
  const refuse = () => json({ error: 'forbidden' }, 403);
  const big = new Uint8Array(300_000);
  const c = { req: new Request('http://x/api/admin/photo', { method: 'PUT', body: big }) };
  const res = await chain(refuse, () => null)(c);
  assert.equal(res.status, 403);
  assert.equal(c.req.bodyUsed, true);
  // A route that read its body is left alone; so is a GET (no body) and a not-found.
  const reads = { req: new Request('http://x/a', { method: 'POST', body: '{"a":1}' }) };
  const out = await chain(async (cc) => json(await cc.req.json()))(reads);
  assert.deepEqual(await out.json(), { a: 1 });
  assert.equal((await chain()({ req: new Request('http://x/none') })).status, 404);
  const lost = { req: new Request('http://x/none', { method: 'PUT', body: big }) };
  assert.equal((await chain(() => null)(lost)).status, 404);
  assert.equal(lost.req.bodyUsed, true);
});

test('built pieces of script go to /js/chunks, kept a year; old builds cleared first', () => {
  const build = JSON.parse(read('package.json')).scripts.build;
  assert.match(build, /^rm -rf public\/js && esbuild /);
  assert.match(build, /--chunk-names=chunks\/\[name\]-\[hash\]/);
  const headers = read('public/_headers');
  assert.match(headers, /^\/js\/chunks\/\*\n {2}Cache-Control: public, max-age=31536000, immutable$/m);
  assert.match(headers, /^\/fonts\/\*\n {2}Cache-Control: public, max-age=31536000, immutable$/m);
  // Entry scripts keep their names (pages link them with ?v=<deploy>): never kept long.
  assert.doesNotMatch(headers, /^\/js\/\*$/m);
});
