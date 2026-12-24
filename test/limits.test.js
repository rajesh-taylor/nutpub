// What one internet address may take (server/limits.js, session fx02), each number tried both ways: one address asking
// without end gets no more than its share, and 30 people on one pub's wifi are all served. Free tickets, practice gigs, a
// free stream's places, card payments. And nothing about an address is ever written down.
// Run: npm test
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { kit, people, gig, day, PEOPLE as P, STAGE, blindOf, count, storage } from './stage-kit.js';
import { artist } from './mint-kit.js';
import { kv, run } from '../server/db.js';
import { Counts, addressOf, half, keepHeld, HELD, TICKETS, CARDS, PRACTICE, BUSY, FRONT } from '../server/limits.js';
import { takeSeat, VIEWER_LIMIT } from '../server/live.js';

const PUB = '203.0.113.7';
const from = (ip) => ({ 'CF-Connecting-IP': ip });
const realNow = Date.now; const log = console.log;
let k, lines, skip;
const later = (ms) => { skip += ms; };
beforeEach(() => { skip = 0; Date.now = () => realNow() + skip; k = kit(); lines = []; console.log = (...a) => { lines.push(a.join(' ')); }; });
afterEach(() => { Date.now = realNow; console.log = log; });

let seed = Number(process.env.LIMITS_SEED) || 20261224;
const some = (n) => { seed = (seed * 1664525 + 1013904223) >>> 0; return Math.floor((seed / 2 ** 32) * n); };

// ---- The counts alone.
test('an address as it’s counted: IPv4 whole, IPv6 by its first 56 bits, anything else not at all', () => {
  assert.equal(addressOf('203.0.113.7'), '203.0.113.7');
  assert.equal(addressOf('::ffff:203.0.113.7'), '203.0.113.7');
  const home = addressOf('2a02:c7f:1234:5600::1');
  for (const same of ['2a02:c7f:1234:56ff:abcd:ef01:2345:6789', '2A02:0C7F:1234:5601::']) assert.equal(addressOf(same), home, same);
  for (const other of ['2a02:c7f:1234:5700::1', '2a02:c7f:1235:5600::1']) assert.notEqual(addressOf(other), home, other);
  assert.equal(addressOf('::1'), '0:0:0:0');
  for (const none of ['', null, undefined, 'unknown', '1:2:3', 'x::1', '1:2:3:4:5:6:7:8:9']) assert.equal(addressOf(none), null, String(none));
});

test('the pace holds on 300 random evenings: never more than it says, and a turn given is a turn kept', () => {
  for (let night = 0; night < 300; night += 1) {
    let now = 1e12; const c = new Counts(() => now);
    const rule = { burst: 1 + some(20), every: 1000 * (1 + some(30)), line: some(50) };
    const got = []; const turns = new Map(); let id = 0;
    for (let i = 0; i < 200; i += 1) {
      now += some(3) ? some(2000) : some(60_000);
      const back = [...turns].find(([, t]) => t <= now);
      const as = back ? back[0] : `p${id++}`;
      const r = c.take('t', 'a', as, rule);
      if (back) { assert.equal(r.ok, true, 'its turn came'); turns.delete(as); }
      if (r.ok) got.push(now); else if (r.wait && rule.line) { assert.ok(r.wait > 0); turns.set(as, now + r.wait); }
      assert.ok(turns.size <= rule.line + got.length);
    }
    // In any stretch: the first few, then one every so often, and those whose turn had come and gone unclaimed until then.
    if (!rule.line) for (let i = 0; i < got.length; i += 1) for (let j = i; j < got.length; j += 1) {
      assert.ok(j - i + 1 <= rule.burst + Math.floor((got[j] - got[i]) / rule.every), `${j - i + 1} in ${got[j] - got[i]} ms, ${JSON.stringify(rule)}`);
    }
  }
});

