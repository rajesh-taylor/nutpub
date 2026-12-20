// The door, given nonsense and then thousands of random nights (session wn14-check). Two door phones on one gig, each
// with its own door helper's session: scans, Outs, Undos, Back ins, the signal going and coming back, answers lost on the
// way, forged tickets, the same press sent twice, free tickets taken at once for the last place. After every step:
// one ticket counts once, inside is never below 0 nor above everyone let in, a scan with signal never goes past the
// limit, free tickets never go past Max. capacity, and a list already sent changes nothing when it's sent again.
// Each night comes from a seed, printed when it fails: DOOR_SEED=<seed> npm test runs that one night again;
// NIGHTS=20000 node --test test/door-fuzz.test.js runs more. Run: npm test
import { test, before, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

// The door's check on a QR is real (blind.js: 4 ms each), but a night's tickets come back night after night, so each
// different QR is checked once and its answer kept. Only the door's own import of blind.js is wrapped, only here.
registerHooks?.({
  resolve: (what, ctx, next) => (what === './blind.js' && ctx.parentURL?.endsWith('/server/door.js') ? { url: 'kept:blind', shortCircuit: true } : next(what, ctx)),
  load: (url, ctx, next) => (url !== 'kept:blind' ? next(url, ctx) : { format: 'module', shortCircuit: true, source: `
    import { checkProof as real, readProof as read } from ${JSON.stringify(new URL('../server/blind.js', import.meta.url).href)};
    export * from ${JSON.stringify(new URL('../server/blind.js', import.meta.url).href)};
    const kept = new Map();
    export function checkProof(p, gig, step) {
      const k = [p.secret, p.C, p.step, p.sig, gig.priv, step].join();
      if (!kept.has(k)) kept.set(k, real(p, gig, step));
      return kept.get(k);
    }
    export function readProof(text) {
      if (!kept.has(text)) kept.set(text, read(text));
      return kept.get(text);
    }` }),
});
const { configure } = await import('../server/config.js');
const { sqliteStage, withStage, useDb, d1Stage, kv, run, one, all } = await import('../server/db.js');
const { serve } = await import('../server/app.js');
const { blank } = await import('../server/shows.js');
const { AGAIN_MS } = await import('../server/door.js');
const { ticketFrom, signBlind, unblind, doorProof, makeGigKey, unb64u, b64u, readProof } = await import('../server/blind.js');
const { stepAt } = await import('../server/totp.js');
const { proofDigits, digitsProof } = await import('../server/doorqr.js');
const { readDoorQr } = await import('../client/scan.js');
const { checkAlone } = await import('../client/door-offline.js');

const schema = readFileSync('schema.sql', 'utf8');
const SETUP = 'a'.repeat(64);
const STAGE = 'k3f9x2';
const T0 = Math.floor(Date.now() / 10_000) * 10_000; // every night starts here, so its QRs are the same ones
const realNow = Date.now;
let clock = T0;

// ---- Chance, from a seed: the same seed, the same night.
function chance(seed) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const n = (k) => Math.floor(next() * k);
  return { n, yes: (p) => next() < p, pick: (list) => list[n(list.length)], id: () => Array.from({ length: 32 }, () => '0123456789abcdef'[n(16)]).join(''), text: (k) => String.fromCharCode(...Array.from({ length: k }, () => n(next() < 0.8 ? 128 : 65536))) };
}
const SEED = process.env.DOOR_SEED ? Number(process.env.DOOR_SEED) : crypto.getRandomValues(new Uint32Array(1))[0];
const NIGHTS = process.env.DOOR_SEED ? 1 : Number(process.env.NIGHTS || 2000);

