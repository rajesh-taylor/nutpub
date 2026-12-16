// The night around the set: the door (a ticket, checked in once), the bar (a Bar collab's drink, poured once on the
// same door QR, session 85c), the stage (doors, on, closed) and the live chat. A ticket is one locked payment from the
// phone, to the artist's key, or a card payment straight to the artist's Stripe. Nothing here holds a sat.
import { startReplay, endReplay, replayNow, replayFor as replayOf } from './replay.js';
// The replay as the gig page needs it: and whether this pass watches it free (a ticket at End night) or has bought it.
const replayFor = async (show, c) => replayOf(await replayNow(show), c.req.headers.get('X-Pass'));
import QRCode from 'qrcode';
import { one, all, run, sql, batch, kv, siteUrl, stageDb } from './db.js';
import { cashuGate } from './gate.js';
import { stepAt } from './totp.js';
import { makeGigKey, signBlind, isPoint, readProof, checkProof, shortY } from './blind.js';
import { current, showOf, publicShow, ticketSplit, opensAt, stageNow, pollEvery, gigOver, freeStatus, barCollab, barHours, doorState } from './shows.js';
import { checkGet, challengeOk, spend, site, parentOf } from './passkey.js';
import { liveNow, freeUntil } from './live.js';
import { artistKey } from './takings.js';
import { json, body, now, randomHex } from './http.js';
import { modOf, hasLink, slowMode, slowBusy, noteBusy, modSeen, pinned, SLOW, NORMAL } from './mods.js';
import { nostrOf, handle } from './nostr.js';
import { tipOnly, hiddenFrom, MIN_TIP, backSince } from './chat.js';
import { noBadWords } from './wordlist.js';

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

