// The artist's crew (session 55): a show producer runs the artist's nights for them. Plan gig, Show Time, the stream
// key and Pub TV; never the takings (not even the totals: Rajesh 22 Nov), the 12 words, the takings key, Move, splits or
// payout addresses, invites, Finish gig or Lost or stolen device. The artist invites one from Cellar with a link that works once, for 7 days, sent
// however they like; whoever opens it makes a passkey of their own on thenutpub.com (stages.js), and from then on
// that passkey signs them in (Back to your gigs). Moderators by invite (session 55b) are rows here too (role 'mod'): their
// link opens the gig page, where Nostr Sign In ties the invite to their npub instead of a passkey (nostr.js, mods.js).
//
// A producer's browser holds a key of its own, never the setup key, sent as X-Admin like the artist's: app.js lets it
// through the routes on the producer's list only. The server keeps the SHA-256 of every code and key, never the thing
// itself. Nothing here encrypts or signs: the codes and keys are random, the passkeys sign as they always have.
// Stages only: Longy's own stage (D1) has no crew.
import { one, all, run, sql, batch, kv, stageDb } from './db.js';
import { json, body, randomHex, now } from './http.js';
import { currentShow, gigNight } from './shows.js';
import { MAX_MODS, iconOf, addInvitedMod, modCount, oneMain } from './mods.js';

export const MAX_PRODUCERS = 2;
export const MAX_DOOR = 4; // door helpers (wn14a): each opens the door phone with a passkey of their own (door-phones.js)
export const PASS_MS = 10 * 60_000; // a Door pass for tonight's QR: 10 minutes, once
export const INVITE_MS = 7 * 86_400_000; // an invite works once, for 7 days
export const CODE_MS = 5 * 60_000; // a sign-in code from Back to your gigs: 5 minutes, once
export const KEYS_EACH = 3; // browsers signed in per crew member: the newest three
const HEX32 = /^[0-9a-f]{32}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const utf8 = new TextEncoder();
const sha = async (text) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', utf8.encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const nameOf = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]+/g, ' ').trim().slice(0, 24);
const onStage = () => (stageDb()?.id ? null : json({ error: 'not_found' }, 404));

// The producer behind this request's X-Admin, or null. Read once per request.
export const producerOf = (c) => (c.producer ??= (async () => {
  if (!stageDb()?.id) return null;
  const k = c.req.headers.get('X-Admin') || '';
  if (!HEX64.test(k)) return null;
  return one("SELECT c.id, c.name FROM crew_keys k JOIN crew c ON c.id = k.crew WHERE k.hash = ? AND c.role = 'producer' AND c.who IS NOT NULL", await sha(k));
})());

