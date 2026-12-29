// Tips for the chat (session as01c): the artist sets some aside, paid once and locked to their own key like any tip; they, their
// producer or the main mod leave them; each fan takes one a time and it's a tip to the artist. What nobody takes goes back to
// the artist. Whatever happens at once, every one of them ends up the artist's, once. Run: npm test
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { getDecodedToken } from '@cashu/cashu-ts';
import { kit, people, gig, day, PEOPLE as P, PASS, STAGE } from './stage-kit.js';
import { mint, artist, KEYSET } from './mint-kit.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { kv, run, one, all } from '../server/db.js';
import { currentShow, clearGig, gigOver } from '../server/shows.js';
import { closeNights, gigLine } from '../server/closing.js';
import { giftsBack } from '../server/gifts.js';
import { slipLines } from '../client/night/slip.js';

let k, m;
beforeEach(() => { k = kit(); m = mint(); globalThis.fetch = m.fetch; console.log = () => {}; });
const MODE = { stream: { mode: 'free' }, date: day(0) };
const open = async (over = {}, stage = 'on') => {
  await k.on(async () => { await people(gig({ ...MODE, ...over })); await run('DELETE FROM locked'); await kv.set('stage', stage); await kv.set('nightStart', new Date(Date.now() - 1000).toISOString()); });
  assert.equal((await k.call('PUT', '/api/admin/artist-key', P.artist, { pubkey: artist })).status, 200);
};
const PAY = '/api/admin/gifts/pay';
const pay = (token = m.pay(210), more = {}) => k.call('GET', PAY, { ...P.artist, 'X-Cashu': token, 'X-Kept': '1', ...more });
const aside = async (n, more) => { for (let i = 0; i < n; i += 1) assert.equal((await pay(undefined, more)).status, 200); };
const has = (who = P.artist) => k.call('GET', '/api/admin/gifts', who);
const leave = (n, who = P.artist) => k.call('POST', '/api/admin/gifts/leave', who, { n });
const back = () => k.call('POST', '/api/admin/gifts/back', P.artist);
const fan = async () => (await k.call('POST', '/api/pass')).pass;
const tick = (pass) => k.call('GET', '/api/tick?after=0', { 'X-Pass': pass });
const take = (pass, round, text = '') => k.call('POST', '/api/gift', { 'X-Pass': pass }, { round, text });
const kinds = () => k.on(async () => Object.fromEntries((await all('SELECT kind, COUNT(*) AS n FROM locked GROUP BY kind')).map((r) => [r.kind, r.n])));
const takings = () => k.call('GET', '/api/admin/takings', P.artist);
const waiting = async () => (await k.call('GET', '/api/admin/locked', P.artist)).waiting;

