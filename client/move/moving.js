// Moving sats out to the artist's own wallet: the rules (session ms01a; ap03b's plan, ms01, one to ten).
//
//  1  The address is checked by its own checksum (address.js).
//  2  A million at most in one payment, or the mint's own limit, read each time; the sats, the mint's fee and any fee for
//     the coins are never more than what's there.
//  3  The fee is the mint's answer now, never a guess. Dearer at the press: shown, and asked again.
//  4  One press of the passkey, for that address, that many sats and that most of a fee (ok.js, server/moving.js).
//  5  Written down first, in this browser and on the stage, before the mint is asked to pay.
//  6  Never twice: a payment has one of the mint's numbers for good. After an answer that isn't one, it's asked about until it
//     says paid or not, and only that same request is ever sent again. To give up on one that was asked for, its coins are
//     swapped for new ones first, so that request can never be paid: a mint may pay a number that ran out (testnut does).
//  7  One lock for the wallet: another tab only reads. One move at a time for a stage: another phone only watches.
//  8  All of them or none: every payment is ready before the first is sent.
//  9  What comes back is counted, and the fee is told exactly, once it's known.
// 10  On their way until Bitcoin has them.
//
// No page in here. What it needs is handed to it, so the tests can close the page, lose an answer or make an hour pass at
// every step (test/moving.test.js). No line goes to a log, and no error carries an address or a coin.
import { readAddress } from './address.js';
import { fingerprint, moveOk, randomHex } from './ok.js';
import { markOf, num } from './purse.js';

export const LOCK = 'nutpub-takings-wallet'; // every page that opens this wallet takes it first (ms01b)
const NOTE = 'nutpub-moving', OWED = 'nutpub-moving-owed';
const SLOW_MS = 60 * 60_000;     // "Still on their way. Bitcoin's busy."
const GRACE_MS = 10 * 60_000;    // another phone's payment, never made: left this long after its number ran out
const CATCH_UP_MS = 60_000;      // coins spent and the payment not said to be: asked about this long
const SPARE_MS = 5_000;          // a number with less than this left isn't used
const PAYMENTS = 40;             // in one move (server/moving.js)
const BUSY = Symbol('busy'), NONE = Symbol('no locks');

const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);
export const SAYS = {
  silent: 'The mint isn’t answering. Try again in a minute.',
  stage: 'No signal. Press again.',
  tab: 'Moving in your other tab.',
  phone: 'Moving on your other phone.',
  press: 'Nothing was moved. Press again.',
  dearer: 'The mint’s fee has gone up. Press again if that’s fine.',
  short: 'There isn’t that much here.',
  little: 'Too little for a Bitcoin address. Use Lightning.',
  storage: 'This browser won’t keep notes, so nothing was moved.',
  old: 'This browser is too old to move them. Use another.',
  refused: 'The mint won’t move them just now. Try again in a minute.',
  slow: 'Still on their way. Bitcoin’s busy.',
};
const no = (why, more = {}) => ({ no: why, say: SAYS[why], ...more });

// So many sats as payments the mint allows, or null.
export function cut(sats, { min, max }) {
  const out = [];
  for (let left = sats; left > 0;) { const a = Math.min(left, max), rest = left - a; const b = rest && rest < min ? left - min : a; if (!(b >= 1) || out.length === PAYMENTS) return null; out.push(b); left -= b; }
  return out.length && out.length <= PAYMENTS && out.every((a) => a >= min && a <= max) ? out : null;
}
// One at a time for this wallet, in every tab of this browser. ms: how long to wait for it; 0: now or not at all.
export function walletLock(fn, ms = 0) {
  if (!globalThis.navigator?.locks) return NONE; // it can't promise one at a time, so it moves nothing
  const opts = ms ? { signal: AbortSignal.timeout(ms) } : { ifAvailable: true };
  return navigator.locks.request(LOCK, opts, (l) => (l ? fn() : BUSY)).catch((e) => { if (e.name === 'AbortError' || e.name === 'TimeoutError') return BUSY; throw e; });
}
walletLock.BUSY = BUSY; walletLock.NONE = NONE;

