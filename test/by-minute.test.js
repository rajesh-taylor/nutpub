// A gig paid by the minute on the new show page (dg01f), on Frankie's demo until sp01: the count on the wallet card is what left the
// wallet, it stops by itself and never goes over, a whole minute fills the goal once, and Move my sats empties the wallet once.
// Run: npm test
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { kit } from './stage-kit.js';
import { kv, run } from '../server/db.js';
import { setlist, cue, showAfresh, tryAt, TRY, TRY_AT, FAN_DEMOS, GIGS_FOR_TEST } from '../server/setlist.js';
import { demoTipped } from '../server/messages.js';
import { payments, kept } from '../client/paying.js';
import { LIMIT, MOST, amount, countWords, limitFrom } from '../client/viewer/count.js';
import { moveOut, CASHU_ME } from '../client/viewer/moveout.js';
import { DEMO_KEYS, DEMO_POUND, DEMO_WALLET, DEMO_WORDS, MOD_STILL, SHOW_WIDE } from '../client/demo.js';

const page = (f) => readFileSync(f, 'utf8');
const G = GIGS_FOR_TEST.byminute;
const PIECE = Math.ceil(G.show.stream.perMinute / 6);
const store = () => { const m = new Map(); return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } }; };

// ---- The count and the limit: ten seconds after ten seconds, as player.js buys them. The mint takes a sat each time.
function sofa({ sats = 50_000, fee = 1 } = {}) {
  const w = { balance: sats, bought: 0, count: 0, limit: LIMIT, cancelled: 0 }; const ops = new Map(); const mem = store();
  const wallet = {
    prepare: async (creq) => { const n = Number(creq); if (n + fee > w.balance) throw new Error('Insufficient balance'); const id = `op${ops.size + 1}`; w.balance -= n + fee; ops.set(id, n + fee); return { op: id, sats: n, fee, coins: [{ secret: id }], first: id }; },
    cancel: async (id) => { w.balance += ops.get(id); ops.delete(id); w.cancelled += 1; },
    make: async (id) => id, made: async (id) => id, done: async () => {},
  };
  const ask = async (url, { headers = {} } = {}) => (headers['X-Cashu'] ? (w.bought += 1, new Response('ten seconds', { headers: { 'X-Paid': '1' } })) : new Response(JSON.stringify({ amount: PIECE }), { status: 402, headers: { 'X-Cashu': String(PIECE) } }));
  const till = payments({ name: 'nutpub', store: mem, wallet: async () => wallet, pass: () => 'p1', live: () => true, tries: () => 3, now: () => 1_800_000_000_000, wait: (ms) => (ms >= 30_000 ? new Promise(() => {}) : Promise.resolve()), lock: (fn) => fn(), later() {}, unpaid() {}, late() {}, ask });
  w.next = async () => {
    try { const res = await till.pay({ what: 'piece', url: `/api/set/audio/${w.bought}`, most: PIECE, room: () => w.limit - w.count }); assert.ok(res.ok); w.count += PIECE + res.fee; return true; } catch (e) { if (e.code !== 'limit') throw e; return false; }
  };
  return Object.assign(w, { left: () => kept('nutpub', mem).length });
}
test('the count on the card is what was paid, the mint’s fee in it, at every ten seconds', async () => {
  for (const fee of [0, 1, 3]) {
    const w = sofa({ fee });
    for (let i = 1; i <= 12; i += 1) { assert.equal(await w.next(), true); assert.equal(w.count, 50_000 - w.balance); assert.equal(w.count, i * (PIECE + fee)); }
  }
});
test('it stops by itself at the limit and never goes over, whatever the limit: nothing taken, nothing left behind', async () => {
  for (const limit of [1, PIECE, PIECE + 1, 50, 100, LIMIT, 501, 1000]) {
    const w = sofa(); w.limit = limit; let n = 0;
    while (await w.next()) assert.ok((n += 1) < 200);
    assert.ok(w.count <= limit, `${w.count} of ${limit}`); assert.ok(w.count + PIECE + 1 > limit, `stopped early: ${w.count} of ${limit}`);
    assert.equal(w.balance, 50_000 - w.count); assert.equal(w.left(), 0);
    assert.equal(await w.next(), false); assert.equal(w.balance, 50_000 - w.count); // Play pressed again at the limit: still nothing
  }
});
test('Change raises it there and then, and lowers it too: the next ten seconds keep to it', async () => {
  const w = sofa(); w.limit = 50; while (await w.next());
  assert.equal(w.count, 44);
  w.limit = limitFrom('100'); while (await w.next());
  assert.equal(w.count, 99);
  w.limit = limitFrom('60'); assert.equal(await w.next(), false); assert.equal(w.count, 99);
});
test('live video, paid a minute at a time: the mint’s charge counts towards the limit too, never a sat over', () => {
  const js = page('client/viewer/player.js');
  assert.match(js, /what: rp \? 'replay' : 'minute'[^\n]*\.\.\.\(!rp && pays\(\) \? \{ room: \(\) => roomFor\(liveSpent\) \} : \{\}\)/);
  assert.match(js, /e\.code === 'limit'\) \{ if \(counted\(\)\) stop\('', false, 'limit'\); else stop\(T\.budget\(liveSpent \+ liveFees\)\); break; \}/); // the new page says it where the count is
});
test('the player keeps to it: the limit asked at every payment, the count and the balance drawn together, and no word of a limit on other gigs', () => {
  const js = page('client/viewer/player.js');
  assert.match(js, /what: 'piece'[^\n]*\.\.\.\(counted\(\) \? \{ room \} : \{\}\)/);
  assert.match(js, /addSpent\(paid\.sats \?\? piecePrice\);[^\n]*\n\s+if \(counted\(\)\) \{ liveFees \+= paid\.fee; feeKept\(\); \}/);
  assert.match(js, /meter\(\); walletIs\(have, true, most\); \/\/ both at once/);
  assert.match(js, /if \(e\.code === 'limit'\) \{ if \(await raised\(mine, startAt\)\) continue; break; \}/);
  assert.match(page('client/viewer.js'), /byMinute = byTheMinute\(\{ show, ticket: mine\.ticket, mod: seesFree\(\) \}\)/); // who that is: test/show-page.test.js
  assert.match(page('client/viewer.js'), /const seesFree = \(\) => !!\(MOD \|\| HOUSE\);/); // a mod, and the NutPub (np01)
});

