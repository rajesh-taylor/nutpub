// Add sats, pressed (fz01a): the card itself (client/viewer/adding.js), the real wallet and a mint of our own. What's on the card is what's
// asked for, what's paid is in the wallet once, whatever happens to the signal, the tab or the mint. Random evenings keep their seed:
// SEED=<n> runs one again, EVENINGS=<n> for more. In real browsers: scripts/evenings.js. Run: npm test
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { PaymentRequest } from '@cashu/cashu-ts';
import { browser, hurry, calm, nap, until } from './evening-kit.js';
import { page, dice } from './page-kit.js';
import { MINT, artist } from './mint-kit.js';
import { costOf, restOf, toTheEnd, minutesLeft, lowAt } from '../client/topping.js';

console.info = () => {};
let world;
beforeEach(() => { world = null; });
afterEach(() => { for (const t of world?.tabs || []) if (!t.dead) t.close(); calm(); });
const { adder } = await import('../client/viewer/adding.js');
const lock = (sats) => new PaymentRequest([], `p${Math.random()}`, sats, 'sat', [MINT], undefined, true, { kind: 'P2PK', data: artist, tags: [] }).toEncodedCreqA();

// One tab's own card, as watch.js wires it. night: { per, ends, whole, toward, live, minutes }.
async function card(b, pg, night, { phone = false, test: testMint = true } = {}) {
  const t = await b.tab({ have: null, charge: 0, told: [], heard: night.live });
  t.player = pg.add('div', 'player'); t.under = pg.add('div', 'under');
  const once = () => (t.heard ? night.per : Math.ceil(night.per / 6)); const cost = () => costOf(night.per, t.charge, t.heard);
  const rest = () => (night.whole ? restOf(Math.max(0, night.whole - night.toward), once(), t.charge) : Infinity);
  t.see = () => t.run(async () => { const w = await t.opening; t.have = await w.balance(); t.ad.draw(); });
  const ready = (fn) => (...a) => t.opening.then((w) => w[fn](...a));
  t.ad = t.run(() => adder({ player: t.player, under: t.under, eye: '#102030', wallet: { topup: ready('topup'), topupDone: ready('topupDone'), paste: ready('paste') }, minutes: () => night.minutes && rest() > (t.have || 0),
    test: testMint, mint: MINT, rate: () => `${night.per} sats a minute`, cost, most: () => rest() - (t.have || 0), fees: () => !!t.charge, cash: (x) => `£${(x / 2000).toFixed(2)}`,
    toEnd: () => toTheEnd({ now: Date.now(), ends: night.ends, left: minutesLeft(t.have || 0, cost()) }), left: () => (t.have !== null && night.minutes && lowAt(t.have, cost()) && t.have ? minutesLeft(t.have, cost()) : null),
    phone: () => phone, inTab: () => {}, landed: (sats, was) => { t.told.push({ sats, was }); return t.see(); } }));
  t.run(async () => { const w = await t.opening; t.charge = await w.charge(); w.on('proofs:saved', () => t.see()); await t.see(); }).catch(() => {});
  t.box = () => t.player.querySelector('.adds') || t.player.querySelector('.small') || t.under.querySelector('.adds');
  // What the card says: the sats, and the invoice behind it.
  t.says = () => { const box = t.box(); if (!box || box.inert) return null;
    const words = (box.querySelector('.ad-worth') || box.querySelector('small'))?.textContent || ''; const big = box.querySelector('.ad-num b')?.textContent || box.querySelector('.os-keys b')?.textContent || '';
    return { sats: Number((words.match(/([\d,]+) sats/) || big.match(/([\d,]+)/) || [])[1]?.replace(/,/g, '')) };
  };
  t.asks = () => { const href = [...(t.box()?.querySelectorAll('a') || [])].map((a) => a.href).find(Boolean); const q = href && [...b.m.invoices.values()].find((x) => href === `lightning:${x.request}`); return q || null; };
  return t;
}
// The test mint pays what's put in by a press itself, once it's asked about it.
const selfPaying = (m) => { const was = m.fetch; m.fetch = (u, o) => { const id = /quote\/bolt11\/(\w+)$/.exec(String(u?.url || u))?.[1]; const q = id && m.invoices.get(id); if (q) m.scan(q.request); return was(u, o); }; };

