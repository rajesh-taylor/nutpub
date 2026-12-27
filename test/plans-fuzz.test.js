// Free gigs and changed plans, given thousands of random weeks (session se27b): tickets taken while the organiser postpones,
// sets a new date, undoes, cancels, undoes that, changes Max. capacity, saves from an old tab, ends the night and starts the
// next; days pass with the nightly clean-up; the door scans. After every step:
//   nobody's ticket goes while its gig is still to come or postponed, whoever presses what: End night waits for the day;
//   no ticket is given past Max. capacity, or for a gig called off, over or with no date;
//   a ticket opens the door once a night: not when it's called off, not from another gig, and again after a move; before the
//   gig's day it says which day it's for and isn't used up;
//   whoever was told they have a ticket has it, signed the same each time they ask;
//   within days of a week after a night that happened (30 days after one that didn't), nobody's ticket is left, and an Undo
//   doesn't start those days again.
// Each comes from a seed, printed when it fails: PLANS_SEED=<seed> npm test runs that one again;
// PLANS=5000 node --test test/plans-fuzz.test.js runs more. Run: npm test
import { test, before, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks?.({ // each different ticket and QR is worked out once (as door-fuzz.test.js has it): the real answer, kept
  resolve: (what, ctx, next) => (what === './blind.js' && /\/server\/(door-list|door-late|door-phones|tickets|bar)\.js$/.test(ctx.parentURL) ? { url: 'kept:blind', shortCircuit: true } : next(what, ctx)),
  load: (url, ctx, next) => (url !== 'kept:blind' ? next(url, ctx) : { format: 'module', shortCircuit: true, source: `
    import { checkProof as real, signBlind as sign, makeGigKey as make } from ${JSON.stringify(new URL('../server/blind.js', import.meta.url).href)};
    export * from ${JSON.stringify(new URL('../server/blind.js', import.meta.url).href)};
    const kept = new Map(); const keys = []; let used = 0;
    globalThis.nextNight = () => { used = 0; };
    export const makeGigKey = () => { if (used >= keys.length) keys.push(make()); return keys[used++]; };
    const once = (k, fn) => { if (!kept.has(k)) kept.set(k, fn()); return kept.get(k); };
    export const checkProof = (p, g, step) => once(['c', p.secret, p.C, p.step, p.sig, g.priv, step].join(), () => real(p, g, step));
    export const signBlind = (B, g) => once(['s', B, g.priv].join(), () => sign(B, g));` }) });
const { kit, people, gig, PEOPLE, PASS, KEY, sha } = await import('./stage-kit.js');
const { kv, run, one, all } = await import('../server/db.js');
const { closeNights } = await import('../server/closing.js');
const { currentShow, clean } = await import('../server/shows.js');
const { gigKey } = await import('../server/tickets.js');
const { ticketFrom, unblind, doorProof } = await import('../server/blind.js');
const { stepAt } = await import('../server/totp.js');

const DAY = 86_400_000;
const realNow = Date.now; const RealDate = Date;
let clock = Date.parse('2027-03-02T12:00:00Z');
class FakeDate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(clock); } static now() { return clock; } }
const fake = (on) => { globalThis.Date = on ? FakeDate : RealDate; };
afterEach(() => fake(false));
const uk = (ms) => new RealDate(ms).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const ukHour = (ms) => Number(new RealDate(ms).toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', hourCycle: 'h23' }).slice(0, 2));

function chance(seed) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const n = (k) => Math.floor(next() * k);
  return { n, yes: (p) => next() < p, pick: (l) => l[n(l.length)], id: () => Array.from({ length: 32 }, () => '0123456789abcdef'[n(16)]).join('') };
}
const SEED = Number(process.env.PLANS_SEED || process.env.PLANS_FROM || crypto.getRandomValues(new Uint32Array(1))[0]);
const WEEKS = process.env.PLANS_SEED ? 1 : Number(process.env.PLANS || 150);

let k; const tickets = []; const proofs = new Map(); const sigs = new Map();
before(async () => { k = kit(); const s = (n) => { const x = new Uint8Array(32).fill(6); new DataView(x.buffer).setUint32(0, n); return x; }; for (let n = 0; n < 20; n++) tickets.push(await ticketFrom(s(n))); });
const inDb = () => k.on(async () => (await all('SELECT pass FROM tickets ORDER BY pass')).map((r) => r.pass));