// purse: the coins (purse.js). stage: { look(), open(b), parts(b), landed(b), over(b) }, each the stage's answer (server/moving.js) with
// its status, or it throws: no answer. press(challenge): the passkey's, or null. test: the mint is the test one.
// oops(e): something that isn't the mint or the signal, for the tests. A page is only told that it stopped: the browser's own
// words for a coin it can't store have the coin in them.
export function moving({ purse, stage, press, test = false, store = globalThis.localStorage, lock = walletLock, now = Date.now, oops = () => {} }) {
  // The stage's clock, not the phone's: a phone set ten minutes wrong would think every number had run out.
  let ahead = 0;
  const clock = () => now() + ahead;
  const read = () => { try { return JSON.parse(store.getItem(NOTE)); } catch { return null; } };
  const write = (n) => { try { const t = JSON.stringify(n); store.setItem(NOTE, t); return store.getItem(NOTE) === t; } catch { return false; } };
  const rub = () => { try { store.removeItem(NOTE); } catch {} };
  const owed = () => { try { return Number(store.getItem(OWED)) || 0; } catch { return 0; } };
  const owe = (n) => { try { if (n) store.setItem(OWED, String(n)); else store.removeItem(OWED); } catch {} };
  const look = async () => { const s = await stage.look(); if (s?.status !== 200) throw new Error('no answer'); if (Number.isFinite(s.now)) ahead = s.now - now(); return s; };

  // This phone's coins put right by the mint, once for a page and again after a move it didn't see the end of: another phone's
  // sats would still look as if they were here.
  let seen; // the last move this page's figure counts
  const known = async (s) => { if (seen !== s.last) { await purse.loose(new Set()); await purse.look(); seen = s.last; } };

  // ---- Before the press.
  // What moving these sats would cost, asked of the mint now. want: sats, or 'all': as many as there are.
  async function price(to, want) {
    const lim = await purse.limits();
    if (!lim) return no('little');
    const at = async (sats) => {
      const amounts = cut(sats, lim);
      if (!amounts) return null;
      const plan = await purse.plan(await Promise.all(amounts.map((a) => purse.quote(to, a))));
      return { sats, plan };
    };
    if (want !== 'all') {
      if (!Number.isSafeInteger(want) || want < lim.min) return no('little', { least: lim.min });
      const r = await at(want);
      return !r ? no('little', { least: lim.min }) : r.plan.short ? no('short') : r;
    }
    // Everything: all of it asked for, then less by what's missing; then, once, a little more by what's over.
    let sats = Math.min(await purse.figure(), PAYMENTS * lim.max), best = null;
    for (let i = 0; i < 6 && sats >= lim.min; i += 1) {
      const r = await at(sats);
      if (!r) break;
      if (r.plan.short) { if (best) break; sats -= r.plan.short; continue; }
      const over = r.plan.have - r.sats - r.plan.fee, more = Math.floor(over * r.sats / (r.sats + r.plan.fee));
      if (best || more < 1) { best = r; break; }
      best = r; sats = Math.min(sats + more, PAYMENTS * lim.max);
    }
    return best || no('little', { least: lim.min });
  }
  const shown = (to, kind, r, once) => ({ to, kind, sats: r.sats, fee: r.plan.fee, payments: r.plan.parts.length, once });
  // The address page, and Is this your wallet?: { to, kind, sats, fee (approx.), payments } or { no, say }.
  const ask = (pasted, want) => under(async () => {
    const a = await readAddress(pasted, { test });
    if (!a.ok) return { no: 'address', why: a.why, say: a.say };
    if (read()) return no('tab');
    let s;
    try { s = await look(); } catch { return no('stage'); }
    if (s.moving?.parts) return no('phone');
    try { await known(s); const r = await price(a.address, want); return r.no ? r : shown(a.address, a.kind, r, s.once); } catch (e) { return no(whyOf(e)); }
  }, 5000);
  const whyOf = (e) => { if (!e.code) throw e; return e.code === 'refused' ? 'refused' : 'silent'; };

  // ---- Move them. q: what ask() showed and he agreed to.
  const move = (agreed) => under(async () => {
    const q = { ...agreed };
    if (read()) return no('tab');
    if (!q.once) return no('stage');
    const id = randomHex(16), salt = randomHex(32), finger = await fingerprint(q.to, salt);
    const p = await press(await moveOk({ once: q.once, finger, sats: q.sats, fee: q.fee }));
    if (!p) return no('press');
    // lost: fees for coins that nobody has been told of yet, from a move that came to nothing. They go on the next one's.
    const n = { id, at: clock(), to: q.to, salt, finger, sats: q.sats, fee: q.fee, once: q.once, parts: [], lost: owed() };
    if (!write(n)) { rub(); return no('storage'); }
    const r = await stage.open({ id, sats: q.sats, fee: q.fee, finger, press: { ...p, challenge: q.once } })
      .catch(() => look().then((s) => ({ status: s.moving?.id === id ? 200 : 0 }))).catch(() => ({ status: 0 })); // no answer: it may have opened it
    if (r.status >= 400 && r.status < 500) { rub(); return no(r.status === 409 ? 'phone' : 'press'); }
    if (r.status !== 200) return stop(n, 'stage');
    try {
      await purse.loose(new Set());
      await purse.look(); // this phone may not know of coins another one made or spent
      const had = n.lost;
      let fresh;
      for (let i = 0; ; i += 1) {
        fresh = await price(n.to, n.sats);
        if (fresh.no) return await stop(n, fresh.no);
        if (fresh.plan.fee + n.lost - had > n.fee) return await stop(n, 'dearer', { again: shown(n.to, q.kind, fresh, await look().then((s) => s.once, () => null)) });
        if (!fresh.plan.tidy) break;
        if (i > 2) return await stop(n, 'refused');
        if (!(await fewer(n, fresh.plan.tidy))) return await stop(n, 'storage');
      }
      if (!(await ready(n, fresh.plan))) return await stop(n, 'stage');
    } catch (e) { return await stop(n, whyOf(e)); }
    return drive(n);
  }, 5000);

  // Every payment ready, and written down here and on the stage. The mint has been asked for nothing but a swap to ourselves.
  async function ready(n, plan) {
    if (!plan.parts.every((p) => p.to === n.to) || await fingerprint(n.to, n.salt) !== n.finger) return false; // the address he pressed for, and no other
    const ids = plan.parts.map(() => randomHex(16));
    const outs = plan.outs.map(([a, i]) => [a, i < 0 ? '' : markOf(ids[i])]);
    n.split = { mark: markOf(n.id), k: plan.k, from: await purse.numbers(plan.k, outs.length), ins: plan.ins, outs, cost: plan.coinFee };
    for (const [i, p] of plan.parts.entries()) n.parts.push({ id: ids[i], q: p.q, way: p.way, sats: p.sats, most: p.put - p.sats + (i ? 0 : plan.coinFee), put: p.put, k: p.k, from: await purse.numbers(p.k, p.n), n: p.n, until: p.until ?? clock() + 60_000, s: 'set' });
    if (!write(n)) { n.split = null; n.parts = []; return false; } // it can't be kept, so it isn't done
    return await swapped(n) && tellParts(n);
  }
  // These coins for fewer of the same worth, a lot at a time, each written down like any other swap.
  async function fewer(n, lots) {
    for (const l of lots) { n.split = await purse.anew(markOf(n.id), l); if (n.split && (!write(n) || !(await swapped(n)))) return false; }
    return true;
  }
  // The coins got ready (n.split), or found ready. Written down with what it cost, so it's counted once.
  async function swapped(n) {
    const done = await purse.swap(n.split);
    if (done) n.lost += n.split.cost;
    n.split = null;
    if (!write(n)) return false;
    if (!done) throw Object.assign(new Error(SAYS.refused), { code: 'refused' });
    return true;
  }
  async function tellParts(n) {
    const say = { id: n.id, parts: n.parts.map(({ id, q, sats, most, put, k, from, n: many, until }, i) => ({ id, q, sats, most, put, extra: i ? 0 : n.lost, k, from, n: many, until })) };
    let r = null;
    for (let i = 0; i < 3 && !r; i += 1) r = await stage.parts(say).catch(() => null);
    // What the stage has is what his passkey said yes to: the same sats, the same address.
    if (r?.status !== 200 || r.moving?.id !== n.id || r.moving.sats !== n.sats || r.moving.finger !== n.finger || await fingerprint(n.to, n.salt) !== n.finger) return false;
    n.told = true;
    return write(n);
  }
  // Nothing has been sent: everything back as it was. why: what to say.
  async function stop(n, why, more = {}) {
    n.why = why;
    write(n);
    const r = await drive(n);
    return no(why, { ...more, here: r.here });
  }

  // ---- One payment pushed on as far as it goes now. s: 'set' ready, never sent · 'sent' asked for, no answer to count on ·
  // 'going' the mint is paying it · 'anew' given up on, its coins being swapped · 'landed' · 'back' not made, its sats here.
  // mine: the stage's line is still this move's, or nobody can say.
  async function push(n, p, mine = true) {
    if (p.s === 'anew') return anew(n, p);
    if (p.s === 'set') {
      if (!n.told || n.why || clock() > p.until - SPARE_MS || !whole(p, await purse.held(p.id))) return back(n, p);
      p.s = 'sent'; p.at = clock();
      if (!write(n)) { p.s = 'set'; return back(n, p); }
      return send(n, p, true);
    }
    const q = await purse.check(p.q).catch((e) => { if (e.code === 'refused') return { state: 'UNPAID', forgotten: true }; throw e; });
    if (q.state === 'PAID') return land(n, p, q);
    if (q.state === 'PENDING') { if (p.s !== 'going') { p.s = 'going'; write(n); } return; }
    if (q.state !== 'UNPAID') return;
    if (p.paid) { if (q.forgotten) return land(n, p, { change: [] }); return; }
    if (n.theirs) { // another browser's: only it can ask again (drive() ends it)
      if (q.forgotten && p.told) { p.s = 'landed'; p.fee = p.was; } else p.s = 'sent';
      return void write(n);
    }
    const coins = await purse.held(p.id), st = await purse.states(coins);
    if (st.includes('PENDING')) return; // the mint is in the middle of it
    if (coins.length && st.every((s) => s === 'UNSPENT')) {
      // Never paid, or not yet. The same request again while its number lasts, unless he's been told that nothing was moved
      // (n.why); after that its coins are made anew.
      return p.s === 'sent' && !n.why && clock() < p.until - SPARE_MS && whole(p, coins) ? send(n, p, false) : giveUp(n, p);
    }
    // Spent, and the mint says it didn't pay it: it hasn't caught up, it has forgotten a number it paid long ago, or another
    // phone with this key has made the coins anew.
    p.gone ||= clock();
    if (clock() - p.gone > CATCH_UP_MS) {
      if (q.forgotten && mine) return land(n, p, { change: [] });
      await purse.spent(coins); p.look = true; p.s = 'back';
    }
    write(n);
  }
  const whole = (p, coins) => sum(coins, (c) => num(c.amount)) === p.put;
  // sure: this is the first time it's asked, so a no is a no.
  async function send(n, p, sure) {
    let state;
    try { state = await purse.pay(p); } catch (e) { if (e.code !== 'refused') throw e; state = 'UNPAID'; } // no answer to count on: asked about next time
    if (state === 'PENDING' || state === 'PAID') { p.s = 'going'; write(n); return; } // what came back is read from its number
    if (state !== 'UNPAID') return;
    const coins = await purse.held(p.id);
    if (!(await purse.states(coins)).every((s) => s === 'UNSPENT') || (await purse.check(p.q)).state !== 'UNPAID') return; // a no because an earlier one got through
    return sure ? back(n, p) : giveUp(n, p);
  }
  async function back(n, p) { await purse.letGo(await purse.held(p.id)); p.s = 'back'; write(n); }
  async function giveUp(n, p) { p.s = 'anew'; p.job = null; if (write(n)) return anew(n, p); p.s = 'sent'; }
  async function anew(n, p) {
    if (!p.job) {
      p.job = await purse.anew(markOf(p.id), await purse.held(p.id));
      if (!p.job) return back(n, p);
      if (!write(n)) return;
    }
    if (await purse.swap(p.job)) { n.lost += p.job.cost; p.s = 'back'; } else { p.s = 'sent'; } // it won't: the payment got there first, or it's asked again
    p.job = null;
    write(n);
  }
  async function land(n, p, q) {
    if (!p.paid) { p.paid = clock(); p.s = 'going'; write(n); } // paid is paid, whatever comes of its change
    const got = await purse.land(p, q, clock() - p.paid);
    if (got == null) return;
    p.s = 'landed'; p.fee = Math.max(0, p.put - p.sats - got) + n.lost; p.landed = clock(); n.lost = 0;
    write(n);
  }

  // The whole move pushed on as far as it goes now, then what to show. Safe to do again, from anywhere it stopped.
  // line: the stage's, null if it's no longer this move's, undefined if it isn't answering.
  async function drive(n, line) {
    let quiet = false;
    const each = async (fn) => { try { await fn(); } catch (e) { if (!e.code) throw e; quiet = true; } };
    const over = (p) => p.s === 'landed' || p.s === 'back';
    if (n.split) await each(() => swapped(n)); // closed while getting ready
    if (!n.split) {
      for (const p of n.parts) if (p.s === 'set') await each(() => push(n, p)); // every one is sent before any is asked about
      for (const p of n.parts) if (p.s !== 'set' && !over(p)) await each(() => push(n, p, line !== null));
    }
    if (n.theirs && !quiet) await each(() => unpaid(n, line));
    if (!n.split && n.parts.every(over)) {
      if (n.to) { delete n.to; delete n.salt; write(n); } // the address goes as soon as nothing more can be sent to it
      if (n.theirs || n.parts.some((p) => p.look)) await each(async () => { await purse.look(); for (const p of n.parts) delete p.look; write(n); });
      const tell = async (what, b) => { try { const { status } = await stage[what](b); return status === 200 || status === 409; } catch { return false; } };
      for (const p of n.parts) if (p.s === 'landed' && !p.told && await tell('landed', { id: n.id, part: p.id, fee: p.fee, at: p.landed })) { p.told = true; write(n); }
      if (!quiet && n.parts.every((p) => p.s !== 'landed' || p.told) && await tell('over', { id: n.id, once: n.once, back: n.parts.filter((p) => p.s === 'back').map((p) => p.id) })) {
        await each(() => purse.loose(new Set()));
        if (!quiet) { owe(n.lost); rub(); seen = n.id; return view(n, quiet, true); }
      }
    }
    return view(n, quiet, false);
  }
  // Another browser's payments that were never made. Its line gone: it saw to them itself. Still there, long after their
  // numbers ran out: every coin here is made anew, so no old request can be paid, and they're over.
  async function unpaid(n, line) {
    const dead = n.parts.filter((p) => p.s === 'sent');
    if (!dead.length || (line !== null && !dead.every((p) => clock() > p.until + GRACE_MS))) return;
    if (line !== null) {
      await purse.loose(new Set()); // held here, if it was this browser's after all and its note was lost
      await purse.look();
      if (!(await fewer(n, purse.lots(await purse.coins())))) return;
    }
    for (const p of dead) p.s = 'back';
    write(n);
  }
  async function view(n, quiet, over) {
    const of = (...s) => n.parts.filter((p) => s.includes(p.s)), sats = (list) => sum(list, (p) => p.sats);
    const going = of('set', 'sent', 'going', 'anew'), sent = n.parts.map((p) => p.at || n.at);
    const slow = going.length > 0 && clock() - Math.min(...sent) > SLOW_MS;
    return { state: over ? 'over' : going.length || n.split ? 'going' : 'ending', sats: n.sats, payments: n.parts.length, moved: sats(of('landed')), going: sats(going), back: sats(of('back')),
      fee: sum(of('landed'), (p) => p.fee), here: await purse.figure(), quiet, slow, ...(slow ? { say: SAYS.slow } : {}) };
  }

  // ---- Now: what's moving, pushed on a little. The page asks on opening, and again every so often (follow).
  const step = () => under(async () => {
    let s = null;
    try { s = await look(); } catch {}
    let n = read();
    if (!n) {
      if (!s) return no('stage');
      if (!s.moving) { const sure = await known(s).then(() => true, (e) => { whyOf(e); return false; }); return { state: 'still', here: await purse.figure(), sure }; } // not sure: the mint isn't answering, so it may be out of date
      // On another phone, or this browser was wiped and the passkey brought it back. No figure: this one's may be wrong.
      if (!s.moving.parts) return { state: 'phone', say: SAYS.phone, sats: s.moving.sats, here: null };
      try { n = await taken(s.moving); } catch (e) { return no(whyOf(e), { state: 'phone', sats: s.moving.sats, here: null }); }
    }
    const line = s ? (s.moving?.id === n.id ? s.moving : null) : undefined;
    try { n = await reread(n, line); } catch (e) { return no(whyOf(e), { state: 'going', sats: n.sats, here: null }); }
    if (!n) return no('stage', { state: 'going', here: null });
    const r = await drive(n, line);
    return n.theirs && r.state !== 'over' ? { ...r, state: 'phone', say: r.say || SAYS.phone, here: null } : r;
  }, 0, () => { const n = read(); return { ...no('tab'), state: 'tab', ...(n ? { sats: n.sats, moved: sum(n.parts.filter((p) => p.s === 'landed'), (p) => p.sats) } : {}), here: null }; });
  // The note, this page's own too: another tab may have pushed it on since. Trusted for what it is, never for what it says
  // hasn't happened: a phone that died may have lost its last few. The stage was told before anything was sent, so it knows. Null: it can't be asked, so not yet.
  async function reread(n, line) {
    if (n.theirs) return n;
    if (line?.parts && (!n.parts.length || !n.told)) {
      const same = n.parts.length === line.parts.length && n.parts.every((p, i) => p.id === line.parts[i].id);
      if (!same) return taken(line); // the address went with the lost note, so it's only seen through
      n.told = true;
    }
    if (!n.told && line === undefined && !n.why) return null;
    if (!n.told && !n.why) n.why = 'press'; // the stage has no payments of it: none was sent, so it's all given back
    if (n.told) for (const p of n.parts) if (p.s === 'set') { p.s = 'sent'; p.at ||= n.at; } // maybe sent: the mint is asked first
    write(n);
    return n;
  }
  // Another browser's move, seen through from the stage's line: its change is made from the same key.
  async function taken(line) {
    await purse.look();
    for (const p of line.parts) await purse.past(p.k, p.from + p.n);
    const n = { id: line.id, at: line.at, sats: line.sats, fee: line.fee, theirs: true, told: true, lost: owed() + (line.landed.length ? 0 : line.parts[0].extra),
      parts: line.parts.map((p) => { const l = line.landed.find((x) => x.id === p.id); return { ...p, at: line.at, s: 'sent', ...(l ? { told: true, was: l.fee } : {}) }; }) };
    write(n);
    return n;
  }
  // One at a time on this page too: its own question isn't another tab.
  let last = Promise.resolve();
  const under = (...a) => { const r = last.then(() => alone(...a)); last = r.catch(() => {}); return r; };
  async function alone(fn, ms = 0, busy = () => no('tab')) {
    const r = await lock(async () => { try { return await fn(); } catch (e) { oops(e); return no('stopped', { say: 'It stopped. Open this page again.' }); } }, ms);
    return r === BUSY ? busy() : r === NONE ? no('old') : r;
  }

  return { ask, move, step, SAYS };
}