// ---- Its words.
test('the count’s words: the price, what’s been spent, and where it stops', () => {
  const at = (more) => Object.values(countWords({ perMinute: 60, spent: 0, fees: 0, limit: LIMIT, ...more }));
  assert.deepEqual(at(), ['60 sats a minute', '0 so far', 'Stops by itself at 500', '0 sats so far']);
  assert.deepEqual(at({ spent: 1033, fees: 3, limit: 2000 }), ['60 sats a minute', '1,033 so far with fees', 'Stops by itself at 2,000', '1,033 sats so far']);
  // In pounds a few sats are part of a penny: never "£0.00 so far", which would be a charge the count doesn't show.
  const read = (n) => amount(n, 'gbp', 38_461.54);
  assert.deepEqual(at({ spent: 33, fees: 3, read, sats: false }), ['2.3p a minute', '1.3p so far with fees', 'Stops by itself at 19.2p', '1.3p so far']);
  assert.deepEqual([amount(5200, 'gbp', 38_461.54), amount(33, 'usd', 0), amount(33)], ['£2.00', '33', '33']);
});
test('a new limit is a whole number of sats, or nothing changes', () => {
  assert.deepEqual(['500', ' 1,000 ', '2 000', String(MOST)].map(limitFrom), [500, 1000, 2000, MOST]);
  assert.deepEqual(['', '0', '-5', 'lots', '1e9', String(MOST + 1), null, undefined].map(limitFrom), Array(8).fill(null));
});

