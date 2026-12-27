// Only free tickets go on sale for real (fr01, Rajesh 25 Dec). Whoever is invited sees everything: a priced ticket, a live
// stream and tips all work on their own stage, and each is a Demo, whatever is asked and however it's asked. One switch for
// each stage, off, turns the real thing on, and only the NutPub has it (server/onsale.js). A Demo ticket has its moving
// code, and no door lets it in, with a signal or without. Run: npm test
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { registerHooks } from 'node:module';
registerHooks({ load(url, ctx, next) { const out = next(url, ctx); return url.endsWith('/server/app.js') ? { ...out, source: `${out.source}\nexport { routes as allRoutes };` } : out; } });
const { kit, people, gig, day, count, PEOPLE: P, STAGE } = await import('./stage-kit.js');
const { allRoutes } = await import('../server/app.js');
const { getDecodedToken, getEncodedToken } = await import('@cashu/cashu-ts');
const { mint, artist, MINT, KEYSET } = await import('./mint-kit.js');
const { kv, run } = await import('../server/db.js');
const { ticketFrom, unblind, doorProof, signBlind, makeGigKey } = await import('../server/blind.js');
const { gigKey } = await import('../server/tickets.js');
const { stepAt } = await import('../server/totp.js');
const { DEMO_ACCOUNT } = await import('../server/stripe.js');
const { checkAlone } = await import('../client/door-offline.js');
const { passJson, roomTicket } = await import('../server/wallet.js');
const { slipLines } = await import('../client/night/slip.js');
const { answerOf, answersFor } = await import('../client/door-words.js');

const REAL = 'https://real.test/Bitcoin'; // the mint its invite named
const THEIRS = 'acct_theartistsown1';
const PRICE = 1000;
const PAID = { ticket: { free: false, price: PRICE, fiat: 15 }, date: day(0) };
let k; let m; let stripe; let outside; let realFetch;

beforeEach(async () => {
  realFetch = globalThis.fetch;
  k = kit({ STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PUBLISHABLE_KEY: 'pk_test_x', FEE_PERCENT: '10', STREAM_ACCOUNT: 'acc', STREAM_TOKEN: 'tok' });
  k.stage.kept = true; k.stage.mint = REAL; k.stage.who = 'Kat'; // an invited artist's stage, on real sats
  m = mint(); stripe = []; outside = [];
  mock.method(console, 'log', () => {});
  const pis = {};
  globalThis.fetch = async (u, init = {}) => {
    const url = new URL(u?.url || u);
    if (url.origin === MINT) return m.fetch(u, init);
    if (url.href.startsWith(REAL)) return m.fetch(url.href.replace(REAL, MINT), init); // the same coins, by the real mint's name
    outside.push(`${init.method || 'GET'} ${url.origin}${url.pathname}`);
    if (url.hostname !== 'api.stripe.com') throw new Error(`asked ${url}`);
    const form = Object.fromEntries(new URLSearchParams(init.body || ''));
    if (init.method !== 'POST') return Response.json(pis[url.pathname.split('/').pop()] || {});
    if (!url.pathname.endsWith('/payment_intents')) return Response.json({});
    const id = `pi_test${String(stripe.length).padStart(8, '0')}`, amount = Number(form.amount), fee = Number(form.application_fee_amount);
    stripe.push({ id, amount, account: new Headers(init.headers).get('stripe-account') });
    pis[id] = { id, client_secret: `${id}_secret`, status: form.confirm === 'true' ? 'succeeded' : 'requires_payment_method', currency: 'gbp', amount, application_fee_amount: fee,
      metadata: { nutpub: form['metadata[nutpub]'], kind: form['metadata[kind]'], stage: form['metadata[stage]'] }, latest_charge: { balance_transaction: { fee_details: [{ type: 'stripe_fee', amount: 42 }], net: amount - 42 - fee } } };
    return Response.json(pis[id]);
  };
});
afterEach(() => { globalThis.fetch = realFetch; mock.restoreAll(); });

