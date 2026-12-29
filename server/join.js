// Artists by invite (session 70): the real sign-up. Rajesh makes an invite in his own Cellar (Longy's, on thenutpub.com:
// only his setup key opens it), a code that works once, for 7 days, sent however he likes: as a link
// (thenutpub.com/join#i=<code>) or typed on /join, where Artists on the home page goes (K7QXM-3PAT2: 10 characters of
// Crockford base32, 50 random bits, as the add-device codes are made; any case, dashes and spaces dropped).
// Whoever opens it picks their stage's address from what's free (reserved.js), makes their artist passkey (or uses one
// they have), and lands in their own Cellar at <address>.thenutpub.com. From then on the passkey signs them in from the
// home page (Sign in: stages.js, Back to your gigs). No email, no account: D1 keeps the invite's SHA-256, the name it was
// made for and the address it made, never the code itself; the passkey is kept as every artist passkey is.
//
// An invited artist's stage is kept: it never closes after 7 days, has no example gigs and doesn't count against the
// practice stages' cap (stages.js); at most MAX_ARTISTS of them, invites waiting included, while it's the free plan.
// Real sats (session 72): an invite made with `real` gives its stage REAL_MINT_URL (when the Worker has one), kept in the
// stage for good (stage.js); without it the stage is on the test mint, as every stage was before.
// Nothing here encrypts or signs: the codes are random, the passkeys sign as they always have.
import { one, all, run, sql, batch, stageDb } from './db.js';
import { json, body, now } from './http.js';
import { checkCreate, challengeOk, spend, site } from './passkey.js';
import { ADDRESS, reservedWord } from './reserved.js';
import { TICKET_IN } from './landing.js';
import { stageStub, stageLink, newLink, linkStage, checkArtist, usedKey, nameOf, fail, old, newAddCode } from './stages.js';
import { REAL_MINT_URL } from './config.js';

