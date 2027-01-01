// The new show page (dg01e3), on Longy's demo until sp01: two goals on one line, the crowd that fills them, a tip by the
// demo's own card, one-tap tips, and a chat that glides. Run: npm test
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { kit, people, gig, count } from './stage-kit.js';
import { kv, run, all } from '../server/db.js';
import { showOf } from '../server/shows.js';
import { setlist, topUp, cue, showAfresh, GIGS_FOR_TEST, TRY } from '../server/setlist.js';
import { DEMO_ACCOUNT, landTip } from '../server/stripe.js';
import { DEMO_TIP_FLOOR } from '../server/demotip.js';
import { addMessage, demoTipped } from '../server/messages.js';
import { DEMO_POUND } from '../client/demo.js';
import { cardTitle, goalStep, goalTitle, cheerFor, CHEERS, costs, outOf, raised, short, soFar } from '../client/viewer/goalstep.js';
import { step, nextIn, moved } from '../client/viewer/glide.js';

const page = (f) => readFileSync(f, 'utf8');
const TWO = [{ label: 'One more song', at: 52000 }, { label: 'His new song', at: 104000 }];
let k; let made; let realFetch;
const files = (more = {}) => {
  const photos = new Map();
  return { ASSETS: { fetch: async (u) => { const path = new URL(u.url || u).pathname; try { return new Response(readFileSync(`public${path}`)); } catch { return path.startsWith('/img/') ? new Response(readFileSync('public/logos/late-night-ravens.png')) : new Response('', { status: 404 }); } } },
    PHOTOS: { put: async (n, v) => { photos.set(n, v); }, delete: async (n) => { photos.delete(n); }, get: async (n, t) => { const v = photos.get(n) ?? null; return v != null && t === 'json' ? JSON.parse(v) : v; } },
    STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PUBLISHABLE_KEY: 'pk_test_x', FEE_PERCENT: '10', ...more };
};
// Stripe, played here: a payment confirmed as it's made is paid at once.
const start = async (name = 'ficklepickle', more) => {
  k = kit(files(more)); made = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    if (u.hostname !== 'api.stripe.com') throw new Error(`nothing else is asked: ${u}`);
    const form = Object.fromEntries(new URLSearchParams(init.body || ''));
    made.push({ ...form, path: u.pathname, account: new Headers(init.headers).get('stripe-account') });
    if (made.slow) await new Promise((r) => { setTimeout(r, made.slow); });
    return new Response(JSON.stringify({ id: `pi_tip${String(made.length).padStart(8, '0')}`, status: 'succeeded', currency: 'gbp', amount: Number(form.amount), application_fee_amount: Number(form.application_fee_amount), metadata: { nutpub: 'tip' }, latest_charge: null }));
  };
  await k.on(async () => { await setlist(k.env, name); await kv.set('stripe', { account: DEMO_ACCOUNT, on: true }); });
};
const pass = async () => (await k.call('POST', '/api/pass')).pass;
const byCard = (p, pence, more = {}) => k.call('POST', '/api/card-tip/demo', { 'X-Pass': p }, { pence, ...more });
const chat = async (p) => { const r = await k.call('GET', '/api/tick?after=0', { 'X-Pass': p }); assert.equal(r.status, 200, r.text); return r; };
beforeEach(() => { realFetch = globalThis.fetch; });
afterEach(() => { globalThis.fetch = realFetch; });

