// The NutPub's own sign-in (np01, settled with Rajesh 31 Dec 2026). thenutpub.com/landlord: a passkey used for nothing else, then
// every stage in one list; a press opens that gig's own show page with three tools on it: take a comment down, make a fan quiet, stop
// the stream. Each has a way back, and only the NutPub can press it. It sees the gig and its chat. It opens nothing of the
// artist's: not Takings, the money, the keys or the gig's settings (test/who.test.js tries it at every address).
//
// The first passkey is made with a code Rajesh sets himself (the Worker's secret LANDLORD_CODE). It works once; its SHA-256 is
// kept so it never does again. All passkeys lost: a new code, which forgets every old one and its sign-ins. A sign-in lasts 12
// hours from the passkey, however much it's used. Only SHA-256s of the codes and sign-ins are kept. Nothing here encrypts anything.
import { one, all, run, sql, batch, kv, stageDb } from './db.js';
import { LANDLORD_CODE } from './config.js';
import { json, body, now, randomHex, same, str } from './http.js';
import { checkCreate, checkGet, challengeOk, spend, site } from './passkey.js';
import { isStageName, stageLink, stageStub, nameOf, old } from './stages.js';
import { LIST, front, houseOf, sha, signedIn } from './house.js';
import { currentShow, stageNow, ukDate } from './shows.js';
import { quietLine, letBack, applyHidden, houseQuiet, guest } from './chat.js';
import { stopStream, isStopped, liveNow, filmPlays } from './live.js';
import { isFree, dayShort } from '../client/ticketview.js';

const DAY_MS = 12 * 3_600_000;  // signed in this long
const FRESH_MS = 5 * 60_000;    // passkeys are added and removed only this soon after one was used
const OPEN_MS = 60_000;         // the way into a gig works for this long, once
const MOST_KEYS = 5;

// ---- Signing in, on thenutpub.com.
const codeOk = async (code) => LANDLORD_CODE.length >= 32 && (await same(code, LANDLORD_CODE)) && !(await one('SELECT 1 AS x FROM landlord_codes WHERE hash = ?', await sha(code)));
const NO_CODE = () => json({ error: 'code', detail: 'That code doesn’t work, or it has been used.' }, 403);
const no = (e) => json({ error: 'passkey', detail: String(e.message || e) }, 400);
const LOCKED = () => json({ error: 'locked_key', detail: 'Unlock it with your fingerprint or its PIN.' }, 400);
// A sign-in: 32 random bytes for the browser, its SHA-256 for us.
const newIn = async (key, stage, until, fresh) => { const token = randomHex(32); return { token, until, put: sql('INSERT INTO landlord_in (hash, key, stage, until, fresh) VALUES (?, ?, ?, ?, ?)', await sha(token), key, stage, until, fresh) }; };
const tidy = () => [sql('DELETE FROM landlord_in WHERE until < ?', Date.now()), sql('DELETE FROM landlord_opens WHERE until < ?', Date.now())];
// A new passkey, checked: unlocked, not only touched.
async function made(c, b) {
  if (!(await challengeOk(b.challenge))) return { res: old() };
  let k;
  try { k = await checkCreate(b, { ...site(c), challenge: b.challenge }); } catch (e) { return { res: no(e) }; }
  if (!k.verified) return { res: LOCKED() };
  return (await spend(b.challenge)) ? { k, put: sql('INSERT INTO landlord_keys (id, name, kind, pubkey, alg, count, created) VALUES (?, ?, ?, ?, ?, ?, ?)', k.id, nameOf(b.name), b.kind === 'key' ? 'key' : 'passkey', k.publicKey, k.alg, k.count, now()) } : { res: old() };
}

