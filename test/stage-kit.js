// One artist's stage and the front door (thenutpub.com), on node's SQLite, with one of each kind of person signed in: what
// who.test.js and attack.test.js share. Nothing here leaves the laptop: fetch is off unless a test gives its own.
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { configure } from '../server/config.js';
import { sqliteStage, withStage, useDb, d1Stage, kv, run, one } from '../server/db.js';
import { serve } from '../server/app.js';
import { blank } from '../server/shows.js';
import { ticketFrom } from '../server/blind.js';

export const SETUP = 'a'.repeat(64);
export const LONGY = 'longys-key';
export const STAGE = 'k3f9x2';
const schema = readFileSync('schema.sql', 'utf8');
export const sha = async (t) => Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))).toString('hex');
export const day = (d = 0) => new Date(Date.now() + d * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
export const KEY = { producer: '1'.repeat(64), helper: '2'.repeat(64), mod: '3'.repeat(32), main: '4'.repeat(32), bar: '5'.repeat(32), gone: '6'.repeat(64), goneMod: '7'.repeat(32) };
export const PASS = { fan: '8'.repeat(32), npubMod: '9'.repeat(32) };
export const PEOPLE = {
  stranger: {},
  fan: { 'X-Pass': PASS.fan },
  helper: { 'X-Door': KEY.helper },
  bar: { 'X-Bar': KEY.bar },
  mod: { 'X-Mod': KEY.mod, 'X-Pass': PASS.fan },
  mainMod: { 'X-Mod': KEY.main, 'X-Pass': PASS.fan },
  nostrMod: { 'X-Pass': PASS.npubMod },
  producer: { 'X-Admin': KEY.producer },
  artist: { 'X-Admin': SETUP },
  otherArtist: { 'X-Admin': 'b'.repeat(64), 'X-Pass': PASS.fan },
  longy: { 'X-Admin': LONGY },
  removed: { 'X-Admin': KEY.gone, 'X-Door': KEY.gone, 'X-Mod': KEY.goneMod },
  wrongPlace: { 'X-Admin': KEY.helper, 'X-Door': KEY.producer, 'X-Mod': KEY.bar, 'X-Bar': KEY.mod },
};

const execOf = (db) => (text, ...args) => {
  if (!args.length && text.trim().replace(/;\s*$/, '').includes(';')) { db.exec(text); return { toArray: () => [] }; }
  const st = db.prepare(text);
  const rows = st.columns().length ? st.all(...args) : (st.run(...args), []);
  return { toArray: () => rows.map((r) => ({ ...r })) };
};
export function storage(db = new DatabaseSync(':memory:')) {
  const kept = new Map();
  return { db, sql: { exec: execOf(db) }, kept, deleteAlarm: async () => {}, setAlarm: async () => {}, deleteAll: async () => { for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()) db.exec(`DROP TABLE ${name}`); },
    transactionSync: (fn) => { db.exec('BEGIN'); try { const out = fn(); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}
export function d1(front) {
  const statement = (text, args = []) => ({ bind: (...a) => statement(text, a), first: async () => front.prepare(text).get(...args) ?? null, all: async () => ({ results: front.prepare(text).all(...args) }),
    run: async () => { const r = front.prepare(text).run(...args); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; } });
  return { prepare: (text) => statement(text), batch: async (list) => { const out = []; for (const s of list) out.push(await s.run()); return out; } };
}
// A stage with its own database, ready to use. extra: more bindings (PHOTOS, STAGES…).
export function kit(extra = {}) {
  const store = storage();
  store.sql.exec(schema);
  const stage = sqliteStage(store, { id: STAGE, adminKey: SETUP });
  const front = new DatabaseSync(':memory:');
  front.exec(schema);
  const DB = d1(front);
  const photos = new Map();
  const PHOTOS = { get: async (k, t) => { const v = photos.get(k); return v === undefined ? null : t === 'arrayBuffer' ? v : new TextDecoder().decode(v); }, put: async (k, v) => { photos.set(k, v); }, delete: async (k) => { photos.delete(k); }, list: async ({ prefix = '' } = {}) => ({ keys: [...photos.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }) };
  const stub = new Proxy({}, { get: () => async () => null });
  const env = { DB, PHOTOS, MINT_URL: 'https://mint.test', MINT_TEST: '1', SITE_URL: 'https://thenutpub.com', ADMIN_KEY: LONGY, STAGES: { idFromName: (id) => id, get: () => stub }, ASSETS: { fetch: async (u) => { try { return new Response(readFileSync(`public${new URL(u.url || u).pathname}`, 'utf8')); } catch { return new Response('', { status: 404 }); } } }, ...extra };
  configure(env);
  useDb(DB);
  globalThis.fetch = async (u) => { throw new Error(`nothing outside is asked: ${u?.url || u}`); };
  const on = (fn) => withStage(stage, fn);
  const raw = async (method, path, headers = {}, data, where = 'stage') => {
    const host = where === 'stage' ? `${STAGE}.thenutpub.com` : 'thenutpub.com';
    const body = ['GET', 'HEAD'].includes(method) ? undefined : data instanceof Uint8Array || typeof data === 'string' ? data : JSON.stringify(data ?? {});
    const req = new Request(`https://${host}${path}`, { method, headers: { 'Content-Type': 'application/json', Origin: `https://${host}`, ...headers }, body });
    return withStage(where === 'stage' ? stage : d1Stage(DB), () => serve(req, env));
  };
  const call = async (method, path, headers, data, where) => {
    const res = await raw(method, path, headers, data, where);
    const text = await res.text();
    let json = {}; try { json = JSON.parse(text); } catch {}
    return { ...json, status: res.status, text };
  };
  return { stage, store, front, env, photos, on, raw, call };
}
export const gig = (over = {}) => { const b = blank(); return { ...b, artist: 'Longy', page: 'longy', venue: 'The Fickle Pickle', town: 'Westcliff', date: day(), doors: '00:00', streams: '23:58', lastOrders: '23:59', capacity: 50,
  lightning: 'artist@example.com', splits: [{ name: 'Drummer', percent: 10, lightning: 'drum@example.com' }], live: { server: 'rtmps://stream.example/live', key: 'STREAMKEY', playback: '' },
  ...over, stream: { ...b.stream, mode: 'off', ...over.stream }, ticket: { ...b.ticket, on: true, free: true, ...over.ticket }, door: { on: true, reentry: 'stamp' } }; };
// One of each kind of person, and a gig. Everything else on the stage is emptied.
export async function people(show = gig()) {
  const at = new Date().toISOString();
  for (const t of ['crew', 'crew_keys', 'mods', 'kv', 'passes', 'nostr', 'nutzaps', 'tickets', 'messages', 'blinded', 'door_in', 'door_log', 'door_words', 'tips', 'paid']) await run(`DELETE FROM ${t}`);
  await run("INSERT INTO mods (id, name, key_hash, created, icon, main) VALUES (1, 'Main', ?, ?, '🎸', 1), (2, 'Mo', 'crew:x', ?, '🎤', 0), (3, 'Nos', 'crew:y', ?, '🥁', 0)", await sha(KEY.main), at, at, at);
  await run("INSERT INTO crew (id, role, name, who, created) VALUES (1, 'producer', 'Pru', 'pk-1', ?), (2, 'door', 'Sam', 'pk-2', ?)", at, at);
  await run("INSERT INTO crew (id, role, name, who, mod, created) VALUES (3, 'mod', 'Mo', 'pk-3', 2, ?)", at);
  await run("INSERT INTO crew (id, role, name, npub, mod, created) VALUES (4, 'mod', 'Nos', ?, 3, ?)", 'c'.repeat(64), at);
  await run('INSERT INTO crew_keys (hash, crew, created) VALUES (?, 1, ?), (?, 3, ?)', await sha(KEY.producer), at, await sha(KEY.mod), at);
  await kv.set(`door:${await sha(KEY.helper)}`, { crew: 2, at: Date.now() });
  await kv.set('barPass', await sha(KEY.bar));
  await run('INSERT INTO passes (id, created) VALUES (?, ?), (?, ?)', PASS.fan, at, PASS.npubMod, at);
  await run("INSERT INTO nostr (pass, pubkey, name, at) VALUES (?, ?, 'Nos', ?)", PASS.npubMod, 'c'.repeat(64), at);
  await run("INSERT OR REPLACE INTO shows (id, settings, updated) VALUES ('current', ?, ?)", JSON.stringify(show), at);
}
const seedOf = (n) => { const s = new Uint8Array(32).fill(9); new DataView(s.buffer).setUint32(0, n); return s; };
export const blindOf = async (n) => (await ticketFrom(seedOf(n))).B_;
export const count = async (t) => (await one(`SELECT COUNT(*) AS n FROM ${t}`)).n;