// ---- Called by thenutpub.com's front door (stages.js, through the stage's Durable Object).
// Before the sheet: what the invite is for, or null (used, run out or cancelled).
export async function inviteInfo(code, at = Date.now()) {
  if (!HEX32.test(String(code))) return null;
  const r = await one('SELECT role, name, icon, until FROM crew WHERE invite = ? AND until >= ?', await sha(code), at);
  if (!r) return null;
  const { show } = await currentShow();
  return { role: r.role, name: r.name, ...(r.role === 'mod' ? { icon: r.icon || '' } : {}), artist: show.artist || stageDb()?.who || '', until: r.until };
}
// A mod's row in the chat's list (mods.js), once they've said yes either way.
async function seatMod(r) {
  if (r?.role !== 'mod') return r;
  const mod = await addInvitedMod(r.name, r.icon);
  await run('UPDATE crew SET mod = ? WHERE id = ?', mod, r.id);
  return r;
}
// The passkey made (or used): the invite spent in one statement, so two browsers can't both take it, and the crew
// member tied to that artist on thenutpub.com (`who`: their passkey's artist id). Null if it's gone.
export async function joinCrew(code, who, at = Date.now()) {
  if (!HEX32.test(String(code)) || !who) return null;
  if (await one('SELECT 1 AS x FROM crew WHERE who = ?', who)) return { already: true };
  return seatMod(await one('UPDATE crew SET invite = NULL, until = NULL, who = ? WHERE invite = ? AND until >= ? RETURNING id, role, name, icon', who, await sha(code), at));
}
// A mod's invite, said yes to on the gig page with Nostr Sign In (nostr.js): spent once and tied to their npub (the
// public key, hex), which from then on is their mod sign-in. Null if it's gone; { already } if that npub is a mod here.
export async function joinWithNostr(code, pubkey, at = Date.now()) {
  if (!stageDb()?.id || !HEX32.test(String(code)) || !HEX64.test(String(pubkey))) return null;
  if (await one("SELECT 1 AS x FROM crew WHERE role = 'mod' AND npub = ?", pubkey)) return { already: true };
  return seatMod(await one("UPDATE crew SET invite = NULL, until = NULL, npub = ? WHERE invite = ? AND until >= ? AND role = 'mod' RETURNING id, role, name, icon", pubkey, await sha(code), at));
}
// A one-time sign-in code for this person on this gig, or null if they're no longer crew here (removed).
export async function crewCode(who, at = Date.now()) {
  const r = who ? await one('SELECT id, role FROM crew WHERE who = ?', who) : null;
  if (!r) return null;
  const code = randomHex(16);
  await run('UPDATE crew SET code = ?, code_until = ? WHERE id = ?', await sha(code), at + CODE_MS, r.id);
  return { code, role: r.role };
}
// ---- The end of a door helper's sessions (wn14e): taken away in Cellar, or a Door pass for tonight that's over. Each leaves
// a line behind (kv 'doorEnded:<hash>', when it ended and their name), so the tickets that phone let in before then, with
// no signal, still count when it sends them, and only those (door-late.js, /api/door/late). It opens nothing.
const keepEnd = (which, at, ...args) => [
  sql(`INSERT OR REPLACE INTO kv (key, value) SELECT 'doorEnded:' || substr(k.key, 6), json_object('at', ?, 'name', c.name) FROM kv k JOIN crew c ON c.id = json_extract(k.value, '$.crew') WHERE k.key LIKE 'door:%' AND c.role = 'door' AND ${which}`, at, ...args),
  sql(`DELETE FROM kv WHERE key LIKE 'door:%' AND json_extract(value, '$.crew') IN (SELECT c.id FROM crew c WHERE ${which})`, ...args)];
export const endHelper = (id, at = Date.now()) => keepEnd('c.id = ?', at, id);
// Every Door pass for tonight, gone with its night (a new gig, the gig moved, or 6am).
export const endPasses = (at = Date.now()) => [...keepEnd('c.tonight IS NOT NULL', at), sql('DELETE FROM crew WHERE tonight IS NOT NULL')];
// The daily close (closing.js): passes whose night has been, and lines older than two days: no door phone has anything left to send.
export const tidyDoor = (at = Date.now()) => [...keepEnd('c.tonight < ?', at, at), sql('DELETE FROM crew WHERE tonight < ?', at),
  sql("DELETE FROM kv WHERE (key LIKE 'door:%' OR key LIKE 'doorEnded:%') AND CAST(json_extract(value, '$.at') AS INTEGER) < ?", at - 2 * 86_400_000)];
// The 12 words' lock-out (recover.js): every producer and moderator signed out and removed, pending invites gone.
// The example gig's scripted moderators (no link, no passkey) stay.
export async function clearCrew() {
  await batch([sql('DELETE FROM crew_keys'), sql("DELETE FROM kv WHERE key LIKE 'door:%' OR key LIKE 'doorEnded:%' OR key = 'doorMine'"), sql('DELETE FROM crew'), sql("DELETE FROM mods WHERE key_hash NOT LIKE 'seed:%'")]);
  await oneMain();
}

