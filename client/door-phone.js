// What the door phone knows and keeps (session wn14e): its door session, whether it's open or locked, the scans and
// presses still to send, the tickets it let in itself, and the last count. No screen in here (client/door.js draws), so
// test/door-fuzz.test.js runs this very code through thousands of nights.
//
// No signal, or a site that answers with an error, a Wi-Fi login page or nothing within 4 seconds: all the same to a door.
// The phone checks the ticket by its own list and the QR's freshness (door-offline.js), and keeps the scan with an id of
// its own, sent once it can be. What's kept is read back as if a stranger had written it: anything odd is left out.
import { checkAlone } from './door-offline.js';
import { scanAnswer, answerOf } from './door-words.js';
import { ukTime } from './ticketview.js';
import { dayToCome } from '../server/rules.js';

export const IDLE_MS = 10 * 60_000; // no scan for 10 minutes: locked
const KEY = 'nutpub-door-key'; // a door helper's door session (server/door-phones.js)
const OPEN = 'nutpub-door-open'; // '1' while the door is open on this phone
const AT = 'nutpub-door-at'; // when it was last used
const SHUT = 'nutpub-door-shut'; // '1' once the site has been told it's locked: that session only takes late lists now
const TONIGHT = 'nutpub-door-tonight'; // a Door pass for tonight: when it stops
const SENT = 'nutpub-door-q:'; // + a scan's id: one line each, so two tabs never write over each other's
const MINE = 'nutpub-door-in'; // this phone's own list of tickets let in tonight
const COUNT = 'nutpub-door-count';
const GIG = 'nutpub-door-gig';
const KEYS = 'nutpub-door-passkeys'; // the helper's public keys, to check their press with no signal
const ALL = /^nutpub-door(-|$)/; // everything above, and a demo's pass
const HEX32 = /^[0-9a-f]{32}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const KINDS = ['scan', 'out', 'back'];
const OLD_MS = 24 * 3_600_000; // the server takes no scan older than this
const BATCH = 25; // a list well under the server's 16 KB

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const is = (like, v) => typeof v === 'string' && like.test(v);
const whole = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : null);
const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };
export const ticketId = (proof) => String(proof).slice(0, 43); // the ticket's own bytes come first; the time and signature after
export const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

// A kept line, or null if it isn't one.
export function readLine(text) {
  const i = obj(parse(text));
  if (!i || !is(HEX32, i.id) || !KINDS.includes(i.kind) || !whole(i.at) || whole(i.n) === null) return null;
  if (i.kind === 'scan' && !is(/^[\w-]{40,400}$/, i.proof)) return null;
  return { id: i.id, kind: i.kind, at: i.at, n: i.n, ...(i.kind === 'scan' ? { proof: i.proof } : {}) };
}
// The last count, or null.
export function readCount(text, gig) {
  const c = obj(parse(text));
  const [came, inside, sold] = [whole(c?.came), whole(c?.inside), whole(c?.sold)];
  if (!c || c.gig !== gig || came === null || inside === null || inside > came) return null;
  return { inside, came, sold: sold ?? came, limit: whole(c.limit) || null, on: c.on !== false, reentry: ['stamp', 'wrist', 'none'].includes(c.reentry) ? c.reentry : 'stamp',
    drink: obj(c.drink) ? { until: is(/^\d\d:\d\d$/, c.drink.until) ? c.drink.until : '' } : null, skew: Number.isFinite(c.skew) && Math.abs(c.skew) < 1e11 ? c.skew : 0 };
}