const counts = () => one("SELECT (SELECT COUNT(*) FROM door_in) AS inside, (SELECT COUNT(*) FROM tickets WHERE kind = 'room') AS sold");
const barCounts = () => one("SELECT (SELECT COUNT(*) FROM pours) AS poured, (SELECT COUNT(*) FROM tickets WHERE kind = 'room') AS sold");
// The door's three checks on a QR (or a door word's proof). result 'ok': let in once marked (markIn).
async function doorCheck(text) {
  const p = readProof(text);
  if (!p) return { result: 'unknown', checks: { signed: false } };
  const { signed, fresh, y } = checkProof(p, await gigKey(), stepAt(Date.now()));
  if (!signed) return { result: 'unknown', checks: { signed } };
  const was = await one('SELECT at FROM door_in WHERE y = ?', y);
  const checks = { signed, fresh, first: !was };
  if (was) return { result: 'already', at: was.at, checks, y, ...(await counts()) };
  if (!fresh) return { result: 'stale', checks };
  return { result: 'ok', y, checks };
}
// Marked once, in one statement, so two scans of one ticket (or a QR and a door word) can't both pass.
async function markIn(y, checks) {
  if ((await run('INSERT OR IGNORE INTO door_in (y, at) VALUES (?, ?)', y, now())).meta.changes === 1) return { result: 'in', checks, ...(await counts()) };
  const was = await one('SELECT at FROM door_in WHERE y = ?', y);
  return { result: 'already', at: was?.at, checks: { ...checks, first: false }, ...(await counts()) };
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
// Nothing here encrypts: the keys are random, the passkeys sign as everywhere else.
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
  await run("DELETE FROM kv WHERE key LIKE 'door:%' AND CAST(json_extract(value, '$.at') AS INTEGER) < ?", at - IDLE_MS);
  await kv.set(`door:${await sha(key)}`, { crew: crewId, at });
  return key;
}
// The helper behind a door session, or null (locked, removed, or never). touch: a scan, so the session lives on.
export async function doorSession(key, { touch = false } = {}) {
  if (!HEX64.test(String(key || ''))) return null;
  const k = `door:${await sha(key)}`;
  const s = await kv.get(k, null);
  if (!s) return null;
  const r = await one("SELECT id, name FROM crew WHERE id = ? AND role = 'door' AND who IS NOT NULL", s.crew);
  if (!r || Date.now() - s.at > IDLE_MS) { await run('DELETE FROM kv WHERE key = ?', k); return null; }
  if (touch) await kv.set(k, { ...s, at: Date.now() });
  return r;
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
    if (HEX64.test(k) && (c.helper = await doorSession(k))) return null;
    if (/^[0-9a-f]{32}$/.test(k) && (await practiceStage()) && (await sha(k)) === (await kv.get('doorKey'))) return null;
    if (!(await crew(c))) return null;
    return json({ error: 'locked', detail: k ? 'The door phone is locked: open it with your passkey.' : 'This phone isn’t a door phone yet: ask the artist for an invite.' }, 403);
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
  // The scan: the ticket's QR opens /door.html#b=<proof> on the doorman's phone (blind.js has the proof's layout).
  route('POST', '/api/door/scan', doorman, async (c) => {
    if (!(await doorOn(c))) return json({ result: 'off' });
    if (c.helper) await doorSession(c.req.headers.get('X-Door'), { touch: true });
    const { y, ...out } = await doorCheck(String((await body(c))?.proof || ''));
    // The doorman's double scan: the same ticket again within 30 s of letting it in says Come in again (counted once).
    if (out.result === 'already' && out.at && Date.now() - Date.parse(out.at) < AGAIN_MS) return json({ ...out, result: 'in', again: true });
    return json(out.result === 'ok' ? await markIn(y, out.checks) : out);
  });
  // No scanner? Show a door word: from the fan's own phone, with no pass (so the word isn't tied to the purchase).
  route('POST', '/api/door/word', async (c) => {
    if (!(await doorOn(c))) return json({ result: 'off' });
    const { y: was, ...said } = await doorCheck(String((await body(c))?.proof || ''));
    // In already, with a Bar collab's drink (session 85c): the same word pours it by hand at a bar with no camera.
    const forBar = said.result === 'already' && said.checks?.fresh && barCollab(await showOf(c));
    if (said.result !== 'ok' && !forBar) return json(said);
    const out = { ...said, y: was };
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
  route('GET', '/api/admin/door', crew, async () => json({ ...(await counts()),
    words: await all('SELECT w.word, w.at, i.at AS in_at FROM door_words w LEFT JOIN door_in i ON i.y = w.y WHERE w.at >= ? OR i.y IS NOT NULL ORDER BY w.at', Date.now() - WORD_MS) }));
  route('POST', '/api/admin/door/let-in', crew, async (c) => {
    const word = String((await body(c))?.word || '').toUpperCase();
    const w = await one('SELECT y, at FROM door_words WHERE word = ?', word);
    if (!w) return json({ result: 'unknown' });
    if (await one('SELECT 1 AS x FROM door_in WHERE y = ?', w.y)) return json({ result: 'already' });
    if (w.at < Date.now() - WORD_MS) return json({ result: 'old' });
    return json(await markIn(w.y, { signed: true, fresh: true, first: true }));
  });
  route('GET', '/api/door/count', doorman, async (c) => { const show = await showOf(c); return json({ on: await doorOn(c), gig: await gigLine(c), state: await doorState(show), ...(await counts()) }); });
  // Screen 1 (wn14a), before the passkey: only what the gig's own ticket page shows anyone (the page reads /api/show for
  // the rest), and the door's state. practice: a demo's door, opened without a passkey.
  route('GET', '/api/door/front', async (c) => json({ state: await doorState(await showOf(c)), on: await doorOn(c), practice: await practiceStage() }));
  // Start scanning tickets: one press of a door helper's passkey, checked against thenutpub.com's copy of its public key.
  route('POST', '/api/door/open', async (c) => {
    if (!stageDb()?.id || !c.env?.DB) return json({ error: 'not_found' }, 404);
    const b = await body(c);
    if (!(await challengeOk(b?.challenge))) return json({ error: 'old_challenge' }, 400);
    const id = String(b?.id || '');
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
    return json({ key: await newDoorSession(helper.id), name: helper.name });
  });
  // Straight from the invite (thenutpub.com/crew, the passkey just made): its one-time sign-in code, traded once.
  route('POST', '/api/door/handoff', async (c) => {
    const code = String((await body(c))?.code || '');
    const gone = () => json({ error: 'handoff', detail: 'That sign-in has been used or has run out: press Start scanning tickets.' }, 403);
    if (!stageDb()?.id || !/^[0-9a-f]{32}$/.test(code)) return gone();
    const r = await one("UPDATE crew SET code = NULL, code_until = NULL WHERE code = ? AND code_until >= ? AND who IS NOT NULL AND role = 'door' RETURNING id, name", await sha(code), Date.now());
    if (!r) return gone();
    return json({ key: await newDoorSession(r.id), name: r.name });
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
    const B_ = String((await body(c))?.B_ || '').toLowerCase();
    if (!isPoint(B_)) return json({ error: 'bad_ticket' }, 400);
    if ((await one("SELECT COUNT(*) AS n FROM tickets WHERE kind = 'room'")).n >= 20) return json({ error: 'full', detail: 'Twenty practice tickets on this stage: start a new one from the home page.' }, 409);
    await run("INSERT INTO tickets (pass, sats, at, kind) VALUES (?, 0, ?, 'room')", `practice-${randomHex(8)}`, now());
    return json({ sig: signBlind(B_, await gigKey()), pub: (await gigKey()).pub });
  });
  // Lock now, or the phone's own idle lock: the session ends here too.
  route('POST', '/api/door/lock', async (c) => {
    const k = c.req.headers.get('X-Door') || '';
    if (HEX64.test(k)) await run('DELETE FROM kv WHERE key = ?', `door:${await sha(k)}`);
    return json({ ok: true });
  });
  // The ticket's door QR is drawn on the phone itself (viewer.js), from the ticket and its key.

  // ---- The stage (see stageNow): doors, open, on, closed. Show Time's three buttons move it on.
  const STAGES = ['doors', 'open', 'on', 'closed'];
  // The stage, whether the artist's stream is coming in (the live light), when it opens by itself, and the server's
  // clock, so every countdown ends at the same moment whatever the phone's own clock says.
  route('GET', '/api/stage', async (c) => {
    const show = await showOf(c);
    const [stage, live, times, reached] = await Promise.all([stageNow(show), liveNow(show.page), kv.get('stageTimes', {}), kv.get('reachedAt')]);
    const replay = await replayFor(show, c);
    // When the artist's stream first reached us this gig (Stream records, and bills, from then): Show Time's clock.
    const reachedAt = reached ?? (live ? await kv.set('reachedAt', now()) : null);
    return json({ stage, live, replay, opensAt: opensAt(show), freeUntil: await freeUntil(show, stage, live), now: Date.now(), times, reachedAt });
  });
  route('POST', '/api/admin/stage', crew, async (c) => {
    const stage = (await body(c))?.stage;
    if (!STAGES.includes(stage)) return json({ error: 'bad_stage' }, 400);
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
    const p = readProof(String((await body(c))?.proof || ''));
    let y = null; let fresh = false;
    if (p) { const k = checkProof(p, await gigKey(), stepAt(Date.now())); if (k.signed) { y = k.y; fresh = k.fresh; } }
    const out = await barCheck(c, y, fresh);
    if (out.result !== 'ok') return json(out);
    const hold = randomHex(16);
    await kv.set(`pourHold:${hold}`, { y: out.y, until: Date.now() + HOLD_MS });
    return json({ result: 'ok', hold, ...(await barCounts()) });
  });
  route('POST', '/api/bar/pour', barman, async (c) => {
    const hold = String((await body(c))?.hold || '');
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
    const word = String((await body(c))?.word || '').toUpperCase();
    const w = await one('SELECT y FROM door_words WHERE word = ?', word);
    const out = await barCheck(c, w?.y ?? null);
    return json(out.result === 'ok' ? await pourOnce(out.y) : out);
  });
  // Told the room (Show Time, when the drink is said on stage): the fans' phones show it from now.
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
