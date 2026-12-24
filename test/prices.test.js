// No price goes up while the show is on (session fx04), whoever saves it and however; coming down is always fine, and what's
// typed on the way to a price doesn't lock it. Run: npm test
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { kit, people, gig, day, PEOPLE as P } from './stage-kit.js';
import { kv } from '../server/db.js';
import { currentShow } from '../server/shows.js';
import { dearer } from '../server/rules.js';

let k;
beforeEach(() => { k = kit(); console.log = () => {}; });
const PAID = { date: day(0), doors: '00:00', streams: '00:01', ticket: { on: true, free: false, price: 1000, fiat: 5 }, stream: { mode: 'pay', perMinute: 60, freeMinutes: 10 }, online: { price: 500, fiat: 4, locked: false }, tip: { label: '', price: 21 }, replay: { mode: 'on', price: 300, fiat: 2, locked: false } };
const open = (stage, over = {}) => k.on(async () => { await people(gig({ ...PAID, ...over })); await kv.set('stage', stage); });
const show = () => k.on(async () => (await currentShow()).show);
const save = async (change, who = P.artist) => { const s = await show(); return k.call('PUT', '/api/admin/show', who, change(structuredClone(s))); };
const set = (path, v) => (s) => { const [a, b] = path.split('.'); s[a][b] = v; return s; };
const PRICES = ['stream.perMinute', 'ticket.price', 'ticket.fiat', 'online.price', 'online.fiat', 'tip.price', 'replay.price', 'replay.fiat'];
const at = (s, path) => path.split('.').reduce((o, x) => o[x], s);

test('on the night, every price stays or comes down: the artist and their producer, open or on stage', async () => {
  for (const stage of ['open', 'on']) for (const who of [P.artist, P.producer]) for (const path of PRICES) {
    await open(stage);
    const was = at(await show(), path);
    const no = await save(set(path, was + 1), who);
    assert.ok(no.status >= 400, `${stage} ${path} went up`); assert.match(no.error || no.detail, /can’t go up while the show is on/); assert.equal(no.dearer, path);
    assert.equal(at(await show(), path), was);
    assert.equal((await save(set(path, was - 1), who)).status, 200, `${path} down`);
    assert.equal(at(await show(), path), was - 1);
  }
});
test('nor by fewer free minutes, a free thing turned paid, or a stream sold another way; a free one always can be made free', async () => {
  await open('on');
  assert.ok((await save(set('stream.freeMinutes', 5))).status >= 400);
  assert.equal((await save(set('stream.freeMinutes', 15))).status, 200);
  assert.ok((await save(set('stream.mode', 'ticket'))).status >= 400);
  assert.equal((await save(set('stream.mode', 'free'))).status, 200);
  await open('on', { stream: { mode: 'free', perMinute: 60 } });
  assert.ok((await save(set('stream.mode', 'pay'))).status >= 400);
  await open('on', { stream: { mode: 'off' }, ticket: { on: true, free: true, price: null } });
  assert.ok((await save((s) => ({ ...s, ticket: { ...s.ticket, free: false, price: 1 } }))).status >= 400);
});
test('nor by a saved gig, nor a price at a time', async () => {
  await open('doors', { streams: '23:59' });
  await k.call('POST', '/api/admin/templates', P.artist, { name: 'dear', show: set('tip.price', 5000)(await show()) });
  await k.on(() => kv.set('stage', 'on'));
  assert.ok((await k.call('POST', '/api/admin/templates/load', P.artist, { name: 'dear' })).status >= 400);
  assert.equal((await show()).tip.price, 21);
  for (let i = 0; i < 5; i += 1) await save(set('tip.price', 22 + i));
  assert.equal((await show()).tip.price, 21);
});
test('typed as it’s saved: 4 on the way to 45 locks nothing, and it never goes past what it was; two minutes on, it stays down', async () => {
  await open('on');
  assert.equal((await save(set('stream.perMinute', 4))).status, 200);
  assert.equal((await save(set('stream.perMinute', 45))).status, 200);
  assert.ok((await save(set('stream.perMinute', 61))).status >= 400);
  assert.equal((await save(set('stream.perMinute', 60))).status, 200);
  await save(set('stream.perMinute', 40));
  await k.on(async () => { const t = await kv.get('pricesOn'); await kv.set('pricesOn', { ...t, at: t.at - 121_000 }); });
  assert.ok((await save(set('stream.perMinute', 41))).status >= 400);
  assert.equal((await save(set('stream.perMinute', 30))).status, 200);
});
test('before the show, and once it has ended, a price is the artist’s to set', async () => {
  for (const stage of ['doors', 'closed']) { await open(stage, { streams: '23:59' }); for (const path of PRICES) assert.equal((await save(set(path, 9999))).status, 200, `${stage} ${path}`); }
});
test('the rule itself: a price that wasn’t there may be set, and nothing else counts', () => {
  const s = gig(PAID); const no = structuredClone(s); no.tip.price = null;
  assert.equal(dearer(no, s), false); assert.equal(dearer(s, no), false); assert.equal(dearer(s, { ...s, title: 'x', capacity: 1 }), false);
});
