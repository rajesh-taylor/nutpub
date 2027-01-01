// The minutes somebody paid for count towards the replay (session ty01b, part 2; settled in ty01): they come off its price, and once they
// come to it the replay is theirs, with nothing to press or pay. The price shown is the price asked; nothing is paid twice; what's theirs
// stays theirs. Cloudflare's Stream and the mint are stand-ins here (no network). The pages: scripts/show-page.js, scripts/two-tabs.js.
// The random evenings keep their seed: SEED=<n> runs one again, EVENINGS=<n> for more. Run: npm test
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodePaymentRequest } from '@cashu/cashu-ts';
import { kit, people, gig, day, PEOPLE as P } from './stage-kit.js';
import { mint, artist, MINT } from './mint-kit.js';
import { kv, run, one } from '../server/db.js';
import { currentShow, clearGig } from '../server/shows.js';
import { payments, oneAtATime } from '../client/paying.js';
import * as who from '../client/viewer/who.js';
import { pictureIs } from '../client/viewer/finished.js';

const { replayWords, lendsTo } = who;
const UID = 'e'.repeat(32);
const { privateKey } = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const JWK = btoa(JSON.stringify(await crypto.subtle.exportKey('jwk', privateKey)));
const CLIP = 3; // ten seconds each
const film = { fetch: async (u) => { const path = new URL(u.url || u).pathname; if (path.endsWith('/set.json')) return Response.json({ segments: CLIP, segmentMs: 10_000 }); if (path.startsWith('/set-media/')) return new Response('film', { headers: { 'Content-Type': 'audio/wav' } }); return new Response('', { status: 404 }); } };

let k; let m; let air; let realFetch; let page = 0; let n = 0; let videos;
beforeEach(async () => {
  realFetch = globalThis.fetch; videos = [];
  k = kit({ ASSETS: film, STREAM_ACCOUNT: 'acc', STREAM_TOKEN: 'tok', STREAM_KEY_ID: 'kid', STREAM_KEY_JWK: JWK, FEE_PERCENT: '10' });
  m = mint(); air = { on: true };
  mock.method(console, 'log', () => {}); mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-03-10T12:00:00Z') });
  globalThis.fetch = async (u, init = {}) => {
    const url = new URL(u?.url || u);
    if (url.origin === MINT) return m.fetch(u, init);
    if (url.hostname !== 'api.cloudflare.com') throw new Error(`asked ${url}`);
    return Response.json({ success: true, result: url.pathname.endsWith('/videos') ? videos : { uid: UID, enabled: true, status: { current: { state: air.on ? 'connected' : 'disconnected' } } } });
  };
});
afterEach(() => { globalThis.fetch = realFetch; mock.timers.reset(); mock.restoreAll(); });

