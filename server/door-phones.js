// Who may open the door (wn14a, wn14e): a door helper's passkey, a Door pass for tonight, the artist's or their producer's
// own browser, and the lock. The bar's pass too: a link with a key, as the door's was.
import { one, run, batch, kv, stageDb } from './db.js';
import { signBlind, isPoint } from './blind.js';
import { current, doorState } from './shows.js';
import { checkGet, challengeOk, spend, site, parentOf } from './passkey.js';
import { endHelper } from './crew.js';
import { json, body, now, randomHex, str } from './http.js';
import { SCAN_ID } from './door-list.js';
import { gigKey } from './tickets.js';
import { ASLEEP_MS, IDLE_MS, doorPhoneIs } from './rules.js';

const utf8 = new TextEncoder();
const sha = async (text) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', utf8.encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');

// ---- The door phone (wn14a): a door helper's own passkey opens it. The artist invites them in Cellar (crew.js, role
// 'door'); their passkey (thenutpub.com's) is pressed on the door page and checked here against thenutpub.com's copy of
// its public key, as the artist's is (takings-seal.js). Each press opens a door session: a key of its own in that
// phone's browser (the server keeps its SHA-256, kv 'door:<hash>'), good while a ticket is scanned at least every
// IDLE_MS; the phone locks itself sooner (10 minutes with no scan, 2 put away). A helper removed in Cellar is out at
// once. The DOOR pass link (#k=) opens the door only on a practice stage (a demo's, where nobody makes a passkey).
// No signal (wn14e): a phone that went on scanning by itself couldn't say so, so after IDLE_MS its session is asleep, not
// gone, for ASLEEP_MS: it opens nothing, but its late scans are taken, and one used in the last IDLE_MS (the phone says
// how long ago) is awake again. A Door pass for tonight (crew.js) has no idle time: that helper couldn't open it again; it
// ends at 6am, once the door has closed, or when the artist presses End.
// Nothing here encrypts: the keys are random, the passkeys sign as everywhere else.
const HEX64 = /^[0-9a-f]{64}$/;
const CRED = /^[A-Za-z0-9_-]{16,256}$/;
// A practice stage: a demo's (a gig card's on the home page), where the DOOR pass link still opens the door.
export const practiceStage = async () => !!(stageDb()?.id && (await kv.get('setlist', null))?.only);
async function newDoorSession(crewId) {
  const key = randomHex(32);
  const at = Date.now();
  await run(`DELETE FROM kv WHERE (key LIKE 'door:%' AND CAST(json_extract(value, '$.at') AS INTEGER) < ? AND json_extract(value, '$.crew') NOT IN (SELECT id FROM crew WHERE tonight IS NOT NULL))
    OR (key LIKE 'doorEnded:%' AND CAST(json_extract(value, '$.at') AS INTEGER) < ?)`, at - ASLEEP_MS, at - 4 * ASLEEP_MS);
  await kv.set(`door:${await sha(key)}`, { crew: crewId, at });
  return key;
}
// The helper behind a door session, or null (locked, removed, or never). touch: a scan, so the session lives on.
// late: the list kept with no signal, which a sleeping session may still send (ago: ms since that phone was last used, if
// it's open), and an ended one too (`ended`: when), for the tickets it let in before then.
export async function doorSession(key, { touch = false, late = false, ago = null } = {}) {
  if (!HEX64.test(String(key || ''))) return null;
  const hash = await sha(key);
  const k = `door:${hash}`;
  const ended = async () => { const e = late ? await kv.get(`doorEnded:${hash}`, null) : null; return e && { name: e.name, ended: e.at }; };
  const s = await kv.get(k, null);
  if (!s) return ended();
  const r = await one("SELECT id, name, tonight FROM crew WHERE id = ? AND role = 'door' AND who IS NOT NULL", s.crew);
  const gone = async () => { await run('DELETE FROM kv WHERE key = ?', k); return null; };
  const at = Date.now();
  const closed = !!r?.tonight && at < r.tonight && (await doorState((await current({})).show, at)) === 'closed';
  const is = doorPhoneIs({ helper: r, session: s, now: at, closed, late });
  if (is === 'gone') return gone();
  if (is === 'ended') { await batch(endHelper(r.id, Math.min(at, r.tonight))); return ended(); }
  if (is === 'locked') return late ? { id: r.id, name: r.name } : null;
  if (is === 'asleep') return { asleep: true };
  const used = touch ? at : late && Number.isFinite(ago) && ago >= 0 && ago <= IDLE_MS ? at - ago : 0;
  if (used > s.at) await run("UPDATE kv SET value = json_set(value, '$.at', ?) WHERE key = ?", used, k); // only the time: a lock may have come meanwhile
  return { id: r.id, name: r.name };
}