test('one address never holds up another', () => {
  const now = 1e12; const c = new Counts(() => now);
  for (let i = 0; i < 500; i += 1) c.take('ticket', 'script', `s${i}`, { ...TICKETS, most: 25 });
  for (let i = 0; i < 15; i += 1) assert.equal(c.take('ticket', `home${i}`, 'x', { ...TICKETS, most: 25 }).ok, true);
});

test('forgotten an hour after the last one, and never more than 20,000 addresses at once', () => {
  let now = 1e12; const c = new Counts(() => now);
  for (let i = 0; i < 100; i += 1) c.take('ticket', 'a', `p${i}`, { ...TICKETS, most: 10 });
  assert.equal(c.any(), true);
  now += 59 * 60_000;
  assert.equal(c.take('ticket', 'a', 'z', { ...TICKETS, most: 10 }).share, true);
  now += 61 * 60_000;
  assert.equal(c.any(), false);
  assert.equal(c.take('ticket', 'a', 'z', { ...TICKETS, most: 10 }).ok, true);
  for (let i = 0; i < 30_000; i += 1) c.take('ticket', `n${i}`, 'x', TICKETS);
  assert.ok(c.kept.size <= 20_001, String(c.kept.size));
  now += 2 * 3_600_000;
  c.take('ticket', 'last', 'x', TICKETS);
  assert.equal(c.kept.size, 1);
});

// ---- Free tickets.
let blinds = 0;
const person = async (ip) => ({ ...from(ip), 'X-Pass': (await k.call('POST', '/api/pass', from(ip))).pass });
const ask = async (h) => k.call('POST', '/api/door/free', h, { blind: await blindOf(blinds++ % 900) });
const tickets = () => k.on(() => count('tickets'));

test('free tickets, before the gig’s day: one address asking all hour, always as somebody new, gets half the places', async () => {
  await k.on(() => people(gig({ capacity: 50, date: day(5) })));
  const said = {};
  for (let minute = 0; minute < 60; minute += 5) {
    for (let i = 0; i < 40; i += 1) { const r = await ask(await person(PUB)); said[r.detail || 'in'] = (said[r.detail || 'in'] || 0) + 1; if (!minute && i === 14) assert.equal(await tickets(), 15); }
    later(5 * 60_000);
  }
  assert.ok((await tickets()) <= 25, `${await tickets()} of 50`);
  assert.ok(said[BUSY.tickets] > 300);
  for (let i = 0; i < 25; i += 1) await ask(await person(`198.51.100.${i}`)); // everybody else
  assert.ok((await tickets()) >= 40, 'the rest of the places are still there for other people');
});
test('free tickets, before the gig’s day: a script that waits for its turns has half, and no more', async () => {
  await k.on(() => people(gig({ capacity: 50, date: day(5) })));
  const mine = []; for (let i = 0; i < 80; i += 1) mine.push(await person(PUB));
  for (let round = 0; round < 40; round += 1) { for (const h of mine) if (!h.in) h.in = (await ask(h)).in; later(20_000); }
  assert.equal(await tickets(), 25);
});
test('30 people at the door on one wifi, one every 20 seconds: every one has a ticket at once', async () => {
  await k.on(() => people(gig({ capacity: 50 })));
  for (let i = 0; i < 30; i += 1) { assert.equal((await ask(await person(PUB))).in, true, `person ${i + 1}`); later(20_000); }
  assert.equal(await tickets(), 30);
});
test('free tickets, on the day: a script with 200 passes that comes back for each has 15, then six a minute', async () => {
  await k.on(() => people(gig({ capacity: 500 })));
  const mine = []; for (let i = 0; i < 200; i += 1) mine.push({ h: await person(PUB), at: 0 });
  for (let i = 0; i < 60; i += 1) {
    for (const m of mine.filter((x) => !x.in && x.at <= skip).slice(0, 80)) { const r = await ask(m.h); m.in = r.in; m.at = skip + (r.wait || 5_000); }
    later(5_000);
  }
  const n = await tickets();
  assert.ok(n >= 40 && n <= 15 + 31, `${n} in five minutes`);
});
test('30 people press at the same moment on one wifi: 15 at once, the rest when the page said, within 2½ minutes', async () => {
  for (const show of [gig({ capacity: 50 }), gig({ capacity: 60, date: day(30) })]) { // at the door; and next month's, told in the pub
    k = kit(); skip = 0;
    await k.on(() => people(show));
    const room = []; for (let i = 0; i < 30; i += 1) room.push(await person(PUB));
    const first = await Promise.all(room.map(ask));
    assert.equal(first.filter((r) => r.in).length, 15);
    const waiting = first.map((r, i) => ({ ...r, h: room[i] })).filter((r) => !r.in).sort((a, b) => a.wait - b.wait);
    assert.ok(waiting.at(-1).wait <= 150_000);
    for (const w of waiting) {
      assert.equal(w.status, 429); assert.equal(w.error, 'soon');
      assert.match(w.detail, /^Lots of tickets at once\. Yours comes in about (\d0 seconds|\d minutes)\.$/);
      later(Math.max(0, w.wait - skip));
      assert.equal((await ask(w.h)).in, true, 'the page asks again by itself, once');
    }
    assert.equal(await tickets(), 30);
  }
});
test('a small room before its day: half on one wifi, and the next one off it is served', async () => {
  await k.on(() => people(gig({ capacity: 20, date: day(9) })));
  const said = []; for (let i = 0; i < 15; i += 1) said.push(await ask(await person(PUB)));
  assert.equal(said.filter((r) => r.in).length, 10);
  assert.equal(said.at(-1).detail, 'Lots of tickets have gone to this wifi. Switch your wifi off, then press again.');
  assert.equal((await ask(await person('198.51.100.20'))).in, true);
});
test('a ticket already held is given again however busy the wifi; and none left says so, not wait', async () => {
  await k.on(() => people(gig({ capacity: 16 })));
  const me = await person(PUB); await ask(me);
  for (let i = 0; i < 40; i += 1) await ask(await person(PUB));
  for (let i = 0; i < 5; i += 1) assert.equal((await ask(me)).in, true);
  await ask(await person('198.51.100.9'));
  assert.equal(await tickets(), 16);
  assert.equal((await ask(await person(PUB))).error, 'full');
});