const rate = (gbp) => k.on(() => kv.set('rate', { gbp, usd: gbp * 1.3, at: Date.now(), source: 'coingecko' }));
// The replay is 5,200 sats (£2). By the minute: 6,000, so 1,000 for ten seconds of the film, unless a test says.
const by = (perMinute) => ({ stream: { mode: 'pay', perMinute } });
const MINUTES = by(6000);
const night = async (over = MINUTES, { live = false } = {}) => {
  page += 1;
  await k.on(async () => {
    await people(gig({ artist: 'Kat', page: `kat-${page}`, date: day(), streams: '00:01', lastOrders: '23:59', ticket: { free: false, price: 1000, fiat: 15 }, replay: { mode: 'on', price: 5200, fiat: 2, locked: false },
      live: live ? { server: 'rtmps://stream.example/live', key: 'K', playback: `https://customer.example/${UID}/manifest/video.m3u8` } : { server: '', key: '', playback: '' }, ...over }));
    for (const t of ['places', 'locked', 'seen', 'live_paid', 'watchers', 'replay_bought', 'replay_free', 'replay_pieces', 'card_tickets']) await run(`DELETE FROM ${t}`);
    await run('DELETE FROM replay_minutes').catch(() => {});
    if (live) await kv.set(`live:kat-${page}`, UID);
    await kv.set('nightStart', new Date().toISOString()); await kv.set('stage', 'on');
  });
  await rate(38_461.5);
  assert.equal((await k.call('PUT', '/api/admin/artist-key', P.artist, { pubkey: artist })).status, 200);
};
const later = (ms) => mock.timers.tick(ms);
const to = async (stage) => { const r = await k.call('POST', '/api/admin/stage', P.artist, { stage }); assert.equal(r.status, 200, r.text); };
const end = () => to('closed');
const price = async (sats) => { const show = structuredClone(await k.on(async () => (await currentShow()).show)); show.replay = { ...show.replay, price: sats, fiat: sats / 2600 }; const r = await k.call('PUT', '/api/admin/show', P.artist, show); assert.equal(r.status, 200, r.text); };
const fan = async () => {
  n += 1; const pass = (await k.call('POST', '/api/pass')).pass; const h = { 'X-Pass': pass, 'X-Screen': `screen-${n}` };
  const paid = async (url, x = {}) => { const a = await k.call('GET', url, { ...h, ...x }); if (a.status !== 402) return { ...a, cost: 0 }; return { ...(await k.call('GET', url, { ...h, ...x, 'X-Cashu': m.pay(a.amount) })), cost: a.amount }; };
  const me = { pass, h, next: 0, piece: async () => { const r = await paid(`/api/set/audio/${me.next}`); if (r.status === 200) me.next += 1; return r; }, minute: () => paid('/api/live/token'),
    pieces: async (x) => { for (let i = 0; i < x; i += 1) assert.equal((await me.piece()).status, 200); },
    sees: async () => (await k.call('GET', '/api/tick?after=0', h)).replay, ask: () => k.call('GET', '/api/replay/buy', h), buy: () => paid('/api/replay/buy'),
    watch: (i) => k.call('GET', `/api/set/audio/${i}`, h), tip: (sats) => paid(`/api/tip/${sats}`) };
  return me;
};
const taken = (kind) => k.on(async () => (await one(`SELECT COALESCE(SUM(sats), 0) AS n FROM locked${kind ? ' WHERE kind = ?' : ''}`, ...(kind ? [kind] : []))).n);
const owns = (r) => assert.deepEqual([r.bought, r.free], [true, false]);