// ---- The goal.
let k; beforeEach(() => { k = kit({}); }); afterEach(() => { k = null; });
const pay = (n, from = 0) => k.on(async () => { for (let i = from; i < from + n; i += 1) await run('INSERT INTO paid (pass, piece, sats, at) VALUES (?, ?, ?, ?)', 'p1', i, PIECE, 'now'); });
test('a whole minute paid for fills the line, once: five times ten seconds nothing, the sixth a minute, and no more until the twelfth', async () => {
  await k.on(() => setlist(k.env, 'byminute'));
  const seen = [await k.on(demoTipped)];
  for (let i = 0; i < 13; i += 1) { await pay(1, i); seen.push(await k.on(demoTipped)); }
  const m = G.minute;
  assert.deepEqual(seen, [0, 0, 0, 0, 0, 0, m, m, m, m, m, m, 2 * m, 2 * m]);
  // Opened again: from nothing, and what was paid before doesn't come back.
  await k.on(showAfresh); assert.equal(await k.on(demoTipped), 0);
  await pay(5, 13); assert.equal(await k.on(demoTipped), 0); await pay(1, 18); assert.equal(await k.on(demoTipped), m);
});
test('a gig that isn’t one by the minute counts its tips and nothing else', async () => {
  await k.on(() => setlist(k.env, 'ficklepickle')); await pay(12);
  assert.equal(await k.on(demoTipped), 0);
});
test('the crowd waits for the visitor, and the one pint runs over before the song ends, with no tip at all', async () => {
  await k.on(() => setlist(k.env, 'byminute')); await k.on(showAfresh);
  const goal = G.show.goals[0].at; const at = {};
  assert.equal(G.show.goals.length, 1);
  for (let i = 0; i < G.cues.length; i += 1) { await k.on(() => cue(i)); at[G.cues[i].after] = await k.on(demoTipped); }
  assert.ok(at[166] < goal, JSON.stringify(at)); assert.ok(at[226] >= goal);
  assert.ok(G.cues.at(-1).after < 327); // the song's length
  // Meanwhile it's theirs to fill: a £5 tip and a minute's watching make it run over, and the minutes alone don't in the first three.
  assert.ok(at[45] + G.minute + 5 * DEMO_POUND >= goal, JSON.stringify(at)); assert.ok(at[45] + 3 * G.minute < goal);
});