// Four door helpers: passkeys, invites waiting, and tonight's passes.
const doorFull = async (at) => (await one("SELECT COUNT(*) AS n FROM crew WHERE role = 'door' AND (who IS NOT NULL OR until >= ?) AND (tonight IS NULL OR tonight > ?)", at, at)).n >= MAX_DOOR;

export function mountCrew(route, admin) {
  // ---- The artist, in Cellar.
  // joined: they've said yes; via (mods): 'passkey' or 'nostr'.
  // ranOut: invites nobody opened in their 7 days; the next invite clears them. me: the door phone is the artist's own (handoff.js).
  route('GET', '/api/admin/crew', onStage, admin, async () => {
    const rows = await all('SELECT id, role, name, icon, until, who, npub, tonight, (who IS NOT NULL OR npub IS NOT NULL) AS joined FROM crew WHERE tonight IS NULL OR tonight > ? ORDER BY id', Date.now());
    const good = (r) => r.joined || r.until >= Date.now();
    return json({
    crew: rows.filter(good).map((r) => ({ id: r.id, role: r.role, name: r.name, until: r.joined ? null : r.until, joined: !!r.joined, ...(r.tonight ? { tonight: r.tonight } : {}),
        ...(r.role === 'mod' ? { icon: r.icon || '', ...(r.joined ? { via: r.who ? 'passkey' : 'nostr' } : {}) } : {}) })),
    max: { producer: MAX_PRODUCERS, mod: MAX_MODS, door: MAX_DOOR },
    gigDay: !!gigNight((await currentShow()).show), // a Door pass for tonight can be made
    ranOut: rows.filter((r) => !good(r) && !r.tonight).map((r) => ({ id: r.id, role: r.role, name: r.name })),
    me: await kv.get('doorMine', false),
    });
  });
  route('PUT', '/api/admin/crew/me', onStage, admin, async (c) => json({ me: await kv.set('doorMine', (await body(c))?.on === true) }));
  // Invite a producer, or a moderator (with an icon): the code leaves the server this once. The page makes the link:
  // thenutpub.com/crew#i=<stage>.<code> for a producer, the gig page itself (…/longy?as=home#invite=<code>) for a mod.
  route('POST', '/api/admin/crew', onStage, admin, async (c) => {
    const b = await body(c);
    const role = ['producer', 'mod', 'door'].includes(b?.role) ? b.role : null;
    if (!role) return json({ error: 'bad_role' }, 400);
    const name = nameOf(b?.name);
    if (!name) return json({ error: 'no_name', detail: 'Give them a name first.' }, 400);
    const at = Date.now();
    await run('DELETE FROM crew WHERE who IS NULL AND npub IS NULL AND until < ?', at); // invites that ran out
    if (role === 'producer' && (await one("SELECT COUNT(*) AS n FROM crew WHERE role = 'producer'")).n >= MAX_PRODUCERS) return json({ error: 'too_many', detail: `${MAX_PRODUCERS} producers at most.` }, 409);
    if (role === 'mod' && (await modCount(at)) >= MAX_MODS) return json({ error: 'too_many', detail: `${MAX_MODS} moderators at most.` }, 409);
    if (role === 'door' && (await doorFull(at))) return json({ error: 'too_many', detail: `${MAX_DOOR} door helpers at most.` }, 409);
    const icon = role === 'mod' ? iconOf(b?.icon) : null;
    const code = randomHex(16);
    const until = at + INVITE_MS;
    const id = (await run('INSERT INTO crew (role, name, icon, invite, until, created) VALUES (?, ?, ?, ?, ?, ?)', role, name, icon, await sha(code), until, now())).meta.last_row_id;
    return json({ id: Number(id), role, name, ...(icon ? { icon } : {}), stage: stageDb().id, code, until });
  });
  // Door pass for tonight (wn14e): for a door helper whose phone has no passkeys. A one-time code, shown as a QR in Cellar,
  // opens the door on the phone that scans it first (door-phones.js, /api/door/pass) and nothing else, until 6am. Only on the
  // gig's own day. A row like any door helper's, so it's one of the four and End is Remove.
  route('POST', '/api/admin/crew/pass', onStage, admin, async (c) => {
    const name = nameOf((await body(c))?.name);
    if (!name) return json({ error: 'no_name', detail: 'Give them a name first.' }, 400);
    const at = Date.now();
    const tonight = gigNight((await currentShow()).show, at);
    if (!tonight) return json({ error: 'not_today', detail: 'A door pass is for the day of the gig.' }, 409);
    await run('DELETE FROM crew WHERE who IS NULL AND npub IS NULL AND until < ?', at);
    if (await doorFull(at)) return json({ error: 'too_many', detail: `${MAX_DOOR} door helpers at most.` }, 409);
    const code = randomHex(16);
    const until = at + PASS_MS;
    const id = (await run("INSERT INTO crew (role, name, until, code, code_until, tonight, created) VALUES ('door', ?, ?, ?, ?, ?, ?)", name, until, await sha(code), until, tonight, now())).meta.last_row_id;
    return json({ id: Number(id), name, code, until, tonight });
  });
  // Remove (or Cancel an invite): their browsers are out at once, and their passkey (or npub) stops opening this gig.
  // A door helper's door sessions go with their row: the next invite can get the same number.
  route('DELETE', /^\/api\/admin\/crew\/(?<id>\d+)$/, onStage, admin, async (c) => {
    const id = Number(c.params.id);
    const r = await one('SELECT who, mod FROM crew WHERE id = ?', id);
    if (!r) return json({ ok: true });
    await batch([sql('DELETE FROM crew_keys WHERE crew = ?', id), ...endHelper(id), sql('DELETE FROM crew WHERE id = ?', id), ...(r.mod ? [sql('DELETE FROM mods WHERE id = ?', r.mod)] : [])]);
    if (r.mod) await oneMain();
    if (r.who && c.env?.DB) await c.env.DB.prepare("DELETE FROM key_stages WHERE key = ? AND stage = ? AND role != 'artist'").bind(r.who, stageDb().id).run();
    return json({ ok: true });
  });

  // ---- A mod's invite, opened on the gig page (#invite=<code>): what it's for, before they say yes. Spends nothing.
  route('POST', '/api/mod/invite', onStage, async (c) => {
    const info = await inviteInfo(String((await body(c))?.code || ''));
    return info?.role === 'mod' ? json(info) : json({ error: 'invite', detail: 'This invite has been used or has run out: ask the artist for a new one.' }, 403);
  });

  // ---- The crew member's browser, on the gig's address: the sign-in code from thenutpub.com, traded once for a key of
  // its own. A new key each time (the newest three kept), so their laptop and phone can both stay in.
  route('POST', '/api/crew/handoff', onStage, async (c) => {
    const code = String((await body(c))?.code || '');
    const gone = () => json({ error: 'handoff', detail: 'That sign-in has been used or has run out: try Go to your gigs again.' }, 403);
    if (!HEX32.test(code)) return gone();
    const r = await one("UPDATE crew SET code = NULL, code_until = NULL WHERE code = ? AND code_until >= ? AND who IS NOT NULL AND role != 'door' RETURNING id, role, name", await sha(code), Date.now()); // a door helper's code opens the door phone only (door-phones.js)
    if (!r) return gone();
    const key = randomHex(r.role === 'mod' ? 16 : 32); // a mod's is sent as X-Mod, the same length as a link's
    await run('INSERT INTO crew_keys (hash, crew, created) VALUES (?, ?, ?)', await sha(key), r.id, now());
    await run('DELETE FROM crew_keys WHERE crew = ? AND hash NOT IN (SELECT hash FROM crew_keys WHERE crew = ? ORDER BY created DESC, rowid DESC LIMIT ?)', r.id, r.id, KEYS_EACH);
    console.log(`crew signed in: ${r.role} ${r.id}`);
    return json({ role: r.role, name: r.name, key });
  });
}