// ---- What's shown and what's asked.
test('the minutes come off the replay’s price: the page shows the rest, the server asks the same, and then it’s theirs', async () => {
  await night(); const f = await fan(); await f.pieces(3); await end();
  const r = await f.sees(); assert.deepEqual([r.price, r.pence, r.bought, r.free], [2200, 85, false, false]);
  assert.deepEqual(replayWords({ replay: { ...r, until: '2027-01-22T20:00:00.000Z' }, mine: false }), { press: 'Watch it again', cost: ' · 2,200 sats · £0.85', small: 'Until 22 January. No refunds.' });
  const a = await f.ask(); assert.deepEqual([a.status, a.amount], [402, 2200]);
  const got = await f.buy(); assert.deepEqual([got.bought, got.paid, got.cost], [true, 2200, 2200]);
  owns(await f.sees()); assert.equal((await f.watch(0)).status, 200); assert.equal((await f.buy()).cost, 0);
  const t = await k.call('GET', '/api/admin/takings', P.artist);
  assert.deepEqual([t.line.home, t.line.replay, t.line.sats, t.locked.piece.waiting, t.locked.replay.waiting], [3000, 2200, 5200, 3000, 2200]);
});
test('live minutes too, to the sat; a stranger, and somebody who never paid, are shown and asked the whole price', async () => {
  await night(by(600), { live: true }); const f = await fan(); for (let i = 0; i < 4; i += 1) { assert.equal((await f.minute()).cost, 600); later(61_000); }
  videos = [{ uid: 'v1', created: new Date().toISOString(), duration: 3600, status: { state: 'ready' }, playback: { hls: 'https://customer.example/v1/manifest/video.m3u8' } }];
  await end(); assert.equal((await f.sees()).price, 2800); assert.equal((await f.ask()).amount, 2800);
  const g = await fan(); assert.deepEqual([(await g.sees()).price, (await g.sees()).pence, (await g.ask()).amount], [5200, 200, 5200]);
  assert.equal((await k.call('GET', '/api/tick?after=0')).replay.price, 5200);
});
test('once they come to the price it’s theirs: nothing to press or pay, and the comments with it', async () => {
  for (const pieces of [5, 6]) {
    await night(by(6240)); const f = await fan(); await f.pieces(pieces);
    const talk = await fan(); await k.call('POST', '/api/message', talk.h, { text: 'Lovely set' }); await end();
    owns(await f.sees()); assert.equal((await f.ask()).bought, true); assert.equal((await f.watch(0)).status, 200); assert.equal(await taken('replay'), 0);
    const said = async (who) => (await k.call('GET', '/api/tick?after=0', who.h)).messages.some((x) => x.text === 'Lovely set');
    assert.deepEqual([await said(f), await said(talk)], [true, false]);
  }
  await night(by(6120)); const g = await fan(); await g.pieces(5); await end(); const r = await g.sees(); assert.deepEqual([r.bought, r.price, r.pence], [false, 100, 4]);
});
test('free minutes, tips and the mint’s charge count for nothing', async () => {
  await night({ stream: { mode: 'pay', perMinute: 600, freeMinutes: 5 } }, { live: true }); const f = await fan();
  for (let i = 0; i < 4; i += 1) { assert.equal((await f.minute()).cost, 0); later(61_000); }
  assert.equal((await f.tip(900)).tipped, 900); await end(); videos = [{ uid: 'v1', created: new Date().toISOString(), duration: 3600, status: { state: 'ready' }, playback: { hls: 'https://customer.example/v1/manifest/video.m3u8' } }]; later(11_000);
  assert.equal((await f.sees()).price, 5200); assert.equal((await f.ask()).amount, 5200);
  m.set.ppk = 1000; await night(by(600)); const g = await fan(); await g.pieces(3); await g.tip(2100); await end(); assert.equal((await g.sees()).price, 4900);
});
test('a ticket’s replay, and one bought whole, are as they were', async () => {
  await night(); const f = await fan(); const t = await fan(); await k.on(() => run("INSERT INTO tickets (pass, sats, at, kind) VALUES (?, 1000, 'x', 'room')", t.pass)); await end();
  const r = await t.sees(); assert.equal(r.free, true); assert.equal((await t.ask()).free, true); assert.equal((await t.watch(0)).status, 200);
  assert.equal((await f.watch(0)).error, 'replay_unpaid'); const got = await f.buy(); assert.deepEqual([got.cost, got.paid], [5200, 5200]); owns(await f.sees());
  await night({ stream: { mode: 'pay', perMinute: 6000, whole: true }, online: { price: 1000, fiat: 1, locked: true } }); const w = await fan(); await w.pieces(1); await end(); assert.equal((await w.sees()).free, true, 'the minutes paid for the whole show: a ticket like any other');
});

// ---- Which gig's.
test('minutes from an earlier gig never count, and this one’s still do after Finish gig, with the next gig’s left out', async () => {
  await night(); const f = await fan(); await f.pieces(1);
  await end(); assert.equal((await f.sees()).price, 4200); later(1000);
  await k.on(() => clearGig()); later(1000); // Finish gig: its replay goes on
  const look = async () => { await k.on(() => kv.set('stage', 'closed')); const r = await f.sees(); return r.price; };
  assert.equal(await look(), 4200); assert.equal((await f.ask()).amount, 4200);
  await k.on(async () => { await run('INSERT INTO live_paid (pass, until, sats) VALUES (?, 0, 700)', f.pass); await run("INSERT INTO paid (pass, piece, sats, at) VALUES (?, 99, 300, ?)", f.pass, new Date().toISOString()); });
  assert.equal(await look(), 4200, 'the next gig’s minutes');
  await end(); assert.equal((await f.sees()).price, 4200, 'and the next gig’s replay takes off its own 1,000 alone, not 2,000');
});

