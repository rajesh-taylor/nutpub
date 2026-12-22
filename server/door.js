// The night around the set: the door (a ticket, checked in once), the bar (a Bar collab's drink, poured once on the
// same door QR, session 85c), the stage (doors, on, closed) and the live chat. A ticket is one locked payment from the
// phone, to the artist's key, or a card payment straight to the artist's Stripe. Nothing here holds a sat.
import { startReplay, endReplay, replayNow, replayFor as replayOf } from './replay.js';
// The replay as the gig page needs it: and whether this pass watches it free (a ticket at End night) or has bought it.
const replayFor = async (show, c) => replayOf(await replayNow(show), c.req.headers.get('X-Pass'));
import QRCode from 'qrcode';
import { one, all, run, sql, batch, kv, siteUrl, stageDb } from './db.js';
import { cashuGate } from './gate.js';
import { stepAt, STEP } from './totp.js';
import { makeGigKey, signBlind, isPoint, readProof, checkProof, shortY } from './blind.js';
import { current, showOf, calledOff, publicShow, ticketSplit, opensAt, stageNow, pollEvery, gigOver, freeStatus, barCollab, barHours, doorState, oldGigs } from './shows.js';
import { checkGet, challengeOk, spend, site, parentOf } from './passkey.js';
import { liveNow, freeUntil } from './live.js';
import { endHelper } from './crew.js';
import { artistKey } from './takings.js';
import { json, body, now, randomHex } from './http.js';
import { modOf, hasLink, slowMode, slowBusy, noteBusy, modSeen, pinned, SLOW, NORMAL } from './mods.js';
import { nostrOf, handle } from './nostr.js';
import { tipOnly, hiddenFrom, MIN_TIP, backSince } from './chat.js';
import { noBadWords } from './wordlist.js';
import { isFree, FREE_WORDS, nightIsOver, ukTime } from '../client/ticketview.js';

// A Bar collab's drink (session 85c): poured once per ticket, by the ticket's fingerprint (Y, as the door's list), so
// the bar can't tell whose drink it pours either. The fan's phone finds its own in the list, as it does at the door.
const pouredList = async () => (await all('SELECT y, at FROM pours')).map((r) => [shortY(r.y), r.at]);
export const hasTicket = async (pass) => !!(await one('SELECT 1 AS x FROM tickets WHERE pass = ?', pass));
const ticketOf = (pass) => one('SELECT kind, sats, at, (SELECT COUNT(*) FROM passkeys p WHERE p.pass = t.pass) AS keys FROM tickets t WHERE pass = ?', pass); // kind: 'room' | 'home'
const siteOf = (c) => siteUrl(c);

// A message for the live chat: plain text, one line, 140 characters at most. Shown as text, never as HTML.
const clip = (text) => String(text || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 140);
// pence: a card tip's pounds (session 62b, stripe.js), put in the chat once Stripe says paid.
export async function addMessage(pass, text, sats = 0, mod = null, as = null, pence = 0) {
  const t = clip(text);
  if (!t && !sats && !pence) return null;
  // Signed in with Nostr: their name goes with the message (as: a scripted line's). A mod's line shows the name the
  // artist gave them; signed in with Nostr too (session 55b), it's purple like any Nostr name.
  const row = as ? null : await nostrOf(pass);
  const nostr = as || handle(row);
  // A phone the artist quietened, or a Nostr key on their mute list (session 55c, chat.js): shown to that phone only.
  const hidden = !as && !mod && (await hiddenFrom(pass, row?.pubkey)) ? 2 : 0;
  return (await run('INSERT INTO messages (at, pass, sats, text, mod, mod_icon, nostr, deleted, pence) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', now(), pass, sats, t, mod?.name ?? null, mod?.icon ?? null, nostr, hidden, pence)).meta.last_row_id;
}
// Before a guest's words go out, with a tip or without: links are for the moderators.
export const noGuestLinks = (text) => async (c) => (hasLink(await text(c)) && !(await modOf(c))
  ? json({ error: 'no_links', detail: 'Links are for the moderators.' }, 400) : null);
// The X-Message header on a tip: URI-encoded, so any language survives the header.
export const tipMessage = (c) => { try { return decodeURIComponent(c.req.headers.get('X-Message') || ''); } catch { return ''; } };

// ---- The door check: blind-signed tickets (session 39, blind.js). The phone makes its ticket and sends only a blinded
// copy with the 402; tonight's gig key signs it blind. At the door the QR (new every 10 seconds) carries the ticket and
// a signature of the time step by the ticket's own key: the door checks the gig signed it, the QR is fresh and it's
// the first time in, and keeps the ticket's fingerprint (Y) in a list wiped by New night. It can't tell which
// purchase a ticket came from. The door link carries a key of its own: the server keeps only its SHA-256, and a new
// link cancels the old one. The artist's own browser opens the door page too.
const utf8 = new TextEncoder();
const sha = async (text) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', utf8.encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const doorOn = async (c) => { const show = await showOf(c); return show.ticket.on && show.door.on; };