// ---- One stage, kept through the file: its tables are emptied for each night.
let stage; let env; let gig;
before(async () => {
  configure({ MINT_URL: 'https://mint.test', SITE_URL: 'https://thenutpub.com', ADMIN_KEY: 'longys-key' });
  const db = new DatabaseSync(':memory:');
  const kept = new Map();
  const prepare = (t) => { if (!kept.has(t)) kept.set(t, db.prepare(t)); return kept.get(t); };
  const exec = (text, ...args) => {
    if (!args.length && text.trim().replace(/;\s*$/, '').includes(';')) { db.exec(text); return { toArray: () => [] }; }
    const st = prepare(text);
    const rows = st.columns().length ? st.all(...args) : (st.run(...args), []);
    return { toArray: () => rows.map((r) => ({ ...r })) };
  };
  db.exec(schema);
  stage = sqliteStage({ sql: { exec }, transactionSync: (fn) => { db.exec('BEGIN'); try { const out = fn(); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } } }, { id: STAGE, adminKey: SETUP });
  const front = new DatabaseSync(':memory:');
  front.exec(schema);
  const statement = (text, args = []) => ({ bind: (...a) => statement(text, a), first: async () => front.prepare(text).get(...args) ?? null, all: async () => ({ results: front.prepare(text).all(...args) }),
    run: async () => { const r = front.prepare(text).run(...args); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; } });
  const D1 = { prepare: (text) => statement(text), batch: async (list) => { const out = []; for (const s of list) out.push(await s.run()); return out; } };
  env = { DB: D1, STAGES: { idFromName: (id) => id, get: () => ({}) }, ASSETS: { fetch: async () => new Response('', { status: 404 }) } };
  useDb(D1);
  gig = makeGigKey();
});
beforeEach(() => { clock = T0; Date.now = () => clock; });
afterEach(() => { Date.now = realNow; });

const sha = async (t) => Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))).toString('hex');
const KEYS = ['1'.repeat(64), '2'.repeat(64)]; // two door phones' sessions (a helper's passkey makes one: door.test.js)
async function newNight({ capacity = null, reentry = 'stamp', free = false } = {}) {
  clock = T0;
  await withStage(stage, async () => {
    for (const t of ['door_in', 'door_log', 'door_words', 'tickets', 'blinded', 'crew', 'kv', 'passes']) await run(`DELETE FROM ${t}`);
    for (const [i, name] of ['Sam', 'Jo'].entries()) {
      await run("INSERT INTO crew (id, role, name, who, created) VALUES (?, 'door', ?, ?, ?)", i + 1, name, `passkey-${i}`, new Date(T0).toISOString());
      await kv.set(`door:${await sha(KEYS[i])}`, { crew: i + 1, at: T0 });
    }
    await kv.set('gigKey', gig);
    const s = blank();
    Object.assign(s, { artist: 'Longy', venue: 'The Fickle Pickle', date: new Date(T0).toLocaleDateString('en-CA', { timeZone: 'Europe/London' }), doors: '00:00', streams: '23:58', lastOrders: '23:59', capacity });
    s.ticket = free ? { on: true, free: true } : { on: true, price: 88900, fiat: 35, locked: false };
    if (free) s.stream = { ...s.stream, mode: 'off' };
    s.door = { on: true, reentry };
    await run("INSERT OR REPLACE INTO shows (id, settings, updated) VALUES ('current', ?, ?)", JSON.stringify(s), new Date(T0).toISOString());
  });
}
async function raw(method, path, text, headers = {}) {
  const res = await withStage(stage, () => serve(new Request(`https://${STAGE}.thenutpub.com${path}`, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: method === 'GET' ? undefined : text }), env));
  return { status: res.status, text: await res.text() };
}
async function call(method, path, data, headers) { const r = await raw(method, path, data ? JSON.stringify(data) : undefined, headers); return { status: r.status, ...JSON.parse(r.text) }; }
const door = (i, path, data) => call(data ? 'POST' : 'GET', path, data, { 'X-Door': KEYS[i] });
// Everything the door keeps, to see that nothing changed.
const all4 = () => withStage(stage, async () => JSON.stringify([await all('SELECT * FROM door_in ORDER BY y'), await all('SELECT * FROM door_log ORDER BY id')]));
const tally = async () => { const c = await door(0, '/api/door/count'); return { inside: c.inside, came: c.came }; };

