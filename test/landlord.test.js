// The NutPub's own sign-in (np01): one passkey for one job, on thenutpub.com, to look at any gig and its chat, take a comment
// down, make a fan quiet and stop a stream. Nobody else can make or use it; it opens nothing of the artist's; what it did stands
// until it's put back, on every kind of stage; and nobody pays for a minute while a stream is stopped. Cloudflare's Stream and the
// mint are stand-ins (no network). Run: npm test
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { mint, artist, MINT } from './mint-kit.js';
import { passkey } from './landlord-kit.js';
registerHooks({ load(url, ctx, next) { const out = next(url, ctx); return url.endsWith('/server/app.js') ? { ...out, source: `${out.source}\nexport { routes as allRoutes };` } : out; } });
const { kit, people, gig, day, count, PEOPLE: P, STAGE, d1 } = await import('./stage-kit.js');
const { allRoutes } = await import('../server/app.js');
const { kv, run, one, withStage, d1Stage, addColumns } = await import('../server/db.js');
const { clearGig, saveShow } = await import('../server/shows.js');
const { stopPractice } = await import('../server/live.js');
const { look } = await import('../server/landlord.js');

const CODE = 'a-code-of-his-own-0123456789-abcdef';
const UID = 'e'.repeat(32), VIDEO = 'f'.repeat(32);
const { privateKey } = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const JWK = btoa(JSON.stringify(await crypto.subtle.exportKey('jwk', privateKey)));
const film = { fetch: async (u) => { const path = new URL(u.url || u).pathname; if (path.endsWith('/set.json')) return Response.json({ segments: 3, segmentMs: 10_000 }); if (path.startsWith('/set-media/')) return new Response('film', { headers: { 'Content-Type': 'video/mp4' } }); return new Response('', { status: 404 }); } };

let k; let m; let air; let realFetch; let clock; let lines;
beforeEach(async () => {
  realFetch = globalThis.fetch;
  k = kit({ ASSETS: film, LANDLORD_CODE: CODE, STREAM_ACCOUNT: 'acc', STREAM_TOKEN: 'tok', STREAM_KEY_ID: 'kid', STREAM_KEY_JWK: JWK, FEE_PERCENT: '10' });
  m = mint(); air = { on: false, videos: [], enabled: true, down: false, puts: 0 };
  lines = []; mock.method(console, 'log', (...a) => lines.push(a.join(' ')));
  // The front door asks each stage how it is, as the live site does.
  k.env.STAGES = { idFromName: (id) => id, get: (id) => ({ look: async () => (id === STAGE ? k.on(() => look()) : null) }) };
  k.front.prepare("INSERT INTO stages (id, created, kind) VALUES (?, '2026-12-31T10:00:00Z', 'artist')").run(STAGE);
  globalThis.fetch = async (u, init = {}) => {
    const url = new URL(u?.url || u);
    if (url.origin === MINT) return m.fetch(u, init);
    if (url.hostname !== 'api.cloudflare.com') throw new Error(`asked ${url}`);
    if (air.down) throw new Error('no answer');
    if (init.method === 'PUT') { air.puts += 1; air.enabled = JSON.parse(init.body).enabled; return Response.json({ success: true, result: { uid: UID, enabled: air.enabled } }); }
    if (init.method === 'POST') throw new Error('a new stream made');
    const result = url.pathname.endsWith('/videos') ? air.videos : { uid: UID, enabled: air.enabled, status: { current: { state: air.on && air.enabled ? 'connected' : 'disconnected' } } };
    return Response.json({ success: true, result });
  };
});
afterEach(() => { globalThis.fetch = realFetch; clock?.timers.reset(); clock = null; mock.restoreAll(); });

// ---- Signing in.
const front = (method, path, data, h = {}) => k.call(method, `/api/landlord${path}`, h, data, 'front');
const gigAt = (method, path, data, h) => k.call(method, `/api/landlord${path}`, h, data);
const challenge = async () => (await k.call('POST', '/api/passkey/challenge', {}, {}, 'front')).challenge;
const as = (r) => ({ 'X-Landlord': r.token });
const begin = async (key, code = CODE, over) => front('POST', '/first', { ...(await key.make(await challenge(), over)), code, name: 'Proton' });
const signIn = async (key, over) => front('POST', '/in', await key.use(await challenge(), over));
const says = (r) => [r.status, r.error];
// Signed in, and at the gig: { me: the list's header, at: the gig's }.
async function landlord(stage = STAGE) {
  const key = await passkey(); const me = as(await begin(key));
  return { key, me, at: await open(me, stage) };
}
async function open(me, stage = STAGE) {
  const { url, status } = await front('POST', '/open', { stage }, me);
  assert.equal(status, 200, `${stage || 'thenutpub.com'} opens`);
  const code = new URL(url).hash.replace('#landlord=', '');
  return as(await k.call('POST', '/api/landlord/gig', {}, { code }, stage ? 'stage' : 'front'));
}
const clocked = () => { mock.timers.enable({ apis: ['Date'], now: Date.now() }); clock = mock; };
const later = (ms) => clock.timers.tick(ms);
const keys = () => k.front.prepare('SELECT id FROM landlord_keys').all().map((r) => r.id);