test('ten press at once for the last place: one has it, and only that one is counted', async () => {
  await k.on(() => people(gig({ capacity: 1 })));
  const room = []; for (let i = 0; i < 10; i += 1) room.push(await person(PUB));
  const blind = await Promise.all(room.map((_, i) => blindOf(i)));
  const said = await Promise.all(room.map((h, i) => k.call('POST', '/api/door/free', h, { blind: blind[i] })));
  assert.equal(said.filter((r) => r.in).length, 1);
  assert.ok(said.every((r) => r.in || r.error === 'full'));
  assert.equal(k.stage.counts.kept.get(`ticket ${PUB}`).taken, 1);
});

// ---- Practice gigs, on the front door: what its counts are kept in stands in for the one object that counts for it.
function frontDoor() {
  const counts = new Counts(); const shut = [];
  const stub = (id) => new Proxy({}, { get: (_, what) => async (...a) => {
    if (id === FRONT) { assert.equal(what, 'count'); return counts[a[0]](...a.slice(1)); }
    if (what === 'shut') shut.push(id);
    return what === 'setup' ? 'c'.repeat(32) : null; } });
  k = kit({ STAGES: { idFromName: (id) => id, get: stub } });
  return { counts, shut };
}
const practice = (ip, gigOf = 'pickle') => k.call('POST', '/api/stages/judge', from(ip), { gig: gigOf }, 'front');
const open = (n, minutesAgo) => { for (let i = 0; i < n; i += 1) k.front.prepare('INSERT INTO stages (id, created) VALUES (?, ?)').run(`other${String(i).padStart(2, '0')}`, new Date(Date.now() - minutesAgo * 60_000 - i).toISOString()); };
const there = (like = '%') => k.front.prepare('SELECT COUNT(*) AS n FROM stages WHERE id LIKE ?').get(like).n;

