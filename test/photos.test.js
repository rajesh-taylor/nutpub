// The gig's three pictures (tp09; tp03 part 3 before it): one for phones, one for laptops, a logo, at full size, two sharp
// copies of each for fans, their colours, and every page cropping round the face the artist tapped. Run: npm test
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { useDb, kv } from '../server/db.js';
import { chain } from '../server/http.js';
import { mountPhoto, photoInfo } from '../server/photo.js';
import { clean, blank, posterOf } from '../server/shows.js';
import { gigPhoto, focusOf, phoneFocusOf, DEFAULT_PHOTO } from '../client/ticketview.js';

const JPEG = (n = 16) => new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2, ...Array(n).fill(7), 0xff, 0xd9]); // a picture and nothing else
let store, routes, made;
// A stand-in for Cloudflare's Images: says the photo is 8192 × 5464 and makes copies that say their size.
const images = {
  info: async () => ({ width: 8192, height: 5464, format: 'image/jpeg' }),
  input: () => ({ transform: (t) => ({ output: async (o) => { made.push({ ...t, ...o }); return { response: () => new Response(new Uint8Array([0xff, 0xd8, 0xff, t.width || t.height])) }; } }) }),
};
const call = async (method, path, body, type = 'image/jpeg') => {
  for (const [m, p, steps] of routes) {
    const match = typeof p === 'string' ? (p === path ? {} : null) : path.match(p)?.groups;
    if (m !== method || !match) continue;
    const req = new Request(`http://stage.test${path}`, { method, body, headers: { 'Content-Type': type } });
    return chain(...steps)({ req, url: new URL(req.url), params: match });
  }
  throw new Error(`no route ${method} ${path}`);
};
beforeEach(() => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync('schema.sql', 'utf8'));
  useDb({ batch: async () => [], prepare: (text) => ({ bind: (...args) => {
    const st = db.prepare(text);
    return { first: async () => st.get(...args) ?? null, all: async () => ({ results: st.all(...args) }), run: async () => { st.run(...args); return { meta: {} }; } };
  } }) });
  store = new Map();
  made = [];
  routes = [];
  const kvStore = { put: async (k, v) => store.set(k, v), get: async (k, t) => { const v = store.get(k); return v == null ? null : t === 'arrayBuffer' ? v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) : v; }, delete: async (k) => store.delete(k) };
  mountPhoto((method, path, ...steps) => routes.push([method, path, steps]), async () => null, () => kvStore, () => images);
});

const put = (name, body = JPEG(), type) => call('PUT', `/api/admin/picture/${name}`, body, type);
test('a full-size photo is kept untouched; fans get a 2,560 and a 1,080 copy, never enlarged, the copyright kept', async () => {
  const original = JPEG(64);
  const res = await put('laptop', original);
  assert.equal(res.status, 200);
  const p = (await res.json()).pictures.laptop;
  assert.deepEqual([p.id, p.w, p.h], ['laptop', 8192, 5464]);
  assert.deepEqual(store.get('photo-laptop'), original); // the original, byte for byte
  assert.deepEqual(made.map((m) => [m.width, m.fit, m.metadata, m.format, m.quality]), [[2560, 'scale-down', 'copyright', 'image/jpeg', 90], [1080, 'scale-down', 'copyright', 'image/jpeg', 90]]);
  // Fans load the copies; the original (with the camera's details) is never served while there's a copy.
  const big = await call('GET', '/api/show/photo/laptop');
  assert.equal(new Uint8Array(await big.arrayBuffer())[3], 2560 & 255);
  const small = await call('GET', '/api/show/photo/laptop/small');
  assert.equal(new Uint8Array(await small.arrayBuffer())[3], 1080 & 255);
  assert.match(p.url, /^\/api\/show\/photo\/laptop\?v=/);
  assert.match(p.small, /^\/api\/show\/photo\/laptop\/small\?v=/);
});

test('a photo smaller than a copy keeps its size; a tall one is sized by its height', async () => {
  const was = images.info;
  images.info = async () => ({ width: 1067, height: 1600 });
  await put('phone');
  assert.deepEqual(made.map((m) => [m.width, m.height]), [[undefined, 1600], [undefined, 1080]]);
  images.info = was;
});

test('a see-through logo stays see-through in its copies (WebP); a JPEG one stays a JPEG', async () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
  await put('logo', PNG, 'image/png');
  assert.deepEqual(made.map((m) => m.format), ['image/webp', 'image/webp']);
  assert.equal((await call('GET', '/api/show/photo/logo')).headers.get('Content-Type'), 'image/webp');
  made = [];
  await put('logo');
  assert.deepEqual(made.map((m) => m.format), ['image/jpeg', 'image/jpeg']);
});

test('one of each: a second takes the first one’s place; too big, empty or not a photo is refused in plain words', async () => {
  await put('phone', JPEG(8));
  const { pictures } = await (await put('phone', JPEG(9))).json();
  assert.deepEqual([pictures.phone.id, pictures.laptop, pictures.logo], ['phone', null, null]);
  assert.deepEqual(store.get('photo-phone'), JPEG(9));
  assert.equal((await put('phone', new TextEncoder().encode('not a photo'))).status, 400);
  assert.equal((await put('phone', new Uint8Array(0))).status, 400);
  const big = await put('phone', new Uint8Array(25 * 1024 * 1024 + 1).fill(0xff));
  assert.equal(big.status, 413);
  assert.equal((await big.json()).detail, 'That photo is over 25 MB.');
  assert.deepEqual(store.get('photo-phone'), JPEG(9)); // a refused one changes nothing
  await assert.rejects(put('banner'), /no route/); // three places, no more
});