test('the first passkey: made with the code, once, by whoever holds it', async () => {
  const mine = await passkey(), theirs = await passkey();
  assert.deepEqual(says(await begin(theirs, 'x'.repeat(35))), [403, 'code']);
  assert.deepEqual(says(await begin(theirs, '')), [403, 'code']);
  assert.deepEqual(says(await begin(theirs, null)), [403, 'code']);
  assert.deepEqual(keys(), []);
  assert.equal((await front('POST', '/code', { code: 'x'.repeat(35) })).status, 403);
  assert.equal((await front('POST', '/code', { code: CODE })).ok, true, 'looked at first: it spends nothing');
  assert.equal((await begin(mine)).status, 200);
  assert.deepEqual(says(await begin(theirs)), [403, 'code'], 'it worked once');
  assert.equal((await front('POST', '/code', { code: CODE })).status, 403);
  assert.deepEqual(keys(), [mine.id]);
  assert.equal(JSON.stringify(k.front.prepare('SELECT * FROM landlord_codes').all()).includes(CODE), false, 'the code itself is never kept');
});
test('two at once with the one code: one of them', async () => {
  const [a, b] = [await passkey(), await passkey()];
  const [ca, cb] = [await challenge(), await challenge()];
  const out = await Promise.all([a.make(ca), b.make(cb)].map(async (r) => front('POST', '/first', { ...(await r), code: CODE })));
  assert.deepEqual(out.map((r) => r.status).sort(), [200, 403]);
  assert.equal(keys().length, 1);
});
test('no code, or a short one: nobody gets in, whatever they send', async () => {
  for (const code of ['', 'short', 'x'.repeat(31)]) {
    k.env.LANDLORD_CODE = code;
    for (const sent of [code, '', undefined]) assert.deepEqual(says(await begin(await passkey(), sent)), [403, 'code'], `${code} ${sent}`);
  }
  assert.deepEqual(keys(), []);
});
test('all passkeys lost: a new code starts again, and the old ones and their sign-ins are gone', async () => {
  const old = await landlord();
  k.env.LANDLORD_CODE = `${CODE}-the-second`;
  const mine = await passkey();
  assert.equal((await begin(mine, `${CODE}-the-second`)).status, 200);
  assert.deepEqual(keys(), [mine.id]);
  assert.equal((await front('GET', '/keys', null, old.me)).status, 403);
  assert.equal((await gigAt('GET', '/gig', null, old.at)).status, 403);
  assert.deepEqual(says(await signIn(old.key)), [404, 'not_yours']);
  k.env.LANDLORD_CODE = CODE; // the first code, put back by mistake
  assert.deepEqual(says(await begin(await passkey())), [403, 'code'], 'spent for good');
});
test('signed in by its passkey alone, unlocked: not another’s, not an artist’s, not one just touched', async () => {
  const mine = await passkey();
  assert.deepEqual(says(await begin(mine, CODE, { uv: false })), [400, 'locked_key'], 'nor is one made by a touch alone');
  assert.equal((await begin(mine)).status, 200, 'and the code is still good');
  assert.equal((await signIn(mine)).status, 200);
  assert.deepEqual(says(await signIn(await passkey())), [404, 'not_yours']);
  assert.deepEqual(says(await signIn(mine, { uv: false })), [400, 'locked_key'], 'touched, never unlocked');
  assert.deepEqual(says(await signIn(mine, { site: 'https://evil.example' })), [400, 'passkey']);
  assert.deepEqual(says(await signIn(mine, { site: `https://${STAGE}.thenutpub.com`, rp: 'thenutpub.com' })), [400, 'passkey'], 'signed on an artist’s page');
  const artists = await passkey();
  assert.equal((await k.call('POST', '/api/artist', {}, { ...(await artists.make(await challenge())), name: 'Longy' }, 'front')).status, 200);
  assert.deepEqual(says(await signIn(artists)), [404, 'not_yours']);
  const c = await challenge(); const answer = await mine.use(c);
  assert.equal((await front('POST', '/in', answer)).status, 200);
  assert.deepEqual(says(await front('POST', '/in', answer)), [400, 'old_challenge'], 'an answer works once');
  const bad = await mine.use(await challenge());
  assert.equal((await front('POST', '/in', { ...bad, signature: (await (await passkey()).use(bad.challenge)).signature })).status, 400);
});
test('it opens no gig as an artist’s would, and no password manager is told to drop it', async () => {
  const { key } = await landlord();
  for (const path of ['/api/stages/back', '/api/artist/add']) {
    const r = await k.call('POST', path, {}, await key.use(await challenge()), 'front');
    assert.deepEqual(says(r), [409, 'landlord'], path); // 404 no_stage makes the page tell the password manager to delete it
  }
  const crew = await k.call('POST', '/api/crew', {}, { how: 'use', ...(await key.use(await challenge())) }, 'front');
  assert.equal(crew.url, undefined);
  assert.notEqual((await k.call('POST', '/api/passkey/check', {}, await key.use(await challenge()), 'front')).status, 200);
});
test('twelve hours, from the passkey: not a minute more, however much it’s used', async () => {
  clocked(); const { me, at, key } = await landlord();
  for (let h = 0; h < 11; h += 1) { later(3_600_000); assert.equal((await front('GET', '/keys', null, me)).status, 200); assert.equal((await gigAt('GET', '/gig', null, at)).status, 200, `${h}`); }
  const last = await open(me);
  later(3_601_000);
  for (const r of [await front('GET', '/keys', null, me), await gigAt('GET', '/gig', null, at), await gigAt('GET', '/gig', null, last)]) assert.deepEqual(says(r), [403, 'signed_out']);
  assert.equal((await signIn(key)).status, 200);
});
test('a spare: added and removed only just after the passkey, never the last one, and gone at once', async () => {
  clocked(); const { key, me, at } = await landlord(); const spare = await passkey({ counts: true });
  const add = async (h) => front('POST', '/keys', { ...(await spare.make(await challenge())), name: 'Key A', kind: 'key' }, h);
  assert.deepEqual(says(await add({})), [403, 'signed_out']);
  later(6 * 60_000);
  assert.deepEqual(says(await add(me)), [403, 'again']);
  assert.deepEqual(says(await front('DELETE', `/keys/${key.id}`, null, me)), [403, 'again']);
  const now = as(await signIn(key));
  assert.deepEqual(says(await front('DELETE', `/keys/${key.id}`, null, now)), [409, 'last']);
  assert.equal((await add(now)).status, 200);
  assert.deepEqual((await front('GET', '/keys', null, now)).keys.map((x) => x.name), ['Proton', 'Key A']);
  const other = as(await signIn(spare));
  assert.equal((await signIn(spare)).status, 200, 'a security key counts up');
  assert.equal((await front('DELETE', `/keys/${key.id}`, null, other)).status, 200);
  for (const [who, r] of [['its list', await front('GET', '/keys', null, now)], ['its gig', await gigAt('GET', '/gig', null, at)], ['itself', await signIn(key)]]) assert.notEqual(r.status, 200, who);
  assert.equal((await front('GET', '/keys', null, other)).status, 200);
});
test('signed out: this passkey’s sign-ins everywhere, and only on thenutpub.com is any of it there', async () => {
  const { me, at } = await landlord();
  assert.equal((await front('DELETE', '/in', null, me)).status, 200);
  assert.equal((await front('GET', '/keys', null, me)).status, 403);
  assert.equal((await gigAt('GET', '/gig', null, at)).status, 403);
  for (const [method, path] of [['GET', ''], ['POST', '/code'], ['POST', '/first'], ['POST', '/in'], ['DELETE', '/in'], ['GET', '/keys'], ['POST', '/keys'], ['GET', '/gigs'], ['GET', '/log'], ['POST', '/open']]) assert.equal((await gigAt(method, path, {}, me)).status, 404, `${method} ${path}`);
});

