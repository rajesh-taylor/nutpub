// The phone's side of a Bitcoin payment (client/paying.js, session fx04): the signal cut at every step, the tab closed at
// every step, one after the other and at random. Every sat that leaves the wallet reaches the artist, once, and buys its
// thing, or the fan is told; nothing is bought twice. The wallet and the NutPub here are small stand-ins that keep the
// real ones' rules; the real ones are cut the same way in a browser (design/fx04/cut.mjs). Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { payments, kept, KEPT, NOTHING } from '../client/paying.js';
import { W } from '../client/viewer/received.js';

const store = () => { const m = new Map(); return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } }; };
class Closed extends Error {}
const OFF = Symbol('off');

// One evening: a phone (its store and wallet outlive the page), the mint and the NutPub. cut(step) says what happens to
// each thing sent: 'ask' never arrives, 'answer' arrives and its answer is lost, 'close' the tab closes there.
function evening({ cut = () => null, prices = {}, room = 5, stage = 'on' } = {}) {
  const w = { store: store(), balance: 100_000, ops: new Map(), clock: 1_800_000_000_000, said: [], steps: 0, open: true, cut, stage };
  const price = { ticket: 1000, tip: 21, minute: 60, replay: 500, ...prices };
  const night = { coins: new Map(), seen: new Set(), took: 0, tickets: 0, tips: 0, words: [], minutes: 0, replays: 0, late: 0, place: null, room, paidUntil: 0, inPlace: null };
  const at = (step) => {
    if (!w.open) throw new Closed();
    w.steps += 1;
    const how = w.cut(w.steps, step);
    if (how === 'close') { w.open = false; throw new Closed(); }
    return how;
  };
  const send = async (step, work) => { // over the air
    const how = at(step);
    if (how === 'ask') throw new TypeError('Failed to fetch');
    const out = work();
    if (how === 'answer') throw new TypeError('Failed to fetch');
    if (how === 'closeafter') { w.open = false; throw new Closed(); }
    if (!w.open) throw new Closed();
    return out;
  };
  // The mint: an operation is made once.
  const swap = (op) => { if (!op.made) { op.made = true; night.coins.set(op.id, op.sats); } };
  const wallet = {
    async prepare(creq) {
      const sats = Number(creq); if (sats > w.balance) throw new Error('Insufficient balance');
      const id = `op${w.ops.size + 1}`; w.balance -= sats; w.ops.set(id, { id, sats, state: 'prepared' });
      return { op: id, sats, fee: 1, coins: [{ secret: id }], first: id };
    },
    async cancel(id) { if (!w.open) throw new Closed(); const o = w.ops.get(id); if (o?.state === 'prepared') { o.state = 'off'; w.balance += o.sats; } },
    async make(id, since) {
      const o = w.ops.get(id); assert.equal(o.state, 'prepared'); o.state = 'executing';
      try { await send('mint', () => swap(o)); o.state = 'pending'; return id; } catch (e) { if (e instanceof Closed) throw e; const t = await this.made(id, since); if (!t) throw Object.assign(e, { code: 'unpaid' }); return t; }
    },
    async made(id, since) {
      const o = w.ops.get(id); if (!o || o.state === 'off') return null;
      if (o.state === 'prepared') { await this.cancel(id); return null; }
      if (o.state === 'pending' || o.state === 'done') return id;
      const signed = await send('mint?', () => o.made).catch((e) => { if (e instanceof Closed) throw e; throw Object.assign(new Error(KEPT), { code: 'waiting' }); });
      if (signed) { o.state = 'pending'; return id; }
      if (w.clock - since < 20_000) throw Object.assign(new Error(KEPT), { code: 'waiting' });
      o.state = 'off'; w.balance += o.sats; return null;
    },
    async done(id) { if (!w.open) throw new Closed(); w.ops.get(id).state = 'done'; },
  };
  // The NutPub: each coin once; what's bought with the payment, or neither.
  const say = (x, status = 200, headers = {}) => new Response(JSON.stringify(x), { status, headers });
  const nutpub = (url, { method, headers = {}, body }) => {
    const path = url.split('?')[0], token = headers['X-Cashu'], b = body ? JSON.parse(body) : {};
    if (path === '/api/door/ticket/place') {
      const p = night.place;
      if (night.inPlace) return say({ in: true });
      if (p?.coins && p.coins !== b.not && p.coins !== b.coins?.[0].secret) { settle(); if (night.inPlace) return say({ in: true }); return say({ error: 'paying', detail: 'going through' }, 409); }
      if (!b.coins) { night.place = null; return say({ ok: true }); }
      if (!p) return say({ error: 'ask_again' }, 409);
      p.coins = b.coins[0].secret; return say({ until: 300_000 });
    }
    const take = (sats, give) => {
      if (night.seen.has(token)) return say({ error: 'reused' }, 400);
      const have = night.coins.get(token); assert.ok(have, 'a payment the mint never made');
      if (sats != null && have < sats) return say({ error: 'too_little' }, 400);
      night.seen.add(token); night.took += have; const out = give(have); return say(out || { ok: true }, 200, { 'X-Paid': '1' });
    };
    const settle = () => { const p = night.place; if (p?.coins && night.coins.has(p.coins) && !night.seen.has(p.coins)) { night.seen.add(p.coins); night.took += price.ticket; night.tickets += 1; night.inPlace = p.coins; night.place = null; } };
    const gate = (sats, give) => (token ? take(sats, give) : say({ amount: sats }, 402, { 'X-Cashu': String(sats) }));
    if (path === '/api/late') return take(null, () => { night.late += 1; });
    if (path === '/api/door/ticket') {
      if (!token) settle(); if (night.inPlace) return say({ in: true });
      if (!headers['X-Blind']) return say({ error: 'no_blind' }, 400);
      if (!night.place) { if (!night.room) return say({ error: 'sold_out' }, 409); night.place = {}; }
      return gate(price.ticket, () => { night.tickets += 1; night.inPlace = token; night.place = null; return { in: true }; });
    }
    if (path === '/api/live/token') { if (w.stage !== 'on') return say({ error: 'closed' }, 409); if (night.paidUntil > w.clock) return say({ url: 'x' }); return gate(price.minute, () => { night.minutes += 1; night.paidUntil = w.clock + 60_000; return { url: 'x' }; }); }
    if (path === '/api/replay/buy') { if (w.stage === 'gone') return say({ error: 'gone' }, 410); if (night.replays) return say({ bought: true }); return gate(price.replay, () => { night.replays += 1; }); }
    if (path === '/api/nutzap/21' && token) { if (!b.event) return say({ error: 'bad_event' }, 400); return take(21, () => { night.tips += 1; night.words.push(b.event); return { tipped: 21 }; }); }
    if (/^\/api\/(tip|nutzap)/.test(path)) return gate(price.tip, () => { night.tips += 1; night.words.push(headers['X-Message'] || ''); return { tipped: price.tip }; });
    throw new Error(url);
  };
  w.page = (more = {}) => { // the page opened (again); once closed, nothing of it is written any more
    w.open = true;
    const mine = { get length() { return w.store.length; }, key: w.store.key, getItem: w.store.getItem, setItem: (k, v) => { if (!w.open) throw new Closed(); w.store.setItem(k, v); }, removeItem: (k) => { if (!w.open) throw new Closed(); w.store.removeItem(k); } };
    return payments({ name: 'nutpub', store: mine, wallet: async () => { at('wallet'); return wallet; }, pass: () => 'p1', live: () => w.stage === 'on', tries: () => 3, now: () => w.clock,
      wait: async (ms) => { if (ms >= 30_000) return new Promise(() => {}); w.clock += ms; }, lock: (fn) => fn(), later: (e, res) => { w.said.push(['later', e.what]); }, unpaid: (e) => { w.said.push(['unpaid', e.what]); }, late: (e) => { w.said.push(['late', e.what]); },
      ask: (url, o) => send(o.headers?.['X-Cashu'] ? 'pay' : url.includes('place') ? 'name' : 'ask', () => nutpub(url, o)), ...more });
  };
  return Object.assign(w, { night, price, wallet, spent: () => 100_000 - w.balance });
}
const WANT = { ticket: { what: 'ticket', url: '/api/door/ticket', most: 1000, keep: { 'X-Blind': 'b' } }, tip: { what: 'tip', url: '/api/tip/21', most: 21, keep: { 'X-Message': 'hello' } },
  minute: { what: 'minute', url: '/api/live/token', most: 60 }, replay: { what: 'replay', url: '/api/replay/buy', most: 500 } };