// ---- Each press, written down on thenutpub.com: which gig, when, what. Never the comment, nor whose it was. The press comes first: if
// this fails it's still done, and the page says it wasn't written down.
async function written(c, what) {
  try {
    const { show } = await currentShow();
    const gig = [show.artist, String(show.venue || '').split(',')[0].trim(), show.date && dayShort(show.date)].filter(Boolean).join(' · ');
    await front(c, 'INSERT INTO landlord_log (at, stage, gig, what) VALUES (?, ?, ?, ?)', now(), stageDb().id, gig, what).run();
    return {};
  } catch (e) { console.log(`landlord: not written down: ${String(e.message || e).slice(0, 120)}`); return { unwritten: true }; }
}

// How a stage is, for the list: asked of each one (stage.js look).
export async function look() {
  const { show, path } = await currentShow();
  const [stage, stopped] = await Promise.all([stageNow(show), isStopped()]);
  const going = stage === 'open' || stage === 'on';
  const near = going || !show.date || Math.abs(Date.parse(show.date) - Date.now()) < 2 * 86_400_000; // Stream is asked only about a gig that's near
  const live = near && (await liveNow(show.page));
  const stream = !stopped && (live || (going && show.stream.mode !== 'off' && filmPlays()));
  const chat = show.comments !== false && !isFree(show) && stage !== 'closed' && (going || show.date === ukDate());
  return { artist: show.artist || '', venue: String(show.venue || '').split(',')[0].trim(), date: show.date || '', path, home: show.stream.mode !== 'off', stream, live: live && !stopped, chat, stopped, on: stream || chat };
}
const stagesNow = async (c) => {
  const rows = await all('SELECT id, kind FROM stages ORDER BY created DESC');
  const asked = await Promise.all(rows.map(({ id, kind }) => stageStub(c.env, id).look().catch(() => ({ away: true })).then((s) => s && { stage: id, practice: kind === 'demo', ...s })));
  return [...asked.filter(Boolean), { stage: '', practice: false, ...(await look()) }];
};
// A practice gig's film plays round the clock, so it isn't on now unless somebody is really streaming there.
const order = (g) => (g.on && (!g.practice || g.live) ? 0 : g.stopped ? 1 : g.away ? 4 : g.practice ? 3 : 2);
const byNext = (a, b) => order(a) - order(b) || (a.date || '9').localeCompare(b.date || '9') || a.artist.localeCompare(b.artist);