// ---- From the list to a gig.
test('the way into a gig: one gig, once, for a minute', async () => {
  clocked(); const { me, at } = await landlord();
  const code = async (stage) => new URL((await front('POST', '/open', { stage }, me)).url).hash.replace('#landlord=', '');
  const trade = (c, where = 'stage') => k.call('POST', '/api/landlord/gig', {}, { code: c }, where);
  const c = await code(STAGE);
  assert.equal((await trade(c, 'front')).status, 403, 'another gig’s');
  assert.equal((await trade(c)).status, 200);
  assert.equal((await trade(c)).status, 403, 'used');
  const slow = await code(STAGE); later(61_000);
  assert.equal((await trade(slow)).status, 403, 'late');
  for (const bad of ['', null, 'x', '0'.repeat(64), {}]) assert.equal((await trade(bad)).status, 403);
  // A gig's sign-in is that gig's alone, and never the list's; the list's is no gig's.
  assert.equal((await k.call('GET', '/api/landlord/gig', at, null, 'front')).status, 403);
  assert.equal((await front('GET', '/keys', null, at)).status, 403);
  assert.equal((await gigAt('GET', '/gig', null, me)).status, 403);
  const apex = await open(me, '');
  assert.equal((await k.call('GET', '/api/landlord/gig', apex, null, 'front')).status, 200);
  assert.equal((await front('GET', '/keys', null, apex)).status, 403);
  assert.equal((await gigAt('GET', '/gig', null, apex)).status, 403);
  assert.equal((await front('POST', '/open', { stage: 'nobody' }, me)).status, 404);
  assert.equal((await front('POST', '/open', { stage: STAGE }, {})).status, 403);
});
test('the list: every stage, the ones on now first', async () => {
  await k.on(() => people(gig({ artist: 'Kat', date: day(), stream: { mode: 'free' } }))); await k.on(() => kv.set('stage', 'on'));
  await withStage(d1Stage(k.env.DB), () => people(gig({ artist: 'Longy', date: day(3) })));
  const { me } = await landlord();
  const { gigs } = await front('GET', '/gigs', null, me);
  assert.deepEqual(gigs.map((g) => [g.stage, g.artist, g.on, g.stream, g.chat]), [[STAGE, 'Kat', true, true, true], ['', 'Longy', false, false, false]]);
  assert.equal((await front('GET', '/gigs')).status, 403);
  assert.equal(JSON.stringify(gigs).includes('STREAMKEY'), false);
});

