// No stream of the artist's own, no show (sp01b). On a stage that sells for real, until their stream is there nothing plays, nothing
// is sold and nothing is charged: at home, by the minute, one price, free, a mod's page, and the replay, which waits for its
// recording. A Demo keeps its film, and so do Longy's own stage and the practice ones. Cloudflare's Stream and the mint are
// stand-ins here (no network). Run: npm test
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getDecodedToken, getEncodedToken } from '@cashu/cashu-ts';
import { kit, people, gig, day, count, PEOPLE as P, STAGE } from './stage-kit.js';
import { mint, artist, MINT, KEYSET } from './mint-kit.js';
import { kv, run } from '../server/db.js';
import { ticketFrom } from '../server/blind.js';
import { waitingWords } from '../client/viewer/who.js';

const REAL = 'https://real.test/Bitcoin';
const UID = 'e'.repeat(32), VIDEO = 'f'.repeat(32);
const { privateKey } = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const JWK = btoa(JSON.stringify(await crypto.subtle.exportKey('jwk', privateKey)));
const film = { fetch: async (u) => { const path = new URL(u.url || u).pathname; if (path.endsWith('/set.json')) return Response.json({ segments: 3, segmentMs: 10_000 }); if (path.startsWith('/set-media/')) return new Response('film', { headers: { 'Content-Type': 'video/mp4' } }); try { return new Response(readFileSync(`public${path}`, 'utf8')); } catch { return new Response('', { status: 404 }); } } };

let k; let m; let air; let realFetch; let page = 0; let clock;
beforeEach(async () => {
  realFetch = globalThis.fetch;
  k = kit({ ASSETS: film, STREAM_ACCOUNT: 'acc', STREAM_TOKEN: 'tok', STREAM_KEY_ID: 'kid', STREAM_KEY_JWK: JWK, FEE_PERCENT: '10', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PUBLISHABLE_KEY: 'pk_test_x' });
  k.stage.kept = true; k.stage.mint = REAL; k.stage.who = 'Kat'; k.env.PAID_STAGES = STAGE;
  m = mint(); air = { on: false, videos: [], cards: 0, down: false };
  mock.method(console, 'log', () => {});
  globalThis.fetch = async (u, init = {}) => {
    const url = new URL(u?.url || u);
    if (url.origin === MINT) return m.fetch(u, init);
    if (url.href.startsWith(REAL)) return m.fetch(url.href.replace(REAL, MINT), init);
    if (url.hostname === 'api.stripe.com') { air.cards += 1; return Response.json({ id: 'pi_test00000001', client_secret: 's', status: 'requires_payment_method', charges_enabled: true }); }
    if (url.hostname !== 'api.cloudflare.com') throw new Error(`asked ${url}`);
    if (air.down) throw new Error('no answer');
    const result = url.pathname.endsWith('/videos') ? air.videos : { uid: UID, enabled: true, status: { current: { state: air.on ? 'connected' : 'disconnected' } } };
    return Response.json({ success: true, result });
  };
});
afterEach(() => { globalThis.fetch = realFetch; clock?.timers.reset(); clock = null; mock.restoreAll(); });

// The night is on: its time has come (or stage says otherwise). Each has a page of its own, as Stream's word is kept ten seconds.
const MODE = { pay: { stream: { mode: 'pay', perMinute: 60 } }, ticket: { stream: { mode: 'ticket' }, online: { price: 500, fiat: 5, locked: true } }, free: { stream: { mode: 'free' } } };
const night = async (mode, { stage = 'on', over = {} } = {}) => {
  page += 1;
  await k.on(async () => {
    await people(gig({ artist: 'Kat', page: `kat-${page}`, date: day(), streams: '00:01', lastOrders: '23:59', ticket: { free: false, price: 1000, fiat: 15 }, replay: { mode: 'on', price: 700, fiat: null, locked: true }, live: { server: 'rtmps://stream.example/live', key: 'K', playback: `https://customer.example/${UID}/manifest/video.m3u8` }, ...MODE[mode], ...over }));
    for (const t of ['places', 'locked', 'seen', 'live_paid', 'replay_bought', 'replay_free', 'card_tickets']) await run(`DELETE FROM ${t}`);
    await kv.set('soldBefore', ''); await kv.set(`live:kat-${page}`, UID); await kv.set('stage', stage); await kv.set('stripe', { account: 'acct_kats1', on: true });
  });
  assert.equal((await k.call('PUT', '/api/admin/artist-key', P.artist, { pubkey: artist })).status, 200);
};
let n = 0;
const fan = async () => { n += 1; const s = new Uint8Array(32).fill(7); new DataView(s.buffer).setUint32(0, n); return { h: { 'X-Pass': (await k.call('POST', '/api/pass')).pass }, blind: (await ticketFrom(s)).B_ }; };
const real = (sats) => getEncodedToken({ mint: REAL, unit: 'sat', proofs: getDecodedToken(m.pay(sats), [KEYSET]).proofs });
const taken = () => k.on(() => count('locked'));
const later = (ms) => clock.timers.tick(ms);
const clocked = () => { mock.timers.enable({ apis: ['Date'], now: Date.now() }); clock = mock; };
const says = (r) => [r.status, r.error];

