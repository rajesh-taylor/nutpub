// How much one internet address may take, so one person can't take everything (session fx02): free tickets, practice gigs,
// a free stream's places, card payments started. A pub's wifi is one address for the whole room, so each number lets a
// room through, and whoever is held up reads what to do.
//
// Counted in memory only, in the stage itself, and forgotten an hour after the last one: nothing is written down, as the
// Privacy page says. thenutpub.com has no memory of its own (its stage is D1), so one Durable Object that stores nothing
// counts for it (FRONT; stage.js, count). A limit never breaks a page: if the count can't be asked, nobody is held up.
// One thing is written: how many times that day each limit held somebody up, a number and nothing else (keepHeld), so the
// numbers above can be looked at again. npm run live-check reads it; no page does.
import { stageDb } from './db.js';
import { LIMITS } from './config.js';

const HOUR = 3_600_000;
export const TICKETS = { burst: 15, every: 10_000, line: 45 }; // 15 at once, then one every 10 s; 45 wait their turn
export const CARDS = { burst: 30, every: 20_000 }; // card payments started, tickets and tips
export const PRACTICE = { hour: 30, closing: 10 }; // an hour; the first 10 may close an old practice gig to make room
export const half = (places) => Math.ceil(places / 2); // of a free stream, and of a free gig's tickets before its day
const MOST_KEPT = 20_000; // addresses remembered at once: past it the oldest is forgotten

// An address as it's counted: IPv4 whole; IPv6 by its first 56 bits, as one home or one phone has many of those.
export function addressOf(ip) {
  const text = String(ip || '').trim().toLowerCase();
  const v4 = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/.exec(text);
  if (v4) return v4[1];
  if (!/^[0-9a-f:]+$/.test(text) || !text.includes(':')) return null;
  const [head, tail] = text.split('::');
  const left = head ? head.split(':') : [], right = tail ? tail.split(':') : [];
  const all = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  if (all.length !== 8) return null;
  return all.slice(0, 4).map((x, i) => (parseInt(x || '0', 16) & (i === 3 ? 0xff00 : 0xffff)).toString(16)).join(':');
}

// The counts themselves. Every step is done in one go (no waiting inside), so two requests at once can't both have the last.
export class Counts {
  constructor(clock = () => Date.now(), awake = () => {}, write = null) { this.clock = clock; this.awake = awake; this.write = write; this.kept = new Map(); this.seats = new Map(); this.held = {}; this.writing = null; }

  // What's kept for one address and one job, or a new, empty note. Its hour starts again with each use.
  note(job, who) {
    const now = this.clock(), key = `${job} ${who}`;
    let n = this.kept.get(key);
    if (!n || now - n.at > HOUR) n = { taken: 0, next: 0, turns: new Map(), starts: [] };
    n.at = now;
    this.kept.delete(key); // to the end: the Map stays in order of use
    this.kept.set(key, n);
    for (const [k, v] of this.kept) { if (this.kept.size <= MOST_KEPT && now - v.at <= HOUR) break; this.kept.delete(k); }
    this.awake();
    return n;
  }
  // Is there anything left to remember?
  any() { const now = this.clock(); return [...this.kept.values()].some((n) => now - n.at <= HOUR) || [...this.seats.values()].some((s) => s.until > now); }

  // One more, at a pace: `burst` at once, then one every `every` ms. { ok }, or how long to wait. most: no more than this
  // many in all ({ share: true } past it). line: that many may wait their turn, each told when it comes (`as`: whose
  // turn); with no line, or a full one, the answer is only no.
  take(job, who, as, { burst, every, line = 0, most = null }) {
    const now = this.clock(), n = this.note(job, who);
    for (const [k, t] of n.turns) if (now - t > HOUR) n.turns.delete(k);
    const turn = n.turns.get(as);
    if (most !== null && n.taken + n.turns.size - (turn ? 1 : 0) >= most) return { share: true };
    if (turn) {
      if (turn > now) return { wait: turn - now };
      n.turns.delete(as);
    } else {
      const next = Math.max(n.next, now), mine = next - (burst - 1) * every;
      if (mine > now) {
        if ([...n.turns.values()].filter((t) => t > now).length >= line) return line ? { share: true } : { wait: mine - now };
        n.turns.set(as, mine);
        n.next = next + every;
        return { wait: mine - now };
      }
      n.next = next + every;
    }
    n.taken += 1;
    return { ok: true };
  }
  // It came to nothing (the last place went a moment ago): not counted.
  giveBack(job, who) { const n = this.note(job, who); n.taken = Math.max(0, n.taken - 1); }

  // A practice gig started: { ok, closing } (closing: it may close an old one to make room), or { share }.
  start(who, { hour, closing }) {
    const now = this.clock(), n = this.note('practice', who);
    n.starts = n.starts.filter((t) => now - t < HOUR);
    if (n.starts.length >= hour) return { share: true };
    n.starts.push(now);
    return { ok: true, closing: n.starts.length <= closing };
  }
  notStarted(who) { this.note('practice', who).starts.pop(); }

