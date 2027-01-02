// The ticket in Your ticket's phone (up01b), given random nights, messages and signals. Three parts:
//   the night: whatever's typed is what the guest's page is given, nothing saved changes, a part nobody has answered is said
//     to be so and no other, and it's never the door's ticket or the torn one before its day;
//   who speaks: of thousands of messages, only this address and the right window are heard;
//   the two frames (glass.js): pages that come late, twice, out of order or never. The last thing typed is what ends up on
//     show, an older one never takes its place, and there are never more than two;
// and the code on it: at any second, however many are made, no door takes it.
// Each comes from a seed, printed when it fails: FRAME_SEED=<seed> node --test test/ticket-frame-fuzz.test.js runs that one
// again; FRAMES=5000 runs more. Run: npm test
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

const { blank } = await import('../server/shows.js');
const { viewOf } = await import('../client/ticketview.js');
const { checkAlone } = await import('../client/door-offline.js');
const { proofAt } = await import('../client/ticket.js');
const { fromHere } = await import('../client/ticket-frame.js');
const { guestOf, capOf } = await import('../client/myticket/guest.js');
const { stateOf, today, ORDER } = await import('../client/myticket/steps.js');
const { putOn, lookTicket } = await import('../client/ticketpage/look.js');
const { glass } = await import('../client/myticket/glass.js');
const { stepAt } = await import('../server/totp.js');