test('the list: a practice gig’s film, round the clock, never comes before a real gig; somebody really streaming there does', async () => {
  k.front.prepare("UPDATE stages SET kind = 'demo' WHERE id = ?").run(STAGE);
  await night();
  await withStage(d1Stage(k.env.DB), () => people(gig({ artist: 'Longy', date: day(3) })));
  const { me } = await landlord(); const seen = async () => (await front('GET', '/gigs', null, me)).gigs.map((g) => [g.stage, g.practice, g.on, g.live]);
  assert.deepEqual(await seen(), [['', false, false, false], [STAGE, true, true, false]]);
  air.on = true; clocked(); later(60_000); // Stream's answer is kept for a moment
  assert.deepEqual(await seen(), [[STAGE, true, true, true], ['', false, false, false]]);
});

// ---- What it sees and does at a gig.
const night = (over = {}, stage = 'on') => k.on(async () => {
  await people(gig({ artist: 'Kat', page: 'kat', date: day(), streams: '00:01', lastOrders: '23:59', ticket: { free: false, price: 1000 }, comments: true, tipWords: false, live: { server: 's', key: 'STREAMKEY', playback: `https://customer.example/${UID}/manifest/video.m3u8` }, ...over, stream: { mode: 'free', viewers: 10, ...over.stream } }));
  for (const t of ['watchers', 'live_paid', 'locked', 'paid']) await run(`DELETE FROM ${t}`);
  await kv.set('live:kat', UID); await kv.set('stage', stage); await kv.set('freePaid', { sats: 1, viewers: 100, date: day() });
});
const fan = async () => ({ 'X-Pass': (await k.call('POST', '/api/pass')).pass });
const write = async (h, text) => { await k.on(() => run("UPDATE messages SET at = '2020-01-01T00:00:00Z'")); const r = await k.call('POST', '/api/message', h, { text }); assert.equal(r.status, 200, r.text); return r.id; };
const chat = async (h = {}, after = 0) => k.call('GET', `/api/tick?after=${after}`, h);
const texts = async (h) => (await chat(h)).messages.map((x) => x.text);
const log = async (me) => (await front('GET', '/log', null, me)).log.filter((x) => x.gig); // at gigs