const svg = (text) => new Response(text, { headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-cache' } });

// Tonight's gig key: made once, kept here; its private half never leaves the server. New night deletes it (shows.js),
// so the next ticket is signed by a new one and last night's tickets don't get in.
export async function gigKey() {
  const g = await kv.get('gigKey');
  if (g?.priv) return g;
  await run("INSERT OR IGNORE INTO kv (key, value) VALUES ('gigKey', ?)", JSON.stringify(makeGigKey()));
  return kv.get('gigKey');
}
// The blinded ticket a phone sent with its 402 (X-Blind, a point in hex), and the gig's signature on it, kept with the
// purchase: the same phone, or its passkey on another one, rebuilds the same blinded ticket and asks again (NUT-09 style).
const blindOf = (c) => String(c.req.headers.get('X-Blind') || '').toLowerCase();
export const signedFor = async (pass, B_) => {
  const b = await one('SELECT blind, signed FROM blinded WHERE pass = ?', pass);
  return b && b.blind === B_ ? { sig: JSON.parse(b.signed) } : {};
};
export const keepSigned = async (pass, B_) => run('INSERT OR IGNORE INTO blinded (pass, blind, signed) VALUES (?, ?, ?)', pass, B_, JSON.stringify(signBlind(B_, await gigKey())));

// Inside now (wn14 Part B): everyone let in, less one for each Out the door pressed, and one more for each back in. A count
// only: an Out never says whose ticket. An Out with nobody inside, or a back in with nobody out, changes nothing, but it's
// kept all the same ('out-none', 'back-none'): the same press sent again, once the room has changed, still changes nothing.
// 'out-kept': an Out whose Undo came after somebody had come back in by it; it counts as the Out it was.
const CAME = '(SELECT COUNT(*) FROM door_in)';
const INSIDE = `(${CAME} - MAX(0, (SELECT COALESCE(SUM(CASE kind WHEN 'out' THEN 1 WHEN 'out-kept' THEN 1 WHEN 'back' THEN -1 ELSE 0 END), 0) FROM door_log)))`;
const counts = () => one(`SELECT ${INSIDE} AS inside, ${CAME} AS came, (SELECT COUNT(*) FROM tickets WHERE kind = 'room') AS sold`);
const SCAN_ID = /^[0-9a-f]{32}$/; // a door phone's own id for a scan, an Out or a message: sent twice, it counts once
const list = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === 'string' ? v : ''); // a field from outside: text, or nothing
const scanId = (b) => (SCAN_ID.test(str(b?.id)) ? b.id : randomHex(16));
const logOut = (id, who, at = now()) => run(`INSERT OR IGNORE INTO door_log (id, kind, at, who) SELECT ?, CASE WHEN ${INSIDE} > 0 THEN 'out' ELSE 'out-none' END, ?, ?`, id, at, who);
// One Out taken back within a minute of its press (a thumb slips), once.
const undoOut = (id, at = now()) => run(`UPDATE door_log SET kind = CASE WHEN ${INSIDE} < ${CAME} THEN 'undone' ELSE 'out-kept' END WHERE id = ? AND kind = 'out' AND at > ?`, id, new Date(Date.parse(at) - 60_000).toISOString());
// limit: full for someone coming back only when more were let in than fit. Otherwise they're one of the people counted
// already (the door may not have pressed Out for them), and there's room. One statement, so two phones can't both pass.
const logBack = (id, who, { at = now(), limit = null } = {}) => run(`INSERT OR IGNORE INTO door_log (id, kind, at, who)
  SELECT ?, CASE WHEN ${INSIDE} < ${CAME} THEN 'back' ELSE 'back-none' END, ?, ? WHERE ? IS NULL OR ${INSIDE} < ? OR ${CAME} <= ?`, id, at, who, limit, limit, limit);
const barCounts = () => one("SELECT (SELECT COUNT(*) FROM pours) AS poured, (SELECT COUNT(*) FROM tickets WHERE kind = 'room') AS sold");
// The door's three checks on a QR (or a door word's proof). result 'ok': let in once marked (markIn).
async function doorCheck(text) {
  const p = readProof(text);
  if (!p) return { result: 'unknown', checks: { signed: false } };
  const { signed, fresh, y } = checkProof(p, await gigKey(), stepAt(Date.now()));
  if (!signed) {
    // This stage's own ticket, for another night (its last 31 days of gigs): the night it's for. Anyone else's: not this gig.
    const other = (await oldGigs()).find((g) => checkProof(p, g, stepAt(Date.now())).signed);
    return other ? { result: 'night', date: other.date, checks: { signed } } : { result: 'unknown', checks: { signed } };
  }
  const was = await one('SELECT at FROM door_in WHERE y = ?', y);
  const checks = { signed, fresh, first: !was };
  if (was) return { result: 'already', at: was.at, checks, y, ...(await counts()) };
  if (!fresh) return { result: 'stale', checks };
  return { result: 'ok', y, checks };
}
// Marked once, in one statement, so two scans of one ticket (or a QR and a door word) can't both pass; and never past the
// venue's limit (Plan gig's Max. capacity): a ticket held up at a full room isn't used up.
async function markIn(y, checks, { limit = null, scan = null } = {}) {
  const done = limit ? await run(`INSERT OR IGNORE INTO door_in (y, at, scan) SELECT ?, ?, ? WHERE ${INSIDE} < ?`, y, now(), scan, limit)
    : await run('INSERT OR IGNORE INTO door_in (y, at, scan) VALUES (?, ?, ?)', y, now(), scan);
  if (done.meta.changes === 1) return { result: 'in', checks, ...(await counts()) };
  const was = await one('SELECT at, scan FROM door_in WHERE y = ?', y);
  if (!was) return { result: 'full', limit, ...(await counts()) };
  if (scan && was.scan === scan) return { result: 'in', checks, ...(await counts()) }; // this very scan, sent twice
  return { result: 'already', at: was.at, checks: { ...checks, first: false }, ...(await counts()) };
}

// Door words (No scanner? Show a door word): the fan's phone sends the same proof and gets a word like PUNTER-47; the
// artist lets that word in on Show Time. Good for ten minutes. The word says nothing about the purchase either.
const WORD_MS = 10 * 60 * 1000;
const WORDS = ['PUNTER', 'PINT', 'STOUT', 'LAGER', 'CIDER', 'ENCORE', 'CHORUS', 'RIFF', 'JUKEBOX', 'SNUG', 'ROUND', 'TAPROOM', 'BARREL', 'ANTHEM', 'GIG', 'AMP'];
const pick = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;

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
export const ASLEEP_MS = 12 * 3_600_000;
export const IDLE_MS = 12 * 60_000; // the phone's own lock is at 10 minutes: two minutes' grace for a slow clock
export const AGAIN_MS = 30_000; // a second scan of a ticket just let in shows Come in again (the doorman's double scan)
export const MAX_DOOR = 4; // door helpers per stage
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
  if (!r) return gone();
  const at = Date.now();
  if (r.tonight) {
    if (at >= r.tonight || (await doorState((await current({})).show, at)) === 'closed') { await batch(endHelper(r.id, Math.min(at, r.tonight))); return ended(); }
  } else if (at - s.at > ASLEEP_MS) return gone();
  if (s.locked) return late ? { id: r.id, name: r.name } : null;
  if (!r.tonight && at - s.at > IDLE_MS && !late) return { asleep: true };
  const used = touch ? at : late && Number.isFinite(ago) && ago >= 0 && ago <= IDLE_MS ? at - ago : 0;
  if (used > s.at) await run("UPDATE kv SET value = json_set(value, '$.at', ?) WHERE key = ?", used, k); // only the time: a lock may have come meanwhile
  return { id: r.id, name: r.name };
}