test('opened before the page knows what a minute costs: the amount, its invoice and what’s put in all follow', async () => {
  for (const testMint of [true, false]) {
    const pg = page(); const b = world = browser({ set: { ppk: 100 } }); if (testMint) selfPaying(b.m); hurry();
    const night = { per: 150, ends: null, whole: 300, toward: 0, live: false, minutes: true };
    const t = await card(b, pg, night, { test: testMint }); await until(() => t.charge); await t.see();
    t.run(() => t.ad.open()); assert.equal(t.says().sats, 312); assert.ok(await until(() => t.asks()?.amount === 312));
    t.heard = true; await t.see(); // it has heard the stream is live: one payment a minute, not one every ten seconds
    assert.equal(t.says().sats, 302, 'shown'); assert.ok(await until(() => t.asks()?.amount === 302), 'the invoice');
    if (testMint) t.run(() => t.box().querySelector('.primary').press()); else b.m.scan(t.asks().request);
    assert.ok(await until(() => t.told.length)); assert.equal(t.told[0].sats, 302); assert.equal((await b.coins()).sats, 302);
    t.close(); calm();
  }
});

// The QR fades on a press and comes back with the amount's own invoice. Found by the weekly check's first try, 1 Jan: an older one came back under a newer
// amount, and pressed back to where it was, none came back at all.
test('the QR on show is always the amount’s own: + pressed as one turns in, + then −, and the same key twice', async () => {
  for (const phone of [false, true]) for (const testMint of [true, false]) {
    const at = `${phone ? 'a phone' : 'a laptop'}, ${testMint ? 'the test mint' : 'a real one'}`;
    const pg = page(); const b = world = browser({ set: { ppk: 100 } }); hurry();
    const t = await card(b, pg, { per: 150, ends: Date.now() + 60 * 60_000, whole: 0, toward: 0, live: true, minutes: true }, { phone, test: testMint }); await until(() => t.charge); await t.see();
    t.run(() => t.ad.open()); const key = (x) => t.run(() => [...t.box().querySelectorAll('button')].find((e) => e.textContent.startsWith(x)).press());
    const faded = () => !!t.box().querySelector('.turning'); const links = () => [...t.box().querySelectorAll('a')].map((a) => a.href); // the QR's, and on a phone Open my wallet
    const same = () => t.asks()?.amount === t.says().sats && !faded() && links().every((x) => x === `lightning:${t.asks().request}`);
    assert.ok(await until(same), `${at}: opened`);
    key('To the end'); assert.ok(await until(same, 1500), `${at}: To the end again: the QR comes back`);
    key('Custom'); assert.ok(await until(same, 1500), `${at}: Custom`);
    key('+'); key('−'); assert.ok(await until(same, 1500), `${at}: + then −: the QR comes back`);
    key('+'); assert.ok(await until(() => t.asks()?.amount === t.says().sats), `${at}: + and its own invoice`); // it's turning in now
    b.m.slow = 400; key('+'); let wrong = 0; for (const end = Date.now() + 600; Date.now() < end; await nap(5)) if (!faded() && t.asks() && t.asks().amount !== t.says().sats) wrong += 1;
    assert.equal(wrong, 0, `${at}: + as it turns in: an older QR under the newer amount, ${wrong} looks`); b.m.slow = 0; assert.ok(await until(same, 1500), `${at}: and then its own`);
    t.close(); calm();
  }
});