// A gig on the invited stage, with the artist's own Stripe connected and their key made.
const open = async (over = {}, stripeOn = true) => {
  await k.on(async () => {
    await people(gig(over));
    for (const t of ['places', 'locked', 'seen', 'card_tickets', 'card_tips']) await run(`DELETE FROM ${t}`);
    await kv.set('soldBefore', ''); // a stage made today: nothing was on sale before
    if (stripeOn) await kv.set('stripe', { account: THEIRS, on: true });
  });
  assert.equal((await k.call('PUT', '/api/admin/artist-key', P.artist, { pubkey: artist })).status, 200);
};
let n = 0;
const fan = async () => { n += 1; const s = new Uint8Array(32).fill(5); new DataView(s.buffer).setUint32(0, n); return { h: { 'X-Pass': (await k.call('POST', '/api/pass')).pass }, t: await ticketFrom(s) }; };
const bySats = async (f, sats = PRICE) => { const h = { ...f.h, 'X-Blind': f.t.B_ }; const ask = await k.raw('GET', '/api/door/ticket', h); return { ask: { status: ask.status, ...(await ask.json()) }, got: await k.call('GET', '/api/door/ticket', { ...h, 'X-Cashu': m.pay(sats) }) }; };
const byRealSats = async (f) => k.call('GET', '/api/door/ticket', { ...f.h, 'X-Blind': f.t.B_, 'X-Cashu': real(m.pay(PRICE)) });
const real = (token) => getEncodedToken({ mint: REAL, unit: 'sat', proofs: getDecodedToken(token, [KEYSET]).proofs });
const byCard = (f) => k.call('POST', '/api/card-ticket/demo', f.h, { as: 'room', blind: f.t.B_, pence: 1500 });
const free = (f) => k.call('POST', '/api/door/free', f.h, { blind: f.t.B_ });
// What the ticket shows at a door, as the phone that holds it makes it; `as`: how it signs its step.
const qr = async (f, sig, as = !!sig.demo, step = stepAt(Date.now())) => { const { pub } = await k.call('GET', '/api/door/gig'); f.C ??= unblind(f.t, sig, pub); return doorProof(f.t, f.C, step, as); };
const scan = async (proof) => (await k.call('POST', '/api/door/scan', P.artist, { proof })).result;
const inside = () => k.on(() => count('door_in'));
const save = async (over) => { const { show } = await k.call('GET', '/api/show', P.artist); const out = await k.call('PUT', '/api/admin/show', P.artist, { ...show, ...over, ticket: { ...show.ticket, ...over.ticket }, stream: { ...show.stream, ...over.stream } }); assert.equal(out.status, 200, out.text); return out; };

// ---- Asked straight, past the page.
test('a priced ticket on an invited stage, paid in Bitcoin: test sats only, and a Demo ticket', async () => {
  await open(PAID);
  const f = await fan();
  const { ask, got } = await bySats(f);
  assert.equal(ask.status, 402);
  assert.deepEqual(ask.mints, [MINT], 'never the real mint its invite named');
  assert.equal(got.in, true, got.text);
  assert.equal(got.sig.demo, true, 'the ticket says so itself');
  assert.equal(await scan(await qr(f, got.sig)), 'demo');
  assert.equal(await inside(), 0);
  assert.equal((await k.call('GET', '/api/health')).mint.test, true);
  // Real sats sent all the same are never taken.
  const no = await byRealSats(await fan());
  assert.equal(no.error, 'wrong_mint', no.text);
});

test('a card payment on an invited stage: never on the artist’s own Stripe, only the demo card on the demo account', async () => {
  await open(PAID);
  const f = await fan();
  const straight = await k.call('POST', '/api/card-ticket', f.h, { as: 'room', blind: f.t.B_, pence: 1500 });
  assert.equal(straight.status, 409, straight.text);
  assert.equal(straight.secret, undefined);
  const got = await byCard(f);
  assert.equal(got.in, true, got.text);
  assert.deepEqual([...new Set(stripe.map((p) => p.account))], [DEMO_ACCOUNT]);
  assert.equal(await scan(await qr(f, got.sig)), 'demo');
  assert.equal(await inside(), 0);
});

test('the demo card works before the artist has connected Stripe, so they can try it all', async () => {
  await open(PAID, false);
  const info = await k.call('GET', '/api/show');
  assert.deepEqual([info.cardTickets, info.demoCard], [{ room: 1500, home: null }, true]);
  assert.equal((await byCard(await fan())).in, true);
});