  // A place at the stream until `until` (ms). most: the most this address may have, itself included; null: it's there already.
  sit(as, who, until, most) {
    const now = this.clock();
    let n = 0;
    for (const [k, s] of this.seats) { if (s.until <= now) this.seats.delete(k); else if (s.who === who && k !== as) n += 1; }
    if (most !== null && n >= most) return { share: true };
    this.seats.set(as, { who, until });
    this.awake();
    return { ok: true };
  }

  // Somebody was held up by this limit: one more. Written down together, five seconds after the first, so a script that's
  // refused a thousand times makes one small write, not a thousand.
  heldUp(what) {
    this.held[what] = (this.held[what] || 0) + 1;
    if (this.write) this.writing ??= setTimeout(() => this.writeHeld(), 5000);
  }
  async writeHeld() {
    const { held } = this;
    this.held = {}; this.writing = null;
    try { await this.write(held, this.clock()); } catch (e) { console.log(`limits: the day's count not written: ${String(e.message || e).slice(0, 120)}`); }
  }
}

// The day's numbers, in thenutpub.com's own database whichever stage they come from: kv 'held:<UK date>', { tickets: 3 }.
// Kept 90 days.
export const HELD = { ticketsWait: 'told to wait for a free ticket', tickets: 'refused a free ticket', practice: 'refused a practice gig', stream: 'refused a free stream', cards: 'told to press again to pay by card', places: 'told to press again to pay in Bitcoin' };
const ukDay = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
export async function keepHeld(d1, held, at = Date.now()) {
  const day = `held:${ukDay(at)}`;
  await d1.batch([...Object.entries(held).filter(([what]) => what in HELD).map(([what, n]) => d1.prepare(`INSERT INTO kv (key, value) VALUES (?1, json_object(?2, ?3))
    ON CONFLICT(key) DO UPDATE SET value = json_set(value, '$.' || ?2, COALESCE(json_extract(value, '$.' || ?2), 0) + ?3)`).bind(day, what, n)),
  d1.prepare("DELETE FROM kv WHERE key LIKE 'held:%' AND key < ?").bind(`held:${ukDay(at - 90 * 86_400_000)}`)]);
}

// ---- Asked by the routes. The visitor's address is Cloudflare's own word for it (a visitor can't set it). Localhost isn't
// counted (the page checks start dozens of practice gigs) unless LIMITS=1.
export const FRONT = 'the front door’s counts'; // never a stage's name: those have no spaces
const HERE = /^(127\.0\.0\.1|\[::1\]|(.*\.)?localhost)$/;
export const isHere = (host) => HERE.test(host); // this Mac, never the live site
let told = false;
const whoIn = (c) => {
  if (isHere(c.url.hostname) && !LIMITS) return null;
  const who = addressOf(c.req.headers.get('CF-Connecting-IP'));
  if (!who && !told) { told = true; console.log('limits: no visitor address came with a request, so it wasn’t counted'); }
  return who;
};
async function ask(c, what, ...args) {
  const mine = stageDb()?.counts;
  if (mine) return mine[what](...args);
  try { return await c.env.STAGES.get(c.env.STAGES.idFromName(FRONT)).count(what, ...args); } catch (e) {
    console.log(`limits: not counted: ${String(e.message || e).slice(0, 120)}`);
    return null;
  }
}
const YES = { ok: true };
export async function takeTicket(c, most) { const who = whoIn(c); return (who && (await ask(c, 'take', 'ticket', who, c.pass, { ...TICKETS, most }))) || YES; }
export async function ticketBack(c) { const who = whoIn(c); if (who) await ask(c, 'giveBack', 'ticket', who); }
export async function startCard(c) { const who = whoIn(c); return (who && (await ask(c, 'take', 'card', who, '', CARDS))) || YES; }
export async function startPractice(c) { const who = whoIn(c); return (who && (await ask(c, 'start', who, PRACTICE))) || { ok: true, closing: true }; }
export async function notStarted(c) { const who = whoIn(c); if (who) await ask(c, 'notStarted', who); }
export async function heldUp(c, what) { if (whoIn(c)) await ask(c, 'heldUp', what); }
// A place kept while a ticket is paid for in Bitcoin (places.js): so many at once from one address, apart from the stream's.
export async function holdPlace(c, until, most) { const who = whoIn(c); return (who && (await ask(c, 'sit', `place ${c.pass}`, `place ${who}`, until, most))) || YES; }
export async function sitDown(c, until, most) { const who = whoIn(c); return (who && (await ask(c, 'sit', c.pass, who, until, most))) || YES; }

// ---- What they read. seconds: rounded up to the ten.
const WIFI = 'Switch your wifi off, then press again.';
const tens = (ms) => Math.max(1, Math.ceil(ms / 10_000)) * 10;
const inAbout = (ms) => (tens(ms) <= 90 ? `${tens(ms)} seconds` : `${Math.ceil(ms / 60_000)} minutes`);
export const BUSY = {
  ticketSoon: (ms) => `Lots of tickets at once. Yours comes in about ${inAbout(ms)}.`,
  tickets: `Lots of tickets have gone to this wifi. ${WIFI}`,
  practice: `Lots of practice gigs from this wifi. ${WIFI}`,
  stream: 'Lots of people on this wifi are watching. Switch your wifi off, or share a screen.',
  card: (ms) => `Nothing was taken. Lots of people are paying at once: press again in ${tens(ms)} seconds.`,
};