// ---- The goals.
test('each of the two goals met shows once', () => {
  let state = null; const said = [];
  for (const tipped of [0, 13000, 39000, 52000, 52000, 60000, 104000, 104000, 130000]) { const s = goalStep(state, tipped, TWO); said.push(...s.now.map((g) => g.label)); state = s.met; }
  assert.deepEqual(said, ['One more song', 'His new song']);
  // A page opened after a goal was met says nothing about it; nor does a total that comes down (a line removed) and goes up again.
  assert.deepEqual(goalStep(null, 60000, TWO).now, []);
  assert.deepEqual(goalStep(goalStep(1, 40000, TWO).met, 52000, TWO).now, []);
});
test('one pint: empty at the start, half way at the first goal, full at the last', () => {
  const at = (n, state = 0) => goalStep(state, n, TWO);
  assert.deepEqual([0, 26000, 52000, 78000, 104000, 260000].map((n) => at(n).along), [0, 0.25, 0.5, 0.75, 1, 1]);
  assert.deepEqual([at(39000).next.label, at(39000).last, at(52000).next.label, at(104000).last], ['One more song', false, 'His new song', true]);
});
test('it’s called the tip goal, then the stretch goal once the first is met; one alone is always the tip goal', () => {
  assert.deepEqual([[2, 0], [2, 1], [2, 2], [1, 0], [1, 1]].map((x) => goalTitle(...x)), ['Tip goal', 'Stretch goal', 'Stretch goal', 'Tip goal', 'Tip goal']);
  // The same two names where the artist fills them in, and on the room's screen.
  const plan = page('public/setup.html'); assert.match(plan, />Tip goal<input data-path="goals\.0\.label"/); assert.match(plan, />Stretch goal<input data-path="goals\.1\.label"/);
  assert.match(page('client/screen.js'), /'goal-title'\)\.textContent = goalTitle\(/);
});
test('a tip big enough for both runs over, once', () => {
  const s = goalStep(0, 39000 + 260000, TWO);
  assert.deepEqual([s.last, s.now.length, s.along], [true, 2, 1]);
  assert.equal(goalStep(s.met, 400000, TWO).now.length, 0);
});
test('one goal, or none', () => {
  const s = goalStep(0, 5000, [{ label: 'New strings', at: 20000 }, { label: '', at: 0 }]);
  assert.deepEqual([s.list.length, s.along, s.last], [1, 0.25, false]);
  assert.deepEqual([goalStep(null, 0, []).last, goalStep(null, 0, []).list], [false, []]);
});
test('a goal met says Cheers! and its own name, never that tips are still open', () => {
  assert.equal(CHEERS, 'Cheers!');
  assert.equal(cheerFor('One more song!'), 'Cheers! One more song it is.');
  for (const f of [...readdirSync('client/viewer').map((x) => `client/viewer/${x}`), 'client/demo.js', 'server/setlist.js']) assert.doesNotMatch(page(f), /tips (are )?still open/i, f);
});

// ---- The crowd on the demo.
test('the crowd brings £15, waits, meets the first goal if nobody tips, and the last one by the end', async () => {
  await start();
  await k.on(showAfresh);
  const cues = GIGS_FOR_TEST.ficklepickle.cues; const totals = {};
  for (let i = 0; i < cues.length; i++) { await k.on(() => cue(i)); totals[cues[i].after] = await k.on(demoTipped); }
  assert.deepEqual([totals[20], totals[38], totals[45] >= 52000, totals[69] < 104000, totals[87] >= 104000], [39010, 39010, true, true, true], JSON.stringify(totals));
  const c = await chat(await pass());
  assert.equal(c.tipped, totals[87]);
  assert.deepEqual(c.goals.map((g) => [g.label, g.at]), TWO.map((g) => [g.label, g.at]));
  assert.equal(c.pin, 'Live at The Fickle Pickle tonight. Cheers for coming!');
});
test('a visitor’s tip comes first: the crowd gives only what’s missing, in round amounts, or just says its words', () => {
  assert.deepEqual(topUp({ to: 52000 }, 39010), { sats: 13000 });
  assert.deepEqual(topUp({ to: 65000, card: true }, 52010), { pence: 500 });
  assert.deepEqual(topUp({ to: 52000 }, 60000), { sats: 0 });
  assert.deepEqual(topUp({ to: 104000, card: true }, 200000), { pence: 0 });
});
test('a real gig’s goal: tips, paid minutes and cards at their own price, less refunds; a line in the chat alone never counts', async () => {
  await start();
  await k.on(() => people(gig()));
  const at = (d) => new Date(Date.parse('2030-01-01T20:00:00Z') + d * 1000).toISOString();
  const locked = (kind, sats, when) => k.on(() => run('INSERT INTO locked (sats, kind, pubkey, token, at) VALUES (?, ?, ?, ?, ?)', sats, kind, 'x', 'x', when));
  const p = await pass(); const tipped = async () => (await chat(p)).tipped;
  await k.on(() => kv.set('nightStart', at(0)));
  await k.on(() => addMessage('x'.repeat(32), 'hello', 13000, null, null, 500)); // the crowd's kind of line: no money behind it
  await locked('tip', 9000, at(-60)); await locked('piece', 9000, at(-60)); await locked('ticket', 9000, at(5)); await locked('replay', 9000, at(5)); // before tonight, and not for the goal
  assert.equal(await tipped(), 0);
  await locked('tip', 2100, at(10)); assert.equal(await tipped(), 2100);
  for (let i = 0; i < 6; i += 1) await locked('piece', 10, at(20 + i));
  assert.equal(await tipped(), 2160);
  await locked('piece', 10, at(30)); assert.equal(await tipped(), 2170); // the next one added to those already counted
  assert.equal(await tipped(), 2170);
  await k.on(() => kv.set('rate', { gbp: 50_000, usd: 66_000, at: Date.now(), source: 'coingecko' }));
  await k.on(() => landTip({ id: 'pi_goal1', amount: 500 })); await k.on(() => landTip({ id: 'pi_goal1', amount: 500 })); // said twice by Stripe, counted once
  assert.equal(await tipped(), 12170);
  await k.on(() => kv.set('rate', { gbp: 100_000, usd: 130_000, at: Date.now(), source: 'coingecko' }));
  assert.equal(await tipped(), 12170); // the price it was paid at, whatever comes after
  await k.on(() => landTip({ id: 'pi_goal2', amount: 1000 })); assert.equal(await tipped(), 22170);
  await k.on(() => run('UPDATE card_tips SET refunded = 500 WHERE pi = ?', 'pi_goal1')); assert.equal(await tipped(), 12170);
  await k.on(() => run('INSERT INTO card_tips (pi, pence, fee, at) VALUES (?, ?, ?, ?)', 'pi_old', 500, 0, at(40))); assert.equal(await tipped(), 17170); // no price kept: the last one read
  await k.on(async () => { await run('DELETE FROM card_tips'); await kv.set('nightStart', at(100)); }); assert.equal(await tipped(), 0); // a new night starts empty
  await locked('piece', 10, at(101)); assert.equal(await tipped(), 10);
});

