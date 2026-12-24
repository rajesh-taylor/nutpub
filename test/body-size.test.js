// A request bigger than its route takes is refused without being read: the size it gives, or the piece that goes over.
import test from 'node:test';
import assert from 'node:assert/strict';
import { kit, people, STAGE } from './stage-kit.js';
import { withStage } from '../server/db.js';
import { serve } from '../server/app.js';
import { body, bytesOf, fits } from '../server/http.js';
import { MAX, takesPicture } from '../server/photo.js';
import { stripeWebhook } from '../server/webhook.js';

const MB = new Uint8Array(1024 * 1024).fill(97);
const long = (mb) => { const seen = { read: 0, let_go: false }; // no length given, one megabyte a piece
  seen.body = new ReadableStream({ pull(c) { seen.read += 1; if (seen.read > mb) c.close(); else c.enqueue(MB); }, cancel() { seen.let_go = true; } }, { highWaterMark: 0 }); return seen; };
const post = (url, b, headers = {}) => new Request(url, { method: 'POST', body: b, headers, duplex: 'half' });

test('a 60 MB request to a stage is refused at its first piece, and the rest let go', async () => {
  const k = kit(); await k.on(() => people());
  const r = long(60);
  const res = await withStage(k.stage, () => serve(post(`https://${STAGE}.thenutpub.com/api/mod/invite`, r.body), k.env));
  assert.equal(res.status, 413);
  assert.ok(r.read <= 2, `${r.read} MB read`);
  assert.equal(r.let_go, true);
});
test('the same on Stripe’s address, before the signature is looked at', async () => {
  const r = long(60);
  const res = await stripeWebhook(post('https://thenutpub.com/api/stripe/webhook', r.body), async () => { throw new Error('never'); }, { secret: 'whsec_x' });
  assert.equal(res.status, 413);
  assert.ok(r.read <= 2, `${r.read} MB read`);
});
test('a length over the limit is refused with nothing read', async () => {
  const r = long(1);
  await assert.rejects(bytesOf(post('https://x.test/', r.body, { 'content-length': '99999' }), 1000), { status: 413 });
  assert.equal(r.read, 0);
});
test('what was taken before still is: 16,384 characters in any alphabet, in pieces of any size', async () => {
  for (const letter of ['a', 'é', 'я', '日', '😀']) {
    const wrap = '{"t":""}'.length;
    const text = JSON.stringify({ t: letter.repeat(Math.floor((16 * 1024 - wrap) / letter.length)) });
    const raw = new TextEncoder().encode(text);
    for (const size of [997, 65_536]) { // 997: cuts letters in two
      let at = 0;
      const s = new ReadableStream({ pull(c) { if (at >= raw.length) return c.close(); c.enqueue(raw.slice(at, at += size)); } });
      assert.equal(JSON.stringify(await body({ req: post('https://x.test/', s) })), text);
    }
    await assert.rejects(body({ req: post('https://x.test/', JSON.stringify({ t: letter.repeat(16 * 1024) })) }), { status: 413 });
  }
});
test('no body, or not JSON: an empty one', async () => {
  assert.deepEqual(await body({ req: new Request('https://x.test/', { method: 'POST' }) }), {});
  assert.deepEqual(await body({ req: post('https://x.test/', 'hello') }), {});
});
test('on its way to a stage: a small body goes on as it was, a big one is refused, a picture says its size', async () => {
  const sent = await fits(post('https://k3f9x2.thenutpub.com/api/pass', '{"a":"é"}', { 'X-Pass': 'p' }), false, MAX);
  assert.equal(await sent.text(), '{"a":"é"}');
  assert.equal(sent.headers.get('x-pass'), 'p');
  assert.equal(sent.method, 'POST');
  const r = long(60);
  await assert.rejects(fits(post('https://x.test/', r.body), false, MAX), { status: 413 });
  assert.ok(r.read <= 2, `${r.read} MB read`);
  for (const [size, ok] of [[String(MAX), true], [String(MAX + 1), false], [null, false]]) {
    const p = long(1);
    const req = post('https://x.test/', p.body, size === null ? {} : { 'content-length': size });
    if (ok) assert.equal(await fits(req, true, MAX), req); else await assert.rejects(fits(req, true, MAX), { status: 413 });
    assert.equal(p.read, 0);
  }
  const put = (path, method = 'PUT') => takesPicture({ method }, new URL(`https://x.test${path}`));
  for (const path of ['/api/admin/picture/phone', '/api/admin/photo', '/api/admin/photo/tall1']) assert.equal(put(path), true, path);
  for (const path of ['/api/admin/photo-colours', '/api/admin/show', '/api/admin/pictures']) assert.equal(put(path), false, path);
  assert.equal(put('/api/admin/photo', 'POST'), false);
});