// ---- Tickets: twelve real ones, two signed by somebody else's gig; each QR made once per 10-second step.
const seedOf = (n) => { const s = new Uint8Array(32).fill(5); new DataView(s.buffer).setUint32(0, n); return s; };
const made = new Map();
const qrs = new Map();
async function ticket(n) {
  if (!made.has(n)) { const t = await ticketFrom(seedOf(n)); const key = n >= 100 ? makeGigKey() : gig; made.set(n, { n, t, C: unblind(t, signBlind(t.B_, key), key.pub), real: n < 100 }); }
  return made.get(n);
}
const qrAt = ({ n, t, C }, step = stepAt(clock)) => { const k = `${n}.${step}`; if (!qrs.has(k)) qrs.set(k, doorProof(t, C, step)); return qrs.get(k); };

const alone = new Map();
const aloneAt = (proof) => { const k = `${proof}${stepAt(clock)}`; if (!alone.has(k)) alone.set(k, checkAlone(proof, clock)); return alone.get(k); };

// ---- Nonsense.
const ODD = ['null', 'true', '7', '-1', '1e400', '""', '"x"', '[]', '{}', '[[]]', '[null]', `"${'x'.repeat(5000)}"`, `"${'a'.repeat(32)}"`, `["${'a'.repeat(32)}"]`, `[["${'b'.repeat(32)}"]]`,
  '{"toString":1,"valueOf":1}', '{"length":3}', '"\\u0000"', '"\'; DROP TABLE door_in; --"', '"2026-12-20T20:00:00Z"'];