export const INVITE_MS = 7 * 86_400_000; // as a producer's invite (crew.js): once, for 7 days
export const MAX_ARTISTS = 10; // invited stages, and invites still waiting
export const CHECKS_EACH = 200; // addresses one invite may look up
const CODE = /^[0-9A-HJKMNP-TV-Z]{10}$/;
// 10 characters: two add-device codes' worth of randomness, side by side (5 bytes each, 40 bits; the first 25 bits of
// each kept, so 50 bits in all: one guess in a quadrillion, with a handful of invites open for 7 days).
export const newInviteCode = () => newAddCode().slice(0, 5) + newAddCode().slice(0, 5);
// As typed: any case, dashes and spaces dropped, O read as 0 and I or L as 1 (Crockford's own rule).
export const tidyInviteCode = (text) => String(text || '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
const utf8 = new TextEncoder();
const sha = async (text) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', utf8.encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const inviteName = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]+/g, ' ').trim().slice(0, 40);
const front = () => (stageDb().id ? json({ error: 'not_found' }, 404) : null); // thenutpub.com (Longy's D1) only
const GONE = () => json({ error: 'invite', detail: 'This invite has been used or has run out: ask the NutPub for a new one.' }, 403);

// Is this address free for this invite? null if so, else why not: 'shape', 'reserved', 'taken' or 'held' (kept for
// another invite that's still waiting). `self`: the invite asking, whose own held address is free to it.
export async function addressWhy(address, self = null, at = Date.now()) {
  if (!ADDRESS.test(address)) return 'shape';
  if (reservedWord(address)) return 'reserved';
  if (await one('SELECT 1 AS x FROM stages WHERE id = ?', address)) return 'taken';
  if (await one('SELECT 1 AS x FROM artist_invites WHERE hold = ? AND stage IS NULL AND until >= ? AND id IS NOT ?', address, at, self)) return 'held';
  return null;
}
const WHY = {
  shape: '3 to 20 letters, numbers or dashes, starting and ending with a letter or number.',
  reserved: 'That one isn’t available: pick another.',
  taken: 'That one’s taken: pick another.',
  held: 'That one is kept for someone: pick another.',
};
// The invite this code opens, still waiting, or null.
const live = async (text, at = Date.now()) => { const code = tidyInviteCode(text); return CODE.test(code)
  ? one('SELECT id, name, hold, until, checks, mint FROM artist_invites WHERE invite = ? AND until >= ? AND stage IS NULL', await sha(code), at) : null; };
const waiting = async (at = Date.now()) => (await one("SELECT (SELECT COUNT(*) FROM stages WHERE kind = 'artist') + (SELECT COUNT(*) FROM artist_invites WHERE stage IS NULL AND until >= ?) AS n", at)).n;

export function mountJoin(route, admin) {
  // ---- Rajesh's Cellar (Longy's stage, on D1): the invites, waiting and used.
  route('GET', '/api/admin/artists', front, admin, async () => {
    const at = Date.now();
    const rows = await all('SELECT id, name, hold, until, stage, mint FROM artist_invites WHERE stage IS NOT NULL OR until >= ? ORDER BY id', at);
    return json({ artists: rows.map((r) => ({ id: r.id, name: r.name, hold: r.hold || null, until: r.stage ? null : r.until, stage: r.stage || null, real: !!r.mint })),
      max: MAX_ARTISTS, n: await waiting(at), realMint: REAL_MINT_URL || null });
  });
  // Invite an artist: a name (theirs, for this list and their passkey's name), and an address held for them if wanted.
  // The code leaves the server this once; the page makes the link.
  route('POST', '/api/admin/artists', front, admin, async (c) => {
    const b = await body(c);
    const name = inviteName(b?.name);
    if (!name) return json({ error: 'no_name', detail: 'Give them a name first.' }, 400);
    const at = Date.now();
    await run('DELETE FROM artist_invites WHERE stage IS NULL AND until < ?', at); // invites that ran out
    if ((await waiting(at)) >= MAX_ARTISTS) return json({ error: 'too_many', detail: `${MAX_ARTISTS} artists at most for now, invites waiting included.` }, 409);
    const hold = b?.hold ? String(b.hold).trim().toLowerCase() : null;
    if (hold) { const why = await addressWhy(hold, null, at); if (why) return json({ error: why, detail: WHY[why] }, 409); }
    if (b?.real && !REAL_MINT_URL) return json({ error: 'no_real_mint', detail: 'No real mint is set up yet.' }, 409);
    const mint = b?.real ? REAL_MINT_URL : null;
    const code = newInviteCode();
    const until = at + INVITE_MS;
    const id = (await run('INSERT INTO artist_invites (name, hold, invite, until, created, mint) VALUES (?, ?, ?, ?, ?, ?)', name, hold, await sha(code), until, now(), mint)).meta.last_row_id;
    console.log(`artist invite made: ${id}${mint ? ' (real sats)' : ''}`);
    return json({ id: Number(id), name, hold, code, until, real: !!mint });
  });
  // Cancel an invite still waiting (one that made a stage stays on the list).
  route('DELETE', /^\/api\/admin\/artists\/(?<id>\d+)$/, front, admin, async (c) => {
    await run('DELETE FROM artist_invites WHERE id = ? AND stage IS NULL', Number(c.params.id));
    return json({ ok: true });
  });

  // ---- thenutpub.com/join, on open: is the invite still good, and who for? Spends nothing.
  route('POST', '/api/join/invite', front, async (c) => {
    const inv = await live((await body(c))?.code);
    return inv ? json({ name: inv.name, hold: inv.hold || null, until: inv.until }) : GONE();
  });
  // As the address is typed: free? Only with an invite that's waiting, and CHECKS_EACH times at most.
  route('POST', '/api/join/address', front, async (c) => {
    const b = await body(c);
    const inv = await live(b?.code);
    if (!inv) return GONE();
    if (inv.checks >= CHECKS_EACH) return json({ error: 'too_many', detail: 'That’s a lot of names: ask the NutPub to hold the one you want.' }, 429);
    await run('UPDATE artist_invites SET checks = checks + 1 WHERE id = ?', inv.id);
    const address = String(b?.address || '');
    const why = await addressWhy(address, inv.id);
    return json({ address, free: !why, ...(why ? { why, detail: WHY[why] } : {}) });
  });
  // Yes: the address, and a passkey made here (how 'make', the default) or one they have (how 'use'). The stage is made
  // and the invite spent in one transaction, so two browsers can't both take the invite, nor two invites one address.
  route('POST', '/api/join', front, async (c) => {
    const b = await body(c);
    const code = tidyInviteCode(b?.code);
    const inv = await live(code);
    if (!inv) return GONE();
    const address = String(b?.address || '');
    const why = await addressWhy(address, inv.id);
    if (why) return json({ error: why, detail: WHY[why] }, 409);
    let key; let made = null;
    if (b?.how === 'use') {
      const { k, no } = await checkArtist(c, b);
      if (no) return no;
      key = { id: k.id, name: k.name, artist: k.artist };
    } else {
      if (!(await challengeOk(b?.challenge))) return old();
      try { made = await checkCreate(b, { ...site(c), challenge: b.challenge }); } catch (e) { return fail(e); }
      if (!(await spend(b.challenge))) return old();
      const used = await usedKey(made);
      if (used) return used;
      key = { id: made.id, name: nameOf(b.name), artist: made.id };
    }
    const at = Date.now();
    const hash = await sha(code);
    let out;
    try {
      out = await batch([
        sql("INSERT INTO stages (id, created, kind) SELECT ?, ?, 'artist' WHERE EXISTS (SELECT 1 FROM artist_invites WHERE invite = ? AND until >= ? AND stage IS NULL)", address, now(), hash, at),
        sql('UPDATE artist_invites SET invite = NULL, until = NULL, hold = NULL, stage = ? WHERE invite = ? AND until >= ? AND stage IS NULL', address, hash, at),
      ]);
    } catch { return json({ error: 'taken', detail: WHY.taken }, 409); } // the address went a moment ago
    if (!out[0].meta.changes) return GONE();
    if (made) {
      await run('INSERT OR IGNORE INTO artist_keys (id, name, pubkey, alg, count, synced, created, artist) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        made.id, key.name, made.publicKey, made.alg, made.count, made.synced ? 1 : 0, now(), made.id);
    }
    const signIn = await stageStub(c.env, address).setup(address, null, true, inv.name, inv.mint || '');
    await linkStage(c.env, key, address);
    console.log(`artist joined by invite ${inv.id}: ${address}`);
    return json({ stage: address, url: stageLink(c, address, signIn, 'h', TICKET_IN), name: key.name, link: await newLink(key.id) });
  });
}
