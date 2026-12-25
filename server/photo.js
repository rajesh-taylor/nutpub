// The gig's pictures (tp09, Rajesh 23 Dec): one for phones (tall), one for laptops (wide) and a logo, sent from Plan gig at
// full size (a Canon R5 makes 8192 × 5464). The original is kept untouched, to go back to, and never sent to fans: it carries the
// camera's details. Each upload gets two copies, made once by Cloudflare's Images (no new paid plan: its free monthly
// allowance, and past it nothing is charged, the copies just aren't made): 2,560 px on the long side for screens (a
// Retina laptop's widest strip is about 2,480 px) and 1,080 px for thumbnails, JPEG quality 90, the camera's details
// dropped and the copyright kept; never enlarged. Fans load the copies. Without them, the original's own picture with nothing
// else in it (photo-plain.js), so where it was taken is never sent.
// Kept in Workers KV (never in git; the repo is public): 25 MB a photo is KV's most.
// The next gig starts with the same three. The phone's also fills the gig page before the show and Cheers after it.
// Before tp09 there was a film strip in Cellar, up to six photos, a gig picking its wide one: a stage from then shows the
// ones it used (the phone's and the laptop's below) until the artist changes or removes them.
import { kv, stageDb } from './db.js';
import { json, now } from './http.js';
import { plainPhoto } from './photo-plain.js';

