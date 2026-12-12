// Demo stages (wn14a): made fast for every visitor, sharing the example gigs' photos made once per site. Run: npm test
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { configure } from '../server/config.js';
import { sqliteStage, withStage, useDb, kv, one } from '../server/db.js';
import { seedRate, getRate } from '../server/rate.js';
import { showOf } from '../server/shows.js';
import { setlist } from '../server/setlist.js';
import { photoInfo, mountPhoto } from '../server/photo.js';
import { chain } from '../server/http.js';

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
const schema = readFileSync('schema.sql', 'utf8');
const makeStage = (id) => { const s = fakeStorage(); s.sql.exec(schema); return sqliteStage(s, { id, adminKey: 'k' }); };

// The site's photo files, the photos' KV (every save counted) and Cloudflare's Images (every copy counted).
const JPEG = (name) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new TextEncoder().encode(name)]);
const photos = new Map();
let puts = 0;
let copies = 0;
const env = {
  ASSETS: { fetch: async (u) => { const m = String(u).match(/\/img\/([a-z0-9-]+)\.jpg$/); return m ? new Response(JPEG(m[1])) : new Response('', { status: 404 }); } },
  PHOTOS: {
    put: async (k, v) => { puts += 1; photos.set(k, v); },
    delete: async (k) => { puts += 1; photos.delete(k); },
    get: async (k, t) => { const v = photos.get(k) ?? null; return v == null ? null : t === 'json' ? JSON.parse(v) : t === 'arrayBuffer' ? v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) : v; },
  },
  IMAGES: {
    info: async () => ({ width: 1600, height: 2400 }),
    input: () => ({ transform: (t) => ({ output: async () => { copies += 1; return { response: () => new Response(new Uint8Array([0xff, 0xd8, 0xff, t.height & 255])) }; } }) }),
  },
};

beforeEach(() => {
  configure({ MINT_URL: 'https://mint.test', SITE_URL: 'https://thenutpub.com', ADMIN_KEY: 'longys-key' });
  useDb(null);
  photos.clear();
  puts = 0;
  copies = 0;
});

test('a demo stage uses the shared photos, makes none', async () => {
  await withStage(makeStage('first1'), () => setlist(env, 'buy')); // the first on the site makes them, once
  assert.ok(copies > 0);
  const made = new Set(photos.keys());
  assert.ok([...made].every((k) => k.startsWith('shared/')));
  puts = 0;
  copies = 0;
  const second = makeStage('secnd2');
  await withStage(second, () => setlist(env, 'buy'));
  assert.equal(copies, 0); // no copies made
  assert.equal(puts, 0); // nothing saved to the photos' KV
  assert.deepEqual(new Set(photos.keys()), made);
  // And its photos load, from the shared copies.
  const routes = [];
  mountPhoto((method, path, ...steps) => routes.push([method, path, steps]), async () => null, () => env.PHOTOS, () => env.IMAGES);
  await withStage(second, async () => {
    const { photo } = await photoInfo();
    assert.ok(photo);
    const [, , steps] = routes.find(([m, p]) => m === 'GET' && p instanceof RegExp && p.test('/api/show/photo/tall1'));
    const path = new URL(photo, 'https://x.test').pathname;
    const req = new Request(`https://x.test${path}`);
    const res = await chain(...steps)({ req, url: new URL(req.url), params: path.match(/^\/api\/show\/photo\/(?<id>[a-z0-9]{1,12})(?<small>\/small)?$/).groups });
    assert.equal(res.status, 200);
    assert.equal((await res.arrayBuffer()).byteLength, 4); // the 2,560 copy, not the original
  });
});

test('Remove on a demo stage leaves the shared photos for the next one', async () => {
  const st = makeStage('third3');
  await withStage(st, () => setlist(env, 'buy'));
  const made = new Set(photos.keys());
  const routes = [];
  mountPhoto((method, path, ...steps) => routes.push([method, path, steps]), async () => null, () => env.PHOTOS, () => env.IMAGES);
  await withStage(st, async () => {
    const [, , steps] = routes.find(([m, p]) => m === 'DELETE' && p === '/api/admin/photo');
    const req = new Request('https://x.test/api/admin/photo', { method: 'DELETE' });
    await chain(...steps)({ req, url: new URL(req.url), params: {} });
    assert.equal(await kv.get('photo', null), null);
  });
  assert.deepEqual(new Set(photos.keys()), made);
});

test('the door demo stage opens on the door: tickets and the door on, no drink, nothing sold', async () => {
  const st = makeStage('door12');
  await withStage(st, async () => {
    await setlist(env, 'door');
    const list = await kv.get('setlist', null);
    assert.deepEqual([list.at, !!list.only], ['door', true]);
    const show = await showOf({});
    assert.deepEqual([show.ticket.on, show.door.on, show.drink?.mode || 'off'], [true, true, 'off']);
    assert.equal((await one('SELECT COUNT(*) AS n FROM tickets')).n, 0); // no takings: nothing bought on it
  });
});

test('a new stage starts with the site’s fresh rate, and asks nobody; a stale one isn’t kept', async () => {
  const st = makeStage('rate12');
  await withStage(st, async () => {
    await seedRate({ gbp: 70000, usd: 90000, eur: 80000, at: Date.now() - 60_000, source: 'test', stale: false });
    const r = await getRate();
    assert.deepEqual([r.gbp, r.source, r.stale], [70000, 'test', false]);
  });
  const old = makeStage('rate13');
  await withStage(old, async () => {
    await seedRate({ gbp: 70000, usd: 90000, at: Date.now() - 3 * 3600_000, source: 'test' });
    await seedRate({ gbp: 70000, usd: 90000, at: Date.now(), source: 'test', stale: true });
    await seedRate(null);
    assert.equal(await kv.get('rate', null), null);
  });
});