export function mountDoor(route, admin, pass, crew = admin) { // crew: the artist or their producer (session 55)
  // The DOOR and BAR passes (session 85c: both on Show Time): each a link with a key of its own; the server keeps only
  // its SHA-256, and New passes cancels the old ones. The artist's own browser (or their producer's) opens both too.
  const PASSES = { door: ['X-Door', 'doorKey', 'door scanner'], bar: ['X-Bar', 'barPass', 'bar scanner'] };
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
    if (!(await crew(c))) return null;
    return json({ error: 'locked', ...(held?.asleep ? { asleep: true } : {}), detail: k ? 'The door phone is locked: open it with your passkey.' : 'This phone isn’t a door phone yet: ask the artist for an invite.' }, 403);
  };
  const barman = holder('bar');
  route('GET', '/api/admin/door-link', crew, async () => json({ made: !!(await kv.get('doorKey')), bar: !!(await kv.get('barPass')) }));
  const newPass = (which) => async () => {
    const key = randomHex(16);
    await kv.set(PASSES[which][1], await sha(key));
    return json({ key }); // the key leaves the server this once
  };
  route('POST', '/api/admin/door-link', crew, newPass('door'));
  route('POST', '/api/admin/bar-link', crew, newPass('bar'));
  // Tonight's gig key, its public half: the same for everyone, so the phone checks its ticket's DLEQ proof against it.
  route('GET', '/api/door/gig', async () => json({ pub: (await gigKey()).pub }));
  const who = (c) => c.helper?.name || '';
  const touched = async (c) => { if (c.helper) await doorSession(c.req.headers.get('X-Door'), { touch: true }); };
  // The scan: the ticket's QR opens /door.html#b=<proof> on the doorman's phone (blind.js has the proof's layout).
  route('POST', '/api/door/scan', doorman, async (c) => {
    if (!(await doorOn(c))) return json({ result: 'off' });
    const off = calledOff(await current(c));
    if (off) return json({ result: off }); // postponed or cancelled (plans.js)
    await touched(c);
    const b = await body(c);
    const { capacity: limit } = await showOf(c);
    const { y, ...out } = await doorCheck(str(b?.proof));
    if (out.result === 'ok') return json(await markIn(y, out.checks, { limit, scan: scanId(b) }));
    // The doorman's double scan: the same ticket again within 30 s of letting it in says Come in again, counted once. Only
    // a fresh QR: a friend's screenshot of it is Already in.
    if (out.result === 'already' && out.checks.fresh && Date.now() - Date.parse(out.at) < AGAIN_MS) return json({ ...out, result: 'in', again: true });
    return json(out);
  });
  // ---- Inside now (wn14 Part B). One out: a press, a count. Undo takes a press back.
  route('POST', '/api/door/out', doorman, async (c) => {
    await touched(c);
    const b = await body(c);
    if (b?.undo) await undoOut(str(b.id));
    else await logOut(scanId(b), who(c));
    return json(await counts());
  });
  // Back in by their stamp or wristband: the helper looked, and pressed Back in on Already in.
  route('POST', '/api/door/back', doorman, async (c) => {
    await touched(c);
    const { door, capacity: limit } = await showOf(c);
    if (!['stamp', 'wrist'].includes(door.reentry)) return json({ error: 'no_reentry' }, 409);
    const id = scanId(await body(c));
    const { meta } = await logBack(id, who(c), { limit });
    const back = meta.changes === 1 || (await one('SELECT 1 AS x FROM door_log WHERE id = ?', id)); // this very press, sent twice
    return json({ ...(back ? { result: 'back' } : { result: 'full', limit }), ...(await counts()) });
  });
  // ---- No signal (wn14 Part B): the door phone let people in by its own checks (the QR fresh, not on its own list) and
  // kept each scan, Out and Undo with its own id; here they come, once each, when the signal's back. What it couldn't check
  // alone is checked now: signed by tonight's gig. One that isn't, or a ticket another door let in too, adds nobody to the
  // count and is flagged to the artist. Freshness was the phone's to check, at the time. Anything from before this gig: dropped.
  // An ended session's list (wn14e): tickets shown at the door before it ended count, by the time in their own signature;
  // a later one is flagged, and its Outs and Back ins are dropped.
  const isLate = async (c) => { const ago = (await body(c))?.ago; c.late = { late: true, ago: typeof ago === 'number' ? ago : null }; return null; };
  route('POST', '/api/door/late', isLate, doorman, async (c) => {
    const items = list((await body(c))?.items).slice(0, 50);
    const ended = c.helper?.ended ?? null;
    const start = Math.max(Date.parse(await kv.get('nightStart', '')) || 0, Date.parse(await kv.get('doorFrom', '')) || 0); // doorFrom: the gig moved (shows.js)
    const key = await gigKey();
    const { capacity } = await showOf(c);
    const done = [];
    let full = false;
    let flagged = 0;
    const flag = async (id, kind, at) => { flagged += (await run('INSERT OR IGNORE INTO door_log (id, kind, at, who) VALUES (?, ?, ?, ?)', id, kind, at, who(c))).meta.changes; };
    for (const i of items) {
      const id = str(i?.id);
      if (!SCAN_ID.test(id)) continue;
      done.push(id);
      const ms = Math.min(typeof i.at === 'number' ? i.at : 0, Date.now());
      if (ms < Math.max(start, Date.now() - 86_400_000)) continue;
      const at = new Date(ms).toISOString();
      if (ended !== null && i.kind !== 'scan') continue;
      if (i.kind === 'out') { await logOut(id, who(c), at); continue; }
      if (i.kind === 'back') { // pressed just now: a full room holds them, and that press never counts later. Pressed with no signal: they're inside already
        const limit = Date.now() - ms < 10_000 ? capacity : null;
        if (!(await logBack(id, who(c), { at, limit })).meta.changes) await run("INSERT OR IGNORE INTO door_log (id, kind, at, who) VALUES (?, 'back-full', ?, ?)", id, at, who(c));
        if ((await one('SELECT kind FROM door_log WHERE id = ?', id))?.kind === 'back-full') full = true;
        continue;
      }
      if (i.kind === 'undo') { // of: the Out's id. Its own row first, so the same Undo sent twice is one Undo.
        if ((await run("INSERT OR IGNORE INTO door_log (id, kind, at, who) VALUES (?, 'undo', ?, ?)", id, at, who(c))).meta.changes === 1) await undoOut(str(i.of), at);
        continue;
      }
      const p = readProof(str(i.proof));
      const { signed, y } = p ? checkProof(p, key, p.step) : {};
      if (!signed) { await flag(id, 'forged', at); continue; }
      if (ended !== null && p.step * STEP * 1000 > ended) { await flag(id, 'after', at); continue; }
      if ((await run('INSERT OR IGNORE INTO door_in (y, at, scan) VALUES (?, ?, ?)', y, at, id)).meta.changes === 1) continue;
      if ((await one('SELECT scan FROM door_in WHERE y = ?', y))?.scan !== id) await flag(id, 'twice', at);
    }
    return json({ done, flagged, ...(full ? { full } : {}), ...(ended !== null ? { ended: true } : {}), ...(await counts()) });
  });
  // ---- A message to the artist (wn14 Part B): one of three set lines, to Show Time only. Nothing the door asks for
  // (/api/door/*) ever carries one back, so the queue can't read it. The same line again replaces the one waiting.
  route('POST', '/api/door/message', doorman, async (c) => {
    await touched(c);
    const b = await body(c);
    if (!['full', 'help', 'queue'].includes(b?.which)) return json({ error: 'bad_message' }, 400);
    await batch([sql('DELETE FROM door_log WHERE kind = ?', `msg-${b.which}`),
      sql('INSERT OR IGNORE INTO door_log (id, kind, at, who) VALUES (?, ?, ?, ?)', scanId(b), `msg-${b.which}`, now(), who(c))]);
    return json({ ok: true });
  });
  // No scanner? Show a door word: from the fan's own phone, with no pass (so the word isn't tied to the purchase).
  route('POST', '/api/door/word', async (c) => {
    if (!(await doorOn(c)) || calledOff(await current(c))) return json({ result: 'off' });
    const { y, ...said } = await doorCheck(str((await body(c))?.proof));
    // In already, with a Bar collab's drink (session 85c): the same word pours it by hand at a bar with no camera.
    const forBar = said.result === 'already' && said.checks?.fresh && barCollab(await showOf(c));
    if (said.result !== 'ok' && !forBar) return json(said);
    const out = { ...said, y };
    const since = Date.now() - WORD_MS;
    await run('DELETE FROM door_words WHERE at < ? AND y NOT IN (SELECT y FROM door_in)', since);
    const had = await one('SELECT word, at FROM door_words WHERE y = ? AND (at >= ? OR y IN (SELECT y FROM door_in))', out.y, since);
    if (had) return json({ result: 'word', word: had.word, until: forBar ? Date.now() + WORD_MS : had.at + WORD_MS });
    for (let i = 0; i < 20; i++) {
      const word = `${WORDS[pick(WORDS.length)]}-${10 + pick(90)}`;
      const at = Date.now();
      if ((await run('INSERT OR IGNORE INTO door_words (word, y, at) VALUES (?, ?, ?)', word, out.y, at)).meta.changes === 1) return json({ result: 'word', word, until: at + WORD_MS });
    }
    return json({ error: 'busy', detail: 'Try again in a moment.' }, 503);
  });
  // Let in by hand (Rajesh 14 Nov: "I don't have my phone on me"): Show Time lists the door words waiting, and lets one
  // in; the same once-only mark as a scan. It can't list tickets by buyer any more: the NutPub doesn't know whose is whose.
  route('GET', '/api/admin/door', crew, async (c) => json({ ...(await counts()), limit: (await showOf(c)).capacity,
    messages: (await all("SELECT id, kind, at, who FROM door_log WHERE kind LIKE 'msg-%' AND seen = 0 ORDER BY at DESC")).map((m) => ({ ...m, kind: m.kind.slice(4) })),
    flags: await all("SELECT id, kind, at, who FROM door_log WHERE kind IN ('forged', 'twice', 'after') AND seen = 0 ORDER BY at"),
    words: await all('SELECT w.word, w.at, i.at AS in_at FROM door_words w LEFT JOIN door_in i ON i.y = w.y WHERE w.at >= ? OR i.y IS NOT NULL ORDER BY w.at', Date.now() - WORD_MS) }));
  // Got it, on Show Time: a message, or the late scans that didn't check out.
  route('POST', '/api/admin/door/seen', crew, async (c) => {
    await run('UPDATE door_log SET seen = 1 WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify(list((await body(c))?.ids).filter(str).slice(0, 200)));
    return json({ ok: true });
  });
  route('POST', '/api/admin/door/let-in', crew, async (c) => {
    const word = str((await body(c))?.word).toUpperCase();
    const w = await one('SELECT y, at FROM door_words WHERE word = ?', word);
    if (!w) return json({ result: 'unknown' });
    if (await one('SELECT 1 AS x FROM door_in WHERE y = ?', w.y)) return json({ result: 'already' });
    if (w.at < Date.now() - WORD_MS) return json({ result: 'old' });
    return json(await markIn(w.y, { signed: true, fresh: true, first: true }, { limit: (await showOf(c)).capacity }));
  });
  // used: the phone has been used since it last asked (Sell a ticket), so its session lives on; asking alone doesn't count.
  // msg: the last message this phone sent, by its own id: whether the artist has pressed Got it, and never which one it was.
  const seenIt = async (id) => (SCAN_ID.test(id || '') && (await one("SELECT seen FROM door_log WHERE id = ? AND kind LIKE 'msg-%'", id))?.seen ? { seen: true } : {});
  route('GET', '/api/door/count', doorman, async (c) => { if (c.url.searchParams.get('used')) await touched(c); const show = await showOf(c); return json({ ...(await seenIt(c.url.searchParams.get('msg'))), on: await doorOn(c), gig: await gigLine(c), state: calledOff(await current(c)) || await doorState(show), limit: show.capacity, reentry: show.door.reentry, drink: await drinkLine(show), now: Date.now(), ...(await counts()) }); });
  // Screen 1 (wn14a), before the passkey: only what the gig's own ticket page shows anyone (the page reads /api/show for
  // the rest), and the door's state. practice: a demo's door, opened without a passkey.
  route('GET', '/api/door/front', async (c) => json({ state: calledOff(await current(c)) || await doorState(await showOf(c)), on: await doorOn(c), practice: await practiceStage(), called: calledOff(await current(c)) }));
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
  // The ticket's door QR is drawn on the phone itself (viewer.js), from the ticket and its key.

  // ---- The stage (see stageNow): doors, open, on, closed. Show Time's three buttons move it on.
  const STAGES = ['doors', 'open', 'on', 'closed'];
  // The stage, whether the artist's stream is coming in (the live light), when it opens by itself, and the server's
  // clock, so every countdown ends at the same moment whatever the phone's own clock says.
  route('GET', '/api/stage', async (c) => {
    const { show, updated } = await current(c); // updated: an open ticket page asks for the news when it changes
    const [stage, live, times, reached] = await Promise.all([stageNow(show), liveNow(show.page), kv.get('stageTimes', {}), kv.get('reachedAt')]);
    const replay = await replayFor(show, c);
    // When the artist's stream first reached us this gig (Stream records, and bills, from then): Show Time's clock.
    const reachedAt = reached ?? (live ? await kv.set('reachedAt', now()) : null);
    return json({ stage, live, replay, opensAt: opensAt(show), freeUntil: await freeUntil(show, stage, live), now: Date.now(), times, reachedAt, updated });
  });
  route('POST', '/api/admin/stage', crew, async (c) => {
    const stage = (await body(c))?.stage;
    if (!STAGES.includes(stage)) return json({ error: 'bad_stage' }, 400);
    if (['open', 'on'].includes(stage) && calledOff(await current(c))) return json({ error: 'called', detail: `This gig is ${calledOff(await current(c))}. See Plan gig.` }, 409);
    // A free stream opens only once the artist has paid for it up front (upfront.js, session 35).
    if (['open', 'on'].includes(stage) && !(await freeStatus(await showOf(c))).covered) {
      return json({ error: 'unpaid_stream', detail: 'Pay for the free stream on 1 · Plan gig first.' }, 409);
    }
    await kv.set('stageAt', now()); // pages ask every 2 s for the next half hour: a rehearsal feels live
    // Show Time's step line: when each step began ("The show is on, since 19:05"). Going back drops the later ones.
    const times = await kv.get('stageTimes', {});
    for (const later of STAGES.slice(STAGES.indexOf(stage))) delete times[later];
    if (stage !== 'doors') times[stage] = now();
    await kv.set('stageTimes', times);
    // End night starts the 7 days the night's records are kept (closing.js); opening it again stops the clock.
    if (stage === 'closed') { if (!(await kv.get('endedAt'))) await kv.set('endedAt', now()); }
    else await run("DELETE FROM kv WHERE key = 'endedAt'");
    const out = await kv.set('stage', stage);
    // End night starts the replay (if the gig has one, replay.js); opening the night again ends it.
    if (stage === 'closed') await startReplay(); else await endReplay();
    return json({ stage: out });
  });

  // Tickets sold since the last New night: New night cancels them, and the artist should see that before pressing it.
  route('GET', '/api/admin/sold', crew, async (c) => json({ ...Object.fromEntries(
    (await all('SELECT kind, COUNT(*) AS n FROM tickets GROUP BY kind')).map((r) => [r.kind, r.n])), over: await gigOver(await current(c)) }));

  // ---- The door, step 1: the artist's part of the ticket. Paid already: in (a retry is safe).
  // ?as=home buys the Watch online ticket instead: its own price, and it watches the stream but isn't a way into
  // the room. A venue ticket watches from home too.
  const home = (c) => c.url.searchParams.get('as') === 'home';
  const ticketOn = async (c) => {
    const show = await showOf(c);
    if (home(c)) return show.stream.mode === 'ticket' && show.online.price ? null : json({ error: 'not_ready', detail: 'No Watch online ticket on this show.' }, 409);
    if (isFree(show)) return json({ error: 'free', detail: 'This ticket is free: get it on the gig page.' }, 409);
    return show.ticket.on && show.ticket.price ? null : json({ error: 'not_ready', detail: 'No ticket price set yet.' }, 409);
  };
  // The room's limit: venue tickets only, checked before any payment. Blank capacity: no limit.
  const roomFull = async (c) => {
    const cap = (await showOf(c)).capacity;
    return !!cap && (await one("SELECT COUNT(*) AS n FROM tickets WHERE kind = 'room'")).n >= cap;
  };
  // A venue ticket's 402 carries the blinded ticket (X-Blind): checked before any payment. Paid already: the signature
  // again, for the same blinded ticket.
  route('GET', '/api/door/ticket', pass, ticketOn,
    async (c) => ((await hasTicket(c.pass)) ? json({ in: true, ...(await signedFor(c.pass, blindOf(c))) }) : null),
    async (c) => (!home(c) && !isPoint(blindOf(c)) ? json({ error: 'no_blind', detail: 'Reload the page, then buy the ticket again.' }, 400) : null),
    async (c) => (!home(c) && (await roomFull(c)) ? json({ error: 'sold_out', detail: 'Sold out.' }, 409) : null),
    cashuGate(async (c) => (home(c) ? (await showOf(c)).online.price : ticketSplit(await showOf(c)).artist),
      async (c) => `${(await showOf(c)).title || 'The show'}: ${home(c) ? 'watch online' : 'venue ticket'}`,
      { lockTo: artistKey, kind: 'ticket' }),
    async (c) => {
      await run('INSERT OR IGNORE INTO tickets (pass, sats, at, kind, code) VALUES (?, ?, ?, ?, ?)', c.pass, c.paid, now(), home(c) ? 'home' : 'room', randomHex(12));
      if (home(c)) return json({ in: true });
      await keepSigned(c.pass, blindOf(c)); // a Bar collab's drink rides on this ticket's door QR (session 85c)
      return json({ in: true, ...(await signedFor(c.pass, blindOf(c))) });
    });

  // A free ticket (session wn15): the same blind-signed ticket with nothing to pay, so no mint, no card and no Stripe. One
  // per pass, and a pass is one browser: a speed bump, not a lock (a private window or another phone gets another). The
  // count and the ticket are one statement, so two people can't both get the last place.
  route('POST', '/api/door/free', pass, async (c) => {
    const show = await showOf(c);
    const blind = str((await body(c))?.blind).toLowerCase();
    if (!isPoint(blind)) return json({ error: 'no_blind', detail: FREE_WORDS.changed }, 400);
    if (!isFree(show) || !show.capacity) return json({ error: 'not_ready', detail: FREE_WORDS.changed }, 409);
    if (!(await hasTicket(c.pass))) {
      if (calledOff(await current(c))) return json({ error: 'called', detail: FREE_WORDS.changed }, 409);
      if (nightIsOver(show, await stageNow(show), ukTime())) return json({ error: 'over', detail: FREE_WORDS.over }, 409);
      const made = await run(`INSERT OR IGNORE INTO tickets (pass, sats, at, kind, code) SELECT ?, 0, ?, 'room', ?
        WHERE (SELECT COUNT(*) FROM tickets WHERE kind = 'room') < ?`, c.pass, now(), randomHex(12), show.capacity);
      if (made.meta.changes !== 1 && !(await hasTicket(c.pass))) return json({ error: 'full', detail: FREE_WORDS.full }, 409);
    }
    await keepSigned(c.pass, blind);
    return json({ in: true, ...(await signedFor(c.pass, blind)) });
  });

  // What this phone holds: its ticket, and its drink (poured once the bar has collected it). For a venue ticket: the
  // blinded ticket and the gig's signature on it (useless without the 32 bytes on the phone, so a copied ticket link
  // can't show the door QR), and the door's list of tickets in, in short form: the phone looks for its own there, so it
  // never says which ticket is its own.
  const heldBy = async (id, c) => {
    const t = await ticketOf(id);
    const room = t?.kind === 'room';
    const b = room ? await one('SELECT blind, signed FROM blinded WHERE pass = ?', id) : null;
    const inside = room ? (await all('SELECT y, at FROM door_in')).map((r) => [shortY(r.y), r.at]) : [];
    const show = room ? await showOf(c) : null;
    // A Bar collab (session 85c): the night's pours, as the door's list, and whether the artist has told the room yet.
    const bar = room && barCollab(show) ? { poured: await pouredList(), said: await kv.get('drinkSaid', null) } : null;
    // A ticket bought by card that the artist refunded in full, in Stripe (session 81): its row in tickets went; this says why.
    const back = t ? null : await one('SELECT kind, pence FROM card_tickets WHERE pass = ? AND refunded >= pence', id);
    return { ticket: !!t, ticketKind: t?.kind ?? null, ticketSats: t?.sats ?? 0, ticketAt: t?.at ?? null, passkey: (t?.keys ?? 0) > 0,
      blind: b?.blind ?? null, sig: b ? JSON.parse(b.signed) : null, inside, ...(bar ? { bar } : {}),
      ...(back ? { refunded: `Your ${back.kind === 'home' ? 'Watch online ticket' : 'ticket'} was refunded. The money is going back to your card.`, refundedPence: back.pence } : {}) };
  };
  // On the page's first load only (not /api/tick): this ticket's passkeys by id (WebAuthn's own, not secret), so the
  // page can tell the password manager they're the only ones for it (client/passkey.js, tidyPasskeys).
  route('GET', '/api/door/me', pass, async (c) => {
    const held = await heldBy(c.pass, c);
    // The venue ticket's own door code (session 85): the wallet card's serial, asked by this browser's pass only.
    if (held.ticketKind === 'room') held.code = (await one('SELECT code FROM tickets WHERE pass = ?', c.pass))?.code ?? null;
    const passkeyIds = held.passkey ? (await all('SELECT id FROM passkeys WHERE pass = ? ORDER BY created', c.pass)).map((r) => r.id) : [];
    return json({ ...held, passkeyIds, soldOut: await roomFull(c) });
  });

  // Gig 3 (17 Nov): the fan's page as a QR, in Show Time's Judges line, so the judge's phone becomes the fan. A plain link
  // (the phone's camera app opens it); the page is public anyway.
  route('GET', '/api/fan-qr.svg', async (c) => {
    const page = (await showOf(c)).page;
    return svg(await QRCode.toString(`${siteOf(c)}/${page}`, { type: 'svg', margin: 1, color: { dark: '#050914', light: '#efe3c8' } }));
  });

  // ---- The bar (session 85c, board dk01): a Bar collab's drink, poured once, on the ticket's own door QR. The bar's
  // phone scans the same QR as the door; the checks, each a test (test/bar.test.js): a Bar collab on this gig; within
  // the bar's hours (Doors to the drink's own time, or Ends); told to the room, if the artist chose to say it on stage;
  // signed by this gig's key; checked in at this gig's door tonight; fresh (a screenshot or an old QR fails); not
  // poured before. A yes holds the ticket for two minutes for Pour one, which marks it once, in one statement, and
  // never more pours than room tickets sold: two bar phones pressing at once pour once.
  const HOLD_MS = 2 * 60 * 1000;
  const sec = () => Date.now() / 1000;
  // Whether the bar may pour now: null, or the no with its words' facts.
  const barShut = async (c) => {
    const show = await showOf(c);
    if (!(show.ticket.on && barCollab(show))) return { result: 'off' };
    const h = barHours(show);
    if (h.opens && sec() < h.opens) return { result: 'early', opens: h.opensAt };
    if (h.ends && sec() >= h.ends) return { result: 'closed', ends: h.endsAt };
    if (show.drink.reveal === 'stage' && !(await kv.get('drinkSaid', null))) return { result: 'wait' };
    return null;
  };
  // The bar's check on a proof (its scan) or a door word's ticket (Pour by hand): the ticket's Y, or the no.
  async function barCheck(c, y, fresh = true) {
    const shut = await barShut(c);
    if (shut) return shut;
    if (!y) return { result: 'unknown', ...(await barCounts()) };
    if (!(await one('SELECT 1 AS x FROM door_in WHERE y = ?', y))) return { result: 'door', ...(await barCounts()) };
    const was = await one('SELECT at FROM pours WHERE y = ?', y);
    if (was) return { result: 'already', at: was.at, ...(await barCounts()) };
    if (!fresh) return { result: 'stale', ...(await barCounts()) };
    return { result: 'ok', y };
  }
  async function pourOnce(y) {
    const done = await run(`INSERT OR IGNORE INTO pours (y, at) SELECT ?, ? WHERE EXISTS (SELECT 1 FROM door_in WHERE y = ?)
      AND (SELECT COUNT(*) FROM pours) < (SELECT COUNT(*) FROM tickets WHERE kind = 'room')`, y, now(), y);
    if (done.meta.changes === 1) return { result: 'poured', at: (await one('SELECT at FROM pours WHERE y = ?', y)).at, ...(await barCounts()) };
    const was = await one('SELECT at FROM pours WHERE y = ?', y);
    return was ? { result: 'already', at: was.at, ...(await barCounts()) } : { result: 'full', ...(await barCounts()) };
  }
  // The gig's line on the BAR (and DOOR) screen: the artist, the venue and the night, so an old pass can't be mixed up.
  const gigLine = async (c) => {
    const s = await showOf(c);
    return { artist: s.artist || '', venue: (s.venue || '').split(',')[0].trim(), date: s.date || '', doors: s.doors || s.streams || '', ends: s.drink?.until || s.lastOrders || '', reveal: s.drink?.reveal || 'door', collab: !!(s.ticket.on && barCollab(s)) };
  };
  route('GET', '/api/bar/count', barman, async (c) => json({ gig: await gigLine(c), shut: await barShut(c), ...(await barCounts()) }));
  route('POST', '/api/bar/scan', barman, async (c) => {
    const p = readProof(str((await body(c))?.proof));
    let y = null; let fresh = false;
    if (p) { const k = checkProof(p, await gigKey(), stepAt(Date.now())); if (k.signed) { y = k.y; fresh = k.fresh; } }
    const out = await barCheck(c, y, fresh);
    if (out.result !== 'ok') return json(out);
    const hold = randomHex(16);
    await kv.set(`pourHold:${hold}`, { y: out.y, until: Date.now() + HOLD_MS });
    return json({ result: 'ok', hold, ...(await barCounts()) });
  });
  route('POST', '/api/bar/pour', barman, async (c) => {
    const hold = str((await body(c))?.hold);
    const h = /^[0-9a-f]{32}$/.test(hold) ? await kv.get(`pourHold:${hold}`, null) : null;
    if (!h || h.until < Date.now()) return json({ result: 'expired' });
    const out = await barCheck(c, h.y);
    if (out.result !== 'ok') return json(out);
    const done = await pourOnce(h.y);
    await run('DELETE FROM kv WHERE key = ?', `pourHold:${hold}`);
    return json(done);
  });
  // No camera at the bar? Pour by hand (Show Time): the fan's door word, once they're in.
  route('POST', '/api/admin/bar/pour-word', crew, async (c) => {
    const word = str((await body(c))?.word).toUpperCase();
    const w = await one('SELECT y FROM door_words WHERE word = ?', word);
    const out = await barCheck(c, w?.y ?? null);
    return json(out.result === 'ok' ? await pourOnce(out.y) : out);
  });
  // The door phone's drink line (wn14b): only once the artist has pressed Announce the drink, and only until it ends.
  const drinkLine = async (show) => {
    if (!(show.ticket.on && barCollab(show)) || !(await kv.get('drinkSaid', null))) return null;
    const h = barHours(show);
    return h.ends && sec() >= h.ends ? null : { until: h.endsAt };
  };
  // Announce the drink (Show Time): the door phone's line, and the fans' phones if it was to be said on stage.
  route('POST', '/api/admin/bar/say', crew, async () => json({ said: (await kv.get('drinkSaid', null)) ?? (await kv.set('drinkSaid', now())) }));
  route('GET', '/api/admin/bar', crew, async (c) => json({ gig: await gigLine(c), shut: await barShut(c), said: await kv.get('drinkSaid', null), ...(await barCounts()),
    words: await all('SELECT w.word, i.at AS in_at, p.at AS poured_at FROM door_words w JOIN door_in i ON i.y = w.y LEFT JOIN pours p ON p.y = w.y ORDER BY i.at') }));

  // ---- The live chat. Free messages: one per 10 s per phone, 30 s in slow mode; mods any time, and only they may post
  // links. Tips with a message arrive through the tip routes. Session 55c: every message is checked for slurs and the
  // artist's own words first (wordlist.js); on a gig whose comments need a tip, free ones wait for a mod (chat.js); a
  // busy chat turns slow mode on by itself (mods.js).
  const said = async (c) => (await body(c))?.text;
  route('POST', '/api/message', pass, noGuestLinks(said), noBadWords(said), async (c) => {
    const mod = await modOf(c);
    const show = await showOf(c);
    if (show.comments === false) return json({ error: 'comments_off', detail: 'Comments are off for this gig.' }, 403);
    if (!mod && (await tipOnly(show))) return json({ error: 'tip_words', detail: `Add a tip to send it: ${MIN_TIP} sats or more.` }, 403);
    const last = mod ? null : await one('SELECT at FROM messages WHERE pass = ? AND sats = 0 ORDER BY id DESC LIMIT 1', c.pass);
    const wait = (await slowMode()) ? SLOW : NORMAL;
    if (last && Date.now() - Date.parse(last.at) < wait) {
      const why = wait !== SLOW ? '.' : (await slowBusy()) ? ' while the chat is busy.' : ': slow mode is on.';
      return json({ error: 'too_soon', detail: `One message every ${wait / 1000} seconds${why}` }, 429);
    }
    const id = await addMessage(c.pass, await said(c), 0, mod);
    if (!id) return json({ error: 'empty' }, 400);
    if (!mod) await noteBusy();
    return json({ id: Number(id) });
  });
  // `me`: the phone asking (X-Pass). A quiet phone's own lines (deleted = 2) come back to it alone.
  const chatSince = async (c, after) => {
    const me = c.req.headers.get('X-Pass') || '';
    const LINE = 'SELECT m.id, m.pass, m.sats, m.pence, m.text, m.mod, m.mod_icon, m.nostr, n.locked AS zap FROM messages m LEFT JOIN nutzaps n ON n.message = m.id';
    const [rows, tipped, gone, show, slow, busy, pin, cued, back] = await Promise.all([
      all(`${LINE} WHERE m.id > ? AND (m.deleted = 0 OR (m.deleted = 2 AND m.pass = ?)) ORDER BY m.id DESC LIMIT 50`, after, me),
      // Tonight's tips only (since the last New night), so the stretch goal starts empty each night.
      kv.get('nightStart', '').then((since) => one("SELECT COALESCE(SUM(sats), 0) AS s FROM locked WHERE kind = 'tip' AND at >= ?", since)),
      all('SELECT id FROM messages WHERE (deleted = 1 OR (deleted = 2 AND pass != ?)) AND id > ?', me, Math.max(after - 60, 0)), // the page shows the last 60
      showOf(c), slowMode(), slowBusy(), pinned(), kv.get('cuedIds', []),
      // Lines brought back by Undo (or Stop on the mute list), older than this chat's last: sent again, marked back.
      after ? backSince(after).then((ids) => (ids.length ? all(`${LINE} WHERE m.id IN (SELECT value FROM json_each(?)) AND m.deleted = 0`, JSON.stringify(ids)) : [])) : [],
    ]);
    const scripted = new Set(cued);
    const backIds = new Set(back.map((m) => m.id)); // an example gig's scripted lines (setlist.js cue): the TV page lets them go first
    const words = show.comments !== false; // off: only the tips, without their words
    return {
      // A mod's name comes first, then their icon and the Mod tag (drawn by the page).
      messages: [...back, ...rows.reverse()].filter((m) => words || m.sats > 0 || m.pence > 0).map((m) => ({ id: m.id, sats: m.sats, ...(m.pence ? { pence: m.pence } : {}), text: words ? m.text : '',
        who: m.mod || m.nostr || `guest ${String(m.pass || '').slice(0, 4)}`, ...(m.mod ? { mod: true, icon: m.mod_icon || '' } : {}), ...(m.nostr ? { nostr: true } : {}), ...(m.zap ? { nutzap: true } : {}), ...(scripted.has(m.id) ? { cue: true } : {}), ...(backIds.has(m.id) ? { back: true } : {}) })),
      slow, ...(busy ? { busy } : {}), ...((await tipOnly(show)) ? { tipOnly: true } : {}), pin: words ? pin : '',
      deleted: gone.map((r) => r.id), tipped: tipped.s, goals: show.goals.filter((g) => g.label && g.at), thanks: show.goalsThanks || '',
    };
  };

  // The room's tippers screen (?top=1): tonight's three biggest tippers, by their tips' total. Tonight's chat is the
  // chat not yet cleared (New night clears it), and a tip a mod deleted doesn't count.
  const topTippers = async () => (await all(`SELECT MAX(mod) AS mod, MAX(nostr) AS nostr, MIN(pass) AS pass, SUM(sats) AS sats FROM messages
    WHERE sats > 0 AND deleted = 0 GROUP BY COALESCE(mod, pass) ORDER BY sats DESC LIMIT 3`))
    .map((r) => ({ who: r.mod || r.nostr || `guest ${String(r.pass || '').slice(0, 4)}`, sats: r.sats, ...(!r.mod && r.nostr ? { nostr: true } : {}) }));

  // The gig page's one request (every 2 s or once a minute: `every`, see pollEvery): the stage, the live light, the chat since `after`, the show if it has
  // changed since `shown`, and with `door=1` this phone's drink. One request, to keep the free plan's daily limit.
  // After End night (pr01, session 75) the night's chat, pin, tips total, goals' progress and top tippers (with the
  // artist's Lightning address) go to the artist and their producer only (the setup key: Cellar's goal bar), never to a
  // stranger or a fan, for the 7 days the night is kept. Show Time reads the chat from /api/admin/chat.
  const HUSHED = { messages: [], deleted: [], tipped: 0, goals: [], thanks: '', pin: '', slow: false };
  route('GET', '/api/tick', async (c) => {
    const q = c.url.searchParams;
    const { show, updated } = await current(c);
    const stage = await stageNow(show);
    const hush = stage === 'closed' && (await crew(c)) !== null;
    const [stageAt, live, chat, door, top, mod] = await Promise.all([
      kv.get('stageAt'), liveNow(show.page), hush ? HUSHED : chatSince(c, Number(q.get('after')) || 0),
      q.get('door') ? heldBy(c.req.headers.get('X-Pass') || '', c) : null,
      q.get('top') && !hush ? topTippers() : null,
      q.get('mod') ? modOf(c) : undefined, // a mod's page asks: still a mod? (Remove signs them out at once, session 55b)
    ]);
    if (mod) await modSeen(); // a mod is on: on a free stream, free comments open (session 55c)
    return json({ stage, live, replay: await replayFor(show, c), opensAt: opensAt(show), freeUntil: await freeUntil(show, stage, live), now: Date.now(), every: pollEvery({ live, date: show.date, stageAt }), ...chat, updated, ...(q.get('shown') === updated ? {} : { show: publicShow(show) }), ...(door ? { door } : {}), ...(top ? { top, lightning: show.lightning || '' } : {}), ...(mod === undefined ? {} : { mod: !!mod }) }); // the TV page: the artist's own Lightning address under its QR (session 45)
  });
  route('DELETE', /^\/api\/admin\/messages\/(?<id>\d+)$/, crew, async (c) => {
    await run('UPDATE messages SET deleted = 1 WHERE id = ?', Number(c.params.id));
    return json({ ok: true });
  });
}
