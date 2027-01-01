// A Bitcoin payment from the press to the answer (session fx04), for tickets, tips, minutes and the replay.
//
// The sats are locked to the artist the moment the mint makes them, so a payment is written down on this phone BEFORE the
// mint is asked, and crossed out only when the NutPub has answered for it. Whatever happens in between (no signal, the tab
// closed, the phone off), the same payment is sent again: on the next press, or by itself on the next visit. The NutPub
// takes each coin once, so it's paid once, never twice and never lost.
//
// A note: { id, what, url, extra, pass, sats, at, op, token, first, ... }. op: the wallet's own record (Coco), which can still
// say whether the mint made the coins; token: the payment itself, once made. No key of a mod or the artist is ever in one.
// No page in here, only its rules: test/paying.test.js cuts the signal at every step.

import { W, HEAD, satsWords } from './viewer/received.js';

const KEPT_MS = 14 * 86400e3;  // after this, a no from the NutPub is the end of it; with no answer it's still kept
const TIP_MS = 12 * 3600e3;    // an older tip goes to the artist without its words: another night's chat isn't its place
const NAMED_MS = 60_000;       // the coins are asked of the mint this soon after the NutPub was told of them, or not at all
const TRY_MS = 20_000;         // one question's most
const AGAIN = Symbol('ask again');

export const KEPT = `${HEAD.cut}. ${W.safe}`; // safe either way: it goes through, or nothing was paid and the page says so
export const NOTHING = 'No signal. Press again.'; // nothing was paid
const waiting = () => Object.assign(new Error(KEPT), { code: 'waiting' });
const nothing = () => Object.assign(new Error(NOTHING), { code: 'nothing' });
const at = (name) => `${name}-paying:`;

// The payments kept in this browser for one wallet, oldest first.
export function kept(name, store = globalThis.localStorage) {
  const out = [];
  try {
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key?.startsWith(at(name))) { try { const e = JSON.parse(store.getItem(key)); if (e?.id && e.op) out.push(e); } catch {} }
    }
  } catch {}
  return out.sort((a, b) => a.at - b.at);
}

// One payment at a time in this browser, in every tab. what: 'paying', or 'wallet' (wallet.js: the coins themselves). A payment
// takes the wallet inside it, never the other way round, so the two can't wait for each other.
const chains = {};
export function oneAtATime(name, what = 'paying') {
  const key = `${name}-${what}`;
  if (globalThis.navigator?.locks?.request) return (fn) => navigator.locks.request(key, fn);
  return (fn) => { const run = (chains[key] || Promise.resolve()).then(fn); chains[key] = run.catch(() => {}); return run; };
}