// ---- Set aside.
test('set aside: a price of its own, locked to the artist for good, and marked as theirs', async () => {
  await open();
  const ask = await k.call('GET', PAY, P.artist);
  assert.deepEqual([ask.status, ask.amount], [402, 210]);
  await aside(3, { 'X-Mint-Fee': '1' });
  const s = await has(); assert.deepEqual([s.aside, s.left, s.on], [3, 0, 'Longy']);
  for (const r of await k.on(() => all('SELECT * FROM locked'))) {
    assert.deepEqual([r.kind, r.gift, r.sats, r.pubkey, r.fee], ['aside', 'artist', 210, artist, 1]);
    for (const p of getDecodedToken(r.token, [KEYSET]).proofs) {
      const [kind, { data, tags }] = JSON.parse(p.secret);
      assert.deepEqual([kind, data, tags], ['P2PK', artist, [['sigflag', 'SIG_INPUTS']]], 'the ordinary tip’s lock: no end, nobody else’s key');
    }
  }
});
test('locked to somebody else’s key: refused, at the artist’s gig and at anybody’s', async () => {
  await open();
  const other = Buffer.from(secp256k1.getPublicKey(secp256k1.utils.randomSecretKey(), true)).toString('hex');
  const no = await pay(m.pay(210, other));
  assert.deepEqual([no.status, no.error], [400, 'wrong_lock']);
  // And one set aside for this artist, brought to another's gig.
  const mine = m.pay(210), there = kit(); globalThis.fetch = m.fetch;
  await there.on(async () => { await people(gig({ ...MODE, artist: 'Frankie' })); await kv.set('stage', 'on'); });
  await there.call('PUT', '/api/admin/artist-key', P.artist, { pubkey: other });
  assert.equal((await there.call('GET', PAY, { ...P.artist, 'X-Cashu': mine, 'X-Kept': '1' })).error, 'wrong_lock');
  assert.equal((await pay(mine)).status, 200, 'it’s still good where it belongs');
});
test('the same payment sent again is one tip set aside, not two', async () => {
  await open();
  const t = m.pay(210);
  const out = await Promise.all([pay(t), pay(t), pay(t)]);
  assert.deepEqual(out.map((r) => r.status).sort(), [200, 400, 400]); assert.ok(out.every((r) => r.status === 200 || r.error === 'reused'));
  assert.equal((await has()).aside, 1);
});
test('fifty at most at a time; one already paid is never refused', async () => {
  await open(); await aside(1);
  await k.on(async () => { for (let i = 0; i < 49; i += 1) await run("INSERT INTO locked (token, sats, kind, pubkey, at, gift) VALUES (?, 210, 'aside', ?, ?, 'artist')", `t${i}`, artist, new Date().toISOString()); });
  assert.equal((await k.call('GET', PAY, P.artist)).error, 'enough');
  assert.equal((await pay()).status, 200);
});
test('until they’re left they’re nowhere on Takings, in the goal or among what’s waiting', async () => {
  await open(); await aside(5);
  const t = await takings();
  assert.equal(t.locked.tip.count, 0); assert.equal(t.line.sats, 0); assert.equal(t.locked.own, undefined); assert.equal(t.locked.aside, undefined);
  assert.deepEqual(await waiting(), []);
  assert.equal((await tick(await fan())).tipped, 0);
  await leave(5);
  assert.deepEqual(await waiting(), []); assert.equal((await takings()).line.sats, 0);
});

// ---- Left.
test('the artist, their producer and the main mod can leave them; a helper mod, a fan and a stranger can’t', async () => {
  await open(); await aside(15);
  const mod = (who, n = 5) => k.call('POST', '/api/mod/gifts/leave', who, { n });
  for (const who of [P.fan, P.stranger, P.helper, P.bar]) { assert.equal((await leave(5, who)).status >= 401, true); assert.equal((await mod(who)).error, 'not_mod'); }
  for (const who of [P.mod, P.nostrMod]) { assert.equal((await mod(who)).error, 'not_main'); assert.equal((await k.call('GET', '/api/mod/chat', who)).gifts, undefined, 'a helper mod isn’t shown them'); }
  assert.equal((await has()).left, 0);
  assert.equal((await k.call('GET', '/api/mod/chat', P.mainMod)).gifts.aside, 15);
  assert.equal((await mod(P.mainMod)).gifts.left, 5);
  const end = async () => { const { gift } = await tick(await fan()); for (let i = 0; i < 5; i += 1) await take(await fan(), gift.round); };
  await end(); assert.equal((await leave(5, P.producer)).left, 5); await end(); assert.equal((await leave(5)).left, 5);
});
test('five to twenty, in fives, and never more than were set aside', async () => {
  await open(); await aside(10);
  for (const n of [0, 4, 7, 21, 25, -5, 5.5, '5; DROP', null]) assert.equal((await leave(n)).error, 'how_many', String(n));
  assert.equal((await leave(15)).error, 'too_many'); assert.equal((await has()).aside, 10);
  const s = await leave(10); assert.deepEqual([s.status, s.aside, s.left, s.of], [200, 0, 10, 10]);
  assert.equal((await leave(5)).error, 'already');
});
test('two people press Leave at once: one lot is left, never the same ones twice', async () => {
  await open(); await aside(20);
  const out = await Promise.all([leave(10), leave(10, P.producer), k.call('POST', '/api/mod/gifts/leave', P.mainMod, { n: 10 }), leave(10)]);
  assert.equal(out.filter((r) => r.status === 200).length, 1);
  assert.ok(out.filter((r) => r.status !== 200).every((r) => r.error === 'already'));
  const s = await has(); assert.deepEqual([s.aside, s.left, s.of], [10, 10, 10]);
  assert.equal(await k.on(async () => (await one('SELECT COUNT(*) AS n FROM messages WHERE gift IS NOT NULL AND sats = 0')).n), 1, 'said once in the chat');
});
test('taken back while somebody presses Leave: each one is left or back, never both, never neither', async () => {
  for (let i = 0; i < 12; i += 1) {
    await open(); await aside(10);
    const both = [() => leave(5), back]; if (i % 2) both.reverse();
    await Promise.all(both.map((f) => f()));
    const s = await has(), n = await kinds();
    assert.equal((n.aside || 0) + (n.left || 0) + (n.back || 0), 10);
    assert.deepEqual([n.back || 0, n.left || 0], s.left ? [5, 5] : [10, 0]);
    assert.equal((await waiting()).length, n.back || 0);
  }
});
test('not before the day, not once it’s over, and not at a gig that’s off', async () => {
  await open({ date: day(3) }, 'doors'); await aside(5); assert.equal((await leave(5)).error, 'not_yet');
  await open({}, 'doors'); await aside(5); assert.equal((await leave(5)).status, 200, 'the day itself, before it starts');
  await open(); await aside(5); await k.on(() => kv.set('stage', 'closed')); assert.equal((await leave(5)).error, 'over');
  await open(); await aside(5); await k.on(() => kv.set('called', { state: 'cancelled', was: day(0), at: new Date().toISOString() })); assert.equal((await leave(5)).error, 'over');
  assert.equal((await k.call('GET', PAY, P.artist)).error, 'over', 'and none is asked for');
});