// ---- Nothing plays.
test('no stream: the film never plays, whoever asks: a stranger, a ticket holder, a mod, on every kind of night', async () => {
  for (const mode of Object.keys(MODE)) {
    await night(mode);
    const [a, b] = [await fan(), await fan()];
    await k.on(() => run("INSERT INTO tickets (pass, sats, at, kind) VALUES (?, 1000, 'x', 'room')", b.h['X-Pass']));
    for (const h of [a.h, b.h, { ...a.h, 'X-Mod': P.mod['X-Mod'] }]) for (const what of ['audio', 'video']) {
      assert.deepEqual(says(await k.call('GET', `/api/set/${what}/0`, h)), [409, 'not_live'], `${mode} ${what}`);
      assert.deepEqual(says(await k.call('GET', '/api/live/token', h)), [409, 'not_live'], mode);
    }
  }
});
test('and the page is told, so it never offers it', async () => {
  await night('pay');
  assert.equal((await k.call('GET', '/api/show')).film, false);
  k.env.PAID_STAGES = '';
  assert.equal((await k.call('GET', '/api/show')).film, true, 'a Demo');
});

// ---- Nothing is charged.
test('by the minute: no price is asked, and sats sent all the same are never taken', async () => {
  await night('pay');
  const f = await fan();
  for (const path of ['/api/set/audio/0', '/api/live/token']) {
    assert.notEqual((await k.call('GET', path, f.h)).status, 402, path);
    assert.deepEqual(says(await k.call('GET', path, { ...f.h, 'X-Cashu': real(60) })), [409, 'not_live'], path);
  }
  assert.equal(await taken(), 0);
});
test('by the minute, the stream comes in, drops and comes back: paid for only while it’s there', async () => {
  clocked(); await night('pay');
  const f = await fan(); const token = () => k.call('GET', '/api/live/token', f.h);
  assert.equal((await token()).status, 409);
  air.on = true; later(11_000);
  assert.deepEqual([(await token()).status, (await token()).amount], [402, 60]);
  assert.equal((await k.call('GET', '/api/live/token', { ...f.h, 'X-Cashu': real(60) })).paid, 60);
  assert.equal((await k.call('GET', '/api/set/audio/0', f.h)).error, 'not_live', 'still never the film');
  air.on = false; later(11_000);
  assert.deepEqual(says(await token()), [409, 'not_live']);
  assert.equal(await taken(), 1);
});

// ---- Nothing is sold.
test('Watch online: on sale before the night; from its start, only while the stream is there', async () => {
  clocked(); await night('ticket', { stage: 'doors', over: { streams: '23:58' } });
  if (new Date().toLocaleTimeString('en-GB', { timeZone: 'Europe/London' }) >= '23:57') return; // the day's last minutes: its start has come
  const buy = (f, more = {}) => k.call('GET', '/api/door/ticket?as=home', { ...f.h, ...more });
  const card = (f) => k.call('POST', '/api/card-ticket', f.h, { as: 'home', pence: 500 });
  const early = await fan();
  assert.equal((await buy(early)).status, 402, 'sold ahead, as any ticket is');
  await k.on(() => kv.set('stage', 'open'));
  assert.equal((await buy(early, { 'X-Cashu': real(500) })).in, true, 'asked the price before: their ticket is theirs');
  const late = await fan();
  assert.deepEqual(says(await buy(late)), [409, 'not_live']);
  assert.deepEqual(says(await buy(late, { 'X-Cashu': real(500) })), [409, 'not_live']);
  k.env.PAID_STAGES = ''; // sold for real, then switched off: still real to its end, and its cards are on with a test key
  assert.deepEqual([...says(await card(late)), air.cards], [409, 'not_live', 0]);
  k.env.PAID_STAGES = STAGE;
  assert.equal(await taken(), 1);
  assert.equal((await k.call('GET', '/api/door/ticket', { ...late.h, 'X-Blind': late.blind })).status, 402, 'the room needs no stream');
  air.on = true; later(11_000);
  assert.equal((await buy(await fan())).status, 402);
  k.env.PAID_STAGES = '';
  assert.equal((await card(await fan())).id, 'pi_test00000001');
});