// name: the wallet's (wallet.js). wallet(): it, opened if need be. pass(): this phone's. headers(): sent with every payment
// and never written down. only: the kinds this page looks after by itself. live(): the show is on, so a minute paid for can
// still be watched. later(e, res): one that came through by itself. late(e): what it was for has gone; the artist has it.
// unpaid(e): it never reached the mint, so nothing was paid after all (the page had said it was kept).
// trying(done, e): asked again with the same payment. most, on each payment: the price the page showed.
export function payments({ name, wallet, pass = () => '', headers = () => ({}), only = null, live = () => false, later = () => {}, late: tooLate = () => {}, unpaid = () => {},
  trying = () => {}, tries = () => 10, store = globalThis.localStorage, ask = (...a) => fetch(...a), lock = oneAtATime(name), now = Date.now,
  wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), cap = 30_000 }) {
  const mine = new Set(); // on their way from this page just now
  const write = (e) => { try { store.setItem(at(name) + e.id, JSON.stringify(e)); return true; } catch { return false; } };
  const read = (id) => { try { return JSON.parse(store.getItem(at(name) + id)); } catch { return null; } };
  const cross = (e) => { try { store.removeItem(at(name) + e.id); } catch {} };
  const list = () => kept(name, store);
  const get = (url, opts) => ask(url, { ...opts, ...(AbortSignal.timeout ? { signal: AbortSignal.timeout(TRY_MS) } : {}) });
  const whose = (e) => ({ ...(e.pass ? { 'X-Pass': e.pass } : {}), ...(e.what === 'aside' && e.fee ? { 'X-Mint-Fee': String(e.fee) } : {}), ...headers() }); // the mint's charge, for the artist's own receipt (as01c)
  const forPlay = (e) => e.what === 'minute' || e.what === 'piece';
  const artists = (e) => e.what === 'upfront' || e.what === 'aside'; // the artist's own, sent only with their key: never by itself, never as a late tip

  // ---- A ticket's place at the NutPub (server/places.js).
  const place = (e, coins, not) => get('/api/door/ticket/place', { method: 'POST', headers: { ...whose(e), 'Content-Type': 'application/json' }, body: JSON.stringify({ coins, not }) });
  // It was never paid: crossed out, and a ticket's place given back (if that can't be said now, on the next visit).
  async function never(e) {
    if (e.what === 'ticket' && e.named) {
      const res = await place(e, undefined, e.first).catch(() => null);
      if (!res || res.status >= 500) return void write({ ...e, gone: true });
    }
    cross(e);
  }
  // Told of the coins, the NutPub keeps the place until the mint has answered. Its answer if there's nothing to pay for.
  async function nameCoins(e, coins) {
    const gone = list().find((x) => x.gone && x.what === 'ticket' && x.pass === e.pass);
    e.named = true; write(e);
    let res = null;
    for (let i = 0; i < 3 && (!res || res.status >= 500); i += 1) {
      if (i) await wait(1000);
      res = await place(e, coins, gone?.first).catch(() => null);
    }
    if (!res) throw nothing();
    const b = await res.clone().json().catch(() => ({}));
    if (b.error === 'ask_again') throw Object.assign(nothing(), { code: 'ask_again' });
    if (!res.ok) throw Object.assign(new Error(b.detail || b.error || NOTHING), { code: b.error });
    if (gone) cross(gone);
    return b.in ? res : null;
  }

  // ---- The coins of a note: the payment with them, or null: the mint never made them, so nothing was paid.
  async function made(e) {
    if (e.token) return e;
    const w = await wallet();
    const token = await w.made(e.op, e.at).catch(() => { throw waiting(); }); // nobody can say yet
    if (!token) { await never(e); return null; }
    const it = { ...e, token };
    if (write(it)) await w.done(e.op);
    return it;
  }
  const same = (e, want) => !e.gone && e.what === want.what && e.pass === pass()
    && (e.what !== 'tip' || (e.url === want.url && (e.extra?.['X-Message'] || '') === (want.keep?.['X-Message'] || '')));

  // A minute comes off the whole show's price, and the replay's: one paid for and not answered yet (on its way from another tab, or its signal
  // went) gets there first, or both would be paid in full (fz01a). No answer about it: nothing else is paid for meanwhile.
  const lessMinutes = (want) => want.what === 'replay' || (want.what === 'ticket' && want.url.includes('as=home'));
  async function minutesFirst() {
    const out = () => list().filter((e) => forPlay(e) && !e.gone && e.pass === pass());
    for (let i = 0; i < 12 && out().some((e) => e.token && now() - e.at < TRY_MS); i += 1) await wait(250); // its own tab hears first
    for (const e of out()) {
      const it = await made(e).catch(() => { throw nothing(); });
      if (it && (await giveLate(it)) === null) throw nothing();
    }
  }

  // Inside the lock: one kept from before (a minute's pays for the minute asked for now, whichever that is), or a new one. { e } with its coins, or { res }: nothing to pay.
  async function start(want, s) {
    for (const old of list().filter((e) => same(e, want))) { s.about(old); const e = await made(old); if (e) return { e: forPlay(e) ? { ...e, url: want.url } : e }; s.about(null); }
    if (lessMinutes(want)) await minutesFirst();
    const res = await get(want.url, { method: want.method || 'GET', headers: { ...(pass() ? { 'X-Pass': pass() } : {}), ...headers(), ...want.keep, ...want.extra } }).catch(() => { throw nothing(); });
    if (res.status !== 402) return { res };
    const dearer = (asks) => Object.assign(new Error(W.dearer(satsWords(asks))), { code: 'dearer', asks });
    const { amount } = await res.clone().json().catch(() => { throw nothing(); });
    if (want.most && amount > want.most) throw dearer(amount); // never more than the price on the page
    const w = await wallet();
    if (s.left) throw nothing();
    const p = await w.prepare(res.headers.get('X-Cashu'));
    if (want.most && p.sats > want.most) { await w.cancel(p.op); throw dearer(p.sats); }
    if (want.room && p.sats + p.fee > want.room()) { await w.cancel(p.op); throw Object.assign(new Error('The limit.'), { code: 'limit' }); } // the mint's fee counts: it leaves the wallet too
    const began = now();
    const e = { id: `${began.toString(36)}${Math.random().toString(36).slice(2, 8)}`, what: want.what, url: want.url, ...(want.method ? { method: want.method } : {}),
      extra: want.keep || {}, pass: pass(), sats: p.sats, fee: p.fee, at: began, op: p.op, first: p.first, ...(want.note || {}) };
    const undo = async (x) => { await w.cancel(p.op); await never(e); throw x; };
    if (!write(e)) { await w.cancel(p.op); throw new Error('This browser can’t keep a payment safe just now. Use another browser.'); } // no note, no payment
    if (want.what === 'ticket') {
      const has = await nameCoins(e, p.coins).catch(undo);
      if (has) { await w.cancel(p.op); cross(e); return { res: has }; }
    }
    if (s.left || now() - began > NAMED_MS) await undo(nothing());
    s.about(e);
    e.at = now(); write(e);
    let token;
    // Crossed out only when the wallet knows it was never made. Any other trouble (a tab closing, a full disk): kept, and asked about later.
    try { token = await w.make(p.op, e.at); } catch (x) { if (x.code !== 'unpaid') throw waiting(); await never(e); throw x; }
    e.token = token;
    if (write(e)) await w.done(p.op);
    return { e };
  }

  // ---- Sent, and sent again. The answer, or AGAIN: this one was used before, so the page may ask afresh.
  async function land(e, { extra = {}, most = 1 } = {}) {
    for (let i = 0; ; i += 1) {
      const body = e.event ? JSON.stringify({ event: e.event }) : undefined;
      const res = await get(e.url, { method: e.method || 'GET', headers: { ...extra, ...e.extra, ...whose(e), 'X-Cashu': e.token, 'X-Kept': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body }).catch(() => null);
      if (res && res.status < 500 && res.status !== 429) { if (i) trying(true, e); return answered(e, res); }
      if (i + 1 >= most) throw waiting();
      trying(false, e);
      await wait(1500);
    }
  }
  // A Nutzap the fan never signed, or one the NutPub turned down: a plain tip, without their name.
  const plain = ({ event, zap, method, notBefore, ...e }) => ({ ...e, url: `/api/tip/${e.sats}` });
  const tipIn = (e, plainly = false) => Object.assign(Response.json({ tipped: e.sats }), { paidWith: e.token, plain: plainly });
  async function answered(e, res) {
    if (res.ok) {
      if (res.headers.get('X-Paid')) { cross(e); res.paidWith = e.token; res.sats = e.sats; res.fee = e.fee || 0; return res; }
      // Let in without it. A minute's waits for the next minute; anything else came through before, or is the artist's.
      if (!forPlay(e) && !artists(e)) await giveLate(e);
      return res;
    }
    const why = (await res.clone().json().catch(() => ({}))).error;
    if (why === 'reused') { cross(e); return e.what === 'tip' || e.what === 'aside' ? tipIn(e) : AGAIN; } // one set aside: that was it, not another
    if (e.what === 'tip') {
      if (e.zap) { const it = plain(e); write(it); const out = await land(it); if (out?.ok) out.plain = true; return out; } // a Nutzap that didn't pass
      if (why === 'not_welcome' && e.extra?.['X-Message']) { const it = { ...e, extra: {} }; write(it); return land(it); } // its words aren't: it goes without
      return (await giveLate(e)) ? tipIn(e) : res;
    }
    if (e.what === 'replay' || (forPlay(e) && !live())) await giveLate(e);
    return res;
  }
  // What it was for has gone. The coins were locked to the artist when they were made: nobody else can ever have them.
  async function giveLate(e) {
    // A minute says whose it was and when, and a replay which night's: it counts towards that replay, or buys it (ty01b).
    const res = await get(`/api/late?what=${e.what}`, { method: 'POST', headers: { 'X-Cashu': e.token, ...(e.pass && (forPlay(e) || e.what === 'replay') ? { 'X-Pass': e.pass, 'X-At': String(e.at), 'X-Of': e.of ?? '-' } : {}) } }).catch(() => null);
    if (!res || res.status >= 500 || res.status === 429) return null; // no answer yet
    const why = res.ok ? '' : (await res.json().catch(() => ({}))).error;
    if (!res.ok && why !== 'reused') return false;
    cross(e);
    if (res.ok) tooLate(e);
    return true;
  }

  // want: { what, url, method, extra (headers, for this press only), keep (headers written down with it), most, note, room }.
  // room: what's left of the fan's own limit (dg01f), asked once the mint's fee is known: past it, nothing is paid ('limit').
  // The answer, as fetch gives it (paidWith: the payment that did it; fee: the mint's, for it). Throws with a code: 'waiting' (kept, and it comes
  // through by itself), 'nothing' (no signal, nothing paid), 'dearer' (asks: the new price; nothing paid).
  async function go(want, s) {
    for (let i = 0; i < 4; i += 1) {
      let it;
      try { it = await lock(() => (s.left ? Promise.reject(nothing()) : start(want, s))); } catch (x) { if (x.code === 'ask_again' && i < 2) continue; throw x; }
      if (!it.e) return it.res;
      s.about(it.e);
      if (want.hold) return it.e;
      const out = await land(it.e, { extra: want.extra, most: tries() });
      if (out !== AGAIN) return out;
      s.about(null);
    }
    throw nothing();
  }
  async function pay(want) {
    // s.e: the payment this press is about, once there is one. s.left: the page has stopped waiting for it.
    const s = { left: false, e: null, about(e) { if (s.e) mine.delete(s.e.id); s.e = e; if (e) mine.add(e.id); } };
    const job = go(want, s);
    job.then((out) => { if (s.left && s.e && out?.ok) later(s.e, out); }, () => {}).finally(() => { if (s.e) mine.delete(s.e.id); });
    return Promise.race([job, wait(cap).then(() => { s.left = true; throw s.e ? waiting() : nothing(); })]);
  }

  // A Nutzap: paid, then signed by the fan, which can take minutes, so it's held back from going by itself meanwhile.
  // send(event): with the fan's signed note, or null: a plain tip.
  async function hold(want, ms) {
    const e = await pay({ ...want, hold: true, note: { ...want.note, notBefore: now() + ms } }).catch((x) => {
      for (const k of list()) if (x.code === 'waiting' && k.notBefore && same(k, want)) write({ ...k, notBefore: 0 }); // cut off before there was anything to sign: nothing to wait for
      throw x;
    });
    if (!e.token) return { res: e }; // an answer, nothing to pay
    return {
      e,
      async send(event) {
        const had = read(e.id);
        if (!had) return tipIn(e, true); // it went by itself while the fan was signing
        const it = event ? { ...had, notBefore: 0, event } : plain(had);
        write(it);
        mine.add(e.id);
        try { return await land(it, { most: tries() }); } finally { mine.delete(e.id); }
      },
    };
  }

  // ---- By itself: on the next visit, and while the page is open, until nothing is kept.
  let going = false;
  async function resume() {
    if (going) return;
    going = true;
    try {
      for (const seen of list()) {
        if (mine.has(seen.id) || (seen.notBefore || 0) > now() || (only && !only.includes(seen.what))) continue;
        const old = now() - seen.at > KEPT_MS;
        try {
          if (seen.gone) { await never(seen); continue; }
          let x = null;
          const e = await lock(() => { x = read(seen.id); return x && !x.gone ? made(x) : null; });
          if (!e && x && !x.gone && !forPlay(x) && !artists(x)) unpaid(x);
          if (!e || artists(e) || (forPlay(e) && live())) continue; // a minute waits for Play
          if (forPlay(e) || (e.what === 'tip' && now() - e.at > TIP_MS)) { if ((await giveLate(e)) === false && old) cross(e); continue; }
          const it = e.zap && !e.event ? plain(e) : e;
          const res = await land(it);
          if (res !== AGAIN && res.ok) later(e, res);
          else if (old && res !== AGAIN && read(e.id) && (await giveLate(e)) === false) cross(e);
        } catch (x) { if (x.code !== 'waiting') console.info(`[wallet] a payment is still kept: ${x.message}`); }
      }
    } finally { going = false; }
  }
  function watch(every = 15_000) {
    const look = () => { if (document.visibilityState !== 'hidden' && list().length) resume(); };
    look();
    addEventListener('online', look);
    document.addEventListener('visibilitychange', look);
    setInterval(look, every);
  }
  return { pay, hold, resume, watch, list };
}