test('only looking: the stream free, before its time too, no place taken, and nobody is told', async () => {
  const { at } = await landlord(); await night({ streams: '23:59', stream: { mode: 'pay', perMinute: 60 } }, 'doors'); air.on = true;
  const pass = await fan();
  assert.equal((await k.call('GET', '/api/live/token', pass)).error, 'soon');
  const before = await k.call('GET', '/api/stage');
  const mine = await k.call('GET', '/api/live/token', { ...pass, ...at });
  assert.match(mine.url, /^https:\/\/customer\.example\//);
  assert.equal(await k.on(() => count('watchers')), 0);
  assert.equal(await k.on(() => count('live_paid')), 0);
  const { now: a, text: c, ...was } = before, { now: b, text: d, ...is } = await k.call('GET', '/api/stage');
  assert.deepEqual([is, (await k.call('GET', '/api/admin/chat', P.artist)).house], [was, undefined]);
  await night({ stream: { mode: 'pay', perMinute: 60 } }); await locked(); air.on = false;
  const next = await fan();
  assert.equal((await k.raw('GET', '/api/set/audio/0', { ...next, ...at })).status, 200, 'and a film');
  assert.equal((await k.raw('GET', '/api/set/video/0', { ...next, ...at })).status, 200);
  assert.equal((await k.call('GET', '/api/set/audio/0', next)).status, 402);
  assert.equal((await k.call('GET', '/api/live/token', { ...next, 'X-Landlord': 'f'.repeat(64) })).url, undefined);
});
test('a comment taken down goes from every page, and comes back in its place; a mod can’t bring it back', async () => {
  const { at, me } = await landlord(); await night(); const [a, b] = [await fan(), await fan()];
  const [one_, two] = [await write(a, 'hello all'), await write(b, 'something vile')]; const last = await write(a, 'later on');
  assert.equal((await gigAt('DELETE', `/messages/${two}`, null, at)).ok, true);
  for (const h of [a, b, {}]) { assert.deepEqual(await texts(h), ['hello all', 'later on']); assert.ok((await chat(h, last)).deleted.includes(two), 'an open page lets it go'); }
  const seen = await k.call('GET', '/api/admin/chat', P.artist);
  assert.deepEqual(seen.house, { down: 1, quiet: [] });
  assert.equal(seen.text.includes('vile'), false);
  assert.deepEqual((await k.call('GET', '/api/mod/chat', P.mod)).house, { down: 1, quiet: [] });
  assert.deepEqual(says(await k.call('POST', `/api/mod/messages/${two}/back`, P.mod, {})), [409, 'landlord']);
  await k.call('DELETE', `/api/admin/messages/${two}`, P.artist);
  assert.deepEqual(says(await k.call('POST', `/api/mod/messages/${two}/back`, P.mainMod, {})), [409, 'landlord'], 'nor by taking it down first');
  assert.deepEqual((await gigAt('GET', '/gig', null, at)).down.map((x) => [x.id, x.text]), [[two, 'something vile']], 'here to be put back, after a reload too');
  assert.equal((await gigAt('POST', `/messages/${two}/back`, {}, at)).ok, true);
  assert.deepEqual(await texts(a), ['hello all', 'something vile', 'later on']);
  assert.deepEqual((await chat(a, last)).messages.map((x) => [x.id, x.back]), [[two, true]], 'an open page gets it back');
  assert.equal((await k.call('GET', '/api/admin/chat', P.artist)).house, undefined);
  assert.equal((await gigAt('POST', `/messages/${one_}/back`, {}, at)).status, 404, 'never down');
  assert.deepEqual((await log(me)).map((x) => x.what), ['Comment put back', 'Comment taken down']);
});
test('a comment a mod took down isn’t the NutPub’s to bring back', async () => {
  const { at } = await landlord(); await night(); const id = await write(await fan(), 'off topic');
  await k.call('DELETE', `/api/mod/messages/${id}`, P.mod);
  assert.equal((await gigAt('POST', `/messages/${id}/back`, {}, at)).status, 404);
  assert.deepEqual(await texts({}), []);
});
test('quiet: their words go, their own phone sees no change, and only the NutPub lets them back', async () => {
  const { at, me } = await landlord(); await night(); const [dave, eve] = [await fan(), await fan()];
  const id = await write(dave, 'one'); await write(eve, 'two');
  const mods = (await k.call('POST', '/api/mod/quiet', P.mod, { message: id })).hushed; // a mod had, already
  const { hushed } = await gigAt('POST', '/quiet', { message: id }, at);
  assert.match(hushed, /^[0-9a-f]{12}$/);
  const who = `guest ${dave['X-Pass'].slice(0, 4)}`;
  assert.deepEqual((await k.call('GET', '/api/admin/chat', P.artist)).house, { down: 0, quiet: [who] });
  for (const [path, h] of [[`/api/mod/quiet/${mods}`, P.mod], [`/api/mod/quiet/${hushed}`, P.mod], [`/api/admin/quiet/${hushed}`, P.artist], [`/api/admin/quiet/${mods}`, P.producer]]) await k.call('DELETE', path, h);
  assert.deepEqual(await texts(eve), ['two'], 'still quiet, whatever they pressed');
  await write(dave, 'three');
  assert.deepEqual([await texts(eve), await texts(dave)], [['two'], ['one', 'two', 'three']]);
  assert.deepEqual((await gigAt('GET', '/gig', null, at)).quiet, [{ id: hushed, who }]);
  assert.equal((await gigAt('DELETE', `/quiet/${hushed}`, null, at)).ok, true);
  assert.deepEqual(await texts(eve), ['one', 'two', 'three']);
  assert.deepEqual((await log(me)).map((x) => x.what), ['Fan let back in', 'Fan made quiet']);
  const mod = await k.on(async () => (await run("INSERT INTO messages (at, pass, text, mod) VALUES ('x', 'p', 'hi', 'Mo')")).meta.last_row_id);
  assert.equal((await gigAt('POST', '/quiet', { message: Number(mod) }, at)).status, 400, 'a mod is taken down, not made quiet');
});
test('two hundred of the artist’s own quiets later, the NutPub’s still holds', async () => {
  const { at } = await landlord(); await night(); const dave = await fan(); const id = await write(dave, 'one');
  await gigAt('POST', '/quiet', { message: id }, at);
  for (let i = 0; i < 201; i += 1) await k.on(() => run("INSERT INTO messages (id, at, pass, text) VALUES (?, 'x', ?, 'x')", 1000 + i, `${i}`.padStart(24, '0')));
  for (let i = 0; i < 201; i += 1) await k.call('POST', '/api/admin/quiet', P.artist, { message: 1000 + i });
  await write(dave, 'two');
  assert.deepEqual((await texts({})).filter((x) => x !== 'x'), []); // the artist's own list keeps its last 200
});

// ---- Stop.
const token = (h, more = {}) => k.call('GET', '/api/live/token', { ...h, ...more });
const locked = async () => k.call('PUT', '/api/admin/artist-key', P.artist, { pubkey: artist });
test('a stopped stream: nothing plays, sells or is charged, for a fan, a ticket, a mod or the artist, until it’s put back', async () => {
  clocked(); const { at, me } = await landlord(); await night({ stream: { mode: 'pay', perMinute: 60 }, online: { price: 500, locked: true } }); await locked(); air.on = true;
  const f = await fan(), t = await fan();
  await k.on(() => run("INSERT INTO tickets (pass, sats, at, kind) VALUES (?, 1000, 'x', 'room')", t['X-Pass']));
  assert.equal((await token(f)).status, 402); assert.ok((await token(t)).url);
  assert.equal((await gigAt('POST', '/stop', { on: true }, at)).stopped, true);
  assert.equal(air.enabled, false, 'Cloudflare refuses the camera too');
  for (const [who, h] of Object.entries({ fan: f, ticket: t, mod: { ...f, 'X-Mod': P.mod['X-Mod'] }, landlord: { ...f, ...at } })) {
    assert.deepEqual(says(await token(h)), [409, 'stopped'], who);
    for (const what of ['audio', 'video']) assert.deepEqual(says(await k.call('GET', `/api/set/${what}/0`, h)), [409, 'stopped'], `${who} ${what}`);
  }
  assert.deepEqual(says(await token(f, { 'X-Cashu': m.pay(60) })), [409, 'stopped'], 'sats sent all the same are never taken');
  assert.equal((await k.call('GET', '/api/set/audio/0', { ...f, 'X-Cashu': m.pay(10) })).error, 'stopped');
  assert.equal(await k.on(() => count('locked')), 0);
  assert.equal((await k.call('GET', '/api/admin/live/preview', P.artist)).off, true);
  for (const path of ['/api/stage', '/api/tick']) { const r = await k.call('GET', path, f); assert.deepEqual([r.stopped, r.live], [true, false], path); assert.equal(/landlord|house|nutpub/i.test(JSON.stringify({ ...r, show: 0 })), false, 'fans aren’t told who'); }
  later(11_000); await k.call('GET', '/api/stage');
  assert.equal(air.enabled, false);
  assert.equal((await gigAt('POST', '/stop', { on: false }, at)).stopped, false);
  assert.equal(air.enabled, true);
  assert.deepEqual([(await k.call('GET', '/api/stage')).stopped, (await token(f)).status], [undefined, 402]);
  assert.deepEqual((await log(me)).map((x) => [x.what, x.stage]), [['Stream put back', STAGE], ['Stream stopped', STAGE]]);
});
test('a minute already paid for when it’s stopped: that one, and not one more; put back in time, it’s still theirs', async () => {
  clocked(); const { at } = await landlord(); await night({ stream: { mode: 'pay', perMinute: 60 } }); await locked(); air.on = true;
  const f = await fan(), paid = await token(f, { 'X-Cashu': m.pay(60) });
  assert.equal(paid.spent, 60); const taken = await k.on(() => count('locked')); assert.ok(taken > 0);
  await gigAt('POST', '/stop', { on: true }, at);
  for (const s of [10_000, 60_000, 60_000]) { later(s); assert.deepEqual(says(await token(f, { 'X-Cashu': m.pay(60) })), [409, 'stopped']); }
  assert.deepEqual([await k.on(() => count('locked')), (await k.on(() => one('SELECT sats FROM live_paid WHERE pass = ?', f['X-Pass']))).sats], [taken, 60]);
  await gigAt('POST', '/stop', { on: false }, at); assert.equal((await token(f)).status, 402, 'their minute is long over: asked for the next, never charged for the wait');
  const again = await token(f, { 'X-Cashu': m.pay(60) }); assert.equal(again.spent, 120);
  await gigAt('POST', '/stop', { on: true }, at); later(5000); await gigAt('POST', '/stop', { on: false }, at);
  const same = await token(f); assert.deepEqual([same.status, same.spent, same.every < 60], [200, 120, true], 'the same minute, not charged again');
});
test('and no Watch online ticket is sold, before the night or on it; the room’s own are', async () => {
  const { at } = await landlord(); await night({ stream: { mode: 'ticket' }, online: { price: 500, locked: true } }); await locked(); air.on = true;
  const f = await fan(), blind = `02${'ab'.repeat(32)}`;
  assert.equal((await k.call('GET', '/api/door/ticket?as=home', f)).status, 402);
  await gigAt('POST', '/stop', { on: true }, at);
  for (const stage of ['before', 'doors', 'on']) {
    await k.on(() => kv.set('stage', stage)); const g = await fan();
    for (const h of [g, { ...g, 'X-Cashu': m.pay(500) }]) assert.deepEqual(says(await k.call('GET', '/api/door/ticket?as=home', h)), [409, 'stopped'], stage);
  }
  assert.equal(await k.on(() => count('tickets')), 0);
  assert.notEqual((await k.call('GET', '/api/door/ticket', { ...(await fan()), 'X-Blind': blind })).error, 'stopped', 'a room ticket');
});
test('the artist and their producer can’t start it again: not with any press they have', async () => {
  clocked(); const { at } = await landlord(); await night(); air.on = true; const f = await fan();
  await gigAt('POST', '/stop', { on: true }, at);
  for (const who of [P.artist, P.producer]) {
    assert.deepEqual(says(await k.call('POST', '/api/admin/live', who, {})), [409, 'stopped']);
    for (const stage of ['doors', 'open', 'on', 'closed', 'open', 'on']) { await k.call('POST', '/api/admin/stage', who, { stage }); later(11_000); assert.equal((await token(f)).url, undefined, stage); }
  }
  await k.on(() => stopPractice());
  await k.call('POST', '/api/admin/next-gig', P.artist, {}); await k.on(() => clearGig()); // and with a new gig set up
  await k.on(async () => { await saveShow({ ...gig({ artist: 'Kat', page: 'kat-two', date: day(), streams: '00:01' }), stream: { mode: 'free', viewers: 10 }, live: { server: 's', key: 'k', playback: `https://customer.example/${UID}/manifest/video.m3u8` } }); await kv.set('live:kat-two', UID); await kv.set('stage', 'on'); });
  later(11_000);
  assert.equal((await token(f)).error, 'stopped', 'the next gig too');
  assert.equal(air.enabled, false);
  assert.equal((await k.call('GET', '/api/stage')).stopped, true);
});
test('the replay stops with it, and comes back with it', async () => {
  const { at } = await landlord(); await night({ stream: { mode: 'pay', perMinute: 60 }, replay: { mode: 'on', price: 700, locked: true } }); await locked(); air.on = true;
  await k.call('GET', '/api/stage'); await k.call('POST', '/api/admin/stage', P.artist, { stage: 'closed' });
  air.videos = [{ uid: VIDEO, created: new Date().toISOString(), duration: 3600, status: { state: 'ready' }, playback: { hls: `https://customer.example/${VIDEO}/manifest/video.m3u8` } }];
  const f = await fan(); const replay = async () => (await k.call('GET', '/api/stage', f)).replay;
  assert.equal((await replay()).state, 'on');
  assert.equal((await k.call('GET', '/api/replay/buy', { ...f, 'X-Cashu': m.pay(700) })).bought, true);
  await gigAt('POST', '/stop', { on: true }, at);
  assert.equal(await replay(), null);
  for (const path of ['/api/replay/buy', '/api/replay/token']) assert.equal((await k.call('GET', path, f)).status, 409, path);
  await gigAt('POST', '/stop', { on: false }, at);
  assert.equal((await replay()).bought, true, 'what they paid for is still theirs');
  assert.ok((await k.call('GET', '/api/replay/token', f)).url);
});
test('Cloudflare doesn’t answer: nothing plays from here all the same, and it’s asked again until it has', async () => {
  clocked(); const { at } = await landlord(); await night(); air.on = true; air.down = true;
  assert.equal((await gigAt('POST', '/stop', { on: true }, at)).stopped, true);
  assert.equal((await token(await fan())).error, 'stopped');
  air.down = false; later(11_000); await k.call('GET', '/api/stage');
  assert.equal(air.enabled, false);
  const { puts } = air; for (let i = 0; i < 5; i += 1) { later(11_000); await k.call('GET', '/api/stage'); }
  assert.equal(air.puts, puts, 'then left alone');
});
test('put back after a practice stream’s twenty minutes: it stays off, as it would have', async () => {
  const { at } = await landlord(); await night(); air.on = true;
  await gigAt('POST', '/stop', { on: true }, at);
  await k.on(() => kv.set('onAirFrom', Math.floor(Date.now() / 1000) - 21 * 60));
  await gigAt('POST', '/stop', { on: false }, at);
  assert.equal(air.enabled, false);
});

// ---- Written down.
test('each press is written down: which gig, when, what. Never the comment, nor whose', async () => {
  const { at, me } = await landlord(); await night(); const dave = await fan(); const id = await write(dave, 'something vile');
  await gigAt('DELETE', `/messages/${id}`, null, at); await gigAt('POST', '/quiet', { message: id }, at); await gigAt('POST', '/stop', { on: true }, at);
  const list = await log(me);
  assert.deepEqual(list.map((x) => x.what), ['Stream stopped', 'Fan made quiet', 'Comment taken down']);
  for (const x of list) { assert.match(x.gig, /^Kat · The Fickle Pickle · /); assert.equal(x.stage, STAGE); assert.ok(Date.now() - Date.parse(x.at) < 10_000); }
  const kept = JSON.stringify(k.front.prepare('SELECT * FROM landlord_log').all());
  assert.equal(/vile|guest/.test(kept) || kept.includes(dave['X-Pass'].slice(0, 4)), false);
  assert.equal(lines.join('\n').includes('vile'), false, 'nor in the server’s own log');
  assert.equal((await front('GET', '/log')).status, 403);
  assert.equal((await k.call('GET', '/api/landlord/log', P.artist, null)).status, 404);
});
test('it couldn’t be written down: the press still counts, and says so', async () => {
  const { at } = await landlord(); await night(); const id = await write(await fan(), 'x');
  k.front.exec('DROP TABLE landlord_log');
  assert.deepEqual([(await gigAt('DELETE', `/messages/${id}`, null, at)).unwritten, (await texts({})).length], [true, 0]);
  assert.equal((await gigAt('POST', '/stop', { on: true }, at)).unwritten, true);
});

// ---- Every stage, and nobody can switch it off.
test('practice, an invited artist’s, for sale or a Demo, and Longy’s own: it works on each', async () => {
  const { me } = await landlord();
  for (const [name, is] of Object.entries({ practice: {}, 'an invited artist’s': { kept: true }, 'one that sells': { kept: true, mint: 'https://real.test' } })) {
    k.stage.kept = !!is.kept; k.stage.mint = is.mint || ''; k.env.PAID_STAGES = is.mint ? STAGE : '';
    await night(); const id = await write(await fan(), 'x'); const at = await open(me);
    assert.equal((await gigAt('DELETE', `/messages/${id}`, null, at)).ok, true, name);
    assert.deepEqual(await texts({}), [], name);
    assert.equal((await gigAt('POST', '/stop', { on: true }, at)).stopped, true, name);
    assert.equal((await k.call('GET', '/api/set/audio/0', await fan())).status, 409, name);
    await gigAt('POST', '/stop', { on: false }, at);
  }
  const at = await open(me, ''); const own = (method, path, data, h = at) => k.call(method, path, h, data, 'front');
  await withStage(d1Stage(k.env.DB), async () => { await people(gig({ tipWords: false, stream: { mode: 'free', viewers: 10 } })); await kv.set('stage', 'on'); });
  const pass = { 'X-Pass': (await own('POST', '/api/pass', {})).pass };
  const { id } = await own('POST', '/api/message', { text: 'x' }, pass);
  assert.equal((await own('DELETE', `/api/landlord/messages/${id}`)).ok, true);
  assert.equal((await own('POST', '/api/landlord/stop', { on: true })).stopped, true);
  assert.equal((await own('GET', '/api/set/audio/0', null, pass)).error, 'stopped');
  assert.equal((await own('GET', '/api/stage')).stopped, true);
});
test('nothing an artist, a producer, a mod or Longy can send ends the sign-in, lifts a stop or brings a comment back', async () => {
  const { at, me } = await landlord(); await night(); const id = await write(await fan(), 'vile');
  await gigAt('DELETE', `/messages/${id}`, null, at); await gigAt('POST', '/stop', { on: true }, at);
  for (const r of allRoutes) {
    const src = typeof r.path === 'string' ? r.path : r.path.source.replace(/^\^|\$$/g, '').replace(/\\/g, '').replace(/\(\?<id>[^)]*\)/, id).replace(/\(\?<\w+>[^)]*\)\??/g, '1');
    if (!src.startsWith('/api/')) continue;
    for (const h of [P.artist, P.producer, P.mainMod, P.longy]) await k.call(r.method, src, { ...h, 'X-Pass': P.fan['X-Pass'] }, { on: false, stage: 'on', id, stopped: false, message: id, how: 'x' }).catch(() => {});
  }
  assert.equal((await gigAt('GET', '/gig', null, at)).stopped, true);
  assert.equal((await front('GET', '/keys', null, me)).status, 200);
  assert.equal((await texts({})).includes('vile'), false);
});
test('a new gig starts clean: last night’s comments aren’t here to be put back', async () => {
  const { at } = await landlord(); await night(); const id = await write(await fan(), 'x');
  await gigAt('DELETE', `/messages/${id}`, null, at); await gigAt('POST', '/quiet', { message: id }, at);
  await k.on(() => clearGig());
  const g = await gigAt('GET', '/gig', null, at);
  assert.deepEqual([g.down, g.quiet], [[], []]);
  assert.equal((await gigAt('POST', `/messages/${id}/back`, {}, at)).status, 404);
});
test('a database from before this gets its tables and its column by itself', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE messages (id INTEGER PRIMARY KEY, at TEXT, text TEXT, deleted INTEGER NOT NULL DEFAULT 0)');
  await addColumns(d1Stage(d1(db))); await addColumns(d1Stage(d1(db)));
  for (const t of ['landlord_keys', 'landlord_in', 'landlord_opens', 'landlord_codes', 'landlord_log']) assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n, 0, t);
  assert.ok(db.prepare('PRAGMA table_info(messages)').all().some((c) => c.name === 'house'));
});