// ---- Never twice.
const tabs = (f, count, { ask = (url, o) => k.raw(o.method || 'GET', url, o.headers, o.body), live = () => false } = {}) => {
  const notes = new Map(); const store = { get length() { return notes.size; }, key: (i) => [...notes.keys()][i] ?? null, getItem: (x) => notes.get(x) ?? null, setItem: (x, v) => { notes.set(x, String(v)); }, removeItem: (x) => { notes.delete(x); } };
  const lock = oneAtATime(`replay-${f.pass.slice(0, 8)}-${n += 1}`); const ops = new Map(); const w = { made: 0, notes };
  const wallet = async () => ({ prepare: async (creq) => { const sats = Number(decodePaymentRequest(creq).amount); const op = `op${ops.size + 1}`; ops.set(op, sats); return { op, sats, fee: 0, coins: [{ secret: op }], first: op }; }, cancel: async (op) => { ops.delete(op); },
    make: async (op) => { w.made += ops.get(op); return m.pay(ops.get(op)); }, made: async () => null, done: async () => {} });
  w.tabs = Array.from({ length: count }, () => payments({ name: 'nutpub-home', wallet, pass: () => f.pass, live, store, ask, lock, tries: () => 2, now: Date.now, wait: (ms) => (ms > 10_000 ? new Promise(() => {}) : Promise.resolve()) })); return w;
};
const WANT = { what: 'replay', url: '/api/replay/buy' };
const of = async () => ({ of: (await k.on(() => kv.get('replay'))).start }); // kept with the payment, as the page does
test('the rest pressed on several tabs at the same moment is paid once', async () => {
  for (const count of [2, 4]) {
    await night(); const f = await fan(); await f.pieces(3); await end(); const w = tabs(f, count);
    const all = await Promise.all(w.tabs.map((t) => t.pay({ ...WANT, most: 2200 }).then((r) => r.json())));
    assert.ok(all.every((r) => r.bought)); assert.deepEqual([w.made, await taken('replay'), w.notes.size], [2200, 2200, 0]);
  }
});
test('the signal goes as the rest is paid: sent again, it’s paid once, whatever the price has done since', async () => {
  for (const lost of ['the payment', 'the answer']) for (const then of ['the same', 'dearer', 'cheaper', 'theirs']) {
    await night(); const f = await fan(); await f.pieces(3); await end(); let cut = true;
    const w = tabs(f, 2, { ask: async (url, o) => { if (!cut || !o.headers['X-Cashu']) return k.raw(o.method || 'GET', url, o.headers, o.body); if (lost === 'the answer') await k.raw(o.method || 'GET', url, o.headers, o.body); throw new TypeError('no signal'); } });
    await assert.rejects(w.tabs[0].pay({ ...WANT, most: 2200 }), { code: 'waiting' }); assert.equal(w.notes.size, 1);
    if (then !== 'the same') await price({ dearer: 9000, cheaper: 4000, theirs: 2000 }[then]);
    cut = false; await w.tabs[1].resume(); const said = `${lost} lost, then ${then}`;
    owns(await f.sees()); assert.deepEqual([w.made, await taken('replay'), w.notes.size], [2200, 2200, 0], said);
    assert.equal((await (await w.tabs[0].pay({ ...WANT, most: 9000 })).json()).bought, true, said); assert.equal(w.made, 2200, said);
  }
});
test('the price moves with the pound’s: what’s shown is what’s asked, and a price once asked never goes up for them', async () => {
  await night(); await k.on(async () => { const { configure } = await import('../server/config.js'); configure({ ...k.env, PRICING: JSON.stringify({ replayHour: 0, replayMin: 200, viewerHour: 0 }) }); });
  k.env.PRICING = JSON.stringify({ replayHour: 0, replayMin: 200, viewerHour: 0 }); await price(1);
  const f = await fan(); await f.pieces(3); await end(); const shown = (await f.sees()).price; assert.equal(shown, 2201); // £2 at the lowest allowed: 5,201 sats
  await rate(36_000); const up = (await f.sees()).price; assert.equal(up, 2556); assert.equal((await f.ask()).amount, up);
  await rate(34_000); assert.equal((await f.sees()).price, up); const got = await f.buy(); assert.equal(got.cost, up); owns(await f.sees());
});
test('ended by mistake and opened again: whoever paid for the replay still has it, and the minutes since come off too', async () => {
  await night(); const [f, g] = [await fan(), await fan()]; await f.pieces(3); await g.pieces(1); await end(); assert.equal((await f.buy()).cost, 2200); assert.equal((await g.sees()).price, 4200);
  await to('on'); assert.equal(await f.sees(), null); await g.pieces(1); later(60_000); await end();
  owns(await f.sees()); assert.equal((await f.buy()).cost, 0); assert.equal((await g.sees()).price, 3200); assert.equal(await taken('replay'), 2200);
});
test('paid for, and the night is opened again before the signal is back: theirs when it ends again; an earlier gig’s never buys this one', async () => {
  for (const gone of [false, true]) {
    await night(); const f = await fan(); await end(); later(1000); let cut = true;
    const w = tabs(f, 1, { ask: async (url, o) => { if (cut && o.headers['X-Cashu']) throw new TypeError('no signal'); return k.raw(o.method || 'GET', url, o.headers, o.body); } });
    await assert.rejects(w.tabs[0].pay({ ...WANT, most: 5200, note: await of() }), { code: 'waiting' });
    if (gone) { await k.on(() => clearGig()); later(1000); await to('closed'); await price(9000); await to('on'); later(1000); } else await to('on');
    cut = false; await w.tabs[0].resume(); assert.equal(w.notes.size, 0); await end();
    assert.deepEqual([(await f.sees()).bought, await taken('replay')], [!gone, 5200]);
  }
});
test('the night ends as a minute is being paid for: sent late, it counts; one from another night doesn’t', async () => {
  for (const finished of [false, true]) {
    await night(by(600)); const f = await fan(); await f.pieces(2); let on = true; let cut = true;
    const w = tabs(f, 1, { live: () => on, ask: async (url, o) => { if (cut && o.headers['X-Cashu']) throw new TypeError('no signal'); return k.raw(o.method || 'GET', url, o.headers, o.body); } });
    await assert.rejects(w.tabs[0].pay({ what: 'piece', url: '/api/set/audio/2', most: 100 }), { code: 'waiting' });
    later(1000); await end(); on = false; cut = false; assert.equal((await f.sees()).price, 5000); if (finished) { later(1000); await k.on(async () => { await clearGig(); await kv.set('stage', 'closed'); }); }
    await w.tabs[0].resume(); assert.deepEqual([w.notes.size, (await f.sees()).price, await taken('piece')], [0, 4900, 300]);
    const old = await k.call('POST', '/api/late?what=minute', { 'X-Cashu': m.pay(700), 'X-Pass': f.pass, 'X-At': String(Date.now() - 864e5 * 9) }); assert.equal(old.status, 200);
    const bare = await k.call('POST', '/api/late?what=minute', { 'X-Cashu': m.pay(64) }); assert.equal(bare.status, 200); assert.equal((await f.sees()).price, 4900);
  }
});

