// tp03 part 3: the artist's photos at full size (Cellar's film strip), two sharp copies for fans, the gig's one photo
// with its focus point (Plan gig), and every page cropping round the same point. Run: npm test
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { useDb, kv } from '../server/db.js';
import { chain } from '../server/http.js';
import { mountPhoto, photoInfo, MOST } from '../server/photo.js';
import { clean, blank, posterOf } from '../server/shows.js';
import { gigPhoto, focusOf, DEFAULT_PHOTO } from '../client/ticketview.js';

const JPEG = (n = 16) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...Array(n).fill(7)]);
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

test('a full-size photo is kept untouched; fans get a 2,560 and a 1,080 copy, never enlarged, the copyright kept', async () => {
  const original = JPEG(64);
  const res = await call('POST', '/api/admin/photos', original);
  assert.equal(res.status, 200);
  const { shelf } = await res.json();
  assert.equal(shelf.length, 1);
  const [p] = shelf;
  assert.deepEqual([p.w, p.h], [8192, 5464]);
  assert.deepEqual(store.get(`photo-${p.id}`), original); // the original, byte for byte
  assert.deepEqual(made.map((m) => [m.width, m.fit, m.metadata, m.format, m.quality]), [[2560, 'scale-down', 'copyright', 'image/jpeg', 90], [1080, 'scale-down', 'copyright', 'image/jpeg', 90]]);
  // Fans load the copies; the original (with the camera's details) is never served while there's a copy.
  const big = await call('GET', `/api/show/photo/${p.id}`);
  assert.equal(new Uint8Array(await big.arrayBuffer())[3], 2560 & 255);
  const small = await call('GET', `/api/show/photo/${p.id}/small`);
  assert.equal(new Uint8Array(await small.arrayBuffer())[3], 1080 & 255);
  assert.match(p.url, new RegExp(`^/api/show/photo/${p.id}\\?v=`));
  assert.match(p.small, new RegExp(`^/api/show/photo/${p.id}/small\\?v=`));
});

test('a photo smaller than a copy keeps its size; a tall one is sized by its height', async () => {
  images.info = async () => ({ width: 1067, height: 1600 });
  await call('POST', '/api/admin/photos', JPEG());
  assert.deepEqual(made.map((m) => [m.width, m.height]), [[undefined, 1600], [undefined, 1080]]);
  images.info = async () => ({ width: 8192, height: 5464 });
});

test('six photos at most; too big, empty or not a photo is refused in plain words', async () => {
  for (let i = 0; i < MOST; i++) assert.equal((await call('POST', '/api/admin/photos', JPEG())).status, 200);
  const full = await call('POST', '/api/admin/photos', JPEG());
  assert.equal(full.status, 409);
  assert.equal((await full.json()).detail, 'Six photos at most. Remove one first.');
  const { shelf } = await photoInfo();
  await call('DELETE', `/api/admin/photo/${shelf[0].id}`);
  assert.equal((await call('POST', '/api/admin/photos', new TextEncoder().encode('not a photo'))).status, 400);
  assert.equal((await call('POST', '/api/admin/photos', new Uint8Array(0))).status, 400);
  const big = await call('POST', '/api/admin/photos', new Uint8Array(25 * 1024 * 1024 + 1).fill(0xff));
  assert.equal(big.status, 413);
  assert.equal((await big.json()).detail, 'That photo is over 25 MB.');
});