export const MAX = 25 * 1024 * 1024;
export const takesPicture = (req, url) => req.method === 'PUT' && /^\/api\/admin\/(picture|photo)(\/|$)/.test(url.pathname);
const BIG = 2560;
const SMALL = 1080;
const starts = (b, bytes, at = 0) => bytes.every((x, i) => b[at + i] === x);
const ascii = (s) => [...s].map((ch) => ch.charCodeAt(0));
// The file says what it is in its first bytes; the Content-Type header is only the browser's guess.
const kinds = [
  { type: 'image/jpeg', is: (b) => starts(b, [0xff, 0xd8, 0xff]) },
  { type: 'image/png', is: (b) => starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  { type: 'image/webp', is: (b) => starts(b, ascii('RIFF')) && starts(b, ascii('WEBP'), 8) },
];

// Before part 3: four fixed places, two tall and two wide. Their photos keep those names as ids; new ones get their own.
export const SLOTS = ['tall1', 'tall2', 'wide1', 'wide2'];
export const ID = /^[a-z0-9]{1,12}$/;
const named = (id) => (id === 'tall1' ? 'photo' : `photo-${id}`);
const current = (id) => kv.get(named(id), null); // { type, at, w, h, big, small } or null
// The old strip's order: kept once a photo was added the tp03 way; before that, the four places that have one.
async function ids() {
  const list = await kv.get('photo-ids', null);
  if (Array.isArray(list)) return list.filter((id) => ID.test(id));
  const out = [];
  for (const s of SLOTS) if (await current(s)) out.push(s);
  return out;
}
const urlOf = (id, p, small = false) => `/api/show/photo/${id}${small ? '/small' : ''}?v=${Date.parse(p.at).toString(36)}`;

// [{ id, url, small, w, h }]: url the 2,560 copy, small the 1,080 one; w and h the original's, upright (null if unknown).
export async function shelf() {
  const out = [];
  for (const id of await ids()) {
    const p = await current(id);
    if (p) out.push({ id, url: urlOf(id, p), small: urlOf(id, p, true), w: p.w ?? null, h: p.h ?? null });
  }
  return out;
}
export const isTall = (p) => !!p && p.h > p.w;
// Fit for the Gig page: tall, or an older upload whose size isn't known.
const fitsTallIn = (list, id) => { const p = list.find((x) => x.id === id); return !!p && !(p.w && p.h && p.w >= p.h); };
// The phone photo and Cheers: the artist's picks, else what the pages used before part 3 (tall1, wide2).
export async function rolesOf(list) {
  const set = (await kv.get('photo-roles', null)) || {};
  const has = (id) => list.some((p) => p.id === id);
  // The Gig page fills a phone's screen: a wide pick (set before part 4) gives way to the first tall photo.
  const phone = fitsTallIn(list, set.phone) ? set.phone : (list.find((p) => p.id.startsWith('tall')) || list.find(isTall))?.id || null;
  const cheers = set.cheers === '' ? null : has(set.cheers) ? set.cheers : has('wide2') ? 'wide2' : null;
  return { phone, cheers };
}
// ---- The three pictures (tp09). kv 'pictures' says how each stands: its own name (sent from Plan gig), '' (removed) or
// nothing yet: then the old strip's, as the pages used it (the phone's tall pick; the gig's wide one, show.poster.photo).
export const PICTURES = ['phone', 'laptop', 'logo'];
const wideIn = (p) => (p.w && p.h ? p.w >= p.h : !p.id.startsWith('tall'));
function before(name, list, roles, show) {
  if (name === 'phone') return list.find((p) => p.id === roles.phone) || null;
  if (name === 'logo') return null;
  return list.find((p) => p.id === show?.poster?.photo) || list.find(wideIn) || null;
}
async function picturesOf(list, roles, show) {
  const set = (await kv.get('pictures', null)) || {};
  const out = {};
  for (const name of PICTURES) {
    const p = set[name] === name ? await current(name) : null;
    out[name] = p ? { id: name, url: urlOf(name, p), small: urlOf(name, p, true), w: p.w ?? null, h: p.h ?? null } : set[name] === undefined ? before(name, list, roles, show) : null;
  }
  return out;
}
// The colours Plan gig read from the pictures (client/colour.js): the line round the door phone and the ticket's QR (edge),
// the QR's corners (eye), a logo's own ground. Kept with the pictures they came from: any other picture, and there are none
// until Plan gig has read it.
const COLOURS = ['edge', 'eye', 'ground'];
const HEX = /^#[0-9a-f]{6}$/;
const markOf = (pictures) => PICTURES.map((k) => pictures[k]?.url || '').join('|');
async function coloursOf(pictures) {
  const c = await kv.get('photo-colours', null);
  return c && c.mark === markOf(pictures) ? Object.fromEntries(COLOURS.map((k) => [k, c[k] || ''])) : null;
}
async function keepColours(got, show) {
  const { pictures } = await photoInfo(show);
  await kv.set('photo-colours', { mark: markOf(pictures), ...Object.fromEntries(COLOURS.map((k) => [k, HEX.test(got?.[k]) ? got[k] : ''])) });
}
// What /api/show and the setup page get: pictures and colours; and from before, photo (the phone photo), photos (the four
// old places), shelf and roles. show: the gig as saved (its old wide pick).
export async function photoInfo(show = null) {
  const list = await shelf();
  const roles = await rolesOf(list);
  const url = (id) => list.find((p) => p.id === id)?.url || null;
  const pictures = await picturesOf(list, roles, show);
  return { photo: pictures.phone?.url || null, photos: Object.fromEntries(SLOTS.map((s) => [s, url(s)])), shelf: list, roles, pictures, colours: await coloursOf(pictures) };
}

// The two copies, by Cloudflare's Images. {} if it can't (no binding here, or past the free allowance).
async function copies(images, buf, format = 'image/jpeg') {
  if (!images) return {};
  const from = () => new Blob([buf]).stream();
  try {
    const info = await images.info(from());
    // Never enlarged; only the long side is given, so the shape is always the photo's own.
    const w0 = Number(info?.width) || 0;
    const h0 = Number(info?.height) || 0;
    const make = async (size) => {
      const side = h0 > w0 ? { height: Math.min(size, h0) } : { width: Math.min(size, w0 || size) };
      const out = await images.input(from()).transform({ ...side, fit: 'scale-down', metadata: 'copyright' }).output({ format, quality: 90 });
      return new Uint8Array(await out.response().arrayBuffer());
    };
    const big = await make(BIG);
    const small = await make(SMALL);
    // The copy is upright (the camera's rotation applied); the original's size, turned the same way.
    const turned = await images.info(new Blob([big]).stream()).catch(() => null);
    let w = Number(info?.width) || null;
    let h = Number(info?.height) || null;
    if (w && h && turned?.width && turned.height > turned.width !== h > w) [w, h] = [h, w];
    return { w, h, big, small };
  } catch (err) {
    console.log(`photo copies not made: ${String(err?.message || err).slice(0, 200)}`);
    return {};
  }
}

// Puts one photo (bytes already checked) in the store with its copies; returns its record.
async function keep(store, images, id, buf, type) {
  const as = id === 'logo' && type !== 'image/jpeg' ? 'image/webp' : 'image/jpeg'; // a see-through logo stays see-through
  const made = await copies(images, buf, as);
  await store.put(named(id), buf);
  for (const [k, v] of [['big', made.big], ['small', made.small]]) {
    if (v) await store.put(`${named(id)}@${k}`, v);
    else await store.delete(`${named(id)}@${k}`);
  }
  const rec = { type, at: now(), w: made.w ?? null, h: made.h ?? null, big: !!made.big, small: !!made.small, as };
  await kv.set(named(id), rec);
  return rec;
}
async function forget(store, id) {
  const p = await current(id);
  if (!p?.shared) for (const k of ['', '@big', '@small']) await store.delete(named(id) + k); // a shared one isn't this stage's
  await kv.set(named(id), null);
}

// A stage closed for good (stage.js, shut): every photo kept under its name goes, copies too. By its records first, then
// by what the store lists (a list can be a minute behind). The shared ones aren't under its name, so they stay.
export async function dropPhotos(photos) {
  const { prefix } = stageDb();
  if (!photos || !prefix) return; // no prefix is thenutpub.com's own: that would be everybody's
  for (const id of [...(await ids()), ...PICTURES]) if (await current(id)) await forget({ delete: (k) => photos.delete(prefix + k) }, id);
  let cursor;
  do {
    const page = await photos.list({ prefix, cursor });
    for (const { name } of page.keys) await photos.delete(name);
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
}

// The setlist's example gigs (setlist.js): their photos are site files (/img/, never in git). wn14a: each is copied and
// sized once per site, not once per stage (Buy a ticket made 6 copies and 9 saves for every visitor): kept in the photos'
// KV under shared/<the file's SHA-256>, with its record beside it, so a new file gets new copies and an unchanged one
// is never made again. A stage keeps only the record, pointing at the shared copies; Remove never deletes those.
// Photos sent from Plan gig go, and the picks go back to the defaults. colours: the example's own, read once (setlist.js).
const SHARED = 'shared/';
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
async function sharedPhoto(env, file) {
  const res = await env.ASSETS.fetch(new URL(file, 'https://assets.invalid'));
  const buf = res?.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  const kind = buf && kinds.find((k) => k.is(buf));
  if (!kind) return null;
  const base = SHARED + hex(await crypto.subtle.digest('SHA-256', buf)).slice(0, 32);
  const had = await env.PHOTOS.get(`${base}.json`, 'json').catch(() => null);
  if (had) return had;
  const made = await copies(env.IMAGES, buf);
  await env.PHOTOS.put(base, buf);
  if (made.big) await env.PHOTOS.put(`${base}@big`, made.big);
  if (made.small) await env.PHOTOS.put(`${base}@small`, made.small);
  const rec = { type: kind.type, w: made.w ?? null, h: made.h ?? null, big: !!made.big, small: !!made.small, shared: base };
  await env.PHOTOS.put(`${base}.json`, JSON.stringify(rec));
  return rec;
}
export async function usePhotos(env, files, colours = null) {
  const store = { put: (k, v) => env.PHOTOS.put(stageDb().prefix + k, v), delete: (k) => env.PHOTOS.delete(stageDb().prefix + k) };
  for (const id of [...(await ids()).filter((x) => !SLOTS.includes(x)), ...PICTURES]) if (await current(id)) await forget(store, id);
  for (const slot of SLOTS) {
    const rec = files[slot] ? await sharedPhoto(env, files[slot]) : null;
    const was = await current(slot);
    if (rec) {
      if (was && !was.shared) await forget(store, slot); // the artist's own upload in that place goes
      if (was?.shared !== rec.shared) await kv.set(named(slot), { ...rec, at: now() });
    } else if (was) await forget(store, slot);
  }
  if (await kv.get('photo-ids', null)) await kv.set('photo-ids', null);
  if (await kv.get('photo-roles', null)) await kv.set('photo-roles', null);
  if (await kv.get('pictures', null)) await kv.set('pictures', null);
  const logo = files.logo ? await sharedPhoto(env, files.logo) : null; // dg01a: an example with a logo and no photo
  if (logo) { await kv.set(named('logo'), { ...logo, at: now() }); await kv.set('pictures', { logo: 'logo' }); }
  if (colours) await keepColours(colours);
}

// showNow: the gig as saved (shows.js), for its old wide pick.
export function mountPhoto(route, admin, photos, images = () => null, showNow = async () => null) {
  const store = () => ({ get: (k, t) => photos().get(stageDb().prefix + k, t), put: (k, v) => photos().put(stageDb().prefix + k, v), delete: (k) => photos().delete(stageDb().prefix + k) });
  const serve = async (id, small) => {
    const p = ID.test(id) && (await current(id));
    if (!p) return json({ error: 'no_photo' }, 404);
    const copy = small && p.small ? '@small' : p.big ? '@big' : '';
    const bytes = p.shared ? await photos().get(p.shared + copy, 'arrayBuffer') : await store().get(named(id) + copy, 'arrayBuffer');
    const sent = copy ? bytes : bytes && plainPhoto(bytes, p.type);
    if (!sent) return json({ error: 'no_photo' }, 404);
    // The URL changes with every upload.
    return new Response(sent, { headers: { 'Content-Type': copy ? p.as || 'image/jpeg' : p.type, 'Cache-Control': 'public, max-age=31536000, immutable' } });
  };
  const read = async (c) => {
    if (Number(c.req.headers.get('Content-Length')) > MAX) return { error: json({ error: 'too_big', detail: 'That photo is over 25 MB.' }, 413) };
    const buf = new Uint8Array(await c.req.arrayBuffer());
    if (buf.length > MAX) return { error: json({ error: 'too_big', detail: 'That photo is over 25 MB.' }, 413) };
    if (!buf.length) return { error: json({ error: 'empty', detail: 'No photo came through.' }, 400) };
    const kind = kinds.find((k) => k.is(buf));
    if (!kind) return { error: json({ error: 'not_a_photo', detail: 'Use a JPEG, PNG or WebP photo.' }, 400) };
    return { buf, type: kind.type };
  };
  const answer = async () => json(await photoInfo(await showNow()));
  // One of the three pictures: a new one takes its place, and the one it showed until now goes, original and copies.
  const picture = async (name, rec) => {
    const was = (await photoInfo(await showNow())).pictures[name];
    if (was && was.id !== name) await out(was.id);
    if (!rec) await forget(store(), name);
    await kv.set('pictures', { ...(await kv.get('pictures', null)), [name]: rec ? name : '' });
    if (name === 'phone') await kv.set('photo-roles', { ...(await kv.get('photo-roles', null)), cheers: '' }); // Cheers shows the phone's
    return answer();
  };
  const putPicture = async (c) => {
    const got = await read(c);
    if (got.error) return got.error;
    return picture(c.params.name, await keep(store(), images(), c.params.name, got.buf, got.type));
  };
  // Before part 3: a photo into one of the four places (the check script uses tall1's).
  const save = async (c, slot) => {
    const got = await read(c);
    if (got.error) return got.error;
    const list = await ids();
    await keep(store(), images(), slot, got.buf, got.type);
    if (!list.includes(slot) && (await kv.get('photo-ids', null))) await kv.set('photo-ids', [...list, slot]);
    return answer();
  };
  const out = async (id) => {
    const list = await ids();
    await forget(store(), id);
    if (list.includes(id) && (await kv.get('photo-ids', null))) await kv.set('photo-ids', list.filter((x) => x !== id));
  };
  const drop = async (id) => {
    if (!ID.test(id)) return json({ error: 'no_photo' }, 404);
    await out(id);
    return answer();
  };
  const named3 = /^\/api\/admin\/picture\/(?<name>phone|laptop|logo)$/;
  const one = /^\/api\/admin\/photo\/(?<slot>[a-z0-9]{1,12})$/;

  route('GET', '/api/show/photo', () => serve('tall1'));
  route('GET', /^\/api\/show\/photo\/(?<id>[a-z0-9]{1,12})(?<small>\/small)?$/, (c) => serve(c.params.id, !!c.params.small));
  route('PUT', named3, admin, putPicture);
  route('DELETE', named3, admin, (c) => picture(c.params.name, null));
  route('PUT', '/api/admin/photo-colours', admin, async (c) => { await keepColours(await c.req.json().catch(() => null), await showNow()); return answer(); });
  route('PUT', '/api/admin/photo', admin, (c) => save(c, 'tall1'));
  route('PUT', one, admin, (c) => (SLOTS.includes(c.params.slot) ? save(c, c.params.slot) : json({ error: 'no_slot' }, 404)));
  route('DELETE', '/api/admin/photo', admin, () => drop('tall1'));
  route('DELETE', one, admin, (c) => drop(c.params.slot));
}