test('practice gigs: one address asking without end starts 30 an hour, never fills the 50, and is told why', async () => {
  const { shut } = frontDoor();
  let made = 0, last;
  for (let i = 0; i < 100; i += 1) { last = await practice(PUB, ['buy', 'pickle', 'door'][i % 3]); if (last.stage) made += 1; }
  assert.equal(made, 30);
  assert.equal(last.status, 429);
  assert.equal(last.detail, 'Lots of practice gigs from this wifi. Switch your wifi off, then press again.');
  assert.equal((await practice('198.51.100.1')).status, 200);
  assert.deepEqual(shut, []);
});
test('practice gigs: with every place taken, one address closes 10 old ones an hour at most, and somebody else still gets in', async () => {
  const { shut } = frontDoor();
  open(50, 90);
  for (let i = 0; i < 100; i += 1) await practice(PUB);
  assert.equal(shut.length, 10);
  assert.equal(there('other%'), 40);
  assert.equal((await practice('198.51.100.1')).status, 200);
  assert.equal(there(), 50);
});
test('practice gigs: 30 people on one wifi each start one, and an hour later 30 more do', async () => {
  frontDoor();
  open(14, 600); // as many as are open on an ordinary day
  for (let i = 0; i < 30; i += 1) assert.equal((await practice(PUB)).status, 200, `person ${i + 1}`);
  later(61 * 60_000);
  assert.equal((await practice(PUB)).status, 200);
});
test('practice gigs: refused because every place is new, a press isn’t held against anyone later', async () => {
  frontDoor();
  open(50, 5);
  for (let i = 0; i < 40; i += 1) assert.equal((await practice(PUB)).error, 'full');
  k.front.exec("DELETE FROM stages WHERE id LIKE 'other%'");
  for (let i = 0; i < 30; i += 1) assert.equal((await practice(PUB)).status, 200, `person ${i + 1}`);
});
test('practice gigs: if the count can’t be asked, nobody is held up', async () => {
  k = kit({ STAGES: { idFromName: (id) => id, get: (id) => new Proxy({}, { get: (_, what) => async () => { if (id === FRONT) throw new Error('away'); return what === 'setup' ? 'c'.repeat(32) : null; } }) } });
  for (let i = 0; i < 35; i += 1) assert.equal((await practice(PUB)).status, 200);
});

// ---- A free stream's places.
const FREE = (viewers) => ({ stream: { mode: 'free' }, free: { viewers } });
const watch = (pass, ip, show) => k.on(async () => { const no = await takeSeat({ pass, req: new Request('http://x/', { headers: from(ip) }), url: new URL('https://k3f9x2.thenutpub.com/?start=1'), env: k.env }, show, false); return no ? (await no.json()).detail : 'in'; });
test('a free stream: one address holds half the places, however many passes it makes; everybody else has the rest', async () => {
  const said = [];
  for (let i = 0; i < 40; i += 1) said.push(await watch(`s${i}`, PUB, FREE(VIEWER_LIMIT)));
  assert.equal(said.filter((x) => x === 'in').length, half(VIEWER_LIMIT));
  assert.equal(said.at(-1), 'Lots of people on this wifi are watching. Switch your wifi off, or share a screen.');
  for (let i = 0; i < VIEWER_LIMIT - half(VIEWER_LIMIT); i += 1) assert.equal(await watch(`f${i}`, `198.51.100.${i}`, FREE(VIEWER_LIMIT)), 'in');
  for (let n = 0; n < 10; n += 1) { // on it goes: those watching stay, and the script gets no more
    later(60_000);
    for (let i = 0; i < 5; i += 1) { assert.equal(await watch(`f${i}`, `198.51.100.${i}`, FREE(VIEWER_LIMIT)), 'in'); assert.equal(await watch(`s${i}`, PUB, FREE(VIEWER_LIMIT)), 'in'); }
    assert.notEqual(await watch(`n${n}`, PUB, FREE(VIEWER_LIMIT)), 'in');
  }
});
test('a free stream: somebody watching is never counted against themselves', async () => {
  for (let i = 0; i < 5; i += 1) await watch(`s${i}`, PUB, FREE(10));
  await k.on(() => run('DELETE FROM watchers')); // a new gig's first minute: everybody asks for a place again
  for (let i = 0; i < 5; i += 1) assert.equal(await watch(`s${i}`, PUB, FREE(10)), 'in');
});
test('a free stream with 60 places: 30 people on one wifi all watch, all night; one leaves and another has the place', async () => {
  k = kit({ UPFRONT: '1', MINT_TEST: '0' });
  for (let n = 0; n < 5; n += 1) { for (let i = 0; i < 30; i += 1) assert.equal(await watch(`p${i}`, PUB, FREE(60)), 'in', `person ${i + 1}`); later(60_000); }
  assert.notEqual(await watch('late', PUB, FREE(60)), 'in');
  later(91_000);
  assert.equal(await watch('late', PUB, FREE(60)), 'in');
});