export function mountLandlord(route) {
  const here = () => (stageDb().id ? json({ error: 'not_found' }, 404) : null); // thenutpub.com only
  const OUT = () => json({ error: 'signed_out', detail: 'Sign in again.' }, 403);
  const list = async (c) => ((c.in = await signedIn(c, LIST)) ? null : OUT());
  const fresh = async (c) => (Date.now() - c.in.fresh < FRESH_MS ? null : json({ error: 'again', detail: 'Use your passkey again first.' }, 403));

  // The passkeys' ids, so a security key that keeps no list of its own can be asked for by name. They open nothing.
  route('GET', '/api/landlord', here, async () => json({ keys: (await all('SELECT id FROM landlord_keys ORDER BY created')).map((k) => k.id) }));
  route('POST', '/api/landlord/code', here, async (c) => ((await codeOk((await body(c)).code)) ? json({ ok: true }) : NO_CODE())); // before the passkey is made, so a wrong code leaves none behind
  route('POST', '/api/landlord/first', here, async (c) => {
    const b = await body(c);
    if (!(await codeOk(b.code))) return NO_CODE();
    const { k, put, res } = await made(c, b);
    if (res) return res;
    const at = Date.now(), first = await newIn(k.id, LIST, at + DAY_MS, at);
    // All of it or none, the code first: a second one sent with it at the same moment stops here.
    try { await batch([sql('INSERT INTO landlord_codes (hash, at) VALUES (?, ?)', await sha(b.code), now()), ...['landlord_keys', 'landlord_in', 'landlord_opens'].map((t) => sql(`DELETE FROM ${t}`)), put, first.put]); } catch { return NO_CODE(); }
    await run("INSERT INTO landlord_log (at, stage, gig, what) VALUES (?, '', '', 'New code used')", now());
    return json({ token: first.token, until: first.until });
  });
  route('POST', '/api/landlord/in', here, async (c) => {
    const b = await body(c);
    if (!(await challengeOk(b.challenge))) return old();
    const k = await one('SELECT id, pubkey AS publicKey, alg, count FROM landlord_keys WHERE id = ?', str(b.id));
    if (!k) return json({ error: 'not_yours', detail: 'That passkey doesn’t open this.' }, 404);
    let auth;
    try { auth = await checkGet(b, k, { ...site(c), challenge: b.challenge }); } catch (e) { return no(e); }
    if (!auth.uv) return LOCKED();
    if (!(await spend(b.challenge))) return old();
    const at = Date.now(), { token, until, put } = await newIn(k.id, LIST, at + DAY_MS, at);
    await batch([...tidy(), sql('UPDATE landlord_keys SET count = ?, used = ? WHERE id = ?', auth.count, now(), k.id), put]);
    return json({ token, until });
  });
  route('DELETE', '/api/landlord/in', here, list, async (c) => { await batch(['landlord_in', 'landlord_opens'].map((t) => sql(`DELETE FROM ${t} WHERE key = ?`, c.in.key))); return json({ ok: true }); }); // everywhere it's signed in

  // ---- Its passkeys: a spare, or one lost.
  const keys = async (c) => json({ keys: (await all('SELECT id, name, kind, created, used FROM landlord_keys ORDER BY created')).map((k) => ({ ...k, mine: k.id === c.in.key })), until: c.in.until, freshUntil: c.in.fresh + FRESH_MS });
  route('GET', '/api/landlord/keys', here, list, keys);
  route('POST', '/api/landlord/keys', here, list, fresh, async (c) => {
    if ((await one('SELECT COUNT(*) AS n FROM landlord_keys')).n >= MOST_KEYS) return json({ error: 'too_many', detail: `${MOST_KEYS} at most. Remove one first.` }, 409);
    const { put, res } = await made(c, await body(c));
    if (res) return res;
    try { await put.run(); } catch { return json({ error: 'used', detail: 'That one is here already.' }, 409); }
    await run("INSERT INTO landlord_log (at, stage, gig, what) VALUES (?, '', '', 'Passkey added')", now());
    return null;
  }, keys);
  route('DELETE', /^\/api\/landlord\/keys\/(?<id>[A-Za-z0-9_-]{16,1400})$/, here, list, fresh, async (c) => {
    // In one statement, so two pressed at once never leave none.
    const gone = await one('DELETE FROM landlord_keys WHERE id = ? AND (SELECT COUNT(*) FROM landlord_keys) > 1 RETURNING id', c.params.id);
    if (!gone) return (await one('SELECT 1 AS x FROM landlord_keys WHERE id = ?', c.params.id)) ? json({ error: 'last', detail: 'It’s your only one. Add another first.' }, 409) : json({ error: 'not_found' }, 404);
    await batch([...['landlord_in', 'landlord_opens'].map((t) => sql(`DELETE FROM ${t} WHERE key = ?`, c.params.id)), sql("INSERT INTO landlord_log (at, stage, gig, what) VALUES (?, '', '', 'Passkey removed')", now())]);
    return json({ ok: true });
  });

  // ---- Every gig, and the way into one.
  route('GET', '/api/landlord/gigs', here, list, async (c) => json({ gigs: (await stagesNow(c)).sort(byNext) }));
  route('GET', '/api/landlord/log', here, list, async () => json({ log: await all('SELECT at, stage, gig, what FROM landlord_log ORDER BY id DESC LIMIT 200') }));
  route('POST', '/api/landlord/open', here, list, async (c) => {
    const stage = str((await body(c)).stage);
    const there = !stage || (isStageName(stage) && (await one('SELECT 1 AS x FROM stages WHERE id = ?', stage)));
    const g = there && (stage ? await stageStub(c.env, stage).look().catch(() => null) : await look());
    if (!g) return json({ error: 'not_found', detail: 'That stage has closed.' }, 404);
    const code = randomHex(32);
    await batch([...tidy(), sql('INSERT INTO landlord_opens (hash, key, stage, until, ends) VALUES (?, ?, ?, ?, ?)', await sha(code), c.in.key, stage, Date.now() + OPEN_MS, c.in.until)]);
    const to = `${g.path}?${g.home ? 'as=home&' : ''}live&new`; // the show page itself, whatever a fan would be sent to
    return json({ url: stage ? stageLink(c, stage, code, 'landlord', to) : stageLink(c, '', code, 'landlord', to).replace('//.', '//') });
  });

  // ---- At the gig, on its own page. The code from the list, once: this gig's sign-in, which ends when the list's does.
  route('POST', '/api/landlord/gig', async (c) => {
    const code = str((await body(c)).code);
    const o = /^[0-9a-f]{64}$/.test(code) && (await front(c, 'DELETE FROM landlord_opens WHERE hash = ? AND stage = ? AND until > ? RETURNING key, ends', await sha(code), stageDb().id, Date.now()).first());
    if (!o) return OUT();
    const token = randomHex(32);
    await front(c, 'INSERT INTO landlord_in (hash, key, stage, until, fresh) VALUES (?, ?, ?, ?, 0)', await sha(token), o.key, stageDb().id, o.ends).run();
    return json({ token, until: o.ends });
  });
  const house = async (c) => ((await houseOf(c)) ? null : OUT());
  const state = async () => json(await houseState(true));
  route('GET', '/api/landlord/gig', house, state);
  route('DELETE', /^\/api\/landlord\/messages\/(?<id>\d+)$/, house, async (c) => {
    const { meta } = await run('UPDATE messages SET deleted = 1, house = 1 WHERE id = ? AND house = 0', Number(c.params.id));
    return json({ ok: true, ...(meta.changes ? await written(c, 'Comment taken down') : {}) });
  });
  // Held back like a quiet phone's, then let out as one is (chat.js applyHidden): somebody who's quiet stays quiet.
  route('POST', /^\/api\/landlord\/messages\/(?<id>\d+)\/back$/, house, async (c) => {
    const { meta } = await run('UPDATE messages SET deleted = 2, house = 0 WHERE id = ? AND house = 1', Number(c.params.id));
    if (!meta.changes) return json({ error: 'not_found' }, 404);
    await applyHidden();
    return json({ ok: true, ...(await written(c, 'Comment put back')) });
  });
  route('POST', '/api/landlord/quiet', house, async (c) => {
    const q = await quietLine(Number((await body(c)).message), true);
    if (!q) return json({ error: 'cant_quiet', detail: 'That one can only be taken down.' }, 400);
    return json({ ok: true, hushed: q.id, ...(q.new ? await written(c, 'Fan made quiet') : {}) });
  });
  route('DELETE', /^\/api\/landlord\/quiet\/(?<id>[0-9a-f]{12})$/, house, async (c) => ((await letBack(c.params.id, true)) ? json({ ok: true, ...(await written(c, 'Fan let back in')) }) : json({ error: 'not_found' }, 404)));
  route('POST', '/api/landlord/stop', house, async (c) => {
    const on = (await body(c)).on;
    if (typeof on !== 'boolean') return json({ error: 'on' }, 400);
    const changed = await stopStream(on);
    return json({ stopped: on, ...(changed ? await written(c, on ? 'Stream stopped' : 'Stream put back') : {}) });
  });
}

// What the NutPub has pressed at this gig. For itself, what it may put back; for the artist and their mods (chat.js), how many and who.
export async function houseState(whole = false) {
  const [down, quiet] = await Promise.all([all('SELECT id, pass, mod, nostr, text FROM messages WHERE house = 1 ORDER BY id DESC LIMIT 100'), houseQuiet()]);
  return { stopped: await isStopped(), down: down.map((r) => ({ id: r.id, who: r.mod || r.nostr || guest(r.pass), text: r.text })), quiet: quiet.map(({ id, who }) => ({ id, who })) };
}