// ---- The demo.
test('/try/frankie: its own gig, nothing to buy first, ready to be paid with nobody at Cellar; practice gig 2 stays as it is', async () => {
  assert.deepEqual([tryAt('frankie'), tryAt('byminute'), tryAt('longy'), tryAt('bakers')], ['byminute', null, null, 'bakers']);
  assert.match(page('public/try.html'), new RegExp(`\\{ frankie: '${TRY_AT.frankie}' \\}`)); assert.ok(page('public/try.html').includes(`'${FAN_DEMOS.byminute}'`));
  assert.equal((await k.raw('GET', '/try/frankie', {}, null, 'front')).status, 200);
  await k.on(() => setlist(k.env, 'byminute', { only: true }));
  assert.ok(await k.on(() => kv.get('artistKey', null)));
  const { show, demo } = await k.call('GET', '/api/show');
  assert.deepEqual([demo, show.stream.mode, show.stream.perMinute, !!show.ticket?.on], ['byminute', 'pay', 60, false]);
  assert.ok(!TRY.includes('frankie') && GIGS_FOR_TEST.frankie.show.set === 'frankie-3' && !GIGS_FOR_TEST.frankie.minute);
});
test('one picture, one gig: his is on no other, and it’s the one on his phones', () => {
  const his = Object.values(G.photos);
  for (const [name, g] of Object.entries(GIGS_FOR_TEST)) if (name !== 'byminute') for (const p of Object.values(g.photos || {})) assert.ok(!his.includes(p), `${name}: ${p}`);
  assert.deepEqual([...new Set(his)], [SHOW_WIDE.photo]);
});
test('his phones’ words are short, and say no how', () => {
  assert.deepEqual(DEMO_WORDS.byMinute, ['chat with fans, paid by the minute', 'sats a minute', 'See your night']);
  assert.deepEqual(DEMO_WORDS.mod, ['Chat mods', 'moderate chat, pin messages']);
});
test('his page, in its phone, has the offer on paper; a real gig’s page never does', () => {
  assert.match(page('client/ticketpage.js'), /if \(info\.demo && v === 'none'\) import\('\.\/ticketpage\/sofa\.js'\)/);
  assert.match(page('client/ticketpage.js'), /by the minute, on this page\.`/); // what a real one says, as before
});
test('the mod’s phone shows only what a mod has: the pin, Quiet and ×, and a word to the chat', () => {
  const mod = page('public/mod.html') + page('client/mod.js');
  for (const words of [MOD_STILL.quiet, MOD_STILL.change, MOD_STILL.send, MOD_STILL.box]) assert.ok(mod.includes(words), words);
  assert.ok(MOD_STILL.pin.length <= 140 && MOD_STILL.chat.every(([, text]) => text.length <= 120)); // what the server takes
  assert.equal(MOD_STILL.chat.filter(([, , , kind]) => kind === 'quiet').length, 1);
  const { name } = G.cues.find((c) => c.mod).mod; // the same mod as in the show's own chat
  assert.deepEqual(SHOW_WIDE.chat, MOD_STILL.chat.filter(([, , , kind]) => kind !== 'quiet')); // one night, one chat: only what the mod takes out is missing
  assert.ok(SHOW_WIDE.pin === MOD_STILL.pin && G.pin === MOD_STILL.pin); // and one pinned message, in the demo's own show too
  assert.deepEqual([MOD_STILL.who, MOD_STILL.chat.find(([, , , kind]) => kind === 'mod')[0]], [name, name]);
});

// ---- Move my sats.
function out(sats = DEMO_WALLET, mem = store()) {
  const w = { balance: sats, made: 0, notes: new Map(), off: false };
  const net = async () => { await null; if (w.off) throw new Error('no signal'); };
  const wallet = {
    balance: async () => w.balance,
    takeHome: async () => { await net(); if (!w.balance) return null; const n = { amount: w.balance, token: `cashuB${(w.made += 1)}` }; w.notes.set(n.token, n.amount); w.balance = 0; return n; },
    landed: async (t) => { await net(); return !w.notes.has(t); },
    receive: async (t) => { await net(); if (!w.notes.has(t)) throw new Error('That note was already spent.'); w.balance += w.notes.get(t); w.notes.delete(t); },
  };
  return Object.assign(w, { mem, open: () => moveOut({ wallet, key: 'nutpub-note-home', store: mem }), take: () => w.notes.clear() }); // take: Cashu.me has it
}
test('Move my sats empties the wallet once: pressed twice it’s the same note, and it’s said once when it lands', async () => {
  const w = out(); const m = w.open();
  const [a, b] = await Promise.all([m.out(), m.out()]); assert.equal(a.token, b.token);
  assert.deepEqual([a.amount, w.balance, w.made, w.notes.size], [DEMO_WALLET, 0, 1, 1]);
  assert.equal((await m.out()).token, a.token); assert.equal(w.made, 1);
  assert.equal(await m.taken(), 0); assert.ok(m.note);
  w.take(); assert.deepEqual(await Promise.all([m.taken(), m.taken()]).then((x) => x.sort()), [0, DEMO_WALLET]);
  assert.deepEqual([m.note, await m.taken(), w.mem.length, await m.out()], [null, 0, 0, null]);
});
test('a note nobody took is still theirs: there after a reload, and back in the wallet before another is made', async () => {
  const w = out(1000); const first = await w.open().out();
  const again = w.open(); assert.equal(again.note.token, first.token);
  w.balance = 500; const n = await again.out(); assert.deepEqual([n.amount, w.balance, w.notes.size], [1500, 0, 1]);
  w.take(); w.balance = 70; assert.equal((await again.out()).amount, 70); // the last one had landed: only what's here now
});
test('sats a wallet wouldn’t take, pasted back here, are in this wallet again: never said to be in their own', async () => {
  const w = out(1000); const m = w.open(); const { token } = await m.out();
  const slow = async () => { w.balance += w.notes.get(token); w.notes.delete(token); await new Promise((r) => setTimeout(r, 5)); return { sats: 1000 }; };
  const [r, said] = await Promise.all([m.back(` cashu:${token}\n`, slow), m.taken()]);
  assert.deepEqual([r.sats, said, m.note, await m.taken(), w.balance, w.mem.length], [1000, 0, null, 0, 1000, 0]);
  await m.out(); const other = await m.back('cashuBsomebodyelses', async () => ({ sats: 5 })); assert.equal(other.sats, 5); assert.ok(m.note); // not the one on its way
  const no = await m.back(m.note.token, async () => ({ no: 'signal' })); assert.equal(no.no, 'signal'); assert.ok(m.note); // still theirs
  await assert.rejects(m.back(m.note.token, async () => { throw new Error('no signal'); })); w.take(); assert.equal(await m.taken(), 1000);
  assert.match(page('client/viewer/watch.js'), /paste: \(text\) => \(out \? out\.back\(text, \(\) => wallet\.paste\(text\)\) : wallet\.paste\(text\)\)/);
  assert.match(page('client/viewer/adding.js'), /await during\(paste_\(text\)/);
});
test('no signal: nothing is lost and nothing is said to have landed', async () => {
  const w = out(1000); const m = w.open(); w.off = true;
  await assert.rejects(m.out(), /no signal/); assert.deepEqual([w.balance, m.note], [1000, null]);
  w.off = false; await m.out(); w.off = true; assert.equal(await m.taken(), 0); assert.ok(m.note);
});
test('the note goes after the # of its address, which no server is sent, and Back to Demo never drops it', () => {
  assert.match(CASHU_ME, /^https:\/\/[^#]+\/#token=$/);
  assert.ok(!DEMO_KEYS.some((x) => x.startsWith('nutpub-note')));
  assert.match(page('client/viewer/watch.js'), /key: `nutpub-note\$\{KEEP\}`/);
});