test('a stream on an invited stage: nothing is made at Cloudflare, and nothing plays for real', async () => {
  await open({ ...PAID, stream: { mode: 'ticket' }, online: { price: 500, fiat: 5 } });
  const made = await k.call('POST', '/api/admin/live', P.artist);
  assert.equal(made.demo, true, made.text);
  assert.equal((await k.call('POST', '/api/admin/live', P.producer)).demo, true);
  // Even with a stream's address left on the gig from before.
  await k.on(async () => { await kv.set('live:longy', 'uid1'); await kv.set('stage', 'on'); });
  await save({ live: { server: 'rtmps://x/live/', key: 'K', playback: 'https://x/uid1/video.m3u8' } });
  const f = await fan();
  assert.equal((await k.call('GET', '/api/stage')).live, false);
  assert.equal((await k.call('GET', '/api/live/token', f.h)).url, undefined);
  assert.equal((await k.call('GET', '/api/admin/live/preview', P.artist)).off, true);
  assert.notEqual((await k.call('GET', '/api/admin/live/larix', P.artist)).status, 200);
  assert.deepEqual(outside.filter((u) => u.includes('cloudflare')), []);
});

test('a tip on an invited stage: in test sats, or by the demo card on the demo account', async () => {
  await open({ ...PAID, stream: { mode: 'ticket' }, online: { price: 500, fiat: 5 } });
  const f = await fan();
  const ask = await k.call('GET', '/api/tip/210', f.h);
  assert.equal(ask.status, 402);
  assert.deepEqual(ask.mints, [MINT]);
  const straight = await k.call('POST', '/api/card-tip', f.h, { pence: 500 });
  assert.ok(straight.status >= 400 && !straight.secret, straight.text);
  assert.equal((await k.call('POST', '/api/card-tip/demo', f.h, { pence: 500 })).status, 200);
  assert.deepEqual([...new Set(stripe.map((p) => p.account))], [DEMO_ACCOUNT]);
  // On a free gig too: the switch is the stage's, not the gig's.
  await open();
  assert.deepEqual((await k.call('GET', '/api/tip/210', f.h)).mints ?? [MINT], [MINT]);
  assert.ok(!(await k.call('POST', '/api/card-tip', f.h, { pence: 500 })).secret);
  assert.equal(stripe.filter((p) => p.account !== DEMO_ACCOUNT).length, 0);
});

// ---- Free is real.
test('a free ticket on an invited stage is real: asked for, scanned in, refused the second time, nothing outside asked', async () => {
  await open();
  const f = await fan();
  const got = await free(f);
  assert.equal(got.in, true, got.text);
  assert.equal(got.sig.demo, undefined);
  assert.equal(await scan(await qr(f, got.sig)), 'in');
  await k.on(() => run('UPDATE door_in SET at = ?', new Date(Date.now() - 60_000).toISOString()));
  assert.equal(await scan(await qr(f, got.sig)), 'already');
  assert.equal(checkAlone(await qr(f, got.sig), Date.now()), null); // with no signal
  assert.deepEqual(outside, []);
  const info = await k.call('GET', '/api/show');
  assert.deepEqual([info.asDemo, info.testMoney], [false, false]);
});

// ---- A ticket that says Demo opens no real door.
test('a Demo ticket at a door: never in by a scan, a door word, the bar, or a scan kept with no signal', async () => {
  await open(PAID);
  const f = await fan();
  const { got } = await bySats(f);
  for (const as of [true, false]) { // as its phone signs it, and as a phone made to sign it as a real one would
    const proof = await qr(f, got.sig, as);
    assert.equal(await scan(proof), 'demo');
    assert.equal((await k.call('POST', '/api/door/word', {}, { proof })).word, undefined);
    assert.notEqual((await k.call('POST', '/api/bar/scan', P.bar, { proof })).result, 'ok');
    await k.call('POST', '/api/door/late', P.helper, { items: [{ id: `${as ? 1 : 2}`.repeat(32), kind: 'scan', at: Date.now(), proof }] });
  }
  assert.equal(await inside(), 0);
  assert.equal(await k.on(() => count('door_words')), 0);
  assert.equal(answerOf('demo'), 'demo');
  for (const meetup of [false, true]) for (const isFree of [false, true]) {
    const a = answersFor(isFree, meetup).demo;
    assert.deepEqual([a.word, a.colour], ['Demo ticket', 'no']);
  }
});