test('Remove takes the original and both copies; the Gig page takes a tall photo only, Cheers any', async () => {
  await call('POST', '/api/admin/photos', JPEG()); // wide (8192 × 5464)
  images.info = async () => ({ width: 5464, height: 8192 });
  await call('POST', '/api/admin/photos', JPEG()); // tall
  images.info = async () => ({ width: 8192, height: 5464 });
  let { shelf, roles } = await photoInfo();
  const [w, t] = shelf;
  assert.deepEqual(roles, { phone: t.id, cheers: null }); // the first tall one for the Gig page; no Cheers until picked
  const put = async (body) => (await (await call('PUT', '/api/admin/photo-roles', JSON.stringify(body), 'application/json')).json()).roles;
  assert.deepEqual(await put({ phone: w.id, cheers: w.id }), { phone: t.id, cheers: w.id }); // a wide one on a phone's screen: refused
  assert.deepEqual(await put({ phone: 'nope', cheers: '' }), { phone: t.id, cheers: null }); // not on the strip: ignored
  // A wide Gig page pick from before part 4 gives way to the tall one.
  await kv.set('photo-roles', { phone: w.id });
  assert.equal((await photoInfo()).roles.phone, t.id);
  await call('DELETE', `/api/admin/photo/${t.id}`);
  assert.equal([...store.keys()].filter((k) => k.includes(t.id)).length, 0);
  ({ shelf, roles } = await photoInfo());
  assert.deepEqual(shelf.map((p) => p.id), [w.id]);
  assert.equal(roles.phone, null); // no tall photo: the gig page shows the gig's own, round its face
});

test('a stage from before part 3 keeps its four photos, in order, with the old picks as defaults', async () => {
  for (const s of ['tall1', 'wide1', 'wide2']) {
    await kv.set(s === 'tall1' ? 'photo' : `photo-${s}`, { type: 'image/jpeg', at: '2026-11-29T10:00:00Z' });
    store.set(s === 'tall1' ? 'photo' : `photo-${s}`, JPEG());
  }
  let info = await photoInfo();
  assert.deepEqual(info.shelf.map((p) => p.id), ['tall1', 'wide1', 'wide2']);
  assert.deepEqual(info.roles, { phone: 'tall1', cheers: 'wide2' }); // as the player used them: tall1 welcome, wide2 Cheers
  assert.equal(info.photo, info.shelf[0].url);
  assert.equal(info.photos.wide2, info.shelf[2].url);
  // No copies yet: the old photo is served as it was.
  assert.equal((await call('GET', '/api/show/photo/wide1')).status, 200);
  // A new photo joins the end of the strip.
  await call('POST', '/api/admin/photos', JPEG());
  info = await photoInfo();
  assert.deepEqual(info.shelf.slice(0, 3).map((p) => p.id), ['tall1', 'wide1', 'wide2']);
  assert.equal(info.shelf.length, 4);
});

test('the gig keeps its photo and focus point; a gig saved before part 3 keeps its wide pick and 50% 24%', () => {
  assert.deepEqual(blank().poster, { photo: '', x: 50, y: 24 });
  assert.deepEqual(posterOf({ tall: 1, wide: 2 }), { photo: 'wide2', x: 50, y: 24 });
  assert.deepEqual(posterOf({ tall: 2, wide: 1 }), { photo: 'wide1', x: 50, y: 24 });
  assert.deepEqual(posterOf({ photo: 'p1zo0r5', x: 53.04, y: 34.26 }), { photo: 'p1zo0r5', x: 53, y: 34.3 });
  assert.deepEqual(posterOf({ photo: '../etc', x: -5, y: 140 }), { photo: '', x: 0, y: 100 });
  assert.deepEqual(posterOf({ photo: 'abc', x: 'x', y: null }), { photo: 'abc', x: 50, y: 24 });
  assert.deepEqual(clean({ ...blank(), poster: { photo: 'abc', x: 10, y: 20 } }).show.poster, { photo: 'abc', x: 10, y: 20 });
});