test('Remove takes the original and both copies, and that place only', async () => {
  await put('phone');
  await put('laptop');
  const { pictures } = await (await call('DELETE', '/api/admin/picture/phone')).json();
  assert.deepEqual([pictures.phone, pictures.laptop.id], [null, 'laptop']);
  assert.equal([...store.keys()].filter((k) => k.includes('phone')).length, 0);
  assert.equal((await call('GET', '/api/show/photo/phone')).status, 404);
});

test('a stage from before tp09 shows the pictures it used, until the artist changes or removes them', async () => {
  for (const s of ['tall1', 'wide1', 'wide2']) {
    await kv.set(s === 'tall1' ? 'photo' : `photo-${s}`, { type: 'image/jpeg', at: '2026-11-29T10:00:00Z' });
    store.set(s === 'tall1' ? 'photo' : `photo-${s}`, JPEG());
  }
  const old = { poster: { photo: 'wide2' } };
  let info = await photoInfo(old);
  assert.deepEqual([info.pictures.phone.id, info.pictures.laptop.id, info.pictures.logo], ['tall1', 'wide2', null]); // the gig's own wide pick
  assert.equal((await photoInfo()).pictures.laptop.id, 'wide1'); // no pick: the first wide one
  assert.deepEqual(info.shelf.map((p) => p.id), ['tall1', 'wide1', 'wide2']);
  assert.equal((await call('GET', '/api/show/photo/wide1')).status, 200); // no copies yet: served as it was
  await put('phone');
  info = await photoInfo(old);
  assert.deepEqual([info.pictures.phone.id, info.pictures.laptop.id], ['phone', 'wide2']); // the other stays
  await call('DELETE', '/api/admin/picture/laptop');
  assert.equal((await photoInfo(old)).pictures.laptop, null); // removed is removed: no older one steps in
});

test('the colours are kept with the pictures they came from: any other picture, and there are none until it’s read', async () => {
  const send = async (c) => (await (await call('PUT', '/api/admin/photo-colours', JSON.stringify(c), 'application/json')).json()).colours;
  await put('phone');
  assert.equal((await photoInfo()).colours, null);
  assert.deepEqual(await send({ edge: '#db4355', eye: '#ad1f30', ground: 'red;}body{display:none' }), { edge: '#db4355', eye: '#ad1f30', ground: '' }); // a colour or nothing
  await new Promise((r) => { setTimeout(r, 5); });
  await put('phone', JPEG(20));
  assert.equal((await photoInfo()).colours, null);
});

test('the gig keeps a face for each photo; a gig saved before keeps its wide pick and 50% 24%', () => {
  const face = { tx: 50, ty: 24 };
  assert.deepEqual(blank().poster, { photo: '', x: 50, y: 24, ...face });
  assert.deepEqual(posterOf({ tall: 1, wide: 2 }), { photo: 'wide2', x: 50, y: 24, ...face });
  assert.deepEqual(posterOf({ tall: 2, wide: 1 }), { photo: 'wide1', x: 50, y: 24, ...face });
  assert.deepEqual(posterOf({ photo: 'p1zo0r5', x: 53.04, y: 34.26, tx: 12.34, ty: 200 }), { photo: 'p1zo0r5', x: 53, y: 34.3, tx: 12.3, ty: 100 });
  assert.deepEqual(posterOf({ photo: '../etc', x: -5, y: 140 }), { photo: '', x: 0, y: 100, ...face });
  assert.deepEqual(posterOf({ photo: 'abc', x: 'x', y: null }), { photo: 'abc', x: 50, y: 24, ...face });
  assert.deepEqual(clean({ ...blank(), poster: { photo: 'abc', x: 10, y: 20, tx: 30, ty: 40 } }).show.poster, { photo: 'abc', x: 10, y: 20, tx: 30, ty: 40 });
});

test('every page crops the same shot round the same point', () => {
  const shelf = [{ id: 'tall1', url: '/t', small: '/ts', w: 1080, h: 1920 }, { id: 'pa', url: '/a', small: '/as', w: 8192, h: 5464 }, { id: 'pb', url: '/b', small: '/bs', w: 6000, h: 4000 }];
  assert.deepEqual(gigPhoto({ poster: { photo: 'pb', x: 30, y: 40 } }, { shelf }), { url: '/b', small: '/bs', id: 'pb' });
  assert.equal(focusOf({ poster: { photo: 'pb', x: 30, y: 40 } }), '30% 40%');
  assert.equal(gigPhoto({ poster: { photo: 'gone' } }, { shelf }).id, 'pa'); // removed in Cellar: the first wide one
  assert.equal(gigPhoto({}, { shelf: [shelf[0]] }).id, 'tall1'); // only a tall one: that one
  assert.equal(gigPhoto({}, {}).url, DEFAULT_PHOTO);
  assert.equal(focusOf({}), '50% 24%');
  assert.equal(phoneFocusOf({ poster: { tx: 32, ty: 35 } }), '32% 35%');
  // The ticket page, the player, the door phone, the poster, the live post and the page's own preload all ask the same place.
  const read = (f) => readFileSync(f, 'utf8');
  for (const f of ['client/ticketpage/gig.js', 'client/viewer/layout.js', 'client/door.js', 'client/poster.js']) assert.match(read(f), /shotOf\(/, f);
  for (const f of ['server/nostrlive.js', 'server/app.js']) assert.match(read(f), /shotOf\(|gigPhoto\(/, f);
  assert.doesNotMatch(read('public/setup/photos.js') + read('public/setup/media.js'), /toBlob|createImageBitmap/); // no shrinking in the browser: the original goes whole
});
