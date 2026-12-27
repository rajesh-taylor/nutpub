// Phones that move sats out, for moving.test.js (session ms01a): the real rules (client/move/), the wallet's own store, a real stage
// with a real passkey, and the tests' mint. A phone can be closed before or after any step it takes, and any answer lost,
// or left on its way to turn up later. scripts/moving.js does the same in real browsers.
import { MemoryRepositories } from '@cashu/coco-core';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { storage, d1, STAGE, SETUP } from './stage-kit.js';
import { mint, MINT, KEYSET } from './mint-kit.js';
import { configure } from '../server/config.js';
import { sqliteStage, withStage, useDb } from '../server/db.js';
import { b64u } from '../server/passkey.js';
import { mountMoving } from '../server/moving.js';
import { purse } from '../client/move/purse.js';
import { moving, walletLock } from '../client/move/moving.js';
import { Amount, OutputData } from '@cashu/cashu-ts';

export const TO = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4', TO2 = 'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0';
export const LONGY = 'cred-LONGYlongyLONGY', JO = 'cred-PRODUCERprod33', AWAY = 'cred-OTHERSTAGEother';
const utf8 = new TextEncoder();
const sha256 = async (b) => new Uint8Array(await crypto.subtle.digest('SHA-256', b));
const cat = (...p) => Uint8Array.from(p.flatMap((x) => [...x]));
const der = (raw) => { const int = (b) => { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; b = b.slice(i); if (b[0] & 0x80) b = cat([0], b); return cat([0x02, b.length], b); }; const body = cat(int(raw.slice(0, 32)), int(raw.slice(32))); return cat([0x30, body.length], body); };
async function passkey(id) {
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return { id, publicKey: b64u.enc(await crypto.subtle.exportKey('spki', keys.publicKey)),
    // face: false: somebody touched it, and it didn't ask who.
    press: async (challenge, { origin = `https://${STAGE}.thenutpub.com`, face = true } = {}) => {
      const ad = cat(await sha256(utf8.encode('thenutpub.com')), [0x01 | (face ? 0x04 : 0) | 0x08 | 0x10], [0, 0, 0, 0]);
      const cd = b64u.enc(utf8.encode(JSON.stringify({ type: 'webauthn.get', challenge, origin, crossOrigin: false })));
      const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, cat(ad, await sha256(b64u.dec(cd)))));
      return { id, clientDataJSON: cd, authenticatorData: b64u.enc(ad), signature: b64u.enc(der(sig)) };
    } };
}
const keys = Object.fromEntries(await Promise.all([LONGY, JO, AWAY].map(async (id) => [id, await passkey(id)])));
export const pressOf = (id, challenge, how) => keys[id].press(challenge, how);

// Coins by name, for the many nights (mint-kit's QUICK).
const byName = { coin: (amount, seed, counter, k) => { const name = `${seed}:${k}:${counter}`; return { B_: `B${name}`, secret: name, proof: (sig) => ({ id: k, amount: sig.amount, secret: name, C: sig.C_ }) }; }, y: (secret) => `Y${secret}` };

// The stage reads Date.now: put to the night's own clock while it's asked, by as many of that night's phones at once as like;
// another night waits.
const NOW = Date.now;
let owner = null, inside = 0, waiting = [];
async function at(clock, fn) {
  while (owner && owner !== clock) await new Promise((ok) => waiting.push(ok));
  owner = clock; inside += 1; Date.now = clock;
  try { return await fn(); } finally { if (!(inside -= 1)) { owner = null; Date.now = NOW; waiting.splice(0).forEach((f) => f()); } }
}