const BOUGHT = { ticket: 'tickets', tip: 'tips', minute: 'minutes', replay: 'replays' };
const press = async (w, what, page) => { try { return await page.pay(WANT[what]); } catch (e) { return e; } };
// The signal is back and the fan comes back, as often as it takes.
const comeBack = async (w) => { w.cut = () => null; for (let i = 0; i < 3; i += 1) { w.clock += 30_000; await w.page().resume(); } };

for (const what of Object.keys(WANT)) {
  test(`${what}: nothing cut, paid once and nothing left behind`, async () => {
    const w = evening(); const res = await press(w, what, w.page());
    assert.equal(res.ok, true); assert.ok(res.paidWith);
    assert.equal(w.night[BOUGHT[what]], 1); assert.equal(w.spent(), w.price[what]); assert.equal(w.night.took, w.spent()); assert.equal(kept('nutpub', w.store).length, 0);
  });
  test(`${what}: cut at every step, asked, answered or closed, then back: paid once, bought once`, async () => {
    const full = evening(); await press(full, what, full.page());
    for (const how of ['ask', 'answer', 'close', 'closeafter']) for (const lasts of [1, 3, 99]) for (let step = 1; step <= full.steps; step += 1) {
      const w = evening({ cut: (n) => (n >= step && n < step + lasts ? how : null) });
      const why = `${how} at step ${step} for ${lasts}`;
      const out = await press(w, what, w.page());
      const thought = kept('nutpub', w.store).filter((e) => !e.gone).length; // the page may have said "kept"
      if (out instanceof Error && !(out instanceof Closed)) assert.ok([KEPT, NOTHING].includes(out.message), `${why}: said ${out.message}`);
      if (out.message === NOTHING) assert.equal(thought, 0, `${why}: said nothing was paid`);
      await comeBack(w);
      if (what === 'minute') await press(w, what, w.page()); // Play again: the kept minute is the one that's used
      const n = w.night[BOUGHT[what]];
      assert.equal(w.night.took, w.spent(), `${why}: a sat lost (${w.spent()} spent, ${w.night.took} there)`);
      // A minute runs from when it's paid, so back a minute and a half later is another one, if the first got there.
      assert.ok(n <= (what === 'minute' && !(out.code === 'nothing') ? 2 : 1) && n === w.spent() / w.price[what], `${why}: bought ${n}, spent ${w.spent()}`);
      if (what !== 'minute') { // pressed again: one more only if there was none, and a tip is a new tip
        await press(w, what, w.page());
        assert.equal(w.night[BOUGHT[what]], what === 'tip' ? n + 1 : 1, `${why}: pressed again`);
        assert.equal(w.night.took, w.spent(), why);
      }
      assert.equal(kept('nutpub', w.store).length, 0, `${why}: still kept`);
      assert.ok([...w.ops.values()].every((o) => ['off', 'done'].includes(o.state)), `${why}: sats left stuck in the wallet`);
    }
  });
}
test('kept, the page said, and then it turns out the mint never got it: the page says nothing was paid; a minute says nothing, Play asks', async () => {
  for (const what of Object.keys(WANT)) {
    const w = evening({ cut: (n, step) => (step.startsWith('mint') ? 'ask' : null) });
    assert.equal((await press(w, what, w.page())).message, KEPT);
    w.cut = () => null; await w.page().resume(); assert.deepEqual(w.said, [], 'the mint may still be at it: not said yet');
    w.clock += 25_000; await w.page().resume(); await w.page().resume();
    assert.deepEqual(w.said, what === 'minute' ? [] : [['unpaid', what]]); assert.equal(w.spent(), 0);
  }
});
test('pressed again with the signal still bad: the same payment, never a second', async () => {
  for (const what of Object.keys(WANT)) {
    const w = evening({ cut: (n, step) => (step === 'pay' ? 'ask' : null) });
    for (let i = 0; i < 4; i += 1) { const e = await press(w, what, w.page()); assert.equal(e.code, 'waiting', what); }
    assert.equal(w.spent(), w.price[what], what); assert.equal(kept('nutpub', w.store).length, 1);
    w.cut = () => null; await press(w, what, w.page());
    assert.equal(w.night[BOUGHT[what]], 1); assert.equal(w.spent(), w.price[what]);
  }
});
test('at random: many payments, the signal and the tab going at any moment (400 evenings)', async () => {
  let seed = Number(process.env.PAY_SEED) || 20261224;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (let i = 0; i < 400; i += 1) {
    const from = seed, bad = rnd() * 0.5;
    const w = evening({ cut: () => (rnd() < bad ? ['ask', 'answer', 'close', 'closeafter'][Math.floor(rnd() * 4)] : null) });
    let page = w.page();
    for (let j = 0; j < 12; j += 1) {
      if (!w.open) page = w.page();
      w.clock += Math.floor(rnd() * 40_000);
      if (rnd() < 0.3) await page.resume().catch(() => {});
      else await press(w, Object.keys(WANT)[Math.floor(rnd() * 4)], page);
    }
    await comeBack(w); w.stage = 'closed'; await comeBack(w);
    const { tickets, tips, minutes, replays, late, took } = w.night;
    assert.equal(took, w.spent(), `seed ${from}: ${w.spent()} spent, ${took} there`);
    assert.ok(tickets <= 1 && replays <= 1, `seed ${from}: ${tickets} tickets, ${replays} replays`);
    assert.equal(tickets * 1000 + tips * 21 + minutes * 60 + replays * 500 + late * 60, took, `seed ${from}: paid for something it didn't get`);
    assert.equal(kept('nutpub', w.store).length, 0, `seed ${from}: still kept`);
  }
});