// ---- Taken.
test('a fan’s bar: there while some are left, gone once they’ve had one, and it’s a tip to the artist', async () => {
  await open(); await aside(5); const a = await fan(), b = await fan();
  assert.equal((await tick(a)).gift, undefined);
  await leave(5);
  const { gift } = await tick(a); assert.deepEqual([gift.on, gift.sats, /^[0-9a-f]{16}$/.test(gift.round)], ['Longy', 210, true]);
  assert.equal((await k.call('GET', '/api/tick?after=0', {})).gift, undefined, 'nobody without a pass');
  const r = await take(a, gift.round, 'Cheers Longy'); assert.deepEqual([r.status, r.tipped], [200, 210]);
  const now = await tick(a); assert.equal(now.gift, undefined); assert.ok((await tick(b)).gift);
  assert.equal(now.tipped, 210, 'the goal moves');
  assert.deepEqual(now.messages.map((x) => [x.who, x.sats, x.gift, x.text, !!x.mod]), [['Longy', 0, 'Longy', '5 tips for the chat, 210 sats each', true], [`guest ${a.slice(0, 4)}`, 210, 'Longy', 'Cheers Longy', false]]);
  assert.equal((await has()).left, 4);
});
test('one a fan each time, however it’s pressed: twice, in two tabs, after a reload; the goal moves once', async () => {
  await open(); await aside(10); await leave(5); const a = await fan(); const { round } = (await tick(a)).gift;
  const out = await Promise.all([take(a, round), take(a, round), take(a, round, 'again')]);
  assert.ok(out.every((r) => r.status === 200 && r.tipped === 210)); assert.equal(out.filter((r) => !r.again).length, 1);
  assert.equal((await take(a, round)).again, true, 'a reload');
  const t = await tick(a); assert.equal(t.tipped, 210); assert.equal(t.messages.filter((x) => x.sats).length, 1); assert.equal((await has()).left, 4);
  for (let i = 0; i < 4; i += 1) await take(await fan(), round);
  await leave(5); const next = (await tick(a)).gift; assert.ok(next && next.round !== round, 'and one the next time');
  assert.equal((await take(a, next.round)).tipped, 210); assert.equal((await tick(a)).tipped, 6 * 210);
});
test('many fans after the last ones: as many as were left get one, the rest are told, and nothing is made up', async () => {
  await open(); await aside(5); await leave(5); const fans = []; for (let i = 0; i < 12; i += 1) fans.push(await fan());
  const { round } = (await tick(fans[0])).gift;
  const out = await Promise.all(fans.map((f) => take(f, round)));
  assert.equal(out.filter((r) => r.status === 200).length, 5); assert.ok(out.filter((r) => r.status !== 200).every((r) => r.status === 410 && r.error === 'gone'));
  assert.deepEqual(await kinds(), { tip: 5 }); assert.equal((await tick(fans[0])).tipped, 1050);
  assert.equal(await k.on(async () => new Set((await all('SELECT token FROM locked')).map((r) => r.token)).size), 5);
  assert.equal((await tick(await fan())).gift, undefined);
});
test('words with it are checked as any fan’s are, and nothing is taken when they’re refused', async () => {
  await open({ tipWords: true }); await aside(5); await leave(5); const a = await fan(); const { round } = (await tick(a)).gift;
  assert.equal((await take(a, round, 'buy at spam.com')).error, 'no_links');
  await k.on(() => kv.set('chatWords', ['plonker'])); assert.equal((await take(a, round, 'you plonker')).error, 'not_welcome');
  assert.equal((await has()).left, 5); assert.equal((await take(a, round, 'lovely')).status, 200, 'and it opens the comment box, as a tip does');
  for (const bad of ['', null, 'x', '0'.repeat(16), { a: 1 }]) assert.equal((await take(await fan(), bad)).error, 'gone');
  assert.equal((await k.call('POST', '/api/gift', {}, { round })).status, 403);
});
test('comments off: the tips show without words, and so does the line that says they’re there', async () => {
  await open({ comments: false }); await aside(5); await leave(5); const a = await fan(); await take(a, (await tick(a)).gift.round, 'hello');
  assert.deepEqual((await tick(a)).messages.map((x) => [x.sats, x.text]), [[0, '5 tips for the chat, 210 sats each'], [210, '']]);
});
test('a fan isn’t among the biggest tippers for a tip that was a gift', async () => {
  await open(); await aside(5); await leave(5); const a = await fan(); await take(a, (await tick(a)).gift.round);
  assert.deepEqual((await k.call('GET', '/api/tick?after=0&top=1', { 'X-Pass': a })).top, []);
});