const FIELDS = ['items', 'kind', 'which', 'undo', 'at', 'id', 'of', 'proof', 'word', 'blind', 'B_', 'code', 'challenge', 'ids'];
const DOOR_ROUTES = [...readFileSync('server/door.js', 'utf8').matchAll(/route\('(GET|POST|DELETE|PUT)', '(\/api\/(?:admin\/)?(?:door|bar)[^']*)'/g)].map((m) => [m[1], m[2]]);
const JS_ERROR = /Cannot read|is not a function|is not iterable|Unexpected token|SQLITE|TypeError|RangeError|server_error|convert object/;

test('every door route, with a door helper’s own session and the door on, sent the wrong thing: no 500, and the count still stands', async () => {
  assert.ok(DOOR_ROUTES.length >= 20, `${DOOR_ROUTES.length} routes read`);
  const log = console.log;
  console.log = () => {};
  const bad = new Set();
  try {
    for (const free of [false, true]) {
      await newNight({ capacity: 5, free });
      const pass = JSON.parse((await raw('POST', '/api/pass')).text).pass;
      const real = qrAt(await ticket(1));
      const bodies = [];
      for (const f of FIELDS) for (const v of ODD) bodies.push(`{"${f}":${v}}`);
      // A good list with one field wrong, and wrong lists of every kind.
      for (const f of ['id', 'kind', 'at', 'of', 'proof']) for (const v of ODD) bodies.push(`{"id":"${'c'.repeat(32)}","which":"help","items":[{"id":"${'d'.repeat(32)}","kind":"scan","at":${clock},"proof":"${real}","${f}":${v}},${v}]}`);
      for (const v of ODD) bodies.push(`{"proof":"${real}","id":${v}}`, `{"which":"help","id":${v}}`, `{"undo":true,"id":${v}}`);
      for (const [method, path] of DOOR_ROUTES) {
        if (path === '/api/door/lock') continue; // it ends the session; below
        for (const headers of [{ 'X-Door': KEYS[0], 'X-Pass': pass }, { 'X-Admin': SETUP, 'X-Pass': pass }]) {
          for (const b of method === 'GET' ? ['{}'] : bodies) {
            const r = await raw(method, path, b, headers);
            if ((r.status >= 500 && r.status !== 503) || JS_ERROR.test(r.text)) bad.add(`${method} ${path} ${b.slice(0, 90)} → ${r.status} ${r.text.slice(0, 80)}`);
          }
        }
      }
      const c = await tally();
      assert.ok(c.inside >= 0 && c.inside <= c.came, JSON.stringify(c));
      assert.ok(c.came <= 1, `one ticket, sent every way there is: ${c.came} let in`);
      assert.equal((await withStage(stage, () => one("SELECT COUNT(*) AS n FROM tickets"))).n, 0); // nothing made a ticket
    }
  } finally { console.log = log; }
  assert.deepEqual([...bad].slice(0, 12), [], `${bad.size} answers`);
});

test('a lock isn’t undone by a scan still on its way', async () => {
  for (let i = 0; i < 120; i++) { // the lock arrives a moment later each time, so it falls between every two steps of the scan
    if (i % 40 === 0) await newNight();
    await withStage(stage, async () => kv.set(`door:${await sha(KEYS[0])}`, { crew: 1, at: clock }));
    const scan = door(0, '/api/door/scan', { proof: qrAt(await ticket(1)), id: 'e'.repeat(32) });
    for (let n = 0; n < i; n++) await null;
    await Promise.all([scan, door(0, '/api/door/lock', {})]);
    assert.equal((await door(0, '/api/door/count')).error, 'locked', `the lock ${i} steps behind`);
  }
});

// ---- Random nights. A door phone as client/door.js is one: its own list of who it let in, and a queue sent when the
// signal's back. Sent one thing at a time, so the count is known at every step (the `sum` below, kept apart from the
// server's own way of counting).
async function night(seed) {
  const r = chance(seed);
  const capacity = r.pick([null, null, 1, 2, 3, 5, 8]);
  const reentry = r.pick(['stamp', 'wrist', 'none']);
  await newNight({ capacity, reentry });
  const tickets = [];
  for (let n = 1; n <= 2 + r.n(9); n++) tickets.push(await ticket(n));
  tickets.push(await ticket(100 + r.n(2)));
  const sum = { inn: new Map(), inside: 0, seen: new Map(), flagged: new Set() }; // seen: each press by its id, and whether it counted
  const story = [];
  const phones = [0, 1].map((i) => ({ i, on: true, queue: [], mine: new Map(), sent: [], counted: 0 }));
  const same = async (what) => {
    story.push(what);
    const c = await tally();
    assert.deepEqual(c, { inside: sum.inside, came: sum.inn.size }, story.slice(-12).join('\n'));
    assert.ok(c.inside >= 0 && c.inside <= c.came);
    if (story.at(-1).startsWith('in ') && capacity) assert.ok(c.inside <= capacity, `past the limit\n${story.slice(-12).join('\n')}`);
  };
  // What one press should do to the count, once, however often it's sent.
  const press = {
    out: (x) => { if (sum.seen.has(x.id)) return; const did = sum.inside > 0; if (did) sum.inside -= 1; sum.seen.set(x.id, { did }); },
    undo: (of) => { const o = sum.seen.get(of); if (!o?.did || o.undone) return; o.undone = true; if (sum.inside < sum.inn.size) sum.inside += 1; },
    back: (x) => { if (sum.seen.has(x.id)) return; sum.seen.set(x.id, {}); if (x.held) return; if (sum.inside < sum.inn.size) sum.inside += 1; },
    scan: (x) => { if (!x.t.real) { sum.flagged.add(x.id); return; } if (!sum.inn.has(x.t.n)) { sum.inn.set(x.t.n, x.id); sum.inside += 1; } else if (sum.inn.get(x.t.n) !== x.id) sum.flagged.add(x.id); },
  };
  const wire = (x) => (x.kind === 'scan' ? { id: x.id, kind: 'scan', at: x.at, proof: x.proof } : { id: x.id, kind: x.kind, at: x.at, ...(x.of ? { of: x.of } : {}) });
  const deliver = async (p, list) => {
    const was = sum.flagged.size;
    const items = list.map(wire);
    // A Back in pressed under 10 s ago is held at a full room, as a live one is; an older one was let in with no signal.
    for (const x of list) { if (x.kind === 'back' && !sum.seen.has(x.id)) x.held = capacity && clock - x.at < 10_000 && sum.inside >= capacity && sum.inn.size > capacity; if (x.kind === 'undo') { if (!sum.seen.has(x.id)) { sum.seen.set(x.id, {}); press.undo(x.of); } } else press[x.kind](x); }
    const out = await door(p.i, '/api/door/late', { items });
    assert.deepEqual([out.done.length, out.flagged], [list.length, sum.flagged.size - was], story.slice(-12).join('\n'));
    p.sent.push(items);
    // Sent twice (the answer was lost): nothing changes.
    if (r.yes(0.3)) await again(p.i, items);
  };
  const again = async (i, items) => {
    const before = await all4();
    const out = await door(i, '/api/door/late', { items });
    assert.equal(out.flagged, 0);
    assert.equal(await all4(), before, `the same list sent again changed something: ${items.map((x) => x.kind)}\n${story.slice(-12).join('\n')}`);
  };
  const flush = async (p) => { if (!p.on) return; while (p.queue.length) { const list = p.queue.slice(0, 1 + r.n(50)); await deliver(p, list); p.queue = p.queue.slice(list.length); } };
  const outs = [];
  for (let step = 12 + r.n(30); step > 0; step--) {
    clock += r.pick([0, 500, 2000, 9000, 31_000]);
    const p = r.pick(phones);
    const x = { id: r.id(), at: clock };
    const what = r.n(100);
    if (what < 45) { // a ticket held up
      const t = r.pick(tickets);
      const fresh = r.yes(0.9);
      const proof = qrAt(t, stepAt(clock) - (fresh ? 0 : 3));
      const gets = p.on ? r.pick(['answer', 'answer', 'answer', 'lost']) : 'none'; // lost: it got there, the answer didn't
      let said = null;
      if (gets !== 'none') {
        const had = sum.inn.has(t.n);
        const full = capacity && sum.inside >= capacity;
        const wait = had ? (await withStage(stage, () => one('SELECT at FROM door_in WHERE scan = ?', sum.inn.get(t.n))))?.at : null;
        const out = await door(p.i, '/api/door/scan', { proof, id: x.id });
        const want = !t.real ? 'unknown' : had ? (fresh && clock - Date.parse(wait) < AGAIN_MS ? 'in' : 'already') : !fresh ? 'stale' : full ? 'full' : 'in';
        assert.equal(out.result, want, story.slice(-12).join('\n'));
        if (want === 'in' && !had) { sum.inn.set(t.n, x.id); sum.inside += 1; }
        if (gets === 'answer') said = out.result;
        await same(`${want === 'in' && had ? 'again' : want} ticket ${t.n} phone ${p.i}${gets === 'lost' ? ' (answer lost)' : ''}`);
      }
      if (said === 'in') p.mine.set(t.n, clock);
      if (gets !== 'answer' && aloneAt(proof) === null && !p.mine.has(t.n)) { // the phone's own answer, sent later
        p.mine.set(t.n, clock);
        p.queue.push({ ...x, kind: 'scan', t, proof });
        story.push(`let in alone: ticket ${t.n} phone ${p.i}`);
      }
    } else if (what < 62) { p.queue.push({ ...x, kind: 'out' }); outs.push({ id: x.id, at: clock, p }); story.push(`out phone ${p.i}`); if (r.yes(0.8)) { await flush(p); await same('sent'); } } else if (what < 72 && outs.length) { // a thumb slipped
      const o = r.pick(outs.slice(-2));
      if (clock - o.at < 50_000) { o.p.queue.push({ ...x, kind: 'undo', of: o.id }); story.push(`undo phone ${o.p.i}`); await flush(o.p); await same('sent'); }
    } else if (what < 82) { // back in, by their stamp
      if (!p.on) { if (reentry !== 'none') { p.queue.push({ ...x, kind: 'back' }); story.push(`back alone phone ${p.i}`); } } else {
        const full = capacity && sum.inside >= capacity && sum.inn.size > capacity;
        const out = await door(p.i, '/api/door/back', { id: x.id });
        if (reentry === 'none') assert.equal(out.status, 409);
        else { assert.equal(out.result, full ? 'full' : 'back'); if (!full) press.back(x); if (r.yes(0.3)) { p.queue.push({ ...x, kind: 'back' }); story.push('its answer lost'); } }
        await same(`back phone ${p.i}`);
      }
    } else if (what < 92) { p.on = !p.on; story.push(`phone ${p.i} ${p.on ? 'signal' : 'no signal'}`); await flush(p); await same('sent'); } else if (p.sent.length) { await again(p.i, r.pick(p.sent)); await same('an old list sent again'); }
  }
  for (const p of phones) { p.on = true; await flush(p); }
  await same('the end');
  for (const p of phones) for (const items of p.sent) await again(1 - p.i, items); // and from the other phone
  const forged = await withStage(stage, () => all('SELECT y FROM door_in'));
  assert.equal(forged.length, sum.inn.size);
  assert.ok(sum.inn.size <= tickets.length - 1); // never more than the real ones
}
test(`random nights at the door: the count is right at every step (${NIGHTS} nights)`, { timeout: 600_000 }, async () => {
  for (let i = 0; i < NIGHTS; i++) {
    const seed = (SEED + i) >>> 0;
    try { await night(seed); } catch (e) { throw new Error(`DOOR_SEED=${seed} runs this night again.\n${e.message}`, { cause: e }); }
  }
});

// The same, with everything sent at once: the order can't be known, so only what must always hold is checked.
async function rush(seed) {
  const r = chance(seed);
  const capacity = r.pick([1, 2, 3, 5]);
  await newNight({ capacity });
  const tickets = [];
  for (let n = 1; n <= 10; n++) tickets.push(await ticket(n));
  tickets.push(await ticket(100));
  for (let round = 0; round < 5; round++) {
    clock += r.pick([0, 9000, 31_000]);
    const was = await tally();
    const work = Array.from({ length: 2 + r.n(8) }, () => {
      const i = r.n(2); const k = r.n(10); const id = r.id();
      if (k < 7) return door(i, '/api/door/scan', { proof: qrAt(r.pick(tickets)), id });
      return k < 9 ? door(i, '/api/door/out', { id }) : door(i, '/api/door/back', { id });
    });
    const out = await Promise.all(work);
    assert.ok(out.every((o) => o.status === 200), JSON.stringify(out));
    const c = await tally();
    assert.ok(c.inside >= 0 && c.inside <= c.came && c.came <= 10, JSON.stringify(c));
    assert.ok(c.inside <= capacity, `past the limit: ${JSON.stringify([was, c, capacity])}`);
    assert.equal(c.came - was.came, out.filter((o) => o.result === 'in' && !o.again).length); // one Come in, one person
  }
}
test('both phones pressing at once: never past the limit, one ticket one Come in', async () => {
  for (let i = 0; i < Math.ceil(NIGHTS / 6); i++) {
    const seed = (SEED + i) >>> 0;
    try { await rush(seed); } catch (e) { throw new Error(`DOOR_SEED=${seed} runs this night again.\n${e.message}`, { cause: e }); }
  }
});

test('free tickets at once for the last places: never past Max. capacity, and each one opens the door once', async () => {
  for (let i = 0; i < (process.env.DOOR_SEED ? 1 : 12); i++) {
    const seed = (SEED + i) >>> 0;
    const r = chance(seed);
    const capacity = 1 + r.n(6);
    await newNight({ capacity, free: true });
    const fans = [];
    for (let n = 0; n < 10; n++) fans.push({ t: (await ticket(1 + n)).t, pass: (await call('POST', '/api/pass')).pass });
    const asks = fans.flatMap((f) => Array.from({ length: 1 + r.n(3) }, () => f)); // some press twice or three times
    asks.sort(() => r.n(3) - 1);
    const out = await Promise.all(asks.map(async (f) => ({ f, ...(await call('POST', '/api/door/free', { blind: f.t.B_ }, { 'X-Pass': f.pass })) })));
    const got = new Map(out.filter((o) => o.in).map((o) => [o.f, o.sig]));
    assert.equal(got.size, capacity, `DOOR_SEED=${seed}`);
    assert.equal((await withStage(stage, () => one('SELECT COUNT(*) AS n FROM tickets'))).n, capacity);
    assert.ok([...got.values()].every(Boolean)); // each is signed, whichever press was answered
    const proofs = [...got].map(([f, sig]) => doorProof(f.t, unblind(f.t, sig, gig.pub), stepAt(clock)));
    const scans = await Promise.all(proofs.flatMap((proof) => [door(0, '/api/door/scan', { proof, id: r.id() }), door(1, '/api/door/scan', { proof, id: r.id() })]));
    assert.equal(scans.filter((s) => s.result === 'in' && !s.again).length, capacity);
    assert.deepEqual(await tally(), { inside: capacity, came: capacity });
  }
});

// ---- The scanner's reader: whatever a QR holds.
test('the scanner’s reader: any text gives one of five plain answers, never an error, and no random text is a ticket', async () => {
  const r = chance(SEED);
  const t = await ticket(1);
  const proof = qrAt(t);
  const good = `https://${STAGE}.thenutpub.com/door.html#d=${proofDigits(proof)}`;
  assert.deepEqual(readDoorQr(good), { kind: 'ticket', proof });
  assert.deepEqual(readDoorQr(`https://thenutpub.com/door.html#b=${proof}`), { kind: 'ticket', proof });
  const digits = (n) => Array.from({ length: n }, () => r.n(10)).join('');
  const makers = [
    () => r.text(r.n(300)), () => `https://${r.text(20)}`, () => `https://thenutpub.com/door.html#${r.text(40)}`, () => `https://thenutpub.com/door.html#b=${r.text(r.n(300))}`,
    () => `https://thenutpub.com/door.html#d=${digits(r.pick([0, 1, 399, 400, 401]))}`, () => `https://thenutpub.com/door.html#d=${'9'.repeat(400)}`, () => `https://thenutpub.com/door.html#b=${b64u(Uint8Array.from({ length: 166 }, () => r.n(256)))}`,
    () => { const i = r.n(good.length); return good.slice(0, i) + r.text(1) + good.slice(i + 1); }, () => good.slice(0, r.n(good.length)), () => good + r.text(3),
    () => r.pick(['', 'undefined', 'javascript:alert(1)', 'WIFI:T:WPA;S:Pub;P:pint;;', 'lnbc1...', 'https://thenutpub.com/ticket', 'https://thenutpub.com/door.html#k=x', 'https://thenutpub.com/door.html#t=x', 'https://thenutpub.com/door.html#%E0%A4%A']),
  ];
  await newNight();
  for (let i = 0; i < 6000; i++) {
    const text = r.pick(makers)();
    let q;
    assert.doesNotThrow(() => { q = readDoorQr(text); }, JSON.stringify(text));
    assert.ok(['ticket', 'old', 'join', 'buy', 'other'].includes(q.kind), text);
    if (q.kind !== 'ticket') continue;
    assert.equal(typeof q.proof, 'string');
    if (q.proof === proof) continue; // the one real ticket
    let alone;
    assert.doesNotThrow(() => { alone = checkAlone(q.proof, clock); }, JSON.stringify(text));
    assert.ok(['nope', 'retry', null].includes(alone));
    if (i % 10 === 0) { const out = await door(0, '/api/door/scan', { proof: q.proof }); assert.ok(['unknown', 'stale'].includes(out.result) || readProof(q.proof)?.secret === readProof(proof).secret, `${JSON.stringify(text)} → ${JSON.stringify(out)}`); }
  }
});

test('a real ticket’s QR with one byte changed never lets anyone in', async () => {
  const r = chance(SEED);
  await newNight();
  const bytes = unb64u(qrAt(await ticket(2)));
  for (let i = 0; i < 400; i++) {
    const b = bytes.slice();
    b[r.n(b.length)] ^= 1 + r.n(255);
    const changed = b64u(b);
    assert.deepEqual(digitsProof(proofDigits(changed)), changed);
    const out = await door(0, '/api/door/scan', { proof: changed });
    assert.ok(['unknown', 'stale'].includes(out.result), JSON.stringify(out));
    assert.notEqual(checkAlone(changed, clock), undefined);
  }
  assert.deepEqual(await tally(), { inside: 0, came: 0 });
});