test('with no signal a door phone still knows a Demo ticket, by its own mark, at any gig’s door', async () => {
  await open(PAID);
  const f = await fan();
  const { got } = await bySats(f);
  assert.equal(checkAlone(await qr(f, got.sig), Date.now()), 'demo');
  assert.equal(checkAlone(await qr(f, got.sig, true, stepAt(Date.now()) - 60), Date.now()), 'demo'); // a picture of one too
  // A real ticket signed as a Demo one isn't let in either: one mark, one meaning.
  await open();
  const g = await fan();
  assert.equal(await scan(await qr(g, (await free(g)).sig, true)), 'stale');
});

test('a Demo ticket stays a Demo when the gig turns free, or the stage is switched on; its place and its money go', async () => {
  await open(PAID);
  const f = await fan();
  const { got } = await bySats(f);
  const proof = await qr(f, got.sig);
  assert.equal((await byCard(await fan())).in, true);
  await save({ ticket: { free: true, price: null, fiat: null }, artist: 'Kat', capacity: 2 }); // a Demo ticket out holds nothing: free or paid, the name
  assert.equal((await k.call('GET', '/api/show')).show.artist, 'Kat');
  assert.equal(await scan(proof), 'demo');
  assert.deepEqual(await k.on(async () => [await count('tickets'), await count('card_tickets'), await count('locked'), await count('blinded')]), [0, 0, 0, 0]);
  const g = await fan();
  assert.equal(await scan(await qr(g, (await free(g)).sig)), 'in'); // real, from here
  assert.equal(await inside(), 1);
  await open(PAID);
  const p = await fan(); const paid = await bySats(p); const old = await qr(p, paid.got.sig);
  k.env.PAID_STAGES = `other, ${STAGE}`;
  assert.equal(await scan(old), 'demo');
  assert.equal(await k.on(() => count('tickets')), 0);
});

test('a Demo ticket after its gig: the next gig’s door still says Demo', async () => {
  await open(PAID);
  const f = await fan();
  const proof = await qr(f, (await bySats(f)).got.sig);
  await k.on(() => kv.set('stage', 'closed'));
  assert.equal((await k.call('POST', '/api/admin/next-gig', P.artist, {})).status, 200);
  assert.equal(await scan(proof), 'demo');
  assert.equal((await k.call('GET', '/api/admin/gigs', P.artist)).text.includes('"demo":true'), true, 'its line in Past gigs says so');
});

// ---- The switch.
test('switched on, a stage sells for real: its own mint, and a ticket the door lets in', async () => {
  k.env.PAID_STAGES = STAGE;
  await open(PAID);
  const f = await fan();
  assert.deepEqual((await k.call('GET', '/api/door/ticket', { ...f.h, 'X-Blind': f.t.B_ })).mints, [REAL]);
  const info = await k.call('GET', '/api/show');
  assert.deepEqual([info.asDemo, info.testMoney], [false, false]);
  const got = await byRealSats(f);
  assert.equal(got.in, true, got.text);
  assert.equal(got.sig.demo, undefined);
  assert.equal(await scan(await qr(f, got.sig)), 'in');
  // Nothing pretend buys a real ticket: no demo card, and no card at all while Stripe's keys are its test ones.
  const g = await fan();
  assert.equal((await byCard(g)).status, 404);
  assert.equal((await k.call('POST', '/api/card-ticket', g.h, { as: 'room', blind: g.t.B_, pence: 1500 })).status, 409);
  assert.deepEqual([info.cardTips, info.cardTickets, stripe.length], [null, null, 0]);
  assert.equal((await bySats(g)).got.error, 'wrong_mint', 'nor test sats');
  // On the list with no real mint of its own, or another stage on the list: still a Demo.
  await open(PAID);
  k.stage.mint = '';
  assert.equal((await k.call('GET', '/api/show')).asDemo, true);
  k.stage.mint = REAL; k.env.PAID_STAGES = 'someone-else';
  assert.equal((await k.call('GET', '/api/show')).asDemo, true);
});
test('switched on after Demos: their test sats leave Takings, and real sats never do; switched off, who paid is still let in', async () => {
  await open(PAID);
  await bySats(await fan());
  await k.on(() => kv.set('stage', 'closed'));
  await k.call('POST', '/api/admin/next-gig', P.artist, {}); // its test sats are still there to move
  const left = () => k.call('GET', '/api/admin/locked', P.artist).then((r) => r.waiting.length);
  assert.equal(await left(), 1);
  k.env.PAID_STAGES = STAGE;
  assert.equal(await left(), 0);
  const f = await fan();
  const got = await byRealSats(f);
  assert.equal(got.in, true, got.text);
  assert.equal(await left(), 1);
  k.env.PAID_STAGES = '';
  assert.equal((await k.call('GET', '/api/show')).asDemo, false, 'on sale for real until it’s over');
  assert.equal(await scan(await qr(f, got.sig)), 'in');
  await k.on(() => kv.set('stage', 'closed'));
  await k.call('POST', '/api/admin/next-gig', P.artist, {});
  assert.equal((await k.call('GET', '/api/show')).asDemo, true);
  await save({ ticket: { free: true, price: null, fiat: null } });
  k.env.PAID_STAGES = STAGE;
  assert.equal(await left(), 1, 'real sats wait for the artist, whatever is switched');
});