test('every page crops the same shot round the same point', () => {
  const shelf = [{ id: 'tall1', url: '/t', small: '/ts', w: 1080, h: 1920 }, { id: 'pa', url: '/a', small: '/as', w: 8192, h: 5464 }, { id: 'pb', url: '/b', small: '/bs', w: 6000, h: 4000 }];
  assert.deepEqual(gigPhoto({ poster: { photo: 'pb', x: 30, y: 40 } }, { shelf }), { url: '/b', small: '/bs', id: 'pb' });
  assert.equal(focusOf({ poster: { photo: 'pb', x: 30, y: 40 } }), '30% 40%');
  assert.equal(gigPhoto({ poster: { photo: 'gone' } }, { shelf }).id, 'pa'); // removed in Cellar: the first wide one
  assert.equal(gigPhoto({}, { shelf: [shelf[0]] }).id, 'tall1'); // only a tall one: that one
  assert.equal(gigPhoto({}, {}).url, DEFAULT_PHOTO);
  assert.equal(focusOf({}), '50% 24%');
  // The ticket page (hero, header, thumbnail), the player's cover, the A4 poster and the live post all use it.
  const read = (f) => readFileSync(f, 'utf8');
  assert.match(read('client/ticketpage.js'), /gigPhoto\(show, info\)[\s\S]*focusOf\(show\)[\s\S]*\['tp-photo', SHOT\.url\], \['tp-mini-photo', SHOT\.small\], \['tk-photo', SHOT\.small\]/);
  assert.match(read('client/viewer.js'), /gigPhoto\(show,[\s\S]*\$\{focusOf\(show\)\} \/ cover/);
  assert.match(read('public/poster.html'), /show\.poster\?\.photo[\s\S]*backgroundPosition/);
  assert.match(read('server/nostrlive.js'), /gigPhoto\(show, info\)/);
  assert.match(read('server/app.js'), /gigPhoto\(info\.show, info\)\.url/);
});

test('Cellar and Plan gig: the words, counted (part 4, Rajesh 8 Dec)', () => {
  const html = readFileSync('public/setup.html', 'utf8');
  const words = (t) => t.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
  // Cellar: the library, three places under it.
  const cellar = html.slice(html.indexOf('id="images-card"'), html.indexOf('id="preroll-card"'));
  assert.match(cellar, /<p class="ph-intro">Your photos, full size\.<\/p>/);
  assert.match(cellar, /<h3 class="step-head ph-where">Where fans see them<\/h3>/);
  assert.match(cellar, /<b>Ticket<\/b><small>Each gig's, in Plan gig\.<\/small>/);
  assert.match(cellar, /<b>Gig page<\/b><small>A tall one, on fans' phones until the show\.<\/small>/);
  assert.match(cellar, /<b>Cheers<\/b><small>After the show\.<\/small>/);
  assert.equal(words(cellar.slice(cellar.indexOf('<p class="ph-intro">'), cellar.indexOf('<p class="ph-note"'))), 41); // + Add and two Changes included
  assert.doesNotMatch(cellar, /For phones|For Cheers|Up to six/);
  // Plan gig: its own numbered card, between When and where and The ticket.
  const order = ['<h2>When and where</h2>', '<h2>The photo</h2>', '<h2>The ticket</h2>'].map((h) => html.indexOf(h));
  assert.ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2]);
  assert.match(html, /<section class="panel wide step gp" id="gig-photo" data-room="night">/);
  const plan = html.slice(order[1], order[2]);
  assert.match(plan, /<p class="gp-say" id="gp-say">Fans see this first: on the ticket and the poster\. Pick one, then tap the face\.<\/p>/);
  assert.match(plan, /Gig page and Cheers photos: <a href="\/cellar#images-card">in Cellar<\/a>\./);
  assert.doesNotMatch(html, /data-slot=|poster-pick|up to 5 MB|Gig photo</);
  const js = readFileSync('public/setup/photos.js', 'utf8');
  assert.match(js, /'Add a wide photo in Cellar\.'/);
  assert.match(js, /'Tap a tall photo for the Gig page\.'/);
  assert.match(js, /'Remove\?'/);
  assert.doesNotMatch(js + readFileSync('public/setup/media.js', 'utf8'), /toBlob|createImageBitmap/); // no shrinking in the browser: the original goes whole
});