test('no note, no payment: a browser that can’t keep one pays nothing', async () => {
  const w = evening(); w.store.setItem = () => { throw new Error('full'); };
  const e = await press(w, 'tip', w.page());
  assert.match(e.message, /can’t keep a payment safe/); assert.equal(w.spent(), 0); assert.equal(w.night.coins.size, 0);
});
test('never more than the price the page showed: it says the new one, and nothing leaves the wallet', async () => {
  for (const what of Object.keys(WANT)) {
    const w = evening({ prices: { [what]: WANT[what].most + 1 } });
    const e = await press(w, what, w.page());
    assert.equal(e.code, 'dearer', what); assert.equal(e.asks, WANT[what].most + 1); assert.equal(e.message, W.dearer(`${(WANT[what].most + 1).toLocaleString('en-GB')} sats`));
    assert.equal(w.spent(), 0); assert.equal(w.night.coins.size, 0); assert.equal(w.ops.size, 0, 'the wallet isn’t even asked');
  }
  const w = evening(); // the 402's own words say one price and the payment request another: the request is what's paid
  const page = w.page({ ask: async () => new Response(JSON.stringify({ amount: 21 }), { status: 402, headers: { 'X-Cashu': '5000' } }) });
  assert.equal((await press(w, 'tip', page)).code, 'dearer'); assert.equal(w.spent(), 0);
});
test('a tip whose words aren’t welcome any more goes without them; one from last night goes to the artist without its words', async () => {
  const w = evening({ cut: (n, step) => (step === 'pay' ? 'ask' : null) });
  await press(w, 'tip', w.page()); w.cut = () => null; w.clock += 13 * 3600e3;
  await w.page().resume();
  assert.deepEqual([w.night.tips, w.night.late, w.night.took], [0, 1, 21]); assert.deepEqual(w.said, [['late', 'tip']]);
  const v = evening({ cut: (n, step) => (step === 'pay' ? 'ask' : null) });
  await press(v, 'tip', v.page()); v.cut = () => null;
  let no = true;
  const strict = v.page({ ask: async (url, o) => { if (o.headers['X-Message'] && no) return Response.json({ error: 'not_welcome' }, { status: 400 }); no = false; v.night.seen.add(o.headers['X-Cashu']); v.night.took += 21; v.night.words.push(o.headers['X-Message'] || ''); return Response.json({ tipped: 21 }, { headers: { 'X-Paid': '1' } }); } });
  await strict.resume();
  assert.deepEqual(v.night.words, ['']); assert.equal(v.night.took, 21);
});
test('a minute paid for waits for Play while the show is on; once it has ended the artist has it and the fan is told', async () => {
  const w = evening({ cut: (n, step) => (step === 'pay' ? 'ask' : null) });
  await press(w, 'minute', w.page()); w.cut = () => null;
  await w.page().resume(); assert.equal(w.night.took, 0, 'kept for Play'); assert.equal(kept('nutpub', w.store).length, 1);
  w.stage = 'closed'; await w.page().resume();
  assert.deepEqual([w.night.late, w.night.took], [1, 60]); assert.deepEqual(w.said, [['late', 'minute']]);
});
test('the answer to a piece of the set lost: the piece asked for is the one that comes, and the next is paid for once', async () => {
  const w = evening(); const used = new Set(), paid = new Set(); let lost = true;
  const ask = async (url, o) => { // each piece once paid is this fan's
    const n = url.split('/').pop(), t = o.headers['X-Cashu'];
    if (paid.has(n)) return Response.json({ piece: n });
    if (!t) return Response.json({ amount: 60 }, { status: 402, headers: { 'X-Cashu': '60' } });
    if (used.has(t)) return Response.json({ error: 'reused' }, { status: 400 });
    used.add(t); paid.add(n); if (lost) { lost = false; throw new TypeError('Failed to fetch'); }
    return Response.json({ piece: n }, { headers: { 'X-Paid': '1' } });
  };
  const piece = async (n) => (await (await w.page({ ask, tries: () => 1 }).pay({ what: 'piece', url: `/api/set/audio/${n}`, most: 60 })).json()).piece;
  await assert.rejects(piece(0), (e) => e.code === 'waiting');
  for (const n of [0, 1, 1, 2]) assert.equal(await piece(n), String(n));
  assert.equal(w.spent(), 180); assert.equal(used.size, 3); assert.equal(kept('nutpub', w.store).length, 0);
});
test('a Nutzap: signed, it goes with its note; not signed or cut off, a plain tip; never by itself while the fan signs', async () => {
  const ZAP = { what: 'tip', url: '/api/nutzap/21', method: 'POST', most: 21, keep: {}, note: { zap: true } };
  for (const event of [{ id: 'e' }, null]) {
    const w = evening(); const page = w.page(); const z = await page.hold(ZAP, 180_000);
    await w.page().resume(); assert.equal(w.night.took, 0, 'held back while the fan signs');
    const res = await z.send(event);
    assert.equal(res.ok, true); assert.equal(w.night.tips, 1); assert.deepEqual(w.night.words, [event || '']); assert.equal(kept('nutpub', w.store).length, 0);
  }
  const w = evening(); await w.page().hold(ZAP, 180_000); // then the tab closed
  w.clock += 200_000; await w.page().resume();
  assert.deepEqual([w.night.tips, w.night.took], [1, 21]); assert.deepEqual(w.said, [['later', 'tip']]);
  for (const how of ['ask', 'answer']) { // cut off while it was being made: the fan was never asked to sign, so it goes at once
    const u = evening({ cut: (n, step) => (step.startsWith('mint') ? how : null) });
    await assert.rejects(u.page().hold(ZAP, 180_000), (e) => e.code === 'waiting'); u.cut = () => null;
    u.clock += 25_000; await u.page().resume();
    assert.equal(u.night.tips, how === 'ask' ? 0 : 1, how); assert.equal(u.night.took, u.spent()); assert.equal(kept('nutpub', u.store).length, 0, how);
  }
  const v = evening(); const z = await v.page().hold(ZAP, 180_000); v.clock += 200_000; await v.page().resume(); // it went while the fan was signing
  assert.equal((await z.send({ id: 'e' })).plain, true); assert.equal(v.night.took, 21);
});
test('a key of the artist’s or a mod’s is sent with a payment and never written down', async () => {
  const w = evening({ cut: (n, step) => (step === 'pay' ? 'ask' : null) });
  await press(w, 'tip', w.page({ headers: () => ({ 'X-Admin': 'secret-admin', 'X-Mod': 'secret-mod' }) }));
  assert.equal(kept('nutpub', w.store).length, 1); assert.ok(!w.store.getItem(w.store.key(0)).includes('secret-'));
});
test('weeks away: still sent, still paid; only a no from the NutPub, never the time alone, is the end of it', async () => {
  for (const what of ['ticket', 'tip', 'minute', 'replay']) {
    const w = evening({ cut: (n, step) => (step === 'pay' ? 'ask' : null) });
    await press(w, what, w.page()); w.clock += 40 * 86400e3;
    w.cut = (n, step) => (step === 'mint' ? null : 'ask'); await w.page().resume();
    assert.equal(kept('nutpub', w.store).length, 1, `${what}: no signal, still kept`);
    w.cut = () => null; w.stage = 'closed'; await w.page().resume();
    assert.equal(w.night.took, w.spent(), what); assert.equal(kept('nutpub', w.store).length, 0, what);
  }
  const w = evening({ cut: (n, step) => (step === 'pay' ? 'ask' : null) }); await press(w, 'tip', w.page()); w.cut = () => null;
  const no = w.page({ ask: async () => Response.json({ error: 'bad_payment' }, { status: 400 }) });
  await no.resume(); assert.equal(kept('nutpub', w.store).length, 1, 'a no is not the end while it is new');
  w.clock += 15 * 86400e3; await no.resume(); assert.equal(kept('nutpub', w.store).length, 0);
});