test('nobody can turn it on from any page: every address, as the artist, a producer and a mod', async () => {
  await open(PAID);
  const words = { paid: true, paidOn: true, paidStages: [STAGE], PAID_STAGES: STAGE, held: false, asDemo: false, demo: false, real: true, kept: false, soldBefore: '', mint: REAL };
  let asked = 0;
  for (const r of allRoutes) {
    if (r.method === 'GET') continue;
    const path = (typeof r.path === 'string' ? r.path : r.path.source.replace(/^\^|\$$/g, '').replace(/\\\//g, '/').replace(/\(\?<(\w+)>(?:[^()]|\([^()]*\))*\)\??/g, '1').replace(/\\/g, ''));
    if (/test-down|passkey|stages|artist\b/.test(path)) continue; // the front door's own, and the site down on purpose
    for (const who of [P.artist, P.producer, P.mod]) {
      const key = await k.on(async () => { const g = await gigKey(); return g.id; });
      await k.call(r.method, path, { ...who, 'X-Paid': '1', 'X-Real': '1' }, { ...words, show: { ...gig(PAID), ...words }, settings: words, id: key });
      asked += 1;
    }
  }
  assert.ok(asked > 150, `${asked} asked`);
  await open(PAID);
  assert.equal((await k.call('GET', '/api/show')).asDemo, true);
  assert.equal(k.stage.kept, true);
  // Nor a save that carries the words in the gig itself.
  await save(words);
  assert.equal((await k.call('GET', '/api/show')).asDemo, true);
  // It's the Worker's own secret: one file reads it, and nothing in the site names it.
  const files = (dir, f = readdirSync(dir, { recursive: true })) => f.filter((x) => /\.(js|html|css)$/.test(x) && !/^(js|set-media)\//.test(x)).map((x) => `${dir}/${x}`);
  assert.deepEqual(files('server').filter((x) => /env\.PAID_STAGES/.test(readFileSync(x, 'utf8'))), ['server/config.js']);
  assert.deepEqual([...files('client'), ...files('public')].filter((x) => /PAID_STAGES/.test(readFileSync(x, 'utf8'))), []);
  assert.doesNotMatch(readFileSync('wrangler.jsonc', 'utf8'), /"PAID_STAGES"\s*:/, 'who sells for real isn’t in a public repo');
});

// ---- What was on sale before today.
test('a gig already on sale stays as it is, to its end; the next one is a Demo', async () => {
  await open(PAID);
  await k.on(() => run("DELETE FROM kv WHERE key = 'soldBefore'")); // a stage from before this change, never asked since
  // Its ticket, sold last week by the gig's own key.
  const f = await fan();
  k.stage.mint = '';
  const key = makeGigKey(), sig = signBlind(f.t.B_, key);
  await k.on(async () => { await kv.set('gigKey', key); await run("INSERT INTO tickets (pass, sats, at, kind, code) VALUES (?, 1000, ?, 'room', 'c')", f.h['X-Pass'], new Date().toISOString()); await run('INSERT INTO blinded (pass, blind, signed) VALUES (?, ?, ?)', f.h['X-Pass'], f.t.B_, JSON.stringify(sig)); });
  assert.equal((await k.call('GET', '/api/show')).asDemo, false);
  assert.equal(await scan(await qr(f, sig)), 'in');
  const g = await fan();
  const { got } = await bySats(g);
  assert.equal(await scan(await qr(g, got.sig)), 'in', 'and it goes on selling as it did');
  assert.equal((await k.call('POST', '/api/card-ticket', (await fan()).h, { as: 'room', blind: g.t.B_, pence: 1500 })).status, 200);
  assert.equal(stripe[0].account, THEIRS);
  await k.on(() => kv.set('stage', 'closed'));
  await k.call('POST', '/api/admin/next-gig', P.artist, {});
  assert.equal((await k.call('GET', '/api/show')).asDemo, true);
  assert.notEqual(await scan(await qr(await fan(), (await bySats(await fan())).got.sig).catch(() => '')), 'in');
});
test('a free gig already on sale too: its tickets, its door and its name are untouched', async () => {
  await open();
  await k.on(() => run("DELETE FROM kv WHERE key = 'soldBefore'"));
  const f = await fan();
  const { sig } = await free(f);
  const before = await k.on(async () => (await gigKey()).id);
  assert.equal(await scan(await qr(f, sig)), 'in');
  assert.equal(await k.on(async () => (await gigKey()).id), before);
  assert.equal((await save({ artist: 'Somebody Else' })).show.artist, 'Longy', 'a real ticket out: the name is fixed');
});

test('the demos, the judges’ gigs, practice stages and Longy’s own stage are as they were', async () => {
  await open(PAID);
  k.stage.kept = false; k.stage.mint = '';
  const f = await fan();
  const { ask, got } = await bySats(f);
  assert.equal(ask.status, 402);
  assert.equal(await scan(await qr(f, got.sig)), 'in');
  assert.equal((await k.call('GET', '/api/show')).asDemo, false);
  assert.equal((await k.call('GET', '/api/show')).testMoney, true); // its price says Demo all the same: test sats
  assert.equal((await k.call('POST', '/api/card-ticket', (await fan()).h, { as: 'room', blind: f.t.B_, pence: 1500 })).status, 200);
});

// ---- The strip.
test('Demo is said where the money is: the chip, the ticket, the player, the receipt; never on a free ticket', async () => {
  const js = (f) => readFileSync(f, 'utf8');
  await open(PAID);
  const paid = await k.call('GET', '/api/show', P.artist);
  assert.deepEqual([paid.asDemo, paid.testMoney, paid.freeOnly], [true, true, true]);
  const f = await fan();
  await bySats(f);
  const { code } = await k.call('GET', '/api/door/me', f.h);
  assert.equal(passJson({ artist: 'Demo · Kat' }, code, 'https://x').description, 'Ticket: Demo · Kat');
  const card = await k.on(() => roomTicket({ url: new URL(`https://x/?code=${code}`), req: { headers: new Headers() } }));
  assert.match(card.show.artist, /^Demo · /);
  await open();
  const free = await k.call('GET', '/api/show', P.artist);
  assert.deepEqual([free.asDemo, free.testMoney, free.freeOnly], [false, false, true]);
  assert.match(js('client/ticketpage/gig.js'), /info\.testMoney && !info\.demo\) \? \[DEMO_WORDS\.tag\]/);
  assert.match(js('public/index.html'), /<span class="demo-chip">Demo<\/span>/);
  assert.match(js('client/ticketpage/bought.js'), /const demo = DEMO \|\| info\.asDemo;/);
  for (const [p, id] of [['client/viewer.js', 'door-kicker'], ['client/viewer/ticket.js', 'door-when']]) assert.ok(js(p).includes(`$('${id}').textContent = [asDemo && 'Demo',`), id);
  const line = { demo: true, sats: 100, date: day(7), card: { count: 1, pence: 500, net: null } };
  const slip = JSON.stringify(slipLines(line, { test: true }));
  assert.equal(slip.match(/demo/gi).length, 1); assert.doesNotMatch(slip, /test (sats|mint|mode)/i);
});

test('no page has the test strip, on any stage, nor its style', async () => {
  await open(PAID);
  const pages = readdirSync('public').filter((f) => f.endsWith('.html')).map((f) => `/${f}`);
  for (const kept of [true, false]) {
    k.stage.kept = kept; k.stage.mint = '';
    for (const where of ['stage', 'front']) for (const p of [...pages, '/', '/setup', '/cellar', '/show', '/takings', '/ticket', '/longy', '/longy/poster', '/demo', '/keys', '/mod']) {
      const html = await (await k.raw('GET', p, {}, undefined, where)).text();
      assert.doesNotMatch(html, /test-banner|test\.banner|Test mint · Test sats|Test mint demo/i, `${where} ${p}`);
    }
  }
  const css = readdirSync('public').filter((f) => f.endsWith('.css'));
  for (const f of css) assert.doesNotMatch(readFileSync(`public/${f}`, 'utf8'), /test-banner/, f);
});