// ---- Random evenings. The presses: Add sats (the card's, the low one, Play with nothing to pay with, a tip's or the replay's own amount), again to shut it, To the end, Custom,
// minus, plus, Add test sats, the QR scanned (the one on show, an older one, one that has run out), Open my wallet, Copy, Paste sats and its box, ✕; back from the wallet app.
// Around them: no signal, answers lost, the mint slow or down, minutes paid for, the stream heard of late, tabs opened, closed and reloaded, time going by.
const PRESSES = ['open', 'open', 'open', 'need', 'end', 'custom', 'less', 'more', 'more', 'add', 'add', 'addtwice', 'scan', 'scan', 'scan', 'scantwice', 'older', 'expired', 'href', 'copy', 'paste', 'typed', 'rubbish', 'shut', 'back', 'watch', 'watch', 'live', 'tab', 'close', 'reload', 'cut', 'cut', 'lost', 'signal', 'signal', 'signal', 'slow', 'down', 'up', 'up', 'wait', 'later'];
async function evening(s) {
  const d = dice(s); const did = []; const say = () => `SEED=${s}: ${did.join(' · ')}`;
  const pg = page(); const ppk = d.of([0, 100, 100, 1000]); const testMint = d() < 0.5; const b = world = browser({ set: { ppk } }); if (testMint) selfPaying(b.m);
  hurry(25);
  const night = { per: d.of([6, 60, 150, 300]), ends: d() < 0.5 ? Date.now() + d.to(200) * 60_000 : null, whole: d() < 0.5 ? d.of([300, 500, 9000]) : 0, toward: 0, live: d() < 0.5, minutes: d() < 0.8 };
  let spent = 0; let pasted = 0; const giver = somebody(b);
  const phone = d() < 0.4; const open = () => card(b, pg, night, { phone, test: testMint });
  await open(); let t;
  const press = (sel, text) => { const box = t.box(); const e = box && [...box.querySelectorAll(sel)].find((x) => !text || x.textContent.startsWith(text)); if (e) t.run(() => e.press()); return !!e; };
  const shownAll = new Set(); // every invoice a card has shown: any of them may be paid, whenever
  // What's true after every press, settled or not.
  const owed = () => { pasted = [...giver.given].filter(([note]) => giver.taken(note)).reduce((a, [, sats]) => a + sats, 0); return b.m.got + pasted - spent - b.m.taken; };
  const right = async (when) => {
    const { sats, spent: dead } = await b.coins(); owed(); const all = b.m.got + pasted;
    assert.ok(sats - dead <= all - spent - b.m.taken + 0, `${when}: more here (${sats} less ${dead}) than came in (${all} less ${spent})`);
    for (const x of b.open()) { const q = x.asks(); if (q) shownAll.add(q);
      const a = x.says(); if (!a || /Opening your wallet/.test(x.box()?.textContent)) continue; // pressed just now: the button says so, in place of its sats, for a few seconds
      if (q && !x.box().querySelector('.turning')) assert.equal(a.sats, q.amount, `${when}: the card says ${a.sats}, its invoice is for ${q.amount}`); }
  };
  for (let i = 0; i < 30; i += 1) {
    t = d.of(b.open().length ? b.open() : [await open()]); const what = d.of(PRESSES); did.push(`${what} ${t.id}`);
    if (/^(add|scan|paste|typed|more|custom|copy)/.test(what) && !t.says() && d() < 0.8) { t.run(() => t.ad.open()); if (!t.cut && !b.m.away) await until(() => t.asks() || (testMint && t.w), 250); }
    if (what === 'open') t.run(() => t.ad.open(d() < 0.3 ? 'Nothing left' : '', { hold: d() < 0.5 }));
    else if (what === 'need') t.run(() => t.ad.open('400 sats to watch it', { hold: true, need: 100 * (1 + d.to(60)) }));
    else if (what === 'end') press('.ad-keys button'); else if (what === 'custom') press('button', 'Custom');
    else if (what === 'less') press('.ad-step button', '−'); else if (what === 'more') press('.ad-step button', '+');
    else if (what === 'add' || what === 'addtwice') { if (testMint) { const before = t.says()?.sats; press('.primary'); if (what === 'addtwice') press('.primary'); if (before && !t.cut) did.push(`(${before})`); } }
    else if (what === 'scan' || what === 'scantwice') { const q = !testMint && t.asks(); if (q) { const ok = b.m.scan(q.request); if (what === 'scantwice') assert.equal(b.m.scan(q.request), false); did.push(ok ? `(${q.amount})` : '(no)'); } }
    else if (what === 'older' || what === 'expired') { const q = !testMint && d.of([...shownAll, null]); if (q) b.m.scan(q.request, { late: what === 'expired' }); }
    else if (what === 'href') { const a = t.box()?.querySelector('a'); if (a) t.run(() => a.press()); }
    else if (what === 'copy') { const q = t.asks(); pg.board.text = ''; if (press('.ad-ways button', 'Copy')) { await nap(4); if (q && pg.board.text && !t.box()?.querySelector('.turning')) assert.equal(pg.board.text, t.asks()?.request || q.request, 'what was copied'); } }
    else if (what === 'paste' || what === 'typed') { const sats = 1 + d.to(900); const note = await giver.note(sats); pg.board.ok = what === 'paste'; pg.board.text = note; if (press('.ad-ways button', 'Paste sats')) { await nap(4); const f = t.box()?.querySelector('input'); if (f) { f.value = note; t.run(() => f.oninput()); } giver.given.set(note, sats); } pg.board.ok = true; }
    else if (what === 'rubbish') { pg.board.text = 'hello'; if (press('.ad-ways button', 'Paste sats')) { await nap(4); const f = t.box()?.querySelector('input'); if (f) { f.value = 'cashuBnothing'; t.run(() => f.oninput()); await nap(30); { const shut = !t.w; assert.match(t.box()?.querySelector('.ad-field')?.textContent || 'No sats', shut ? /No sats|No signal/ : /No sats/, `the wallet ${shut ? 'not open' : 'open'}`); } } } }
    else if (what === 'shut') press('button', d() < 0.5 ? '✕' : 'Cancel') || t.run(() => t.ad.shut());
    else if (what === 'back') pg.say('focus');
    else if (what === 'watch') { const w = t.w; const price = t.heard ? night.per : Math.ceil(night.per / 6); if (w && !t.cut && !b.m.away) { const p = await t.run(() => w.prepare(lock(price))).catch(() => null); if (p) { const ok = await t.run(() => w.make(p.op, Date.now())).catch(() => null); if (ok) { await t.run(() => w.done(p.op)); spent += price; if (night.whole) night.toward += price; } } } }
    else if (what === 'live') { night.live = true; t.heard = true; await t.see().catch(() => {}); }
    else if (what === 'tab' && b.open().length < 3) await open();
    else if (what === 'close' || what === 'reload') { t.player.remove(); t.under.remove(); t.close(); if (what === 'reload') await open(); }
    else if (what === 'cut') t.cut = 'before'; else if (what === 'lost') t.cut = 'after'; else if (what === 'signal') { t.cut = ''; pg.say('focus'); }
    else if (what === 'slow') b.m.slow = 60; else if (what === 'down') b.m.away = true; else if (what === 'up') { b.m.away = false; b.m.slow = 0; }
    else if (what === 'wait') { await nap(120); // with a signal, the QR never stays faded: it's the amount's own, or it says why not
      const fine = () => !t.box() || t.box().inert || !t.box().querySelector('.turning') || !!t.box().querySelector('.ad-off')?.textContent || /No signal|Too much/.test(t.box().textContent);
      if (!t.cut && !b.m.away && !b.m.slow && t.w) assert.ok(await until(fine, 1500), 'wait: the QR stayed faded'); } else if (what === 'later') { await nap(300); pg.say('focus'); }
    await nap(d.to(25)); await right(what);
  }
  // The signal's back, and every page is opened afresh: all of it is here.
  b.m.away = false; b.m.slow = 0; for (const x of b.open()) x.close(); await nap(30);
  t = await open(); await t.opening;
  const ok = await until(async () => { await t.run(() => t.w.landTopups()); const { sats, spent: dead } = await b.coins(); return !b.waiting() && !dead && sats === owed(); }, 6000);
  const c = await b.coins(); assert.ok(ok, `at the end: ${c.sats} here (${c.spent} spent), ${b.waiting()} still at the mint; came in ${b.m.got} + ${pasted} pasted, went ${spent}, the mint's charge ${b.m.taken}`);
  assert.equal(await t.run(() => t.w.balance()), c.sats, 'what the wallet says');
  for (const x of b.open()) x.close();
  return { presses: did.length, in: b.m.got, out: spent, pasted };
}
// Somebody else's wallet, for the notes that are pasted: coins the mint made for them, and which of them have been taken.
function somebody(b) {
  const given = new Map(); const secrets = new Map();
  return { given, taken: (note) => secrets.get(note).some((x) => b.m.isSpent(x)),
    async note(sats) { const note = b.m.plain(sats); secrets.set(note.token, note.secrets); return note.token; } };
}
test('random evenings: every sat paid in is here once, and the card says what its invoice asks', async () => {
  const seed = Number(process.env.SEED) || Math.floor(Math.random() * 2 ** 31); const many = process.env.SEED ? 1 : Number(process.env.EVENINGS) || 12; let presses = 0; const all = { in: 0, out: 0, pasted: 0, none: 0 };
  for (let i = 0; i < many; i += 1) { try { const e = await Promise.race([evening(seed + i), nap(25_000).then(() => { throw new Error('it never finished'); })]); presses += e.presses; for (const k of ['in', 'out', 'pasted']) all[k] += e[k]; if (!e.in) all.none += 1; } catch (e) { throw new Error(`SEED=${seed + i} runs it again.\n${e.stack}`); } finally { for (const t of world?.tabs || []) if (!t.dead) t.close(); calm(); } }
  console.log(`# ${many} evenings, ${presses} presses, from SEED=${seed}; sats in ${all.in}, spent ${all.out}, pasted ${all.pasted}; ${all.none} with nothing paid in`);
});

test('no signal while they go in: pressed again, they’re in once, not twice', async () => {
  const pg = page(); const b = world = browser({ set: { ppk: 100 } }); selfPaying(b.m); hurry(60);
  const t = await card(b, pg, { per: 150, ends: null, whole: 300, toward: 0, live: true, minutes: true }); await until(() => t.charge); await t.see();
  t.run(() => t.ad.open()); const go = t.box().querySelector('.primary');
  const was = b.m.fetch; let gone = true; b.m.fetch = (u, o) => { if (gone && /quote\/bolt11\/i/.test(String(u?.url || u))) throw new TypeError('Failed to fetch'); return was(u, o); }; // its invoice came, and then the signal went
  t.run(() => go.press()); assert.ok(await until(() => go.textContent === 'No signal. Press again.')); gone = false; t.run(() => go.press());
  assert.ok(await until(() => t.told.length)); await nap(200); assert.equal((await b.coins()).sats, 302); assert.equal(b.m.got, 302);
});