// ---- What's theirs stays theirs.
test('a price the artist changes afterwards never takes back a replay that’s already theirs', async () => {
  await night(by(6240)); const [f, g, shut] = [await fan(), await fan(), await fan()]; await f.pieces(5); await shut.pieces(5); await g.pieces(3); await end();
  owns(await f.sees()); await price(9000); owns(await f.sees()); owns(await shut.sees(), 'never looked before the price went up'); assert.equal((await f.ask()).bought, true); assert.equal((await g.sees()).price, 5880);
  await price(3000); owns(await g.sees()); await price(9000); owns(await g.sees()); assert.equal((await g.buy()).cost, 0); assert.equal(await taken('replay'), 0);
});

// ---- Twice through, said after the first.
test('the limit is twice through, and it’s only said after the first', async () => {
  await night(by(6240)); const f = await fan(); await f.pieces(5); await end(); const r = await f.sees(); assert.ok(!r.through);
  const at = (x) => replayWords({ replay: { ...r, ...x, until: '2027-01-22T20:00:00.000Z' }, mine: true });
  assert.deepEqual(at({}), { mine: true, press: 'Watch it again', cost: '', small: 'Until 22 January' });
  for (let i = 0; i < CLIP; i += 1) { assert.ok(!(await f.sees()).through); assert.equal((await f.watch(i)).status, 200); }
  assert.equal((await f.sees()).through, 1); assert.deepEqual(at({ through: 1 }), { mine: true, press: 'Watch it again', cost: '', small: 'Once more, until 22 January.' });
  for (let i = CLIP; i < 2 * CLIP; i += 1) assert.equal((await f.watch(i)).status, 200);
  assert.equal((await f.sees()).through, 2); assert.equal((await f.watch(2 * CLIP)).error, 'watched'); assert.deepEqual(at({ through: 2 }), { mine: true, small: 'You’ve watched it twice through.' });
});
test('still watching as the night ends: the show doesn’t run on into the replay, which is there whole, twice, for them and for a ticket', async () => {
  for (const ticket of [false, true]) {
    await night(by(6240)); const f = await fan(); await f.pieces(5); if (ticket) await k.on(async () => { await run('INSERT INTO tickets (pass, sats, at) VALUES (?, 0, ?)', f.pass, new Date().toISOString()); });
    await end(); const on = await f.watch(f.next); assert.deepEqual([on.status, on.error], [403, 'show_over']); assert.equal((await f.watch(f.next + CLIP)).error, 'show_over');
    const r = await f.sees(); assert.ok(r.free || r.bought); assert.ok(!r.through, `${r.through}`); for (let i = 0; i < 2 * CLIP; i += 1) assert.equal((await f.watch(i)).status, 200); assert.equal((await f.sees()).through, 2);
  }
  const js = readFileSync(new URL('../client/viewer.js', import.meta.url), 'utf8'); assert.match(js, /if \(stage === 'closed' && playing && !\(replaying\(\) && inReplay\)\) stop\(''\);/);
});
test('and of a recording, by its length', async () => {
  await night(by(600), { live: true }); const f = await fan(); await f.minute(); later(61_000); await k.call('GET', '/api/stage');
  videos = [{ uid: 'v1', created: new Date().toISOString(), duration: 1200, status: { state: 'ready' }, playback: { hls: 'https://customer.example/v1/manifest/video.m3u8' } }];
  await end(); assert.equal((await f.buy()).cost, 4600); const token = () => k.call('GET', '/api/replay/token', f.h); const seen = [];
  for (let i = 0; i < 8; i += 1) { assert.ok((await token()).url); seen.push((await f.sees()).through || 0); later(301_000); }
  assert.deepEqual(seen, [0, 0, 0, 1, 1, 1, 1, 1]); assert.equal((await token()).error, 'watched'); assert.equal((await f.sees()).through, 2);
});
test('played to its end it’s the last screen again, not Stopped', () => {
  assert.equal(pictureIs({ closed: true, half: true, how: 'through' }), 'end'); assert.equal(pictureIs({ closed: true, half: true, how: 'end' }), 'stopped'); // no signal: Play is there for when they're back
});
test('it plays once it’s theirs: nobody with an empty wallet is asked for more sats to watch what they’ve paid for', () => {
  const js = readFileSync(new URL('../client/viewer/player.js', import.meta.url), 'utf8'); // found here: the page check, scripts/show-page.js minutes
  assert.match(js, /if \(!replaying\(\) && counted\(\) && \(await noSats\(\)\)\) return;/); assert.equal(js.match(/noSats\(\)/g).length, 2); // the other: a live minute
  assert.match(js, /if \(!Hls\) return say\(NOTHING\); if \(!Hls\.isSupported\(\)\) return say\(T\.noLive\); \}[^\n]*\n\s+if \(replaying\(\) && !\(await buyReplay\(\)\)\) return;/); // a recording's player is there before anybody pays
  assert.match(readFileSync(new URL('../client/viewer.js', import.meta.url), 'utf8'), /belongs\(mine, \{ stage: nightOver \? 'closed' : /); // and coming back to the tab leaves the last screen there (scripts/two-tabs.js)
});

// ---- The plain link, afterwards: the minutes are on the watching online pass.
test('the gig’s plain link goes by the other pass where that one has the replay, or the minutes', () => {
  const on = (x) => ({ state: 'on', price: 5200, free: false, bought: false, ...x });
  assert.equal(lendsTo(on(), on({ price: 2200 })), true); assert.equal(lendsTo(on(), on({ bought: true })), true); assert.equal(lendsTo(on(), on({ free: true })), true);
  assert.equal(lendsTo(on(), on()), false); assert.equal(lendsTo(on({ bought: true }), on({ price: 2200 })), false); assert.equal(lendsTo(on({ free: true }), on({ bought: true })), false); assert.equal(lendsTo(on({ price: 100 }), on({ price: 2200 })), false);
  for (const none of [null, undefined, on({ state: 'gone' })]) { assert.equal(lendsTo(none, on({ bought: true })), false); assert.equal(lendsTo(on(), none), false); }
});

// ---- Random evenings: everything above in any order, added up after every press.
function dice(seed) { let a = seed >>> 0; const r = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }; r.of = (list) => list[Math.floor(r() * list.length)]; r.to = (x) => Math.floor(r() * (x + 1)); return r; }
test('random evenings: the price shown is the price asked, nobody pays past the replay’s price, and it all adds up', async () => {
  const seed = Number(process.env.SEED) || Math.floor(Math.random() * 2 ** 31); const evenings = process.env.SEED ? 1 : Number(process.env.EVENINGS) || 12;
  for (let e = 0; e < evenings; e += 1) {
    const s = seed + e; const d = dice(s); const did = []; const say = () => `SEED=${s}: ${did.join(' · ')}`;
    try {
      await night(by(d.of([600, 3000, 6000]))); let stage = 'on'; let cost = 5200; let finished = false; let ends = 0;
      const fans = []; for (let i = 0; i < 3; i += 1) { const f = await fan(); let cut = ''; const w = tabs(f, 2, { live: () => stage === 'on', ask: async (url, o) => { const paid = !!o.headers['X-Cashu']; if (cut === 'before' && paid) throw new TypeError('cut'); const r = await k.raw(o.method || 'GET', url, o.headers, o.body); if (cut === 'after' && paid) throw new TypeError('cut'); return r; } }); fans.push({ f, w, cut: (x) => { cut = x; }, minutes: 0, tips: 0, replay: 0, theirs: false, asked: Infinity }); }
      const minute = async (x) => { const before = x.w.made; const r = await x.w.tabs[0].pay({ what: 'piece', url: `/api/set/audio/${x.f.next}` }).catch((err) => { assert.equal(err.code, 'waiting', err.stack); return null; }); x.minutes += x.w.made - before; if (r?.ok) x.f.next += 1; };
      for (let i = 0; i < 26; i += 1) {
        const x = d.of(fans); const who = fans.indexOf(x); later(1000 * d.to(9) + 1000); x.cut(d() < 0.2 ? d.of(['before', 'after']) : '');
        const what = stage === 'on' ? d.of(['minute', 'minute', 'minutes', 'tip', 'end', 'signal']) : d.of(['look', 'buy', 'buy', 'both', 'price', 'signal', 'again', 'finish', 'watch']);
        did.push(`${what} ${who}`);
        if (what === 'minute') await minute(x);
        else if (what === 'minutes') for (let j = d.to(6); j > 0; j -= 1) await minute(x);
        else if (what === 'tip') { x.cut(''); const sats = 21 + d.to(5000); assert.equal((await x.f.tip(sats)).tipped, sats); x.tips += sats; }
        else if (what === 'end') { await end(); stage = 'closed'; ends += 1; }
        else if (what === 'again' && !finished && ends < 3) { await to('on'); stage = 'on'; }
        else if (what === 'finish' && !finished) { await k.on(async () => { await clearGig(); await kv.set('stage', 'closed'); }); finished = true; }
        else if (what === 'price') { cost = d.of([300, 1900, 5200, 5200, 9000]); await price(cost); }
        else if (what === 'signal') { x.cut(''); await x.w.tabs[1].resume(); }
        else if (what === 'watch' && x.theirs) assert.notEqual((await x.f.watch(0)).status, 402);
        else if (what === 'buy' || what === 'both') {
          const shown = await x.f.sees(); const before = x.w.made; const most = shown.price; const note = await of();
          const had = await taken('piece'); // a minute whose signal went is sent first, and comes off too (fz01a)
          const all = await Promise.all((what === 'both' ? x.w.tabs : [x.w.tabs[0]]).map((t) => t.pay({ ...WANT, most, note }).then((r) => r.json(), (err) => err)));
          const gone = x.w.made - before; x.replay += gone; const coming = await taken('piece') - had; const waiting = all.some((r) => r.code === 'waiting' || r.code === 'nothing');
          if (shown.bought) assert.equal(gone, 0, 'asked for what was theirs'); else if (gone) assert.equal(gone, Math.max(0, shown.price - coming), 'paid other than what was shown, less the minutes on their way');
          if (!waiting) { assert.ok(all.every((r) => r.bought), JSON.stringify(all)); x.theirs = true; }
        }
        // Added up, for everybody.
        for (const y of fans) {
          assert.ok([...y.w.notes.values()].filter((v) => JSON.parse(v).what === 'replay').length <= 1, 'two payments for one replay');
          if (stage !== 'closed') continue;
          const r = await y.f.sees(); const a = await y.f.ask();
          if (y.theirs) assert.equal(r.bought, true, 'taken back');
          if (r.bought) { assert.equal(a.bought, true); y.theirs = true; continue; }
          assert.deepEqual([a.status, a.amount], [402, r.price], 'shown and asked'); assert.ok(r.price > 0 && r.price <= cost); y.asked = Math.min(y.asked, r.price); assert.ok(r.price <= y.asked, 'it went up after it was asked');
          const counted = y.minutes - [...y.w.notes.values()].map((v) => JSON.parse(v)).filter((v) => v.what === 'piece').reduce((t, v) => t + v.sats, 0); // on its way still: not yet
          assert.ok(r.price <= Math.max(0, cost - counted), `${r.price} for ${cost} less ${counted}`); assert.ok(r.price >= Math.min(cost, 300) - y.minutes, 'less than anybody was ever asked');
        }
      }
      for (const x of fans) { x.cut(''); await x.w.tabs[0].resume(); await x.w.tabs[1].resume(); }
      stage = stage === 'on' ? (await end(), 'closed') : stage; for (const x of fans) await x.w.tabs[0].resume();
      const sum = (key) => fans.reduce((t, x) => t + x[key], 0);
      assert.deepEqual([await taken('piece'), await taken('replay'), await taken('tip')], [sum('minutes'), sum('replay'), sum('tips')], 'what the artist got');
      for (const x of fans) { assert.equal(x.w.notes.size, 0, 'nothing left on its way'); if (x.replay) owns(await x.f.sees()); }
    } catch (err) { throw new Error(`${say()}\n${err.stack}`); }
  }
});