// ---- The replay.
const closed = async () => { assert.equal((await k.call('POST', '/api/admin/stage', P.artist, { stage: 'closed' })).status, 200); };
const replay = async (h) => (await k.call('GET', '/api/stage', h)).replay;
test('a night that never streamed has no replay: nothing to play, nothing to buy', async () => {
  for (const mode of ['pay', 'ticket']) {
    await night(mode); await closed();
    const f = await fan();
    assert.equal(await replay(f.h), null, mode);
    for (const path of ['/api/replay/buy', '/api/replay/token', '/api/set/audio/0', '/api/set/video/0']) for (const h of [f.h, { ...f.h, 'X-Cashu': real(700) }]) assert.equal((await k.call('GET', path, h)).status, 409, `${mode} ${path}`);
  }
  assert.equal(await taken(), 0);
});
test('one that did: on sale once its recording is there, not a moment before, and it stays on sale if Stream goes quiet', async () => {
  clocked(); air.on = true; await night('pay');
  await k.call('GET', '/api/stage'); // the stream was seen
  air.on = false; await closed();
  const f = await fan(); const buy = (more = {}) => k.call('GET', '/api/replay/buy', { ...f.h, ...more });
  assert.equal(await replay(f.h), null, 'still being made');
  assert.equal((await buy({ 'X-Cashu': real(700) })).status, 409);
  const v = { uid: VIDEO, created: new Date().toISOString(), duration: -1, status: { state: 'live-inprogress' }, playback: { hls: `https://customer.example/${VIDEO}/manifest/video.m3u8` } };
  air.videos = [v]; later(11_000);
  assert.equal(await replay(f.h), null, 'still going out');
  air.videos = [{ ...v, duration: 3600, status: { state: 'ready' } }]; later(11_000);
  assert.equal((await replay(f.h)).state, 'on');
  assert.equal((await buy()).status, 402);
  assert.equal(await taken(), 0);
  air.down = true; later(11_000);
  assert.equal((await replay(f.h)).state, 'on');
  assert.equal((await buy({ 'X-Cashu': real(700) })).bought, true);
  air.down = false;
  assert.match((await k.call('GET', '/api/replay/token', f.h)).url, /^https:\/\/customer\.example\//);
});
test('the artist deletes the recording: it still says so', async () => {
  air.on = true; await night('pay'); await k.call('GET', '/api/stage');
  air.videos = [{ uid: VIDEO, created: new Date().toISOString(), duration: 60, status: { state: 'ready' }, playback: { hls: 'https://x.example/v' } }];
  await closed(); const f = await fan();
  assert.equal((await replay(f.h)).state, 'on');
  await k.call('POST', `/api/admin/recordings/${VIDEO}/delete`, P.artist, {});
  assert.equal((await replay(f.h)).state, 'deleted');
  assert.equal((await k.call('GET', '/api/replay/buy', f.h)).status, 410);
});

// ---- Where a film still stands in.
test('a Demo, and a practice stage, keep their film: by the minute, to a ticket, and as a replay', async () => {
  for (const [name, is] of [['a Demo', { kept: true, paid: '' }], ['practice', { kept: false, paid: STAGE }]]) {
    k.stage.kept = is.kept; k.stage.mint = is.kept ? REAL : ''; k.env.PAID_STAGES = is.paid;
    await night('pay');
    const f = await fan();
    assert.equal((await k.call('GET', '/api/set/audio/0', f.h)).status, 402, name);
    const paid = await k.raw('GET', '/api/set/audio/0', { ...f.h, 'X-Cashu': m.pay(10) });
    assert.deepEqual([paid.status, await paid.text()], [200, 'film'], name);
    assert.equal((await k.raw('GET', '/api/set/video/0', f.h)).status, 200, name);
    await night('ticket');
    assert.equal((await k.call('GET', '/api/door/ticket?as=home', (await fan()).h)).status, 402, name);
    await closed();
    const g = await fan();
    assert.equal((await replay(g.h)).state, 'on', name);
    assert.equal((await k.call('GET', '/api/replay/buy', { ...g.h, 'X-Cashu': m.pay(700) })).bought, true, name);
    assert.equal((await k.raw('GET', '/api/set/audio/0', g.h)).status, 200, name);
  }
});

// ---- The words on the picture meanwhile: only ones it already has.
test('waiting for a stream: Starting now at home; On stage now in the room, once the artist has started', () => {
  const at = (over) => waitingWords({ as: 'home', show: gig({ stream: { mode: 'pay' }, streams: '20:00' }), stage: 'on', opened: true, live: false, now: `${day()}T20:10`, opensAt: 1, venue: 'The Fickle Pickle', ...over });
  assert.deepEqual(at({}), { big: 'Starting now', small: '' });
  assert.deepEqual(at({ as: 'room' }), { big: 'On stage now', small: '' });
  assert.deepEqual(at({ as: 'room', stage: 'doors' }), { big: 'Starting soon', small: '' });
  assert.equal(at({ live: true }), null);
  assert.deepEqual(at({ dropped: true }), {}, 'it was on: no word on the picture, and no Play');
});