export const who = (c) => c.helper?.name || '';

// The DOOR and BAR passes (session 85c: both on Show Time): each a link with a key of its own; the server keeps only
// its SHA-256, and New passes cancels the old ones. The artist's own browser (or their producer's) opens both too.
const PASSES = { door: ['X-Door', 'doorKey', 'door scanner'], bar: ['X-Bar', 'barPass', 'bar scanner'] };
export function doorGuards(crew) { // crew: the artist or their producer (session 55)
  const holder = (which) => async (c) => {
    const [header, kvKey, name] = PASSES[which];
    const k = c.req.headers.get(header) || '';
    if (/^[0-9a-f]{32}$/.test(k) && (await sha(k)) === (await kv.get(kvKey))) return null;
    return (await crew(c)) && json({ error: `not_${which}`, detail: k ? `This ${name} has been replaced: ask the artist for the new pass.` : `This phone isn’t the ${name} yet: ask the artist for its pass.` }, 403);
  };
  // The door: a door helper's session, the artist's (or producer's) own browser, or on a practice stage the DOOR pass.
  const doorman = async (c) => {
    const k = c.req.headers.get('X-Door') || '';
    const held = HEX64.test(k) ? await doorSession(k, c.late || {}) : null;
    if (held && !held.asleep) { c.helper = held; return null; }
    if (/^[0-9a-f]{32}$/.test(k) && (await practiceStage()) && (await sha(k)) === (await kv.get('doorKey'))) return null;
    if (!(await crew(c))) { c.own = true; return null; } // the artist's own browser, or their producer's
    return json({ error: 'locked', ...(held?.asleep ? { asleep: true } : {}), detail: k ? 'The door phone is locked: open it with your passkey.' : 'This phone isn’t a door phone yet: ask the artist for an invite.' }, 403);
  };
  const barman = holder('bar');
  return { doorman, barman };
}
export function mountPasses(route, crew) {
  route('GET', '/api/admin/door-link', crew, async () => json({ made: !!(await kv.get('doorKey')), bar: !!(await kv.get('barPass')) }));
  const newPass = (which) => async () => {
    const key = randomHex(16);
    await kv.set(PASSES[which][1], await sha(key));
    return json({ key }); // the key leaves the server this once
  };
  route('POST', '/api/admin/door-link', crew, newPass('door'));
  route('POST', '/api/admin/bar-link', crew, newPass('bar'));
}
export function mountDoorPhones(route) {
  // Start scanning tickets: one press of a door helper's passkey, checked against thenutpub.com's copy of its public key.
  route('POST', '/api/door/open', async (c) => {
    if (!stageDb()?.id || !c.env?.DB) return json({ error: 'not_found' }, 404);
    const b = await body(c);
    if (!(await challengeOk(b?.challenge))) return json({ error: 'old_challenge' }, 400);
    const id = str(b?.id);
    const NOT = () => json({ error: 'not_yours', detail: 'That passkey doesn’t open this door. Ask the artist for an invite.' }, 403);
    if (!CRED.test(id)) return NOT();
    const k = await c.env.DB.prepare('SELECT id, pubkey AS publicKey, alg, count, COALESCE(artist, id) AS artist FROM artist_keys WHERE id = ?').bind(id).first();
    if (!k) return NOT();
    const helper = await one("SELECT id, name FROM crew WHERE who = ? AND role = 'door'", k.artist);
    if (!helper) return NOT();
    let auth;
    try { auth = await checkGet(b, k, { ...site(c), rpId: parentOf(c.url.hostname), parent: true, challenge: b.challenge }); } catch (e) { return json({ error: 'passkey', detail: String(e.message || e) }, 400); }
    if (!(await spend(b.challenge))) return json({ error: 'old_challenge' }, 400);
    await c.env.DB.prepare('UPDATE artist_keys SET count = ?, used = ? WHERE id = ?').bind(auth.count, now(), id).run();
    console.log(`door opened by helper ${helper.id}`);
    return json({ key: await newDoorSession(helper.id), name: helper.name, passkeys: await keysOf(c, k.artist) });
  });
  // This helper's passkeys' public halves, for their own phone: with no signal it checks their press itself (wn14e).
  const keysOf = async (c, who) => (c.env?.DB ? (await c.env.DB.prepare('SELECT id, pubkey AS publicKey, alg FROM artist_keys WHERE COALESCE(artist, id) = ?').bind(who).all()).results : []);
  // Straight from the invite (thenutpub.com/crew, the passkey just made): its one-time sign-in code, traded once.
  route('POST', '/api/door/handoff', async (c) => {
    const code = str((await body(c))?.code);
    const gone = () => json({ error: 'handoff', detail: 'That sign-in has been used or has run out: press Start scanning tickets.' }, 403);
    if (!stageDb()?.id || !/^[0-9a-f]{32}$/.test(code)) return gone();
    const r = await one("UPDATE crew SET code = NULL, code_until = NULL WHERE code = ? AND code_until >= ? AND who IS NOT NULL AND role = 'door' RETURNING id, name, who", await sha(code), Date.now());
    if (!r) return gone();
    return json({ key: await newDoorSession(r.id), name: r.name, passkeys: await keysOf(c, r.who) });
  });
  // Door pass for tonight (wn14e): the QR's one-time code, traded once for a door session with no passkey behind it.
  // id: the phone's own for this try: if the answer was lost, the same phone may ask again while the QR lasts, no other.
  route('POST', '/api/door/pass', async (c) => {
    const b = await body(c);
    const code = str(b?.code);
    const gone = () => json({ error: 'pass', detail: 'That pass has been used or has run out. Ask the artist for a new one.' }, 403);
    if (!stageDb()?.id || !/^[0-9a-f]{32}$/.test(code)) return gone();
    const at = Date.now();
    const used = `pass:${await sha(code)}`; // kept where no route looks for a code
    const who = `pass:${SCAN_ID.test(str(b.id)) ? await sha(b.id) : randomHex(16)}`;
    const r = (await one("UPDATE crew SET code = NULL, until = NULL, who = ?, invite = ? WHERE code = ? AND code_until >= ? AND who IS NULL AND role = 'door' AND tonight > ? RETURNING id, name, tonight", who, used, await sha(code), at, at))
      || (await one('SELECT id, name, tonight FROM crew WHERE invite = ? AND who = ? AND code_until >= ? AND tonight > ?', used, who, at, at));
    if (!r) return gone();
    console.log(`door opened by tonight's pass ${r.id}`);
    return json({ key: await newDoorSession(r.id), name: r.name, tonight: r.tonight });
  });
  // ---- bt02, Check tickets at the door (a demo stage of gig 'door' only): the laptop's practice page asks for the DOOR
  // pass (kept here as it is, a demo's: it opens nothing else) and a practice ticket, signed blind like a bought one,
  // with no payment. Nothing is taken: no takings on this stage.
  const doorPractice = async () => (await practiceStage()) && (await kv.get('setlist', null))?.at === 'door';
  route('GET', '/api/door/practice', async () => {
    if (!(await doorPractice())) return json({ error: 'not_found' }, 404);
    let k = await kv.get('practicePass', null);
    if (!k) { k = randomHex(16); await kv.set('practicePass', k); await kv.set('doorKey', await sha(k)); }
    return json({ pass: k, pub: (await gigKey()).pub });
  });
  route('POST', '/api/door/practice', async (c) => {
    if (!(await doorPractice())) return json({ error: 'not_found' }, 404);
    const B_ = str((await body(c))?.B_).toLowerCase();
    if (!isPoint(B_)) return json({ error: 'bad_ticket' }, 400);
    if ((await one("SELECT COUNT(*) AS n FROM tickets WHERE kind = 'room'")).n >= 20) return json({ error: 'full', detail: 'Twenty practice tickets on this stage: start a new one from the home page.' }, 409);
    await run("INSERT INTO tickets (pass, sats, at, kind) VALUES (?, 0, ?, 'room')", `practice-${randomHex(8)}`, now());
    return json({ sig: signBlind(B_, await gigKey()), pub: (await gigKey()).pub });
  });
  // Lock now, or the phone's own idle lock: the session is over here too, for good. It opens nothing again, but a late list
  // from that phone is still taken (wn14e): its helper may have opened it with no signal since.
  route('POST', '/api/door/lock', async (c) => {
    const k = c.req.headers.get('X-Door') || '';
    if (HEX64.test(k)) await run("UPDATE kv SET value = json_set(value, '$.locked', 1) WHERE key = ?", `door:${await sha(k)}`);
    return json({ ok: true });
  });
}