function chance(seed) { // as plans-fuzz.test.js has it
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const n = (k) => Math.floor(next() * k);
  return { n, yes: (p) => next() < p, pick: (l) => l[n(l.length)] };
}
const SEED = Number(process.env.FRAME_SEED || crypto.getRandomValues(new Uint32Array(1))[0]);
const MANY = process.env.FRAME_SEED ? 1 : Number(process.env.FRAMES || 1500);
const each = async (many, fn) => { for (let i = 0; i < many; i += 1) { const seed = (SEED + i) >>> 0; try { await fn(chance(seed)); } catch (e) { throw new Error(`FRAME_SEED=${seed}: ${e.message}`, { cause: e }); } } };
const day = (n) => new Date(Date.parse(`${today()}T12:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const WORDS = ['', ' ', 'Kat', 'Pudding Lane Bakers', 'Pudding Lane Bakers Bitcoin Meetup No 12', '<b>Kat</b>', '"; alert(1)//', '$& $1 $`', '₿🍞🧈', 'Ünïcode Ölé', '\u202Eevil', 'a'.repeat(200), '  spaces  ', '</script>', 'null', '0'];
const PRICES = ['', '0', '50', '12.50', '0.99', '501', 'abc', '<b>5</b>', '1e2']; const good = (v) => ['50', '12.50'].includes(v);
const TIMES = ['', '00:00', '05:59', '06:00', '19:00', '23:59'];
const typedBy = (r) => ({
  said: ORDER.filter(() => r.yes(.6)), kind: r.pick(['', 'room', 'both', 'home']), what: r.pick(['gig', 'event']), name: r.pick(WORDS), expect: r.pick(WORDS), over18: r.yes(.3),
  date: r.yes(.2) ? '' : day(r.n(80) - 3), time: r.pick(TIMES), doors: r.pick(TIMES), ends: r.pick(TIMES), place: r.pick(WORDS), town: r.pick(WORDS), post: r.pick(WORDS), cap: r.pick(['', '0', '1', '40', '999999']),
  free: r.pick([null, true, false]), pic: '', room: r.pick(PRICES), home: r.pick(PRICES), pay: r.pick(['', 'free', 'paid']), whole: r.yes(.6), minutes: r.yes(.4), each: r.pick(['', '0', '300']), again: r.yes(.5), refunds: r.pick(['none', '1', '7']), was: { room: '', home: '' },
});
const savedBy = (r) => {
  const s = blank(); const p = (id) => ({ url: `/api/show/photo/${id}`, small: `/api/show/photo/${id}/small`, id });
  return { show: { ...s, artist: r.pick(WORDS), date: r.yes(.3) ? '' : day(r.n(40)), venue: r.pick(WORDS), ticket: { ...s.ticket, on: true, free: r.yes(.7), price: r.n(900) } }, updated: r.yes(.8) ? 'x' : null, making: r.yes(.5) ? { said: ORDER.filter(() => r.yes(.5)) } : null,
    mint: { test: r.yes(.7) }, bare: r.yes(.5), called: r.yes(.1) ? { state: 'cancelled', at: 'x', line: '' } : null, pictures: r.pick([undefined, {}, { phone: null, laptop: null, logo: null }, { phone: p('a') }, { logo: p('b') }]), artistKey: 'k', role: 'artist', demo: null };
};
const VIEWS = ['start', 'q', 'made', 'sale', 'door', 'plans', 'off', 'after'];

test(`random nights: what's typed is what's shown, and nothing else (${MANY})`, () => each(MANY, (r) => {
  const info = savedBy(r), S = r.yes(.8) ? typedBy(r) : stateOf(info), view = r.pick(VIEWS), draft = r.yes(.5), taken = r.n(60), came = r.n(60);
  const was = JSON.stringify([info, S]);
  const g = guestOf({ S, info, view, draft, taken, came });
  assert.equal(JSON.stringify([info, S]), was, 'nothing saved or typed is changed by looking');
  const { show } = g; const making = ['start', 'q', 'made'].includes(view);
  assert.deepEqual([show.artist, show.venue, show.streams, show.doors, show.lastOrders, show.description, show.meetup, show.age], [S.name.trim(), S.kind === 'home' ? '' : S.place.trim(), S.time, S.doors, S.ends, S.expect, S.what === 'event', S.over18 ? 18 : null]);
  assert.equal(show.date, S.date || today()); assert.ok(show.capacity === null || show.capacity > 0);
  // Not answered is said, and only that.
  assert.deepEqual([...g.blank].sort(), [!S.kind && 'who', !S.name.trim() && 'name', !S.date && 'date', S.kind !== 'home' && !S.place.trim() && 'place', S.kind !== 'home' && !(S.kind !== 'both' && (S.free === true || (S.free === false && S.room === '0'))) && !((S.kind === 'both' || S.free === false) && (good(S.room) || (!S.room && S.roomSats))) && 'price',
    ['both', 'home'].includes(S.kind) && S.pay !== 'free' && !(S.pay === 'paid' && (S.whole || S.minutes) && (!S.whole || good(S.home)) && (!S.minutes || S.each === '300')) && 'home'].filter(Boolean).sort());
  const typedPrice = (on, v, p) => { if (on && good(v)) assert.equal(p.fiat, Number(v)); }; typedPrice(S.kind === 'both' || (S.kind === 'room' && S.free === false), S.room, show.ticket); typedPrice(['both', 'home'].includes(S.kind), S.home, show.online);
  // Which of the three: never torn but after, never the door's while it's made or more than a day away.
  assert.equal(g.v === 'torn', view === 'after' && S.kind !== 'home'); // only at home: nothing was torn
  if (g.v === 'after') assert.ok(!making && view !== 'off' && (S.date || day(9)) <= day(1), 'the door’s ticket, from the day before');
  if (!making && !['off', 'after'].includes(view)) assert.equal(g.v, S.kind !== 'home' && S.date && S.date <= day(1) ? 'after' : 'before'); // no date: what the link opens
  if (making) assert.deepEqual([g.v, g.full, g.called], ['before', false, null]);
  assert.equal(g.live, ['made', 'sale'].includes(view)); assert.ok(!g.hole || (g.bare && draft));
  assert.ok(!g.full || (taken >= show.capacity && show.capacity > 0));
  assert.ok(!g.testMoney || (info.mint.test && !(show.ticket.free && show.stream.mode === 'off')), 'Demo: with a price, on test money');
  const cap = capOf({ view, S }); assert.equal(cap, view === 'made' ? 'What your link opens' : view === 'sale' ? (g.v === 'before' ? 'What your link opens' : 'What they show at the door') : '');
  // On the guest's page: only the night, and one it can draw.
  const i = JSON.parse(JSON.stringify(info)); putOn(i, { ...JSON.parse(JSON.stringify(g)), artistKey: 'evil', role: 'evil', demo: { id: 'evil' }, cardTickets: {} });
  assert.deepEqual([i.artistKey, i.role, i.demo, i.cardTickets, i.draft], ['k', 'artist', null, undefined, false]);
  assert.equal(viewOf({ show: i.show, kind: S.kind === 'home' ? 'home' : 'room', draft: i.draft, anyNumber: i.anyNumber, preview: true }), 'buy');
}));

test('random messages: only this address and this window are heard', () => each(MANY, (r) => {
  const here = 'https://kat.thenutpub.com', frame = {}, spare = {}, theirs = {};
  const e = { origin: r.pick([here, here, `${here}.evil.example`, `${here}/`, `${here}:443`, here.toUpperCase(), 'https://sam.thenutpub.com', 'https://thenutpub.com', 'null', '', undefined, null, [here]]), source: r.pick([frame, frame, spare, theirs, null, undefined]),
    data: r.pick([{ nutpub: 'ticket', says: 'press', part: 'name' }, { nutpub: 'ticket', night: {} }, { nutpub: 'Ticket' }, { nutpub: ['ticket'] }, { nutpub: { toString: () => 'ticket' } }, 'ticket', '{"nutpub":"ticket"}', null, undefined, 0, [], { says: 'drawn' }]) };
  assert.equal(fromHere(e, frame, here), e.origin === here && e.source === frame && e.data?.nutpub === 'ticket');
  assert.equal(fromHere({ ...e, source: null }, null, here), false);
}));

test('random seconds: the code on it opens no door, whichever one it is', async () => {
  const looks = await Promise.all(Array.from({ length: 12 }, lookTicket));
  assert.equal(new Set(looks.map((l) => proofAt(l, 1).split('.')[0])).size, looks.length, 'each its own');
  await each(Math.min(MANY, 60), (r) => {
    const at = Date.now() + (r.n(200_000) - 100_000) * 1000; const mine = r.pick(looks);
    assert.equal(checkAlone(proofAt(mine, stepAt(at)), at), 'demo', 'read this second');
    assert.ok(checkAlone(proofAt(mine, stepAt(at) + r.pick([-3, -1, 1, 3])), at), 'or one too early or too late');
  });
});

// The two frames, with a page's worth of pretend: each frame's window says ready and drawn when it likes, or never.
test('random signals: the last thing typed is what ends up on show, and an old one never takes its place', async () => {
  const real = { document: globalThis.document, location: globalThis.location, addEventListener: globalThis.addEventListener };
  const turns = async (n = 12) => { for (let i = 0; i < n; i += 1) await Promise.resolve(); };
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await each(Math.min(MANY, 400), async (r) => {
      const origin = 'https://kat.thenutpub.com'; let hear; const frames = []; const later = []; const shown = []; const pressed = []; let most = 0;
      const soon = (fn) => later.push(fn);
      const say = (f, data) => hear({ origin, source: f.contentWindow, data: { nutpub: 'ticket', ...data } });
      globalThis.location = { origin }; globalThis.addEventListener = (what, fn) => { if (what === 'message') hear = fn; };
      let quiet = 1; // pages come, in the end
      globalThis.document = { createElement: () => {
        const f = { style: {}, attrs: {}, classList: { remove: () => { f.waiting = false; } }, append() {}, setAttribute: (k, v) => { f.attrs[k] = v; }, removeAttribute: (k) => { delete f.attrs[k]; }, remove: () => { frames.splice(frames.indexOf(f), 1); }, waiting: true };
        f.contentWindow = { postMessage: (m, to) => { assert.equal(to, origin); if (m.again) { if (f.up) soon(() => say(f, { says: 'ready' })); return; } f.night = m.night; const n = m.night.n;
          if (r.yes(.15 * quiet)) return; // never drawn
          soon(() => { if (r.yes(.2)) say(f, { says: 'drawn', n: n - 1, end: 1, where: {} }); say(f, { says: 'drawn', n, end: n, where: {} }); if (r.yes(.2)) say(f, { says: 'drawn', n, end: n, where: {} }); }); } };
        if (!r.yes(.15 * quiet)) soon(() => { f.up = true; say(f, { says: 'ready' }); if (r.yes(.1)) say(f, { says: 'ready' }); });
        return f; } };
      const box = { dataset: {}, append: (f) => { frames.push(f); most = Math.max(most, frames.length); } };
      const own = r.yes(.5) ? document.createElement() : null; // the page's own first one (my-ticket.html), up before anybody's listening, or not yet
      if (own) { frames.push(own); most = 1; hear = () => {}; if (r.yes(.5)) while (later.length) later.shift()(); }
      const g = glass(box, (part) => pressed.push(part), own); let last = '';
      if (own) assert.equal(frames.length, 1, 'no second one asked for while the first is on its way');
      const place = (f, at) => { shown.push(f.night.show); assert.equal(at.end, f.night.n, 'placed by its own measurements, not an older one’s'); };
      for (let i = 0, k = 4 + r.n(20); i < k; i += 1) {
        const what = r.n(10);
        if (what < 5) { last = `night ${r.n(6)}`; g.show({ night: { show: last }, w: 412, h: 850, title: 't', place }); }
        else if (what < 8 && later.length) later.splice(r.n(later.length), 1)[0]();
        else if (what === 8) mock.timers.tick(r.pick([500, 1500, 9000]));
        else for (const f of frames) { const n = pressed.length; say(f, { says: 'press', part: 'name' }); assert.equal(pressed.length - n, f.waiting ? 0 : 1, 'only the one on show can be pressed'); }
        await turns();
        if (shown.length) assert.ok(frames.filter((f) => !f.waiting).length === 1, 'one on show, always');
      }
      if (!last) { last = 'night 0'; g.show({ night: { show: last }, w: 412, h: 850, title: 't', place }); }
      quiet = 0; // the signal's back
      for (let i = 0; i < 30; i += 1) { while (later.length) { later.shift()(); await turns(); } mock.timers.tick(9000); await turns(); mock.timers.tick(1500); await turns(); }
      assert.equal(frames.find((f) => !f.waiting)?.night.show, last, 'the last thing typed');
      assert.equal(box.dataset.drawn, box.dataset.asked, 'and it knows it’s settled'); assert.ok(most <= 2, `${most} frames`);
    });
  } finally { mock.timers.reset(); Object.assign(globalThis, real); }
});
