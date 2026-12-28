// The door, given nonsense and then thousands of random nights (session wn14-check). Two door phones on one gig, each
// with its own door helper's session: scans, Outs, Undos, Back ins, the signal going and coming back, answers lost on the
// way, forged tickets, the same press sent twice, free tickets taken at once for the last place. After every step:
// one ticket counts once, inside is never below 0 nor above everyone let in, a scan with signal never goes past the
// limit, free tickets never go past Max. capacity, and a list already sent changes nothing when it's sent again.
// Each night comes from a seed, printed when it fails: DOOR_SEED=<seed> npm test runs that one night again;
// NIGHTS=20000 node --test test/door-fuzz.test.js runs more (DOOR_FROM=<seed>: from that one on). Run: npm test
import { test, before, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

// The door's check on a QR is real (blind.js: 4 ms each), but a night's tickets come back night after night, so each
// different QR is checked once and its answer kept. Only the door's own imports of blind.js (the server's
// and the phone's) are wrapped, only here.
registerHooks?.({
  resolve: (what, ctx, next) => ((what === './blind.js' && /\/server\/(door-list|door-late|door-phones|tickets|bar)\.js$/.test(ctx.parentURL)) || (what === '../server/blind.js' && ctx.parentURL?.endsWith('/client/door-offline.js')) ? { url: 'kept:blind', shortCircuit: true } : next(what, ctx)),
  load: (url, ctx, next) => (url !== 'kept:blind' ? next(url, ctx) : { format: 'module', shortCircuit: true, source: `
    import { checkProof as real, readProof as read, freshProof as fresh } from ${JSON.stringify(new URL('../server/blind.js', import.meta.url).href)};
    export * from ${JSON.stringify(new URL('../server/blind.js', import.meta.url).href)};
    const kept = new Map();
    export function checkProof(p, gig, step) {
      const k = [p.secret, p.C, p.step, p.sig, gig.priv, step].join();
      if (!kept.has(k)) kept.set(k, real(p, gig, step));
      return kept.get(k);
    }
    export function freshProof(p, step) {
      const k = ['f', p.secret, p.step, p.sig, step].join();
      if (!kept.has(k)) kept.set(k, fresh(p, step));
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
const { AGAIN_MS } = await import('../server/rules.js');
const { ticketFrom, signBlind, unblind, doorProof, makeGigKey, unb64u, b64u, readProof } = await import('../server/blind.js');
const { stepAt } = await import('../server/totp.js');
const { proofDigits, digitsProof } = await import('../server/doorqr.js');
const { readDoorQr } = await import('../client/scan.js');
const { checkAlone } = await import('../client/door-offline.js');
const { doorPhone, readLine, readCount, ticketId } = await import('../client/door-phone.js');
const { readMe } = await import('../client/kept-ticket.js');
const { asks, mayReload } = await import('../client/keep-page.js');
const { IDLE_MS } = await import('../server/rules.js');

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
const SEED = process.env.DOOR_SEED || process.env.DOOR_FROM ? Number(process.env.DOOR_SEED || process.env.DOOR_FROM) : crypto.getRandomValues(new Uint32Array(1))[0];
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
const FIELDS = ['items', 'kind', 'to', 'which', 'undo', 'at', 'id', 'of', 'proof', 'word', 'blind', 'B_', 'code', 'challenge', 'ids'];
const DOOR_ROUTES = [...['door', 'door-open', 'door-phones', 'door-late', 'tickets', 'bar'].map((f) => readFileSync(`server/${f}.js`, 'utf8')).join('\n').matchAll(/route\('(GET|POST|DELETE|PUT)', '(\/api\/(?:admin\/)?(?:door|bar)[^']*)'/g)].map((m) => [m[1], m[2]]);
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
      for (const v of ODD) bodies.push(`{"proof":"${real}","id":${v}}`, `{"to":"open","id":${v}}`, `{"which":"help","id":${v}}`, `{"undo":true,"id":${v}}`);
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
  // The door as pressed (dr01): every Open and Close by its id, with the time it was pressed. As it was at a moment: the last one
  // before it; closed in the very same millisecond, a ticket was first.
  const doors = new Map();
  const doorAt = (t = Infinity) => [...doors.values()].filter((d) => d.at < t || (d.at === t && d.to === 'open')).sort((a, b) => b.at - a.at || (a.to === 'open' ? -1 : 1))[0]?.to || '';
  const pressDoor = (x) => { if (!doors.has(x.id)) doors.set(x.id, { to: x.kind, at: x.at }); };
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
    scan: (x) => { if (!x.t.real) { sum.flagged.add(x.id); return; } if (!sum.inn.has(x.t.n)) { if (sum.flagged.has(x.id)) return; if (doorAt(x.at) === 'shut') { sum.flagged.add(x.id); return; } sum.inn.set(x.t.n, x.id); sum.inside += 1; } else if (sum.inn.get(x.t.n) !== x.id) sum.flagged.add(x.id); },
    open: pressDoor, shut: pressDoor,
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
        const shut = doorAt() === 'shut';
        const want = !t.real ? 'unknown' : had && fresh && clock - Date.parse(wait) < AGAIN_MS ? 'in' : shut ? 'shut' : had ? 'already' : !fresh ? 'stale' : full ? 'full' : 'in';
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
        else { const shut = doorAt() === 'shut'; assert.equal(out.result, shut ? 'shut' : full ? 'full' : 'back'); if (!full && !shut) press.back(x); if (r.yes(0.3)) { p.queue.push({ ...x, kind: 'back' }); story.push('its answer lost'); } }
        await same(`back phone ${p.i}`);
      }
    } else if (what < 88) { // Open the doors, Close door entry, Open it again
      const to = r.pick(doorAt() === 'shut' ? ['open', 'open', 'shut'] : ['open', 'shut']);
      if (p.on) {
        const last = [...doors.values()].sort((a, b) => a.at - b.at || (a.to === 'open' ? 1 : -1)).at(-1);
        const out = await door(p.i, '/api/door/doors', { to, id: x.id });
        pressDoor({ ...x, kind: to, at: last && last.to !== to ? Math.max(clock, last.at + 1) : clock });
        assert.deepEqual([out.doors.is, out.doors.is, doorAt()], [to, to, to], story.slice(-12).join('\n'));
        if (r.yes(0.3)) { p.queue.push({ ...x, kind: to }); story.push('its answer lost'); }
      } else p.queue.push({ ...x, kind: to });
      await same(`${to} phone ${p.i}${p.on ? '' : ' (no signal)'}`);
      assert.equal((await door(0, '/api/door/count')).doors.is, doorAt(), story.slice(-12).join('\n'));
    } else if (what < 96) { p.on = !p.on; story.push(`phone ${p.i} ${p.on ? 'signal' : 'no signal'}`); await flush(p); await same('sent'); } else if (p.sent.length) { await again(p.i, r.pick(p.sent)); await same('an old list sent again'); }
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

// ---- Nights when things fail (session wn14e): the door phone's own code (client/door-phone.js) on two or three phones,
// against the real server. The signal goes and comes back on each by itself; the site answers with errors, a Wi-Fi login
// page or nothing; an answer is lost after the server counted the scan; the page is closed and opened again with scans
// still to send; odd data turns up in what's kept; a phone dies for good; the idle lock and the server's 12 minutes pass
// with no signal; a helper is removed, or a pass for tonight ended, with scans still on that phone. What must hold:
//   no scan on a working phone is lost, or counted twice; one ticket counts once; inside is never below 0;
//   a ticket let in on two phones is flagged once for each extra time, never hidden; a live scan never passes the limit;
//   once every working phone is back, each shows the server's count.
const FAIL_NIGHTS = process.env.DOOR_SEED ? 1 : Number(process.env.NIGHTS || 200);
const JUNK = ['', 'null', '[]', '{}', '7', '-1', '1e400', '"x"', '{"gig"', '{"inside":-5,"came":2}', '\u0000', 'x'.repeat(3000)];
async function badNight(seed) {
  const r = chance(seed);
  const capacity = r.pick([null, null, 2, 4, 7]);
  await newNight({ capacity, reentry: r.pick(['stamp', 'none']) });
  const story = [];
  const why = () => `\n${story.slice(-25).join('\n')}`;
  const host = `${STAGE}.thenutpub.com`;
  const gigId = `${host} ${new Date(T0).toLocaleDateString('en-CA', { timeZone: 'Europe/London' })}`;
  const tickets = [];
  for (let n = 1; n <= 3 + r.n(9); n++) tickets.push(await ticket(n));
  tickets.push(await ticket(100 + r.n(2)));
  const byId = new Map(tickets.map((t) => [ticketId(qrAt(t)), t]));
  const lets = new Map(); // a scan's id → { t, ended }: let in, by the site or by a phone alone, and the site has it or will
  const came = new Map(); // the same, by the time in the ticket's QR, for a phone whose session was ended
  const wrong = [];
  const kept = []; // the door's own presses made with no signal: { id, u }
  const admin = { 'X-Admin': SETUP };
  let nextKey = 0;
  const session = async (u) => { // a passkey pressed with a signal, or the pass's QR (both in test/door.test.js)
    const key = (seed * 100 + (nextKey += 1)).toString(16).padStart(64, '0');
    await withStage(stage, async () => kv.set(`door:${await sha(key)}`, { crew: u.crew, at: clock }));
    u.p.setOpen(key, { passkeys: [{ id: 'k'.repeat(20), publicKey: 'x', alg: -7 }], tonight: u.tonight });
  };
  const start = (u) => { u.p = doorPhone({ store: u.store, fetch: u.fetch, host, now: () => clock + u.off }); u.p.setGig(gigId); };
  const users = [0, 1, 2].slice(0, 2 + r.n(2)).map((i) => {
    const kept = new Map();
    const u = { i, crew: i + 1, net: 'ok', dead: false, ended: null, off: r.pick([0, 0, 0, -90_000, 90_000]), tonight: i === 2 ? T0 + 20 * 3_600_000 : null, kept,
      store: { get: (k) => kept.get(k) ?? null, set: (k, v) => { if (v == null) kept.delete(k); else kept.set(k, String(v)); }, keys: () => [...kept.keys()] } };
    u.fetch = async (path, init) => {
      const how = u.net === 'ok' && !u.sure && r.yes(0.08) ? r.pick(['none', 'lost', 'error', 'login']) : u.net;
      if (path === '/api/door/scan') u.asked = JSON.parse(init.body).id;
      if (how === 'none') throw new TypeError('Failed to fetch');
      if (how === 'error') return new Response(r.pick(['{"error":"server_error"}', '<html>', '']), { status: r.pick([500, 502, 503, 429]) });
      if (how === 'login') return new Response('<html>Welcome to our Wi-Fi</html>', { status: r.pick([200, 403, 404]) });
      const res = await withStage(stage, () => serve(new Request(`https://${host}${path}`, { method: init.method, headers: init.headers, body: init.body }), env));
      const text = await res.text();
      if (res.status >= 500) wrong.push(`${path}: ${res.status} ${text}${why()}`);
      const sent = init.body ? JSON.parse(init.body) : null;
      const out = JSON.parse(text);
      if (path === '/api/door/scan' && out.result === 'in' && !out.again) {
        lets.set(sent.id, { t: byId.get(ticketId(sent.proof)), u, live: true });
        if ((await withStage(stage, () => one("SELECT kind FROM door_log WHERE kind IN ('open', 'shut') ORDER BY at DESC, kind LIMIT 1")))?.kind === 'shut') wrong.push(`a live scan let in at a closed door${why()}`);
        if (capacity && out.inside > capacity) wrong.push(`a live scan past the limit: ${text}${why()}`); // said below: thrown here, it would only be no signal to the phone
      }
      if (how === 'lost') { story.push(`  (answer lost: ${path})`); throw new TypeError('Failed to fetch'); }
      return new Response(text, { status: res.status });
    };
    start(u);
    return u;
  });
  if (users[2]) await withStage(stage, () => run("INSERT INTO crew (id, role, name, who, tonight, created) VALUES (3, 'door', 'Kit', 'pass:x', ?, ?)", users[2].tonight, new Date(T0).toISOString()));
  for (const u of users) { u.net = 'ok'; while (!u.p.known) { await session(u); await u.p.count().catch(() => {}); } } // each has opened tonight's door with a signal
  const alive = () => users.filter((u) => !u.dead);
  const shut = async (u) => { const x = await u.p.lock(true); story.push(`  phone ${u.i} shut: ${x}`); if (x === 'ended') { assert.deepEqual([...u.kept.keys()], [], `left behind after it ended${why()}`); u.gone = true; } };
  const refresh = async (u) => { // as client/door.js's, every 10 seconds
    if (!u.p.open) { if (u.p.session && (await u.p.finish()) === 'ended') u.gone = true; return; }
    const x = await u.p.flush();
    if (x === 'locked' || x === 'ended') return shut(u);
    if (!u.p.queue.length) await u.p.count().catch((e) => (e.status === 403 ? shut(u) : null));
  };
  const press = async (u) => { // Start scanning tickets
    if (u.p.open || u.gone) return;
    if (u.net === 'ok' && u.ended === null) await session(u);
    else if (u.net !== 'ok' && u.p.passkeys().length && !u.tonight) { u.p.reopen(); if (!u.p.session) story.push(`  phone ${u.i} opens with no session`); } // the press checked on the phone
  };
  const inside = async () => { const c = await withStage(stage, async () => ({ ...(await one("SELECT (SELECT COUNT(*) FROM door_in) AS came, (SELECT COALESCE(SUM(CASE kind WHEN 'out' THEN 1 WHEN 'out-kept' THEN 1 WHEN 'back' THEN -1 ELSE 0 END), 0) FROM door_log) AS outs")) })); return { came: c.came, inside: c.came - Math.max(0, c.outs) }; };

  for (let step = 14 + r.n(30); step > 0; step--) {
    const jump = r.pick([0, 0, 0, 5000, 60_000, 180_000, 11 * 60_000, 13 * 60_000]);
    clock = jump >= 60_000 ? Math.ceil((clock + jump) / 60_000) * 60_000 : clock + jump;
    for (const u of alive()) if (u.p.open && (u.p.idle() || u.p.over())) { story.push(`phone ${u.i} locks itself`); u.p.lock(); await u.p.finish(); }
    const u = r.pick(alive());
    const what = r.n(100);
    if (what < 48) {
      if (!u.p.open) await press(u);
      if (!u.p.open) continue;
      const t = r.pick(tickets);
      const fresh = r.yes(0.93);
      const proof = qrAt(t, stepAt(clock) - (fresh ? 0 : 9));
      const had = new Set(u.p.queue.map((i) => i.id));
      const out = await u.p.scan(proof);
      story.push(`${Math.round((clock - T0) / 1000)}s phone ${u.i} (${u.net}) ticket ${t.n}: ${out ? out[0] : 'refused'}`);
      if (!out) { await shut(u); continue; }
      const mine = u.p.queue.find((i) => !had.has(i.id) && i.kind === 'scan');
      assert.ok(!(fresh && out[0] === 'retry' && !u.odd), `a fresh QR sent away${why()}`);
      assert.notEqual(out[0], 'wait', `a site in trouble stopped the door${why()}`);
      if (mine) { assert.equal(mine.id, u.asked, `one scan, two ids${why()}`); assert.equal(out[0], 'in'); lets.set(mine.id, { t, u, at: stepAt(clock) * 10_000, kept: true }); came.set(mine.id, stepAt(clock) * 10_000); }
      if (out[0] === 'in' && !t.real) assert.ok([...lets.values()].some((l) => l.kept && l.t === t && l.u === u), `a forged ticket let in with a signal${why()}`); // alone, or the same again within 30 s
      const was = u.p.open;
      await refresh(u);
      if (was && u.net === 'none') assert.ok(u.p.open, `shut with no signal${why()}`);
    } else if (what < 60) { if (u.p.open) { const x = r.pick(['out', 'out', 'in'])
      ; u.p[x](); story.push(`phone ${u.i} ${x}`); await refresh(u); } } else if (what < 64) { if (u.p.open) { story.push(`phone ${u.i} back by stamp: ${await u.p.back()}`); await refresh(u); } } else if (what < 80) {
      u.net = u.net === 'ok' ? r.pick(['none', 'none', 'error', 'login', 'lost']) : 'ok';
      story.push(`phone ${u.i} ${u.net}`);
      await refresh(u);
    } else if (what < 88) { // the page closed and opened again
      if (!u.p.open && !u.tonight && r.yes(0.1)) { u.kept.delete('nutpub-door-key'); u.noKey = true; } // the site no longer knew its session
      if (r.yes(0.3)) { // and odd data turned up in what's kept; the scans still to send are as they were
        const k = r.pick(['in', 'count', 'gig', 'passkeys', 'at', 'tonight', `q:${r.id()}`, 'q:', 'queue', 'open']);
        if (k === 'count') u.odd = true; // the server's clock went with it, until there's a signal
        if (!(u.tonight && k === 'tonight')) { u.kept.set(`nutpub-door-${k}`, r.yes(0.5) ? r.pick(JUNK) : String(u.kept.get(`nutpub-door-${k}`) ?? '').slice(0, r.n(40))); story.push(`odd: ${k}`); }
      }
      start(u);
      story.push(`phone ${u.i} closed and opened again, ${u.p.queue.length} to send`);
      if (u.p.open && u.p.idle()) await u.p.lock();
    } else if (what < 91) { // the door opened or closed, on whichever phone
      if (u.p.open) { const to = r.pick(u.p.counted.doors.is === 'shut' ? ['open'] : ['open', 'shut', 'shut']); const x = await u.p.press(to); story.push(`phone ${u.i} (${u.net}) ${to}: ${x}`); if (x === null) await shut(u); else { if (x === 'kept') kept.push({ id: u.p.queue.at(-1).id, u }); assert.equal(u.p.counted.doors.is, to, `the press didn’t show${why()}`); await refresh(u); } }
    } else if (what < 93) { await press(u); story.push(`phone ${u.i} pressed Start: ${u.p.open ? 'open' : 'no'}`); await refresh(u); } else if (what < 95 && alive().length > 1) { u.dead = true; story.push(`phone ${u.i} dies with ${u.p.queue.length} to send`); } else if (what < 97 && u.ended === null) {
      u.ended = clock;
      const del = await call('DELETE', `/api/admin/crew/${u.crew}`, {}, admin);
      assert.equal(del.ok, true, JSON.stringify(del));
      story.push(`phone ${u.i} ended by the artist, ${u.p.queue.length} to send`);
    } else await refresh(u);
    const c = await inside();
    assert.deepEqual(wrong, []);
    assert.ok(c.inside >= 0 && c.inside <= c.came, JSON.stringify(c) + why());
    for (const x of users) { const k = x.p.counted; assert.ok(k.inside >= 0 && k.inside <= k.came, `phone ${x.i} shows ${JSON.stringify(k)}${why()}`); }
  }
  // Everyone's signal is back, the site is up, and each working phone is opened again if it's locked.
  const left = new Map(users.filter((u) => u.dead).flatMap((u) => u.p.queue.map((i) => [i.id, u])));
  for (let go = 0; go < 60 && (go < 5 || alive().some((u) => !u.gone && (u.p.queue.length || !u.p.open))); go++) {
    for (const u of alive()) { u.net = 'ok'; u.sure = go > 1; /* two rounds still dropping answers, then none */ if (u.gone) continue; await refresh(u); if (u.ended === null) await press(u); await refresh(u); if (u.ended !== null && !u.p.session && (u.noKey || !u.p.queue.length)) u.gone = true; if (go === 40 && u.ended !== null && !u.p.session) u.stuck = true; }
    if (alive().every((u) => u.gone || u.stuck || (u.p.open && !u.p.queue.length))) if (go > 3) break;
  }
  const db = await withStage(stage, async () => ({ in: await all('SELECT y, scan FROM door_in'), log: await all("SELECT id, kind FROM door_log WHERE kind IN ('forged', 'twice', 'after', 'after-shut')"), shut: !!(await one("SELECT 1 AS x FROM door_log WHERE kind = 'shut'")) }));
  const flag = new Map(db.log.map((f) => [f.id, f.kind]));
  const inBy = new Map(db.in.map((x) => [x.scan, x.y]));
  assert.ok(db.in.length <= tickets.length - 1, why());
  for (const k of kept) if (!k.u.dead && k.u.ended === null) assert.ok(await withStage(stage, () => one('SELECT 1 AS x FROM door_log WHERE id = ?', k.id)), `the door pressed with no signal, and never sent${why()}`);
  let twice = 0;
  for (const [id, l] of lets) {
    const where = inBy.has(id) ? 'in' : flag.get(id) || 'lost';
    // Scans a removed helper's phone couldn't send for want of any session (its own ended record is two days' long): none.
    if (l.u.dead && left.has(id) && where === 'lost') continue; // it died with that one unsent: told to Rajesh, not hidden here
    const after = l.kept && l.u.ended !== null && l.at > l.u.ended;
    if (l.u.noKey && l.u.ended !== null && where === 'lost') continue; // no session left to send it by, and removed since
    const ok = !l.t.real ? ['forged'] : after ? ['after', ...(l.live ? ['in'] : [])] : ['in', 'twice', ...(l.kept && db.shut ? ['after-shut'] : [])]; // let in alone after somebody closed the door: shown, not counted
    assert.ok(ok.includes(where), `ticket ${l.t.n} on phone ${l.u.i}: ${where}, not ${ok}${why()}`);
    if (where === 'twice') { twice += 1; assert.ok(db.in.some((x) => x.y === l.t.t.y), `twice, but not in${why()}`); }
  }
  assert.equal([...flag.values()].filter((k) => k === 'twice').length, twice, `a clash nobody let in${why()}`);
  for (const x of db.in) assert.ok(lets.has(x.scan), `in, but nobody let them in${why()}`); // and nothing counts that no phone said
  const c = await inside();
  for (const u of alive()) {
    if (u.gone || u.ended !== null) continue;
    await u.p.count();
    const is = (await withStage(stage, () => one("SELECT kind FROM door_log WHERE kind IN ('open', 'shut') ORDER BY at DESC, kind LIMIT 1")))?.kind || '';
    assert.deepEqual([u.p.queue.length, u.p.counted.inside, u.p.counted.came, u.p.counted.doors.is], [0, c.inside, c.came, is], `phone ${u.i} at the end${why()}`);
    u.p.forget();
    assert.deepEqual([...u.kept.keys()], [], 'left behind');
  }
}
test(`nights when things fail: no scan lost or counted twice, clashes flagged, every phone right at the end (${FAIL_NIGHTS} nights from seed ${SEED})`, { timeout: 3_600_000 }, async () => {
  const timeout = AbortSignal.timeout; AbortSignal.timeout = () => undefined; // nothing here waits
  try {
    for (let i = 0; i < FAIL_NIGHTS; i++) {
      const seed = (SEED + i) >>> 0;
      try { await badNight(seed); } catch (e) { throw new Error(`DOOR_SEED=${seed} runs this night again.\n${e.message}`, { cause: e }); }
    }
  } finally { AbortSignal.timeout = timeout; }
});

test('what’s kept on the phone, read back from anything at all: a line, a count and a ticket are whole or not there', async () => {
  const r = chance(SEED);
  const line = JSON.stringify({ id: 'a'.repeat(32), kind: 'scan', at: T0, n: 1, proof: qrAt(await ticket(1)) });
  const count = JSON.stringify({ gig: 'g', inside: 2, came: 3, sold: 4, limit: 5, skew: 0, reentry: 'stamp', drink: null, doors: { is: 'shut', at: '2026-12-20T20:00:00.000Z', who: 'Tom' }, boss: 'Jo' });
  const me = JSON.stringify({ pass: 'p'.repeat(20), d: { ticket: true, ticketKind: 'room', blind: '02' + 'a'.repeat(64), sig: { C_: '02' + 'b'.repeat(64) }, inside: [['x', '2026-12-20T20:00:00Z']] } });
  assert.ok(readLine(line) && readCount(count, 'g') && readMe(me, 'p'.repeat(20)));
  const spoil = (t) => { const i = r.n(t.length); return r.pick([() => t.slice(0, i), () => t.slice(0, i) + r.text(1 + r.n(4)) + t.slice(i + r.n(5)), () => r.text(r.n(80)), () => r.pick(ODD), () => t.replace(/"[^"]*"(?=[,}])|\d+/g, (m) => (r.yes(0.3) ? r.pick(ODD) : m))])(); };
  for (let i = 0; i < 20_000; i++) {
    const l = readLine(spoil(line));
    if (l) assert.ok(/^[0-9a-f]{32}$/.test(l.id) && Number.isSafeInteger(l.at) && l.at > 0 && (l.kind !== 'scan' || typeof l.proof === 'string'));
    const c = readCount(spoil(count), 'g');
    if (c) { assert.ok(c.inside >= 0 && c.inside <= c.came && (c.limit === null || c.limit > 0) && Number.isFinite(c.skew) && ['', 'open', 'shut'].includes(c.doors.is) && (c.boss === null || typeof c.boss === 'string')); new Date(T0 + c.skew).toISOString(); }
    const d = readMe(spoil(me), 'p'.repeat(20));
    if (d) { assert.equal(d.ticket, true); assert.ok(Array.isArray(d.inside)); for (const [, at] of d.inside) new Date(at).toISOString(); }
  }
});

test('last month’s door never opens with no signal: what’s kept of a gig is nothing once its night is over', () => {
  const at = (t) => { const kept = new Map(); const p = doorPhone({ store: { get: (k) => kept.get(k) ?? null, set: (k, v) => kept.set(k, v), keys: () => [...kept.keys()] }, fetch, host: 'h', now: () => Date.parse(t) }); p.keepGig({ show: { date: '2026-12-20', artist: 'Longy' }, info: {}, front: {} }); return p.keptGig(); };
  for (const t of ['2026-12-19T12:00:00Z', '2026-12-20T20:00:00Z', '2026-12-21T05:59:00Z']) assert.ok(at(t), t);
  for (const t of ['2026-12-21T06:00:00Z', '2027-01-20T20:00:00Z']) assert.equal(at(t), null, t);
});

test('the morning after, the door phone clears the night itself once everything’s sent (the Privacy page says so)', () => {
  const phone = (t, unsent = false) => {
    const kept = new Map();
    const store = { get: (k) => kept.get(k) ?? null, set: (k, v) => (v == null ? kept.delete(k) : kept.set(k, v)), keys: () => [...kept.keys()] };
    let p = doorPhone({ store, fetch, host: 'h', now: () => Date.parse('2026-12-20T21:00:00Z') });
    p.setGig('h 2026-12-20');
    p.keepGig({ show: { date: '2026-12-20', artist: 'Longy' }, info: {}, front: {} });
    p.setOpen('a'.repeat(64));
    p.counted = { inside: 1, came: 1, sold: 1, limit: null };
    if (unsent) p.out();
    p = doorPhone({ store, fetch, host: 'h', now: () => Date.parse(t) });
    if (p.nightOver()) p.forget();
    return [...kept.keys()];
  };
  assert.ok(phone('2026-12-21T05:59:00Z').length, 'still the night: kept');
  assert.deepEqual(phone('2026-12-21T06:00:00Z'), [], 'the morning after: nothing of it left');
  assert.ok(phone('2026-12-21T09:00:00Z', true).some((k) => k.startsWith('nutpub-door-q:')), 'a scan still to send keeps the night');
  const bare = doorPhone({ store: { get: () => '{not json', set: () => {}, keys: () => [] }, fetch, host: 'h' });
  assert.equal(bare.nightOver(), false, 'nothing kept, or nothing readable: nothing to clear');
});

test('a page from its kept copy is loaded again once in 5 minutes at most: a slow site never has it reloading for ever', () => {
  const kept = new Map();
  const store = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  assert.deepEqual([0, 10_000, 299_000, 301_000, 310_000].map((ms) => mayReload(store, T0 + ms)), [true, false, false, true, false]);
  assert.equal(mayReload({ getItem: () => 'x', setItem: () => {} }, T0), true);
  assert.equal(mayReload({ getItem: () => { throw new Error('no'); } }, T0), false);
});

test('the kept page follows every script, style and font its own files name, and nothing off the site', () => {
  assert.deepEqual(asks('<link rel="stylesheet" href="/door.css?v=1"><script type="module" src="/js/door.js?v=1"></script><script src="https://js.stripe.com/x.js"></script>', 'html', 'https://a.b/door.html'), ['https://a.b/door.css?v=1', 'https://a.b/js/door.js?v=1']);
  assert.deepEqual(asks('import"./chunks/a-1.js";const b=()=>import("./chunks/b-2.js")', 'js', 'https://a.b/js/door.js?v=1'), ['https://a.b/js/chunks/a-1.js', 'https://a.b/js/chunks/b-2.js']);
  assert.deepEqual(asks("@font-face{src:url('/fonts/x.ttf')} a{background:url(\"data:image/svg+xml,url(%23n)\")}", 'css', 'https://a.b/app.css'), ['https://a.b/fonts/x.ttf']);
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