async function weeks(seed, stats) {
  const r = chance(seed);
  clock = Date.parse('2027-03-02T12:00:00Z') + r.n(10) * DAY;
  fake(true);
  globalThis.nextNight?.();
  const cap0 = 1 + r.n(7);
  await k.on(() => people(gig({ capacity: cap0, date: uk(clock + (1 + r.n(20)) * DAY), doors: '19:00', streams: '19:30', lastOrders: '23:00' })));
  const story = []; const why = () => `\nPLANS_SEED=${seed}\n${story.slice(-22).join('\n')}`;
  // What should be true, kept apart from the server's own way of knowing it.
  const m = { date: (await k.on(currentShow)).show.date, off: '', offAt: 0, was: '', before: null, closed: false, cap: cap0, fans: new Map(), inn: new Set() };
  let nextFan = 0;
  const past = () => !!m.date && uk(clock) > m.date;
  const nightOn = () => uk(clock) <= m.date || (uk(clock - DAY) <= m.date && ukHour(clock) < 6); // until 6am the next morning, UK time
  const over = () => (m.off ? m.off === 'cancelled' : m.closed || (past() && !nightOn())); // at 6am or End night, never at midnight (kp01)
  const toCome = () => m.off === 'postponed' || (!m.off && (!m.date || uk(clock) <= m.date)); // whatever was pressed: the night isn't over yet
  const due = () => { // the first moment the clean-up may take the night's tickets (the Privacy page's days)
    if (m.off === 'cancelled') return m.offAt + 30 * DAY;
    const gone = RealDate.parse(`${m.date}T00:00:00Z`) + DAY;
    return m.closed ? (uk(m.closedAt) < m.date ? gone : Math.min(m.closedAt, gone)) + 7 * DAY : gone + (m.inn.size ? 7 : 30) * DAY;
  };
  const check = async (what) => {
    story.push(`${uk(clock)} ${String(ukHour(clock)).padStart(2)}h ${what}`);
    const got = await inDb();
    const want = [...m.fans.keys()].sort();
    assert.deepEqual(got, want, `${got.length} tickets kept, ${want.length} people were given one${why()}`);
    const { show, called } = await k.on(currentShow);
    assert.equal(['postponed', 'cancelled'].includes(called?.state) ? called.state : '', m.off, `the page’s notice${why()}`);
    assert.equal(show.date, m.date, `the date${why()}`);
  };
  const clear = () => { m.fans.clear(); m.inn.clear(); m.closed = false; };
  const take = async (fan) => {
    const t = fan.t;
    const out = await k.call('POST', '/api/door/free', { 'X-Pass': fan.pass }, { blind: t.B_ });
    return out;
  };
  const person = async () => { // each with a ticket of their own: nobody here holds the same one
    const held = new Set([...m.fans.values()].map((f) => f.t));
    do nextFan = (nextFan + 1) % tickets.length; while (held.has(tickets[nextFan]));
    return { pass: (await k.call('POST', '/api/pass')).pass, t: tickets[nextFan] };
  };
  const may = () => !m.off && !m.closed && !!m.date && nightOn() && m.fans.size < m.cap;
  const save = (over2 = {}, who = PEOPLE.artist) => k.on(currentShow).then(({ show }) => k.call('PUT', '/api/admin/show', who, { ...show, ...over2 }));
  const steps = 25 + r.n(35);
  for (let i = 0; i < steps; i++) {
    clock += r.pick([60_000, 60_000, 3_600_000, 5 * 3_600_000]);
    const what = r.n(100);
    if (what < 34) { // one to five people press Get my ticket at once
      const many = []; for (let j = 1 + r.n(5); j > 0; j--) many.push(await person());
      const twice = r.yes(0.3) ? [...many, many[0]] : many;
      const can = Math.max(0, may() ? m.cap - m.fans.size : 0);
      const out = await Promise.all(twice.map(async (f) => ({ f, o: await take(f) })));
      const given = new Set(out.filter((x) => x.o.in).map((x) => x.f));
      assert.equal(given.size, Math.min(can, many.length), `${given.size} given, ${can} left for ${many.length}: ${out.map((x) => x.o.error || 'in')}${why()}`);
      for (const { f, o } of out) if (o.in) { assert.ok(o.sig, `no signature${why()}`); f.sig = o.sig; m.fans.set(f.pass, f); }
      stats.given += given.size;
      await check(`${many.length} ask, ${given.size} given`);
    } else if (what < 40 && m.fans.size) { // the same person asks again: the same ticket, signed the same
      const f = r.pick([...m.fans.values()]);
      const o = await take(f);
      assert.deepEqual([o.in, o.sig], [true, f.sig], `asked again: ${o.error}${why()}`);
    } else if (what < 47) { // Postpone
      const o = await k.call('POST', '/api/admin/postpone', PEOPLE.artist, { line: 'Van.' });
      const ok = !m.closed && !m.off && !!m.date;
      assert.equal(o.status, ok ? 200 : 409, `postpone: ${o.error}${why()}`);
      if (ok) { m.before = null; m.off = 'postponed'; m.offAt = clock; m.was = m.date; m.date = ''; stats.postponed += 1; }
      await check(`Postpone ${o.status}`);
    } else if (what < 52) {
      const o = await k.call('POST', '/api/admin/undo-postpone', PEOPLE.artist, {});
      const ok = m.off === 'postponed' && m.was >= uk(clock);
      assert.equal(o.status, ok ? 200 : 409, `undo postpone: ${o.error}${why()}`);
      if (ok) { m.off = ''; m.date = m.was; }
      await check(`Undo postpone ${o.status}`);
    } else if (what < 57) {
      const o = await k.call('POST', '/api/admin/cancel', PEOPLE.artist, { line: '' });
      const ok = !m.closed && m.off !== 'cancelled' && !!(m.date || (m.off && m.was));
      assert.equal(o.status, ok ? 200 : 409, `cancel: ${o.error}${why()}`);
      if (ok) { m.before = { off: m.off, offAt: m.offAt, was: m.was }; if (!m.off) m.was = m.date; m.off = 'cancelled'; m.auto = false; m.offAt = clock; stats.cancelled += 1; }
      await check(`Cancel ${o.status}`);
    } else if (what < 63) {
      const o = await k.call('POST', '/api/admin/undo-cancel', PEOPLE.artist, {});
      const ok = m.off === 'cancelled' && !m.auto && clock <= m.offAt + DAY;
      assert.equal(o.status, ok ? 200 : 409, `undo cancel: ${o.error}${why()}`);
      if (ok) { Object.assign(m, m.before); stats.undone += 1; }
      await check(`Undo cancel ${o.status}`);
    } else if (what < 71) { // a new date: from the card if postponed, typed on Plan gig if not
      const { show, called } = await k.on(currentShow);
      const to = uk(clock + (1 + r.n(20)) * DAY);
      const answer = r.pick(['yes', 'no']);
      const who = r.pick([PEOPLE.artist, PEOPLE.producer]);
      const wasOver = over() || (!m.off && past()); const had = m.fans.size; // past midnight its date has gone: still asked
      const o = await k.call('PUT', '/api/admin/show', who, { ...show, date: to, ...(m.off === 'postponed' ? { newDate: called.at } : {}), happened: answer });
      assert.equal(o.status, 200, `new date: ${o.error}${why()}`);
      if (m.off === 'postponed') { m.off = ''; m.date = to; m.inn.clear(); m.closed = false; } else if (m.off !== 'cancelled' && to !== m.date) {
        if (wasOver && (m.closed || !had || answer === 'yes')) {
          if (had && toCome() && uk(clock) < m.date) assert.fail(`${had} tickets for a night still to come gone: End night, then a new date, by the ${who === PEOPLE.producer ? 'producer' : 'artist'}${why()}`);
          clear();
        } else if (wasOver || (had && m.date === uk(clock) && m.inn.size)) { m.inn.clear(); m.closed = false; }
        m.date = to;
      }
      await check(`new date ${to} (${answer}) ${o.status}`);
    } else if (what < 75) { // an old Plan gig tab saves the date it still shows
      const { show } = await k.on(currentShow);
      if (m.off) { await k.call('PUT', '/api/admin/show', PEOPLE.artist, { ...show, date: m.was }); await check('an old tab saves'); }
    } else if (what < 79) { // Max. capacity, up or down: nobody who has a ticket loses it
      const cap = 1 + r.n(9);
      const o = await save({ capacity: cap }, r.pick([PEOPLE.artist, PEOPLE.producer]));
      if (o.status === 200) m.cap = cap;
      await check(`Max. capacity ${cap}`);
    } else if (what < 86 && m.fans.size && (m.date || m.off)) { // the gig's night: the door
      if (!m.closed && !m.off && uk(clock) <= m.date && r.yes(0.7)) { clock = RealDate.parse(`${m.date}T20:00:00Z`) + r.n(7 * 3_600_000); } // up to 3am
      const early = !m.off && uk(clock) < m.date;
      const pub = (await k.on(gigKey)).pub;
      await k.on(async () => kv.set(`door:${await sha(KEY.helper)}`, { crew: 2, at: clock }));
      const list = [...m.fans.values()].slice(0, 1 + r.n(4));
      const again = r.yes(0.5) ? [...list, ...list] : list;
      const out = await Promise.all(again.map(async (f) => ({ f, o: await k.call('POST', '/api/door/scan', PEOPLE.helper, { proof: doorProof(f.t, unblind(f.t, f.sig, pub), stepAt(clock)), id: r.id() }) })));
      out.sort((a, b) => (b.o.result === 'in' && !b.o.again) - (a.o.result === 'in' && !a.o.again)); // two scans of one ticket at once: either may land first
      for (const { f, o } of out) {
        if (m.off) assert.equal(o.result, m.off, `scanned while ${m.off}${why()}`);
        else if (early) { assert.deepEqual([o.result, o.date], ['night', m.date], `scanned before its day${why()}`); stats.early += 1; }
        else if (o.result === 'in' && !o.again) { assert.ok(!m.inn.has(f.pass), `in twice${why()}`); m.inn.add(f.pass); stats.inn += 1; } else assert.ok((o.result === 'full') || ((o.result === 'already' || o.again) && m.inn.has(f.pass)), `${o.result}${why()}`);
      }
      await check(`the door scans ${again.length}: ${out.map((x) => x.o.result)}`);
    } else if (what < 90) { // End night: on the night, or by mistake long before
      const early = m.off === 'postponed' || uk(clock) < (m.date || (m.off && m.was));
      const o = await k.call('POST', '/api/admin/stage', r.pick([PEOPLE.artist, PEOPLE.producer]), { stage: 'closed' });
      assert.equal(o.status, early && m.fans.size ? 409 : 200, `End night${early ? ' before the day' : ''}, ${m.fans.size} tickets out: ${o.error}${why()}`);
      if (o.status === 200) { if (!m.closed) m.closedAt = clock; m.closed = true; } else stats.waited += 1;
      await check(`End night${early ? ', early' : ''} ${o.status}`);
    } else if (what < 93) { // Finish gig
      const o = await k.call('POST', '/api/admin/next-gig', PEOPLE.artist, {});
      assert.equal(o.status, over() ? 200 : 400, `Finish gig: ${o.error}${why()}`);
      if (o.status === 200) {
        if (m.fans.size && !m.off && uk(clock) < m.date) assert.fail(`tickets for a night still to come, cleared by Finish gig after an early End night${why()}`);
        const gone = past(); const wasOff = m.off; clear();
        m.off = ''; m.date = wasOff ? '' : gone ? uk(clock) : m.date; stats.finished += 1;
      }
      await check(`Finish gig ${o.status}`);
    } else { // days pass, the clean-up runs each night at 4
      for (let d = 1 + r.n(r.yes(0.15) ? 45 : 5); d > 0; d--) {
        clock = RealDate.parse(`${uk(clock + DAY)}T04:00:00Z`);
        await k.on(() => closeNights(clock));
        if (m.off === 'postponed' && clock >= m.offAt + 90 * DAY) { m.off = 'cancelled'; m.offAt = clock; m.auto = true; }
        const left = await inDb();
        if (left.length < m.fans.size) {
          assert.ok(!toCome(), `the clean-up took tickets for a gig still to come${why()}`);
          assert.ok(clock >= due(), `the clean-up took tickets ${((due() - clock) / DAY).toFixed(1)} days too soon${why()}`);
          assert.equal(left.length, 0);
          m.fans.clear(); m.inn.clear(); stats.cleaned += 1;
        } else if (m.fans.size && !toCome()) assert.ok(clock < due() + 2 * DAY, `tickets kept past their day${why()}`);
      }
      clock += 8 * 3_600_000;
      await check('days pass');
    }
  }
}
test(`random weeks of a free gig: postponed, moved, undone, cancelled, while tickets are taken (${WEEKS})`, { timeout: 900_000 }, async () => {
  const log = console.log; console.log = () => {};
  const stats = { given: 0, inn: 0, early: 0, waited: 0, postponed: 0, cancelled: 0, undone: 0, finished: 0, cleaned: 0 };
  try {
    for (let i = 0; i < WEEKS; i++) {
      const seed = (SEED + i) >>> 0;
      try { await weeks(seed, stats); } catch (e) { throw new Error(`PLANS_SEED=${seed} runs these weeks again.\n${e.message}`, { cause: e }); }
    }
  } finally { console.log = log; fake(false); }
  if (process.env.SHOW) console.log(JSON.stringify(stats));
  if (WEEKS >= 100) assert.ok(stats.given && stats.inn && stats.early && stats.waited && stats.postponed && stats.cancelled && stats.undone && stats.finished && stats.cleaned, JSON.stringify(stats)); // it all happened
});