// store: get, set (null removes) and keys, none of which throws. fetch: the browser's. changed: draw again.
// adopt: the artist's own browser's key, a demo's pass (sent with each question; neither locks).
export function doorPhone({ store, fetch, host, now = Date.now, changed = () => {}, adopt = () => ({}) }) {
  let sending = null;
  let turn = 0; // the order of presses made in the same millisecond
  const p = {
    signal: 'ok', // 'none': nothing got through; 'down': the site answered with an error
    session: HEX64.test(store.get(KEY) || '') ? store.get(KEY) : null,
    open: store.get(OPEN) === '1',
    tonight: whole(Number(store.get(TONIGHT))) || null,
    gig: '', // the stage and the gig's date: another night's list and count are never this one's
    counted: { inside: 0, came: 0, sold: 0, limit: null },
    known: false, // a real count this night, from the site or kept
    skew: 0, // the server's clock less this phone's
    queue: [],
    lastAt: () => Math.min(whole(Number(store.get(AT))) ?? 0, now()),
    now: () => now() + p.skew,
    touch() { store.set(AT, String(now())); },
    idle: () => !p.tonight && now() - p.lastAt() > IDLE_MS,
    over: () => !!p.tonight && p.now() >= p.tonight,
  };
  // ---- The lines still to send, oldest first.
  const inOrder = (a, b) => a.at - b.at || a.n - b.n;
  const readQueue = () => {
    const had = new Map(p.queue.map((i) => [i.id, i]));
    for (const k of store.keys().filter((x) => x.startsWith(SENT))) {
      const i = readLine(store.get(k));
      if (!i || k !== SENT + i.id || i.at < p.now() - OLD_MS) { store.set(k, null); if (i) had.delete(i.id); } else had.set(i.id, i);
    }
    p.queue = [...had.values()].sort(inOrder);
    return p.queue;
  };
  const later = (item) => {
    const i = { id: newId(), at: Math.round(p.now()), n: (turn += 1), ...item };
    if (p.queue.length && i.at < p.queue.at(-1).at) i.at = p.queue.at(-1).at; // the phone's clock put back: still in the order pressed
    p.queue.push(i);
    store.set(SENT + i.id, JSON.stringify(i));
    changed();
  };
  const take = (c) => { // the count, from an answer
    const [inside, came, sold] = [whole(c.inside), whole(c.came), whole(c.sold)];
    if (inside === null || came === null) return false;
    p.counted = { ...p.counted, inside, came, ...(sold === null ? {} : { sold }) };
    p.known = true;
    keepCount();
    return true;
  };
  const keepCount = () => { if (p.gig) store.set(COUNT, JSON.stringify({ ...p.counted, gig: p.gig, skew: p.skew })); };
  const step = (inside, came = 0) => { p.counted = { ...p.counted, inside: p.counted.inside + inside, came: p.counted.came + came }; keepCount(); changed(); };
  const mine = () => { const m = obj(parse(store.get(MINE))); return m?.gig === p.gig ? obj(m.in) || {} : {}; };
  const hereAt = (proof) => { const at = mine()[ticketId(proof)]; return whole(at) && at <= now() + 1000 ? at : null; };
  const noteIn = (proof) => store.set(MINE, JSON.stringify({ gig: p.gig, in: { ...mine(), [ticketId(proof)]: now() } }));

  // ---- One question to the site. A plain refusal has `status` and `error`; anything that isn't the site's own answer
  // (an error page, a login page, nothing in time) has none, and is no signal to the door.
  async function ask(method, path, body, key) {
    const { artist, pass } = adopt();
    let down = false;
    try {
      const r = await fetch(path, { method, headers: { 'X-Door': key || pass || '', 'X-Admin': artist || '', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(p.signal === 'ok' ? 4000 : 2000) });
      down = true;
      const data = r.status >= 500 || r.status === 429 ? null : obj(await r.json().catch(() => null));
      if (!data || (!r.ok && typeof data.error !== 'string')) throw new Error('down');
      if (p.signal !== 'ok') { p.signal = 'ok'; changed(); }
      if (!r.ok) throw Object.assign(new Error(data.detail || data.error || 'refused'), { status: r.status, error: data.error, asleep: !!data.asleep });
      return data;
    } catch (e) {
      if (e.status) throw e;
      const signal = down ? 'down' : 'none';
      if (p.signal !== signal) { p.signal = signal; changed(); }
      throw new Error('no answer');
    }
  }
  const inUse = () => p.open && !p.idle() && !p.over();
  // The site thinks this phone has been idle (it was scanning with no signal): told when it was last used, then asked again.
  p.api = async (method, path, body) => {
    const key = p.session;
    try { return await ask(method, path, body, key); } catch (e) {
      if (!e.asleep || !inUse()) throw e;
      await ask('POST', '/api/door/late', { items: [], ago: now() - p.lastAt() }, key);
      return ask(method, path, body, key);
    }
  };

  // ---- Sending what's kept. Resolves 'sent' (nothing left), 'full' (the same, but a Back in was held at a full room),
  // 'ended' (the artist ended this session: what counted is counted), 'locked' (the site no longer knows it) or 'kept'.
  // probe: ask even with nothing to send, to hear whether the artist ended this session.
  p.flush = (probe = false) => (sending && probe ? sending.then(() => p.flush(true)) : (sending ??= (async () => {
    const key = p.session;
    let full = false;
    while (readQueue().length || probe) {
      probe = false;
      const list = p.queue.slice(0, BATCH);
      const out = await ask('POST', '/api/door/late', { items: list.map(({ n, ...i }) => i), ...(inUse() ? { ago: now() - p.lastAt() } : {}) }, key);
      const done = new Set(Array.isArray(out.done) ? out.done : []);
      if (list.length && !list.some((i) => done.has(i.id))) return 'kept';
      p.queue = p.queue.filter((i) => !done.has(i.id));
      for (const i of list) if (done.has(i.id)) store.set(SENT + i.id, null);
      if (!p.queue.length) take(out);
      full ||= !!out.full;
      changed();
      if (out.ended && !p.queue.length) return 'ended';
    }
    return full ? 'full' : 'sent';
  })().catch((e) => (e.status === 403 ? 'locked' : 'kept')).finally(() => { sending = null; })));

  // ---- The count, the state, and whether the artist has seen this phone's last message.
  let told = 0; // the last use of this phone the site has heard of: Sell a ticket is use too, so both idle clocks agree
  p.count = async (msg = '') => {
    const used = p.lastAt();
    const q = new URLSearchParams({ ...(used > told ? { used: 1 } : {}), ...(msg ? { msg } : {}) }).toString();
    const c = await p.api('GET', `/api/door/count${q ? `?${q}` : ''}`);
    told = used;
    if (p.queue.length) return c; // something was pressed meanwhile: this count is from before it
    if (whole(c.inside) === null || whole(c.came) === null) throw new Error('no answer');
    if (Number.isFinite(c.now)) p.skew = c.now - now();
    p.counted = { ...p.counted, limit: whole(c.limit) || null, reentry: c.reentry, drink: obj(c.drink), on: c.on !== false };
    take(c);
    changed();
    return c;
  };

  // ---- A ticket held up: [answer, more], or null when the site won't have this phone (locked or ended).
  p.scan = async (proof) => {
    p.touch();
    const id = newId();
    const at = p.now(); // when it was held up: the wait below can be 4 seconds, and a good QR isn't old for that (mo36a)
    try {
      const out = await p.api('POST', '/api/door/scan', { proof, id });
      if (typeof out.result === 'string') {
        const key = scanAnswer(out, hereAt(proof) ?? undefined, now());
        take(out);
        if (key === 'in') noteIn(proof);
        return [key, { first: out.at, date: out.date }];
      }
    } catch (e) {
      if (e.status === 403) return null;
      if (e.status) return ['wait', {}];
    }
    // The scan keeps its id: if the first try did get through and only its answer was lost, it still counts once.
    const no = checkAlone(proof, at);
    if (no) return [no, {}];
    const date = /\d{4}-\d{2}-\d{2}$/.exec(p.gig)?.[0]; // the gig's day still to come: as the site says it, and nothing to send
    if (dayToCome(date, ukTime(at).slice(0, 10))) return ['night', { date }];
    const was = hereAt(proof);
    if (was) return [now() - was < 30_000 ? 'in' : 'already', { first: was }];
    const { limit, inside } = p.counted;
    if (limit && inside >= limit) return ['full', {}];
    later({ id, kind: 'scan', proof, at: Math.round(at) });
    noteIn(proof);
    step(1, 1);
    return ['in', {}];
  };
  // Back in, by their stamp or wristband. As scan.
  p.back = async () => {
    p.touch();
    const id = newId();
    try {
      const out = await p.api('POST', '/api/door/back', { id });
      if (typeof out.result === 'string') { take(out); changed(); return answerOf(out.result); }
    } catch (e) {
      if (e.status === 403) return null;
      if (e.status) return 'wait';
    }
    later({ id, kind: 'back' });
    if (p.counted.inside < p.counted.came) step(1);
    return 'back';
  };
  // Out and In: each press counted here at once, and sent in order. True: something to send.
  p.out = () => { if (!(p.counted.inside > 0)) return false; p.touch(); later({ kind: 'out' }); step(-1); return true; };
  p.in = () => { if (!(p.counted.came > p.counted.inside)) return false; p.touch(); later({ kind: 'back' }); step(1); return true; };

  // ---- Open and locked.
  p.setGig = (gig) => { // which gig this is: what's kept from another one goes
    p.gig = gig;
    const kept = readCount(store.get(COUNT), gig);
    if (kept) { const { skew, ...c } = kept; p.counted = c; p.skew = skew; p.known = true; }
    for (const k of [MINE, COUNT, KEYS]) if (store.get(k) !== null && obj(parse(store.get(k)))?.gig !== gig) store.set(k, null);
    readQueue();
  };
  p.setOpen = (key, { passkeys = null, tonight = null } = {}) => {
    if (p.session && p.session !== key) ask('POST', '/api/door/lock', null, p.session).catch(() => {}); // what it kept goes with the new one
    p.session = key; p.open = true; p.tonight = tonight;
    store.set(KEY, key); store.set(OPEN, '1'); store.set(SHUT, null); store.set(TONIGHT, tonight ? String(tonight) : null);
    if (Array.isArray(passkeys)) store.set(KEYS, JSON.stringify({ gig: p.gig, keys: passkeys }));
    p.touch();
  };
  // The helper's own public keys, kept since they opened tonight's door with a signal: [] if they haven't.
  p.passkeys = () => { const k = obj(parse(store.get(KEYS))); return k?.gig === p.gig && p.known && Array.isArray(k.keys) ? k.keys.filter((x) => obj(x) && typeof x.id === 'string' && typeof x.publicKey === 'string' && Number.isInteger(x.alg)) : []; };
  // Their press, checked on this phone: open again, with what the site knew of it (none: the list waits for the next press).
  p.reopen = () => { p.open = true; store.set(OPEN, '1'); p.touch(); };
  const forgetKey = (key) => { if (p.session === key) { p.session = null; store.set(KEY, null); } };
  p.lock = (probe = false) => { p.open = false; store.set(OPEN, null); return p.finish(probe); };
  // Locked: what's kept is sent, then the site is told too. With no signal both wait here for it. The key stays: if the
  // helper opens the door again with no signal, what they let in then is sent with it.
  p.finish = async (probe = false) => {
    const key = p.session;
    if (!key || p.open || (store.get(SHUT) === '1' && !probe && !readQueue().length)) return null;
    const r = await p.flush(probe);
    if (p.open || p.session !== key) return null;
    if (r === 'ended') { p.forget(); return r; }
    if (r === 'locked') { forgetKey(key); return r; }
    if (r === 'kept') return r;
    try { if ((await ask('POST', '/api/door/lock', null, key)).ok && p.session === key) store.set(SHUT, '1'); } catch {}
    return r;
  };
  // Finish ticket scanning, or the morning after: nothing of the night left on this phone.
  p.forget = () => {
    for (const k of store.keys()) if (ALL.test(k)) store.set(k, null);
    Object.assign(p, { session: null, open: false, tonight: null, queue: [], counted: { inside: 0, came: 0, sold: 0, limit: null }, known: false });
  };
  // The gig as its ticket page shows it, for a page opened with no signal.
  p.keepGig = (gig) => store.set(GIG, JSON.stringify(gig));
  // Gone once its night is over (6am): last month's door never opens for want of tonight's.
  p.keptGig = () => {
    const g = obj(parse(store.get(GIG)));
    return obj(g?.show) && obj(g.info) && obj(g.front) && is(/^\d{4}-\d{2}-\d{2}$/, g.show.date) && typeof g.show.artist === 'string'
      && now() < Date.parse(`${g.show.date}T12:00:00Z`) + 18 * 3_600_000 ? g : null;
  };
  // The morning after (6am) with nothing left to send: the door phone clears the night itself the next time the page
  // opens (wn14e-b, for the Privacy page), as Finish ticket scanning would. Scans still unsent keep it until they've gone.
  p.nightOver = () => {
    const g = obj(parse(store.get(GIG)));
    return !!g && is(/^\d{4}-\d{2}-\d{2}$/, g.show?.date) && now() >= Date.parse(`${g.show.date}T12:00:00Z`) + 18 * 3_600_000 && !readQueue().length;
  };
  p.gigId = (show) => `${host} ${typeof show?.date === 'string' ? show.date : ''}`;
  return p;
}