// ---- Card payments started: Stripe played here, each payment it's asked to make counted.
async function cards() {
  k = kit({ STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PUBLISHABLE_KEY: 'pk_test_x' });
  const stripe = { made: 0 };
  globalThis.fetch = async (u, init) => { assert.match(String(u), /\/v1\/payment_intents$/); assert.equal(init.method, 'POST'); stripe.made += 1; const id = `pi_test${String(stripe.made).padStart(8, '0')}`; return Response.json({ id, client_secret: `${id}_s` }); };
  await k.on(async () => { await people(gig({ capacity: 500, ticket: { free: false, price: 30000, fiat: 30 } })); await kv.set('stripe', { account: 'acct_test', on: true }); });
  return stripe;
}
const pay = async (ip, tip) => { const h = await person(ip); return tip ? k.call('POST', '/api/card-tip', h, { pence: 500 }) : k.call('POST', '/api/card-ticket', h, { as: 'room', blind: await blindOf(blinds++ % 900) }); };
test('card payments: one address starts 30, then one every 20 seconds, tickets and tips together; nothing was taken, and it says so', async () => {
  const stripe = await cards();
  let last;
  for (let i = 0; i < 300; i += 1) last = await pay(PUB, i % 2);
  assert.equal(stripe.made, 30);
  assert.equal(last.status, 429);
  assert.equal(last.detail, 'Nothing was taken. Lots of people are paying at once: press again in 20 seconds.');
  for (let m = 0; m < 10; m += 1) { later(60_000); for (let i = 0; i < 30; i += 1) await pay(PUB, i % 2); }
  assert.ok(stripe.made <= 30 + 31, `${stripe.made} in ten minutes`);
  assert.ok((await pay('198.51.100.3', false)).secret);
});
test('card payments: “tip now”, and 30 people on one wifi all pay; the 31st is told when, and is served then', async () => {
  await cards();
  const all30 = await Promise.all(Array.from({ length: 30 }, () => pay(PUB, true)));
  assert.equal(all30.filter((r) => r.secret).length, 30);
  assert.equal((await pay(PUB, true)).status, 429);
  later(20_000);
  assert.ok((await pay(PUB, true)).secret);
});