// Everything there is: one mint, one stage, a clock everybody shares, and what must never be in a log.
const schema = readFileSync('schema.sql', 'utf8');
export function world({ quick = true, lot } = {}) { // lot: coins in one swap (purse.js)
  const w = { time: Date.parse('2027-01-15T22:00:00Z'), secrets: new Set([TO, TO2]), presses: 0, agreed: new Set() }; // agreed: the mint's numbers that were on the stage, under a press, before anything was sent
  const clock = () => w.time;
  const m = w.mint = mint({ quick, clock });
  const store = storage(); store.sql.exec(schema);
  const front = new DatabaseSync(':memory:'); front.exec(schema);
  const add = (id, stage, role) => { front.prepare('INSERT INTO artist_keys (id, name, pubkey, alg, synced, created, artist) VALUES (?, ?, ?, -7, 1, ?, ?)').run(id, id, keys[id].publicKey, '2026-12-01', id); front.prepare('INSERT INTO key_stages (key, stage, role, created) VALUES (?, ?, ?, ?)').run(id, stage, role, '2026-12-01'); };
  add(LONGY, STAGE, 'artist'); add(JO, STAGE, 'producer'); add(AWAY, 'q8w7e6', 'artist');
  const env = { DB: d1(front), MINT_URL: MINT, MINT_TEST: '1', SITE_URL: 'https://thenutpub.com', ADMIN_KEY: 'x' };
  configure(env); useDb(env.DB);
  const stage = sqliteStage(store, { id: STAGE, adminKey: SETUP }), table = {};
  const admin = (c) => (c.req.headers.get('X-Admin') === SETUP ? null : Response.json({ error: 'forbidden' }, { status: 403 }));
  mountMoving((method, path, ...steps) => { table[`${method} ${path}`] = async (c) => { for (const s of steps) { const r = await s(c); if (r) return r; } }; }, admin);
  w.db = store.db;
  w.call = (method, path, body, headers = { 'X-Admin': SETUP }) => at(clock, () => withStage(stage, async () => {
    const req = new Request(`https://${STAGE}.thenutpub.com${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const res = await table[`${method} ${path}`]({ req, url: new URL(req.url), params: {}, env });
    if (res.status === 200 && path.endsWith('/parts')) for (const p of body.parts) w.agreed.add(p.q);
    return { status: res.status, ...(await res.json()) };
  }));
  w.moves = () => store.db.prepare('SELECT id, sats, fee, gig FROM moves').all();
  w.line = () => store.db.prepare('SELECT * FROM moving').get();
  w.fresh = () => { store.db.exec('DELETE FROM moves; DELETE FROM moving; DELETE FROM challenges'); m.paid.length = 0; m.taken = 0; m.quotes.clear(); };
  // A browser's storage, which outlives its pages. seed: whose wallet.
  w.browser = (seed = quick ? 'longy' : new Uint8Array(64).fill(7)) => {
    const kept = new Map(), past = [null], NOTE = 'nutpub-moving', was = () => past.push(kept.get(NOTE) ?? null);
    return { seed, repo: new MemoryRepositories(), kept, store: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, String(v)); if (k === NOTE) was(); }, removeItem: (k) => { kept.delete(k); if (k === NOTE) was(); } }, lock: { held: null },
      // A phone that died: a browser writes its notes to the disk a little later, so the last few never got there.
      behind(n) { const v = past[Math.max(0, past.length - 1 - n)]; if (v) kept.set(NOTE, v); else kept.delete(NOTE); was(); } };
  };
  // Sats in a wallet, as coins the mint has signed from this seed.
  w.fund = async (b, sats, into = b) => {
    const amounts = m.split(sats), at = (await b.repo.counterRepository.getCounter(MINT, KEYSET))?.counter ?? 0;
    const make = quick ? byName.coin : (a, s, c, k) => { const o = OutputData.createSingleDeterministicData(a, s, c, k); return { B_: o.blindedMessage.B_, secret: new TextDecoder().decode(o.secret), proof: (sig, pub) => o.toProof({ ...sig, amount: Amount.from(sig.amount) }, { id: k, keys: pub }) }; };
    const pub = (await (await m.fetch(`${MINT}/v1/keys`)).json()).keysets[0].keys, list = [];
    for (const [i, a] of amounts.entries()) { const c = make(a, b.seed, at + i, KEYSET); list.push({ ...c.proof(m.give(c.B_, a, KEYSET), pub), mintUrl: MINT, unit: 'sat', state: 'ready' }); }
    await b.repo.counterRepository.setCounter(MINT, KEYSET, at + amounts.length);
    await into.repo.proofRepository.saveProofs(MINT, list);
    for (const c of list) { w.secrets.add(c.secret); w.secrets.add(c.C); }
    return sats;
  };
  // One page of a browser. die: { at, how }: closed at that step, 'before' it's done, 'after', or 'late' (a question that had left
  // turns up at w.late()). lose(what, n): the same for an answer, the page still open. who: whose passkey, or a press of the test's own.
  w.late = async () => { const all = w.onTheirWay.splice(0); for (const f of all) await f().catch(() => {}); };
  w.onTheirWay = [];
  w.page = (b, { die = null, lose = null, press = null, who = LONGY, real = false } = {}) => {
    const life = { steps: 0, dead: false, log: [], asked: {} };
    life.ended = new Promise((ok) => { life.end = () => { life.dead = true; if (b.lock.held?.life === life) b.lock.held = null; ok({ state: 'closed' }); }; });
    const never = new Promise(() => {});
    const count = (name) => { life.steps += 1; life.log.push(name); return die?.at === life.steps ? die.how : null; };
    const later = (name, fn, out) => async (...a) => {
      if (life.dead) return never;
      const how = count(name), n = life.asked[name] = (life.asked[name] || 0) + 1, lost = out && lose?.(name, n, String(a[0]));
      if (how === 'before' || (how === 'late' && !out)) { life.end(); return never; }
      if (how === 'late' || lost === 'late') { w.onTheirWay.push(() => fn(...a)); if (how) { life.end(); return never; } throw new TypeError('no answer'); }
      if (lost === 'before') throw new TypeError('no signal');
      const r = await fn(...a);
      if (how) { life.end(); return never; }
      if (life.dead) return never;
      if (lost === 'after') throw new TypeError('no answer');
      return r;
    };
    const all = (o, name) => new Proxy(o, { get: (t, k) => (typeof t[k] === 'function' ? later(`${name}.${String(k)}`, t[k].bind(t)) : t[k]) });
    const repo = { proofRepository: all(b.repo.proofRepository, 'coins'), counterRepository: all(b.repo.counterRepository, 'numbers') };
    const ls = { getItem: (k) => b.store.getItem(k), setItem: (k, v) => { if (life.dead) return; const how = count('note'); if (how === 'before' || how === 'late') return life.end(); b.store.setItem(k, v); if (how) life.end(); }, removeItem: (k) => { if (life.dead) return; const how = count('note gone'); if (how === 'before' || how === 'late') return life.end(); b.store.removeItem(k); if (how) life.end(); } };
    const askMint = later('mint', async (u, o) => { const r = await m.fetch(u, { ...o, signal: undefined }); return new Response(await r.text(), r); }, true);
    const p = purse({ repo, mintUrl: MINT, seed: async () => b.seed, lot, ...(quick ? { maker: byName } : {}),
      ask: (u, o) => { life.log.push(new URL(u).pathname.replace(/\/onchain\/.+/, '/onchain/…')); return askMint(u, o); } });
    const say = (path) => later(`stage ${path}`, (body) => w.call('POST', `/api/admin/moving${path}`, JSON.parse(JSON.stringify(body))), true);
    const lock = async (fn, ms) => { // the browser's own, let go when its page closes
      if (life.dead) return never; const me = { life }; for (let i = 0; b.lock.held && i < (ms ? 40 : 0); i += 1) await new Promise((ok) => setTimeout(ok, 1));
      if (b.lock.held) return walletLock.BUSY;
      b.lock.held = me;
      try { return await fn(); } finally { if (b.lock.held === me) b.lock.held = null; }
    };
    const my = moving({ purse: p, store: ls, lock, now: () => w.time + (b.wrong || 0), test: true, oops: (e) => { life.oops = e; },
      stage: { look: later('stage look', () => w.call('GET', '/api/admin/moving'), true), open: say(''), parts: say('/parts'), landed: say('/landed'), over: say('/over') },
      press: async (challenge) => { w.presses += 1; if (press) return press(challenge); return keys[who].press(challenge); } });
    const run = (name) => async (...a) => { const r = await Promise.race([my[name](...a), life.ended]); if (life.oops) throw life.oops; for (const q of m.quotes.keys()) w.secrets.add(q); return r; };
    return { ask: run('ask'), move: run('move'), step: run('step'), life, purse: p };
  };
  // Asked again and again, as a page does, while the time goes by, until it's over. mine(): what Bitcoin does meanwhile.
  w.see = async (pg, { every = 5000, most = 60, meanwhile = () => {} } = {}) => {
    let r;
    for (let i = 0; i < most; i += 1) { r = await pg.step(); if (['over', 'still', 'closed'].includes(r.state)) return r; w.time += every; await meanwhile(i, r); }
    return r;
  };
  w.figure = async (b) => (await b.repo.proofRepository.getAvailableProofs(MINT)).reduce((n, c) => n + Number(c.amount.toString()), 0);
  return w;
}

// What's always true at the end of a night: every sat that left is in the artist's own wallet or was the mint's fee, the stage's
// list says so to the sat, and nothing is left waiting. start: what was there. Returns what was paid out.
// list: 'sats': after a wiped browser a coin's fee it hadn't told anybody of is gone with it.
export async function sums(w, b, start, { list = true } = {}) {
  const { default: assert } = await import('node:assert/strict');
  const out = w.mint.paid.reduce((n, p) => n + p.sats, 0), here = await w.figure(b);
  assert.equal(here, start - out - w.mint.taken, `what's left: ${here}; it was ${start}, ${out} went, ${w.mint.taken} in fees`);
  assert.ok(w.mint.paid.every((p) => w.agreed.has(p.q)), 'nothing is paid that wasn’t agreed and written down first');
  assert.equal(new Set(w.mint.paid.map((p) => p.q)).size, w.mint.paid.length, 'a number is paid once');
  for (const c of await b.repo.proofRepository.getAvailableProofs(MINT)) assert.equal(w.mint.isSpent(c.secret), false, 'no coin here is spent');
  assert.equal((await b.repo.proofRepository.getInflightProofs([MINT])).length, 0, 'no coin is still held');
  assert.equal((await w.call('GET', '/api/admin/moving')).moving, null, 'the stage’s line has gone');
  assert.equal(b.kept.get('nutpub-moving'), undefined, 'and the browser’s note');
  if (list) assert.equal(w.moves().reduce((n, x) => n + x.sats, 0), out, 'the stage’s list: the sats');
  if (list === true) {
    assert.equal(w.moves().reduce((n, x) => n + x.fee, 0) + Number(b.kept.get('nutpub-moving-owed') || 0), w.mint.taken, 'the stage’s list: the fees');
  }
  return out;
}
// Everything said out loud while fn runs, and whether any of it was a secret.
export async function said(w, fn) {
  const lines = [], was = {};
  for (const k of ['log', 'info', 'warn', 'error', 'debug', 'trace']) { was[k] = console[k]; console[k] = (...a) => lines.push(a.map((x) => (x instanceof Error ? `${x.stack} ${JSON.stringify(x, Object.getOwnPropertyNames(x))}` : typeof x === 'string' ? x : JSON.stringify(x))).join(' ')); }
  try { return { out: await fn(), lines, told: lines.filter((l) => [...w.secrets].some((s) => l.includes(s))) }; } finally { Object.assign(console, was); }
}