// ---- Back again.
test('what nobody takes goes back when the show ends, once, and never before', async () => {
  await open(); await aside(15); await leave(10); const a = await fan(); const { round } = (await tick(a)).gift; await take(a, round);
  await takings(); await waiting(); await k.on(() => closeNights());
  assert.deepEqual(await kinds(), { aside: 5, left: 9, tip: 1 }, 'still on');
  assert.equal((await back()).status, 200); assert.deepEqual(await kinds(), { back: 5, left: 9, tip: 1 }, 'only those not left yet');
  assert.equal((await has()).over, false);
  await k.on(() => kv.set('stage', 'closed'));
  { const s = await has(); assert.deepEqual([s.over, s.aside + s.left], [true, 9], 'Show Time says they’re back, not left'); }
  assert.equal((await take(await fan(), round)).error, 'gone');
  await Promise.all([takings(), waiting(), takings()]);
  assert.deepEqual(await kinds(), { back: 14, tip: 1 });
  assert.equal((await waiting()).length, 15); assert.equal(new Set((await waiting()).map((w) => w.token)).size, 15);
  await k.on(() => giftsBack()); assert.deepEqual(await kinds(), { back: 14, tip: 1 });
});
test('End night pressed by mistake and opened again: they’re still there to take', async () => {
  await open(); await aside(5); await leave(5); const a = await fan(); const { round } = (await tick(a)).gift;
  await k.call('POST', '/api/admin/stage', P.artist, { stage: 'closed' }); assert.equal((await tick(a)).gift, undefined);
  await k.call('POST', '/api/admin/stage', P.artist, { stage: 'on' }); assert.equal((await take(a, round)).tipped, 210);
});
test('Finish gig, or the clean-up a night later, gives them back too: none is stuck or lost', async () => {
  await open(); await aside(10); await leave(5); await k.on(async () => { await kv.set('stage', 'closed'); await clearGig(); });
  assert.deepEqual(await kinds(), { back: 10 }); assert.equal((await waiting()).length, 10);
  await open(); await aside(5); await k.on(async () => { const { show } = await currentShow(); await run("UPDATE shows SET settings = ? WHERE id = 'current'", JSON.stringify({ ...show, date: day(-1) })); assert.equal(await gigOver(await currentShow()), true); await closeNights(); });
  assert.deepEqual(await kinds(), { back: 5 });
});

