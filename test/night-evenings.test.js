// Whole evenings, pressed at random (fz01a): three fans with a browser each, one or two tabs, the real wallet (Coco), the real payments
// (client/paying.js), what's left and the way out (leftover.js, moveout.js), the real server, and a mint of our own. The signal goes before
// or after an answer, the mint is slow or away, tabs are shut and opened, prices change, the night ends and comes back. After every press it's
// added up: in the wallets, on its way, the artist's, moved out, and the mint's charge. Each part has its own evenings.
// SEED=<n> runs one again, EVENINGS=<n> for more, PART=minutes for one part. In real browsers: scripts/evenings.js. Run: npm test
import { test, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { getDecodedToken } from '@cashu/cashu-ts';
import { kit, people, gig, day, blindOf, PEOPLE as P, STAGE } from './stage-kit.js';
import { mint, artist, MINT } from './mint-kit.js';
import { browser, begin, hurry, calm, nap, until, skip } from './evening-kit.js';
import { dice } from './page-kit.js';
import { kv, run, one, all } from '../server/db.js';
import { clearGig, currentShow } from '../server/shows.js';
import { payments, kept, oneAtATime } from '../client/paying.js';
import { moveOut } from '../client/viewer/moveout.js';
import { leftover } from '../client/viewer/leftover.js';

const UID = 'e'.repeat(32); console.info = () => {};
const { privateKey } = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const JWK = btoa(JSON.stringify(await crypto.subtle.exportKey('jwk', privateKey)));
const film = { fetch: async (u) => { const path = new URL(u.url || u).pathname; if (path.endsWith('/set.json')) return Response.json({ segments: 400, segmentMs: 10_000 }); if (path.startsWith('/set-media/')) return new Response('film', { headers: { 'Content-Type': 'audio/wav' } }); return new Response('', { status: 404 }); } };
let fans = []; let page = 0; const tally = {};
afterEach(() => { for (const f of fans) for (const t of f.b.tabs) if (!t.dead) t.close(); fans = []; calm(); mock.restoreAll(); });

// What each part presses, and how often. minutes: a minute, or ten seconds of the film. room: the fan's own limit. whole, room ticket: both tabs at once too.
const AROUND = { cutnext: 5, lostnext: 5, cut: 2, lost: 2, signal: 9, slow: 2, down: 1, up: 4, tab: 2, close: 2, reload: 3, wait: 3, later: 5, end: 1, again: 3, add: 4 };
const PARTS = {
  minutes: { minute: 16, minutes: 6, both: 4, limit: 3, whole: 2, tip: 1 },
  whole: { whole: 5, wholeboth: 3, minute: 7, minutewhole: 9, card: 5, minutecard: 6, tip: 1 },
  tips: { tip: 9, tipboth: 3, tipsame: 3, words: 4, zap: 3, rest: 5, keep: 2, minute: 3 },
  out: { out: 8, outboth: 2, taken: 5, theirs: 5, back: 4, rest: 3, tip: 4, minute: 4, add: 5 },
  replay: { replay: 9, replayboth: 4, minute: 8, end: 6, again: 4, clear: 1, tip: 1, whole: 1 },
};
const pickFrom = (weights) => Object.entries(weights).flatMap(([x, times]) => Array(times).fill(x));

async function evening(part, seed) {
  const d = dice(seed); const luck = dice(seed + 7); const did = []; const note = (x) => did.push(x);
  hurry(25, Date.parse('2027-03-10T12:00:00Z')); mock.method(console, 'log', () => {});
  const k = kit({ ASSETS: film, STREAM_ACCOUNT: 'acc', STREAM_TOKEN: 'tok', STREAM_KEY_ID: 'kid', STREAM_KEY_JWK: JWK, FEE_PERCENT: '10', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PUBLISHABLE_KEY: 'pk_test_x' });
  const m = mint({ named: true, clock: () => Date.now() }); m.set.ppk = d.of([0, 100, 100, 1000]);
  const air = { on: d() < 0.5 };
  // Stripe, small: a payment made, looked at, paid (the fan's card) or stopped.
  const pis = {}; let made = 0; const back = new Set();
  const stripe = async (url, init) => {
    const form = Object.fromEntries(new URLSearchParams(init?.body || '')); const [, , , id, what] = url.pathname.split('/'); await nap(luck.to(12));
    if (url.pathname === '/v1/refunds') { back.add(form.payment_intent); return Response.json({ id: 're_1' }); }
    if (!id) { const pi = `pi_test${String(made += 1).padStart(8, '0')}`; pis[pi] = { id: pi, client_secret: `${pi}_s`, status: 'requires_payment_method', currency: 'gbp', amount: Number(form.amount), metadata: { nutpub: 'ticket', kind: form['metadata[kind]'], stage: form['metadata[stage]'] }, latest_charge: {} }; return Response.json(pis[pi]); }
    if (what === 'cancel') { if (pis[id].status === 'succeeded') return Response.json({ error: { message: 'paid' } }, { status: 400 }); pis[id].status = 'canceled'; }
    return Response.json(pis[id]);
  };
  const outside = async (u, arguments_) => { const url = new URL(u?.url || u); if (url.hostname === 'api.stripe.com') return stripe(url, arguments_);
    if (url.hostname !== 'api.cloudflare.com') throw new Error(`asked ${url}`); return Response.json({ success: true, result: url.pathname.endsWith('/videos') ? [] : { uid: UID, enabled: true, status: { current: { state: air.on ? 'connected' : 'disconnected' } } } }); };
  const served = (url, o) => k.raw(o.method || 'GET', url, Object.fromEntries(new Headers(o.headers || {})), o.body);
  begin({ m, served, outside });
  const sells = part === 'replay' ? d.of(['minutes', 'minutes', 'both']) : part === 'whole' ? d.of(['both', 'both', 'whole']) : d.of(['both', 'minutes', 'minutes']);
  const per = d.of([6, 60, 150, 600]); const price = { whole: d.of([300, 500, 2100]), room: 1000, replay: d.of([300, 700, 5200]) }; const capacity = d.of([null, 2]);
  page += 1;
  await k.on(async () => {
    await people(gig({ artist: 'Kat', page: `kat-${page}`, date: day(), streams: '00:01', lastOrders: '23:59', capacity, ticket: { free: false, price: price.room, fiat: 15 }, replay: { mode: 'on', price: price.replay, fiat: null, locked: true },
      stream: { mode: sells === 'whole' ? 'ticket' : 'pay', perMinute: per, whole: sells === 'both' }, online: { price: price.whole, fiat: 5, locked: true },
      live: { server: 'rtmps://stream.example/live', key: 'K', playback: `https://customer.example/${UID}/manifest/video.m3u8` } }));
    for (const t of ['places', 'locked', 'seen', 'live_paid', 'watchers', 'replay_bought', 'replay_free', 'replay_pieces', 'card_tickets']) await run(`DELETE FROM ${t}`);
    await kv.set(`live:kat-${page}`, UID); await kv.set('nightStart', new Date().toISOString()); await kv.set('stripe', { account: 'acct_kats1', on: true }); await kv.set('stage', 'on');
  });
  assert.equal((await k.call('PUT', '/api/admin/artist-key', P.artist, { pubkey: artist })).status, 200);
  let stage = 'on'; let changed = false; let cleared = false; let ends = 0;

  // ---- A fan: their browser, and what it has really paid for (every note that had its coins made).
  const KEY = 'nutpub-note';
  const join = async (kind) => {
    const pass = (await k.call('POST', '/api/pass')).pass; const b = browser({ m }); const f = { n: fans.length + 1, kind, pass, b, made: new Map(), presses: { tip: 0 }, said: [], out: new Set(), blind: await blindOf(fans.length + 1) };
    const keep = b.notes.set.bind(b.notes);
    b.notes.set = (key, v) => { if (key.includes('-paying:')) { const e = JSON.parse(v); if (e.token) f.made.set(e.id, { what: e.what, sats: e.sats, token: e.token, url: e.url }); } if (key === KEY) f.out.add(JSON.parse(v).token); return keep(key, v); };
    fans.push(f);
    f.open = async () => {
      const t = await b.tab({ next: 0, jobs: new Set() });
      t.opening.catch(() => { t.broken = true; }); const wallet = () => t.opening; const ready = (fn) => (...a) => t.opening.then((w) => w[fn](...a));
      t.pays = t.run(() => payments({ name: b.name, wallet, pass: () => pass, live: () => stage === 'on', tries: () => 3, later: (e) => f.said.push(['later', e.what]), late: (e) => f.said.push(['late', e.what]), unpaid: (e) => f.said.push(['unpaid', e.what]) }));
      t.mover = t.run(() => moveOut({ wallet: { balance: ready('balance'), takeHome: ready('takeHome'), landed: ready('landed'), receive: ready('receive'), stray: ready('stray') }, key: KEY, lock: oneAtATime(b.name, 'note') }));
      // One press that pays: what came of it, in the page's own words' terms: 'ok', a server's no, or the code it threw.
      t.pay = (want) => { const job = t.run(async () => { try { const r = await t.pays.pay(want); const j = await r.clone().json().catch(() => ({})); return { ok: r.ok, status: r.status, ...j, paid: r.paidWith ? r.sats ?? 0 : 0 }; } catch (e) { if (!['waiting', 'nothing', 'dearer', 'limit'].includes(e.code) && !/insufficient|not enough|balance|unpaid|didn’t go through|mint|fetch|network|paying|sold/i.test(`${e.code} ${e.message}`)) throw e; return { ok: false, code: e.code || e.message }; } });
        t.jobs.add(job); job.finally(() => t.jobs.delete(job)).catch(() => {}); job.then((r) => { const x = `${want.what}:${r.ok ? (r.paid || 'free') : r.code || r.error}`; tally[x.replace(/\d+/g, 'paid')] = (tally[x.replace(/\d+/g, 'paid')] || 0) + 1; note(`=${x}`); }, () => {}); return Promise.race([job, nap(6000).then(() => ({ ok: false, code: 'never' })), new Promise((ok) => { t.gone = ok; }).then(() => ({ ok: false, code: 'closed' }))]); };
      const close = t.close; t.close = () => { close(); t.gone?.(); };
      t.opening.then(() => t.run(() => t.mover.find()), () => {});
      t.rest = t.run(() => leftover({ most: ready('most'), give: async (x) => (await t.pay({ what: 'tip', url: `/api/tip/${x}`, most: x })).ok, out: () => t.mover.out() }));
      t.resume = () => t.run(() => t.pays.resume());
      return t;
    };
    await f.open(); return f;
  };
  for (const kind of ['home', 'home', d.of(['home', 'room'])]) await join(kind);
  const fund = async (f, sats) => { const t = f.b.open()[0]; const q = await t.run(async () => (await t.opening).topup(sats)).catch(() => null); if (!q) return; m.scan(q.request); return t.run(async () => { for (let i = 0; i < 60 && !(await t.w.topupDone(q.id)); i += 1) await nap(15); }); };
  for (const f of fans) { await f.b.open()[0].opening; await fund(f, d.of(part === 'whole' || part === 'replay' ? [900, 3000, 9000, 12_000] : [250, 900, 3000, 9000])); }
  const shown = async (f) => (await k.call('GET', '/api/tick?after=0', { 'X-Pass': f.pass })).replay;
  const towards = async (f) => k.on(async () => (await one('SELECT COALESCE(SUM(sats), 0) AS n FROM live_paid WHERE pass = ?', f.pass)).n + (await one('SELECT COALESCE(SUM(sats), 0) AS n FROM paid WHERE pass = ?', f.pass)).n);

  // ---- Added up. got: paid in. Every sat of it is in a wallet, the artist's, on its way with a note of it, moved out, or the mint's charge.
  let given = 0; // somebody else's wallet has these, out of ours
  const books = async () => {
    const t = { here: 0, dead: 0, artists: (await k.on(() => one('SELECT COALESCE(SUM(sats), 0) AS n FROM locked'))).n, way: 0, out: 0 };
    for (const f of fans) {
      const c = await f.b.coins(); t.here += c.sats - c.spent; t.dead += c.spent;
      const had = new Set((await k.on(() => all('SELECT token FROM locked'))).map((r) => r.token));
      for (const e of kept(f.b.name, f.store)) if (e.token && !had.has(e.token)) t.way += e.sats;
      const n = JSON.parse(f.b.notes.get(KEY) || 'null'); if (n && getDecodedToken(n.token, [m.keyset.id]).proofs.some((x) => !m.isSpent(x.secret))) t.out += n.amount;
    }
    t.in = [...m.invoices.values()].filter((q) => q.state === 'ISSUED').reduce((a, q) => a + q.amount, 0); t.fees = m.taken; t.given = given;
    t.gap = t.in - t.here - t.artists - t.way - t.out - t.fees - t.given; return t;
  };
  for (const f of fans) f.store = { get length() { return f.b.notes.size; }, key: (i) => [...f.b.notes.keys()][i], getItem: (x) => f.b.notes.get(x) ?? null };
  const quiet = () => fans.every((f) => f.b.open().every((t) => !t.jobs.size && !t.cut) && !kept(f.b.name, f.store).length) && !m.away && !m.hold && [...m.invoices.values()].every((q) => q.state !== 'PAID');
  const check = async (when) => {
    for (const f of fans) {
      const made = (...what) => [...f.made.values()].filter((e) => what.includes(e.what)); const sum = (list) => list.reduce((a, e) => a + e.sats, 0);
      assert.ok(made('ticket').length <= 1, `${when}: fan ${f.n} paid for ${made('ticket').length} tickets`);
      if (sells === 'both' && !changed && f.kind === 'home') assert.ok(sum(made('minute', 'piece', 'ticket')) <= price.whole, `${when}: fan ${f.n} paid ${sum(made('minute', 'piece', 'ticket'))} to watch, the whole show is ${price.whole}`);
      let pounds = (f.cards || []).filter((id) => !back.has(id)); // two card forms paid in the same moment: Stripe's own note lands them, and one goes back
      if (pounds.length > 1) { for (const id of pounds) await k.call('POST', '/api/card-ticket/check', { 'X-Pass': f.pass }, { id }); pounds = pounds.filter((id) => !back.has(id)); } assert.ok(pounds.length <= 1, `${when}: fan ${f.n} paid by card ${pounds.length} times`);
      if (pounds.length && sells === 'both') { const share = pis[pounds[0]].amount / 500 + sum(made('minute', 'piece', 'ticket')) / price.whole; assert.ok(share <= 1 + 1 / 500 + 1 / price.whole, `${when}: fan ${f.n} paid ${pis[pounds[0]].amount}p and ${sum(made('minute', 'piece', 'ticket'))} sats, ${(share * 100).toFixed(1)}% of it`); }
      assert.ok(made('replay').length <= 1, `${when}: fan ${f.n} paid for the replay ${made('replay').length} times`);
      assert.ok(made('tip').length <= f.presses.tip, `${when}: fan ${f.n} pressed tips ${f.presses.tip} times and paid ${made('tip').length}`);
    }
    const b = await books(); assert.ok(b.gap >= 0, `${when}: more sats than were paid in, ${JSON.stringify(b)}`);
    if (quiet() && !f0.loose) assert.equal(b.gap, 0, `${when}: ${b.gap} sats nobody has, ${JSON.stringify(b)}`);
  };
  const f0 = { loose: false }; // a move out, or a top-up, cut off halfway: put right when the page is next opened

  // ---- The presses.
  const TIPS = [21, 100, 210, 500]; const text = ['Lovely', 'Cheers', 'One more'];
  const once = (t, how) => { const was = t.cut; let used = false; t.cut = (url, o) => { if (used || (!/^https/.test(url) && !o?.headers) || luck() < 0.45) return was && typeof was === 'string' ? was : ''; used = true; t.cut = was; return how; }; };
  const price402 = (f) => Math.max(0, price.whole);
  const ends_ = new Map(); // what's wrong for a while, and then isn't
  const act = {
    minute: async (f, t) => { const live = air.on && stage === 'on'; const before = f.made.size; const r = await t.pay(live ? { what: 'minute', url: '/api/live/token', most: per, extra: { 'X-Screen': `s${t.id}` } } : { what: 'piece', url: `/api/set/audio/${t.next}`, most: Math.ceil(per / 6) });
      if (r.ok && !live) t.next += 1; if (r.code === 'nothing' && f.b.open().length === 1) assert.ok(f.made.size <= before + 1, 'nothing was paid, it said'); return r; },
    minutes: async (f, t) => { for (let i = 2 + d.to(4); i > 0 && !t.dead; i -= 1) { await act.minute(f, t); skip(d.of([1000, 11_000, 61_000])); } },
    both: async (f) => { await Promise.all(f.b.open().map((t) => act.minute(f, t))); },
    limit: async (f, t) => { const left = d.to(per + 2); const before = f.made.size; const live = air.on && stage === 'on'; const r = await t.pay({ ...(live ? { what: 'minute', url: '/api/live/token', most: per } : { what: 'piece', url: `/api/set/audio/${t.next}`, most: Math.ceil(per / 6) }), room: () => left }); if (r.code === 'limit') assert.equal(f.made.size, before, 'past the limit'); },
    whole: async (f, t) => { const r = await t.pay(f.kind === 'home' ? { what: 'ticket', url: '/api/door/ticket?as=home', most: price402(f) } : { what: 'ticket', url: '/api/door/ticket', most: price.room, keep: { 'X-Blind': f.blind } });
      if (r.ok) assert.ok((await k.call('GET', '/api/door/me', { 'X-Pass': f.pass })).ticket, 'it said yes, and there’s no ticket'); note(`(${r.ok ? 'ok' : r.code || r.error})`); return r; },
    wholeboth: async (f) => { await Promise.all(f.b.open().map((t) => act.whole(f, t))); },
    minutewhole: async (f) => { if (f.b.open().length < 2 && d() < 0.8) await f.open(); const [a, b = a] = f.b.open(); await b.opening.catch(() => {}); if (!m.slow) { m.slow = d.of([0, 4, 15]); ends_.set('slow', 0); } await Promise.all([act.minute(f, a), nap(d.to(30)).then(() => act.whole(f, b))]); },
    // Pay by card: the price asked, the card paid or left, and the page's own check after. The pounds and the minutes never come to more than the whole show.
    card: async (f, t) => { if (f.kind !== 'home') return; const h = { 'X-Pass': f.pass }; const ask = (pence) => k.call('POST', '/api/card-ticket', h, { as: 'home', pence }); let r = await ask(500); for (let i = 0; i < 3 && (r.error === 'cheaper' || r.error === 'dearer'); i += 1) { const left = Math.max(0, price.whole - await towards(f)); r = await ask(Math.ceil(500 * left / price.whole)); if (r.error) r = await ask(Math.floor(500 * left / price.whole)); }
      note(`(card ${r.pence || r.error})`); if (!r.id) return; await nap(d.to(20)); if (d() < 0.7 && pis[r.id].status !== 'canceled') { pis[r.id].status = 'succeeded'; f.cards = (f.cards || []).concat(r.id); } if (d() < 0.8) await k.call('POST', '/api/card-ticket/check', h, { id: r.id }); void t; },
    minutecard: async (f, t) => { if (!m.slow) { m.slow = d.of([0, 4, 15]); ends_.set('slow', 0); } await Promise.all([act.minute(f, t), nap(d.to(30)).then(() => act.card(f, t))]); },
    tip: async (f, t, how = {}) => { f.presses.tip += 1; const n = how.sats || d.of(TIPS); const before = f.made.size; const r = await t.pay({ what: 'tip', url: `/api/tip/${n}`, most: n, keep: how.words ? { 'X-Message': encodeURIComponent(how.words) } : {} }); if (r.ok) assert.equal(r.tipped, n); if (r.code === 'nothing' && !how.two && f.b.open().length === 1) assert.equal(f.made.size, before, 'it said nothing was paid'); return r; },
    words: async (f, t) => act.tip(f, t, { words: d.of(text) }),
    tipsame: async (f, t) => { const how = { sats: 21, words: 'Same' }; await act.tip(f, t, how); await act.tip(f, t, how); },
    tipboth: async (f) => { await Promise.all(f.b.open().map((t) => act.tip(f, t, { two: true }))); },
    zap: async (f, t) => { f.presses.tip += 1; await t.run(async () => { try { const h = await t.pays.hold({ what: 'tip', url: '/api/tip/210', method: 'GET', most: 210, keep: {}, note: {} }, 3000); if (h.send) { await nap(d.to(60)); if (!t.dead) await h.send(null); } } catch (e) { if (!e.code && !/insufficient|balance|not enough|fetch/i.test(e.message)) throw e; } }); },
    rest: async (f, t) => { f.presses.tip += 1; await t.opening.catch(() => {}); await t.run(() => t.rest.give()); if (d() < 0.3) { await nap(20); t.run(() => t.rest.keep()); } else if (d() < 0.5) await until(() => t.dead || ['idle', 'given'].includes(t.rest.state), 1500); },
    keep: async (f, t) => { t.run(() => t.rest.keep()); },
    out: async (f, t) => { const job = t.run(() => t.rest.move()); await Promise.race([job.catch(() => { f0.loose = true; }), nap(1500)]); },
    outboth: async (f) => { await Promise.race([Promise.all(f.b.open().map((t) => t.run(() => t.rest.move()).catch(() => { f0.loose = true; }))), nap(1500)]); },
    taken: async (f, t) => { const n = await Promise.race([t.run(() => t.mover.taken()), nap(800).then(() => 0)]); if (n) note(`(${n} moved)`); },
    // Their own wallet takes the note: a swap at the mint, its charge taken.
    theirs: async (f) => { const n = JSON.parse(f.b.notes.get(KEY) || 'null'); if (!n) return; const { proofs } = getDecodedToken(n.token, [m.keyset.id]); const fee = Math.ceil(proofs.length * m.set.ppk / 1000); const sats = n.amount - fee; if (sats < 1) return;
      const plain = m.blinds(sats); const r = await m.fetch(`${MINT}/v1/swap`, { method: 'POST', body: JSON.stringify({ inputs: proofs.map((x) => ({ ...x, amount: Number(x.amount) })), outputs: plain }) }).catch(() => null); if (r?.ok) { given += sats; note(`(${sats} taken)`); } },
    back: async (f, t) => { const n = JSON.parse(f.b.notes.get(KEY) || 'null'); if (!n) return; await t.opening.catch(() => {}); const r = await Promise.race([t.run(() => t.mover.back(n.token, () => t.w.paste(n.token))), nap(1500)]); note(`(back ${JSON.stringify(r)})`); if (!r?.sats) f0.loose = true; },
    replay: async (f, t) => { const r = await shown(f); if (!r || r.bought || r.free || r.price == null) return; note(`(at ${r.price})`); const got = await t.pay({ what: 'replay', url: '/api/replay/buy', most: r.price, note: { of: r.start } }); if (got.ok) assert.equal((await shown(f)).bought, true); },
    replayboth: async (f) => { await Promise.all(f.b.open().map((t) => act.replay(f, t))); },
    add: async (f, t) => { if (t.cut || m.away) return; await t.opening.catch(() => {}); await Promise.race([fund(f, d.of([21, 300, 1000])), nap(1500)]); },
    end: async () => { if (stage === 'on') { assert.equal((await k.call('POST', '/api/admin/stage', P.artist, { stage: 'closed' })).status, 200); stage = 'closed'; ends += 1; } },
    again: async () => { if (stage === 'closed' && !cleared && ends < 4) { const r = await k.call('POST', '/api/admin/stage', P.artist, { stage: 'on' }); assert.equal(r.status, 200, r.text); stage = 'on'; } },
    clear: async () => { if (stage === 'closed' && !cleared) { await k.on(async () => { await clearGig(); await kv.set('stage', 'closed'); }); cleared = true; } },
    cutnext: (f, t) => once(t, 'before'), lostnext: (f, t) => once(t, 'after'), cut: (f, t) => { t.cut = 'before'; }, lost: (f, t) => { t.cut = 'after'; },
    signal: async (f, t) => { t.cut = ''; await Promise.race([t.resume(), nap(1500)]); },
    slow: () => { m.slow = 30; }, down: () => { m.away = true; }, up: () => { m.away = false; m.slow = 0; },
    tab: async (f) => { if (f.b.open().length < 2) await f.open(); }, close: (f, t) => { t.close(); }, reload: async (f, t) => { t.close(); await f.open(); },
    wait: () => nap(120), later: async () => { skip(d.of([5000, 30_000, 120_000, 400_000])); if (d() < 0.15) air.on = !air.on; },
  };
  const presses = pickFrom({ ...AROUND, ...PARTS[part] });
  try {
    for (let i = 0; i < 40; i += 1) {
      for (const [x, n] of ends_) if (n <= i) { ends_.delete(x); if (x === 'down') m.away = false; else if (x === 'slow') m.slow = 0; else if (!x.dead) act.signal(null, x).catch(() => {}); }
      const f = d.of(fans); if (!f.b.open().length) await f.open(); let t = d.of(f.b.open()); if (t.broken) { t.close(); t = await f.open(); } // its wallet never opened: the page says to reload it
      let what = d.of(presses); if (stage === 'closed' && /^(minute|minutes|both|limit|tip|minutewhole)$/.test(what) && d() < 0.6) what = part === 'replay' ? 'replay' : 'again'; if (f.kind === 'room' && /^(minute|minutes|both|limit|minutewhole|minutecard|card|replay|replayboth)$/.test(what)) what = d.of(['whole', 'tip', 'later']); // whoever's in the room never pays to watch
      note(`${what} ${f.n}.${t.id}`);
      if (what === 'down' || what === 'slow') ends_.set(what, i + 2 + d.to(3)); else if (what === 'cut' || what === 'lost') ends_.set(t, i + 2 + d.to(3));
      const job = Promise.resolve(act[what](f, t)); job.catch(() => {});
      if (d() < 0.2) await Promise.race([job, nap(d.to(60))]); else await job; // now and then the next press doesn't wait for it
      f.late = job; await check(what);
    }
    // ---- The signal's back and every page is opened again: nothing is left on its way, and nobody has lost a sat.
    m.away = false; m.slow = 0;
    for (const f of fans) for (const t of f.b.open()) { t.cut = ''; t.run(() => t.rest.keep()); }
    await until(() => fans.every((f) => f.b.open().every((t) => !t.jobs.size)), 9000);
    for (const f of fans) for (const t of f.b.open()) t.close();
    await nap(40); skip(60_000); air.on = false;
    const last = []; for (const f of fans) { const t = await f.open(); await t.opening; last.push([f, t]); }
    // A minute paid for and not answered pays for the next one; a live one with the stream gone waits for End night.
    for (const [f, t] of last) if (stage === 'on' && kept(f.b.name, f.store).some((e) => e.what === 'minute' || e.what === 'piece')) await act.minute(f, t);
    if (d() < 0.5 || fans.some((f) => kept(f.b.name, f.store).length)) await act.end();
    const settled = await until(async () => { for (const [, t] of last) { await t.resume(); await t.run(() => t.w.landTopups()); } skip(5000); return fans.every((f) => !kept(f.b.name, f.store).length) && (await books()).gap === 0; }, 9000);
    const b = await books(); assert.ok(settled, `at the end: ${JSON.stringify(b)}; notes: ${JSON.stringify(fans.map((f) => kept(f.b.name, f.store).map((e) => [e.what, e.sats, !!e.token])))}`);
    assert.equal(b.dead, 0, 'spent coins counted as money');
    for (const [f, t] of last) {
      const tips = [...f.made.values()].filter((e) => e.what === 'tip').reduce((a, e) => a + e.sats, 0); f.tips = tips;
      const has = (await k.call('GET', '/api/door/me', { 'X-Pass': f.pass })).ticket; if ([...f.made.values()].some((e) => e.what === 'ticket') && !cleared) assert.ok(has, 'paid for a ticket and has none');
      assert.equal(await t.run(() => t.w.balance()), (await f.b.coins()).sats);
    }
    await check('the end');
    return { presses: did.length, paid: b.artists, notes: fans.reduce((a, f) => a + f.made.size, 0), out: b.out + b.given };
  } catch (e) { throw new Error(`${sells}, ${per} a minute, whole ${price.whole}, charge ${m.set.ppk}: ${did.join(' · ')}\n${e.stack}`); }
}

for (const part of Object.keys(PARTS)) {
  test(`random evenings, ${part}: it all adds up after every press, and nothing is paid for twice`, { skip: process.env.PART && process.env.PART !== part }, async () => {
    const seed = Number(process.env.SEED) || Math.floor(Math.random() * 2 ** 31); const many = process.env.SEED ? 1 : Number(process.env.EVENINGS) || 4; const t = { presses: 0, paid: 0, notes: 0, out: 0 };
    for (let i = 0; i < many; i += 1) {
      try { const r = await Promise.race([evening(part, seed + i), nap(40_000).then(() => { throw new Error('it never finished'); })]); for (const x in t) t[x] += r[x]; } catch (e) { throw new Error(`PART=${part} SEED=${seed + i} runs it again.\n${e.message}`); } finally { for (const f of fans) for (const x of f.b.tabs) if (!x.dead) x.close(); fans = []; calm(); mock.restoreAll(); }
    }
    console.log(`# ${part}: ${many} evenings, ${t.presses} presses, ${t.notes} payments, ${t.paid} sats the artist’s, ${t.out} moved out, from SEED=${seed}`); if (process.env.TALLY) console.log(`# ${JSON.stringify(tally)}`);
  });
}