// ---- Tip by card on a demo.
test('the demo card: one press, one test payment, its line in the chat and on the goal; the words never leave the page', async () => {
  await start();
  await k.on(() => run('DELETE FROM messages'));
  const p = await pass();
  const r = await byCard(p, 500, { text: 'Louder please' });
  assert.deepEqual([r.status, r.pence], [200, 500], r.text);
  assert.equal(made.length, 1);
  assert.deepEqual([made[0].amount, made[0].account, made[0].confirm, made[0].payment_method], ['500', DEMO_ACCOUNT, 'true', 'pm_card_visa']);
  assert.doesNotMatch(JSON.stringify(made), /Louder/);
  assert.doesNotMatch(JSON.stringify(await k.on(() => all('SELECT * FROM messages'))), /Louder/);
  const c = await chat(p);
  assert.deepEqual(c.messages.map((m) => [m.pence, m.mine]), [[500, true]]);
  assert.equal(c.tipped, 5 * DEMO_POUND);
  assert.equal((await chat(await pass())).messages[0].mine, undefined); // said to the phone that tipped alone
});
test('two presses at once are one tip; under £3, over £100 or no amount is none', async () => {
  await start();
  await k.on(() => run('DELETE FROM messages'));
  const p = await pass(); made.slow = 40;
  assert.deepEqual((await Promise.all([byCard(p, 500), byCard(p, 500)])).map((r) => r.status).sort(), [200, 409]);
  made.slow = 0;
  for (const bad of [DEMO_TIP_FLOOR - 1, 0, -500, 10_001, 350.5, 'x', undefined]) assert.equal((await byCard(p, bad)).status, 400, String(bad));
  assert.deepEqual([made.length, await k.on(() => count('messages'))], [1, 1]);
  assert.equal((await byCard(p, 300)).status, 200); // the next press works
});
test('the demo card’s tip is refused off a demo', async () => {
  const shut = async (what) => { assert.equal((await byCard(await pass(), 500)).status, 404, what); assert.equal(made.length, 0, what); };
  await start();
  await k.on(() => people(gig())); await k.on(() => kv.set('stripe', { account: DEMO_ACCOUNT, on: true })); await shut('a real gig');
  await start(); await k.on(() => kv.set('setlist', { at: 'longy', done: [], only: true })); await shut('a judge’s gig');
  await start(); await k.on(() => kv.set('stripe', { account: 'acct_someone', on: true })); await shut('another Stripe account');
  await start(); await k.on(() => kv.set('stripe', null)); await shut('no Stripe');
  await start('ficklepickle', { STRIPE_SECRET_KEY: 'sk_live_x' }); await shut('a live key');
  const f = (await k.call('POST', '/api/pass', {}, {}, 'front')).pass;
  assert.equal((await k.call('POST', '/api/card-tip/demo', { 'X-Pass': f }, { pence: 500 }, 'front')).status, 404);
});