// ---- Takings.
test('Takings: a tile of its own that adds up, no 10% of it, and new tips counted apart', async () => {
  await open(); await aside(20, { 'X-Mint-Fee': '1' }); await leave(5); const a = await fan(); await take(a, (await tick(a)).gift.round);
  await k.call('GET', '/api/tip/1000', { 'X-Pass': a, 'X-Cashu': m.pay(1000) });
  await k.on(() => kv.set('stage', 'closed'));
  const t = await takings(), { line } = t;
  assert.deepEqual([t.locked.tip.waiting, t.locked.tip.count, t.locked.own.waiting], [1000, 1, 4200]);
  assert.deepEqual([line.tips, line.tipsN, line.own, line.ownFee, line.sats], [1000, 1, 4200, 20, 5200]);
  const slip = slipLines(line), find = (w) => slip.find((l) => Array.isArray(l) && l[0].includes(w))?.[1];
  assert.equal(find('NutPub’s 10%') ?? find("NutPub's 10%"), '(100)', 'of the new money only');
  assert.equal(find('YOURS'), '5,200 sats'); assert.equal(find('back again'), '4,200'); assert.equal(find('Set aside'), '(4,200)'); assert.equal(find('Mint transaction fee'), '(20)');
});
test('set aside and back again, and nothing else: it comes to nothing, but for the mint’s charge', async () => {
  await open(); await aside(10, { 'X-Mint-Fee': '1' }); await back();
  const { line } = await takings(); const num = (s) => Number(String(s).replace(/[^\d()]/g, '').replace(/^\((\d+)\)$/, '-$1'));
  const rows = slipLines(line).filter((l) => Array.isArray(l) && /back again|Set aside|Mint transaction fee/.test(l[0])).map((l) => num(l[1]));
  assert.deepEqual(rows, [2100, -2100, -10]);
  await k.on(async () => { await kv.set('stage', 'closed'); await clearGig(); assert.deepEqual(await kv.get('gigs', []), [], 'and a night when nothing happened keeps no line'); });
});
test('a gig with none of them reads as it always did', async () => {
  await open(); const { line, locked } = await takings();
  assert.equal('own' in line, false); assert.equal(locked.own, undefined); assert.equal(slipLines(line).some((l) => /own tips|Set aside/.test(String(l[0]))), false);
});
test('a thousand presses in any order: every tip set aside is in one place, and no fan has two of a time', async () => {
  let seed = 7; const r = (n) => { seed = (seed * 16807) % 2147483647; return seed % n; };
  await open(); const fans = []; for (let i = 0; i < 8; i += 1) fans.push(await fan());
  let paid = 0; let stage = 'on';
  for (let i = 0; i < 60; i += 1) {
    const jobs = [];
    for (let j = 0; j < 12; j += 1) jobs.push([() => (paid < 40 ? (paid += 1, pay()) : null), () => leave(5 * (1 + r(3)), [P.artist, P.producer][r(2)]), back, async () => { const f = fans[r(8)], g = (await tick(f)).gift; return g && take(f, g.round); }, takings][[0, 0, 1, 3, 3, 3, 3, 4, 3, 1, 3, r(20) ? 3 : 2][r(12)]]());
    await Promise.all(jobs);
    if (!r(9)) { stage = stage === 'on' ? 'closed' : 'on'; await k.on(() => kv.set('stage', stage)); }
    const n = await kinds(); assert.equal(Object.values(n).reduce((a, b) => a + b, 0), (await k.on(() => one('SELECT COUNT(*) AS n FROM locked'))).n);
    assert.ok(await k.on(async () => !(await one('SELECT round, pass FROM gift_takers GROUP BY round, pass HAVING COUNT(*) > 1')) && !(await one('SELECT locked FROM gift_takers GROUP BY locked HAVING COUNT(*) > 1'))));
    assert.equal((await k.on(() => one("SELECT COUNT(*) AS n FROM messages WHERE sats = 210"))).n, n.tip || 0);
    assert.ok((await k.on(() => all("SELECT DISTINCT round FROM locked WHERE kind = 'left'"))).length <= 1);
  }
  await k.on(() => kv.set('stage', 'closed')); await takings();
  const n = await kinds(); assert.equal((n.tip || 0) + (n.back || 0), paid); assert.equal((await waiting()).length, paid);
});