// ---- What the Privacy page says, and what isn't counted.
test('no address is written down anywhere: not on the stage, not on the front door, not in the log', async () => {
  frontDoor();
  await k.on(() => people(gig({ capacity: 50, date: day(5) })));
  const v6 = '2a02:c7f:1234:5678::9';
  for (const ip of [PUB, v6]) for (let i = 0; i < 40; i += 1) { await ask(await person(ip)); await practice(ip); }
  await watch('w', PUB, FREE(10));
  const rows = (db) => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(({ name }) => JSON.stringify(db.prepare(`SELECT * FROM "${name}"`).all())).join('\n');
  const kept = [rows(k.store.db), rows(k.front), [...k.photos.keys()].join(), lines.join('\n')].join('\n');
  assert.ok(kept.includes('stage made'));
  for (const ip of [PUB, v6, addressOf(v6), '2a02:c7f']) assert.ok(!kept.includes(ip), ip);
  assert.match(readFileSync('public/privacy.html', 'utf8'), /The NutPub keeps no record of it\. It counts tickets from the same address for about an hour, so one person can’t take them all\. It writes no address down, only how many times that day somebody was held up\./);
});
test('localhost isn’t counted unless LIMITS=1; the live site always is', async () => {
  const local = async () => { let n = 0; for (let i = 0; i < 40; i += 1) if ((await k.call('POST', '/api/stages/judge', from(PUB), { gig: 'buy' }, 'front')).stage) n += 1; return n; };
  frontDoor();
  assert.equal(await local(), 30);
  const { serve } = await import('../server/app.js'); const { withStage, d1Stage } = await import('../server/db.js');
  for (const [LIMITS, most] of [[undefined, 40], ['1', 30]]) {
    frontDoor(); let n = 0;
    for (let i = 0; i < 40; i += 1) { const env = { ...k.env, LIMITS }; const r = await withStage(d1Stage(env.DB), () => serve(new Request('http://localhost:8799/api/stages/judge', { method: 'POST', headers: from(PUB), body: '{"gig":"buy"}' }), env)); if (r.status === 200) n += 1; }
    assert.equal(n, most, `LIMITS=${LIMITS}`);
  }
});