// ---- One-tap tips.
test('a one-tap tip works with and without a Nostr name', async () => {
  await start();
  await k.on(() => run('DELETE FROM messages'));
  const plain = await pass(), named = await pass();
  await k.on(() => run("INSERT INTO nostr (pass, pubkey, name, at) VALUES (?, ?, 'fan_fred', '2026-01-01')", named, 'c'.repeat(64)));
  const { nutzaps } = await k.on(() => showOf({}));
  assert.deepEqual(nutzaps.map((z) => [z.sats, z.emoji]), [[21, '⚡'], [210, '🎸'], [2100, '🎤']]);
  // Each asks for exactly its own sats, whoever taps; nobody has to sign in to anything.
  for (const p of [plain, named]) for (const z of nutzaps) assert.equal((await k.raw('GET', `/api/tip/${z.sats}`, { 'X-Pass': p })).status, 402);
  await k.on(async () => { await addMessage(plain, '', 210); await addMessage(named, '', 210); });
  const c = await chat(plain);
  assert.deepEqual(c.messages.map((m) => [m.who.replace(/ .*/, ''), !!m.nostr, m.sats]), [['guest', false, 210], ['fan_fred', true, 210]]);
  // Signed in, and the artist takes Nutzaps: under that name. Otherwise a tip like any other.
  assert.match(page('client/viewer/tiprow.js'), /await during\(nostrMe && zapTo \? nutzap\(b, n\) : tipSats\(n\)\);\n  clearTip\(\);/);
  // And it leaves no amount behind in the box, ready to go with the next press (Rajesh 26 Dec: 13,000 was still there).
  assert.doesNotMatch(page('client/viewer/tiprow.js'), /tip\.price/); // ₿ wallet opens empty: no amount the fan didn't choose
});
test('₿ or £ is a switch: one side always lit, its own three amounts over it, and the amount empty on both', () => {
  const js = page('client/viewer/tiprow.js');
  assert.match(js, /const TAPS = \[300, 500, 1000\];/);
  assert.match(js, /const list = inPounds \? TAPS\.map\([\s\S]{0,200}?: NUTZAPS\(\)\.map\(/); // £3, £5, £10, or the artist's own from Plan gig
  assert.match(js, /pick\(card && !door\.ticketSats \? 'card' : 'sats'\); \/\/ as they paid/);
  assert.match(js, /function pick\(to, value = ''\)/); assert.match(js, /onclick = \(\) => \{ if \(mode !== m\) pick\(m\); \}/); // a side pressed fills nothing in
  assert.match(js, /if \(have < n\) return short\(\);/); assert.match(js, /\['Add sats', async/); // no sats: Add sats, there and then
});

// ---- The wallet, and the chat's glide.
test('the wallet card is there however the ticket was paid: nothing hides it', () => {
  const js = page('client/viewer/watch.js'), css = page('public/watch.css');
  assert.match(js, /w-purse/);
  assert.doesNotMatch(js, /purse\.hidden/);
  assert.match(js, /const is = have === null \? !ended \|\| held : cardIs\(/); // ty01b: only after the show, and only for somebody who had none (finished.test.js)
  const fans = css.replace(/^\.housing .*$/gm, ''); // the NutPub, looking in (np01), pays for nothing and has none
  assert.doesNotMatch(fans.replace(/@media \(max-width: 759px\)[\s\S]*?\n\}\n/, '').replace(/^\.w-purse\[hidden\].*$/m, ''), /w-purse[^{]*\{[^}]*display: none/); // a phone has it on its own tab
});
test('a comment glides under 2 px a frame, never backwards, and stops', () => {
  for (const [rise, fps] of [[40, 60], [70, 60], [400, 60], [70, 30], [70, 120]]) {
    let at = { off: rise, v: 0 }, frames = 0;
    while (at.off && frames < 5000) { const to = step(at, 1 / fps); assert.ok(to.off <= at.off + 1e-9, `${rise}: backwards`); assert.ok((at.off - to.off) * (fps / 60) < 2, `${rise}: ${at.off - to.off}`); at = to; frames++; }
    assert.equal(at.off, 0); assert.ok(frames / fps < 5, `${rise}: ${frames / fps} s`);
  }
  assert.deepEqual([0, 1, 5, 6, 7, 20].map(nextIn), [0, 1, 1, 1, 7, 20]); // one by one; more than six waiting come together
});

test('the chat follows the newest line unless the visitor’s own hand moved it', () => {
  const up = { foot: false, down: true, by: 9000, mend: true };
  assert.deepEqual(moved(up), { down: true, back: true }); // an iPhone turned its page: put back, no New comments
  assert.deepEqual(moved({ ...up, by: 40 }), { down: false, back: false }); // a finger: it stays where they put it
  assert.deepEqual(moved({ ...up, by: -3000 }), { down: false, back: false }); // the scroll bar, held
  assert.deepEqual(moved({ ...up, mend: false }), { down: false, back: false }); // once for each change, then it's believed
  assert.deepEqual(moved({ ...up, down: false }), { down: false, back: false }); // reading further up already
  assert.deepEqual(moved({ ...up, foot: true, down: false }), { down: true, back: false }); // back at the newest line
});

// ---- Every gig since sp01.
test('a real gig opens the demos’ page, and the one before it only with ?old', async () => {
  await start();
  const demo = await (await k.raw('GET', '/longy?live&as=home')).text();
  assert.match(demo, /\/watch\.css\?/); assert.match(demo, /<body class="viewer watch"/); assert.doesNotMatch(demo, /\/app\.css/);
  await k.on(() => people(gig()));
  const now = await (await k.raw('GET', '/longy?live')).text();
  assert.match(now, /\/watch\.css\?/); assert.match(now, /<body class="viewer watch"/); assert.doesNotMatch(now, /\/app\.css/);
  const real = await (await k.raw('GET', '/longy?live&old')).text();
  assert.match(real, /\/app\.css\?/); assert.doesNotMatch(real, /watch\.css|class="viewer watch"/);
  assert.ok(TRY.includes('ficklepickle'));
});

// Rajesh, 27 Dec: never "sats home", never "take". What a fan's own button does is said once, the same on every page.
test('moving sats to their own wallet, on every page a fan or a judge reads: the old words are gone', () => {
  const pages = ['public/wallet.html', 'public/index.html', 'public/judge-line.js', 'client/wallet-page.js', 'client/viewer/replay.js', 'client/viewer/watch.js', 'client/viewer/adding.js'];
  for (const f of pages) {
    const said = readFileSync(f, 'utf8').split('\n').map((l) => l.replace(/(^|\s)\/\/ .*$/, '')).join('\n').replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(said, /take (sats|them|it) home|move my sats|sats home|goes home to|to take home/i, f);
  }
  assert.match(readFileSync('public/wallet.html', 'utf8'), /id="cashu-me">Move to my own wallet<\/button>/);
  assert.match(readFileSync('client/viewer/watch.js', 'utf8'), /const MOVE = 'Move to my own wallet';/);
  assert.match(readFileSync('public/index.html', 'utf8'), /id="take-home" hidden>Move sats out<\/a>/);
});

test('under the goal’s line: 1K from four digits up, and never rounded up to a goal that isn’t met', () => {
  const said = [[0, '0'], [300, '300'], [999, '999'], [1000, '1K'], [1100, '1.1K'], [4990, '4.9K'], [5000, '5K'], [7840, '7.8K'], [12_000, '12K'], [12_500, '12.5K'], [130_000, '130K'], [999_999, '999.9K'], [1_400_000, '1.4M'], [9_000_000, '9M']];
  for (const [n, words] of said) assert.equal(short(n), words);
  assert.equal(costs(5000, '£1.90'), '£1.90 / 5K sats'); assert.equal(costs(5000, ''), '5K sats');
  // The card (Rajesh, 30 Dec): both goals listed with their amounts, and under the line the only words that change while the show's on.
  const both = [{ label: 'Encore', at: 5000 }, { label: 'New strings', at: 12000 }]; const line = (tipped, state, goals = both) => soFar(goalStep(state, tipped, goals), raised(tipped, ''));
  assert.deepEqual([line(300, 0), line(5000, 0), line(5100, 1), line(12000, 1), line(12000, null), line(4000, null, both.slice(0, 1))],
    ['300 sats so far', 'Cheers! 5,000 sats', '5,100 sats so far', 'Cheers! 12,000 sats', 'Cheers! 12,000 sats', '4,000 sats so far']);
  assert.deepEqual([cardTitle(1), cardTitle(2)], ['Tip goal', 'Tip goals']);
  // What's raised, to the sat and in pounds; in full screen, what it's out of (Rajesh, 30 Dec).
  assert.equal(raised(300, '£0.11'), '£0.11 / 300 sats'); assert.equal(raised(7840, '£2.98'), '£2.98 / 7,840 sats'); assert.equal(raised(7840, ''), '7,840 sats');
  assert.deepEqual([outOf(300, 5000), outOf(7840, 12000), outOf(40, 500), outOf(12340, 12345), outOf(900, 12300)], ['300 of 5K sats', '7,840 of 12K sats', '40 of 500 sats', '12,340 of 12,345 sats', '900 of 12.3K sats']);
});