// ---- What the list calls a passkey (Rajesh, 31 Dec: kept in Apple Passwords, and it said Proton Pass).
test('a passkey is called by where it was kept, as it says itself; anything else by its kind and number', async () => {
  const { keptIn } = await import('../client/house-words.js'); const made = (id) => Uint8Array.from([...Array(37).fill(9), ...Buffer.from(id.replaceAll('-', ''), 'hex'), 1, 2, 3]).buffer;
  assert.equal(keptIn(made('fbfc3007-154e-4ecc-8c0b-6e020557d7bd')), 'Apple Passwords');
  assert.equal(keptIn(made('50726f74-6f6e-5061-7373-50726f746f6e')), 'Proton Pass');
  for (const other of [made('00000000-0000-0000-0000-000000000000'), new ArrayBuffer(37), new ArrayBuffer(0)]) assert.equal(keptIn(other), '');
  assert.doesNotMatch(readFileSync('client/landlord.js', 'utf8'), /name: 'Proton Pass'/);
});

// ---- The artist's own words past a hundred.
test('more than a hundred words to keep out: the first hundred, and the page is told how many weren’t kept', async () => {
  const words = Array.from({ length: 130 }, (_, i) => `word${i}`).join('\n');
  const r = await k.call('PUT', '/api/admin/chat-words', P.artist, { words });
  assert.deepEqual([r.words.length, r.over], [100, 30]);
  assert.equal((await k.call('PUT', '/api/admin/chat-words', P.artist, { words: 'one\ntwo\ntwo' })).over, undefined);
  assert.doesNotMatch(readFileSync('public/setup.html', 'utf8').match(/<textarea id="chat-words"[^>]*>/)[0], /maxlength/); // the box never cuts a pasted list by itself: crew.js counts it
});