// ---- The stage itself: awake while it has something to remember, and no longer.
test('a stage stays awake while it counts, ten minutes at a time, and lets go an hour after the last one', async (t) => {
  registerHooks({ resolve: (w, c, n) => (w === 'cloudflare:workers' ? { url: 'kept:cf', shortCircuit: true } : n(w, c)),
    load: (u, c, n) => (u === 'kept:cf' ? { format: 'module', shortCircuit: true, source: 'export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }' }
      : u.endsWith('.sql') ? { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify(readFileSync('schema.sql', 'utf8'))}` } : n(u, c)) });
  const { Stage } = await import('../server/stage.js');
  Date.now = realNow;
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: realNow() });
  const st = new Stage({ storage: storage(), blockConcurrencyWhile: (f) => f() }, k.env);
  assert.equal(st.awake, undefined);
  for (let i = 0; i < 40; i += 1) st.count('take', 'ticket', PUB, `p${i}`, TICKETS);
  for (let m = 0; m < 60; m += 10) { assert.ok(st.awake, `awake at ${m} minutes`); t.mock.timers.tick(10 * 60_000); }
  t.mock.timers.tick(10 * 60_000);
  assert.equal(st.awake, null);
  assert.equal(st.count('kept'), null, 'only the counting can be asked');
  assert.equal(st.count('any'), null);
  assert.deepEqual(st.ctx.storage.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all(), [], 'and it stores nothing');
});

// ---- The day's number of people each limit held up: a number, and nothing else.
const heldIn = (db) => Object.fromEntries(db.prepare("SELECT key, value FROM kv WHERE key LIKE 'held:%' ORDER BY key").all().map((r) => [r.key.slice(5), JSON.parse(r.value)]));
test('each limit that holds somebody up is counted, by its own name, and nobody who was served', async () => {
  const { counts } = k.stage;
  await k.on(() => people(gig({ capacity: 20, date: day(9) })));
  for (let i = 0; i < 10; i += 1) assert.equal((await ask(await person(PUB))).in, true);
  assert.deepEqual(counts.held, {});
  for (let i = 0; i < 3; i += 1) await ask(await person(PUB)); // half the places gone to this wifi
  assert.deepEqual(counts.held, { tickets: 3 });
  await k.on(() => people(gig({ capacity: 200 }))); // on the day: 15 at once, then they wait
  counts.kept.clear(); counts.held = {};
  for (let i = 0; i < 17; i += 1) await ask(await person(PUB));
  assert.deepEqual(counts.held, { ticketsWait: 2 });
  counts.held = {};
  for (let i = 0; i < half(VIEWER_LIMIT) + 2; i += 1) await watch(`h${i}`, PUB, FREE(VIEWER_LIMIT));
  assert.deepEqual(counts.held, { stream: 2 });
  await cards();
  for (let i = 0; i < 32; i += 1) await pay(PUB, i % 2);
  assert.deepEqual(k.stage.counts.held, { cards: 2 });
  assert.deepEqual(Object.keys(HELD).sort(), ['cards', 'places', 'practice', 'stream', 'tickets', 'ticketsWait']);
});
test('practice gigs refused are counted at the front door', async () => {
  const front = frontDoor();
  for (let i = 0; i < 33; i += 1) await practice(PUB);
  assert.equal(front.counts.held.practice, 3);
});
test('written together, a few seconds after the first: a number a day in one database, kept 90 days, and no address in it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let writes = 0, last;
  const c = new Counts(() => realNow(), undefined, (held, at) => { writes += 1; last = keepHeld(k.env.DB, held, at); return last; });
  for (let i = 0; i < 1000; i += 1) c.heldUp('tickets');
  c.heldUp('cards');
  assert.equal(writes, 0);
  t.mock.timers.tick(5000); await last;
  assert.equal(writes, 1, 'a thousand refusals, one write');
  c.heldUp('tickets'); t.mock.timers.tick(5000); await last;
  assert.deepEqual(heldIn(k.front), { [day()]: { tickets: 1001, cards: 1 } });
  await Promise.all([1, 2, 3].map(() => keepHeld(k.env.DB, { stream: 2 }))); // three stages at once
  k.front.prepare("DELETE FROM kv WHERE key LIKE 'held:%'").run();
  for (const at of ['2027-03-02', '2027-03-03', '2027-06-01']) await keepHeld(k.env.DB, { cards: 1 }, Date.parse(`${at}T12:00:00Z`)); // 91 and 90 days before the last
  assert.deepEqual(Object.keys(heldIn(k.front)), ['2027-03-03', '2027-06-01']);
  await keepHeld(k.env.DB, { stream: 1, "x') --": 5, [PUB]: 1 }, Date.parse('2027-12-01T12:00:00Z')); // months on: the old day goes, and only the limits' own names are written
  assert.deepEqual(heldIn(k.front), { '2027-12-01': { stream: 1 } });
});
test('a count that can’t be written holds nobody up', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const c = new Counts(undefined, undefined, async () => { throw new Error('no database'); });
  c.heldUp('tickets'); t.mock.timers.tick(5000); await null;
  c.heldUp('tickets');
  assert.deepEqual(c.held, { tickets: 1 });
});
test('a paid ticket’s last places: one address asking the price, always as somebody new, keeps half of them, and everybody else can still pay', async () => {
  await k.on(async () => { await people(gig({ capacity: 10, date: day(5), ticket: { free: false, price: 1000 } })); await run('DELETE FROM places'); });
  assert.equal((await k.call('PUT', '/api/admin/artist-key', P.artist, { pubkey: artist })).status, 200);
  const price = async (ip) => k.call('GET', '/api/door/ticket', { ...(await person(ip)), 'X-Blind': await blindOf(blinds++ % 900) });
  const all = []; for (let i = 0; i < 20; i += 1) all.push(await price(PUB));
  assert.equal(all.filter((r) => r.status === 402).length, 5); assert.equal(all[19].error, 'busy'); assert.match(all[19].detail, /^Nothing was taken\./);
  for (let i = 0; i < 5; i += 1) assert.equal((await price(`198.51.100.${i + 1}`)).status, 402);
  assert.equal((await price('198.51.100.9')).error, 'sold_out');
  later(2 * 60_000 + 1000);
  assert.equal((await price('198.51.100.9')).status, 402, 'nobody paid: free again');
});
