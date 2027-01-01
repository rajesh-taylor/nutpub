// Replays (sessions 34-35, agreed with Rajesh 19 Nov). After End night the gig page plays the night again until the
// recording is deleted, 7 days after the broadcast (closing.js): ticket holders free, everyone else for one price
// (Plan gig's Replay card, shows.js replayPrice), one 402 locked to the artist's key. Either way each pass watches it
// twice through at most (WATCH_TIMES): watching time up to twice the recording's length. The minutes somebody paid for come off its
// price, and once they come to it the replay is theirs (ty01b, below). A gig that went out live plays Stream's recording of it; a judge's gig (a clip,
// never live) plays its clip again from the start. Nothing new is kept and nothing is kept longer: the replay's rows
// go when it ends.
import { one, run, kv, sql, batch, stageDb } from './db.js';
import { currentShow, replayPrice, showOf, stageNow, showMinutes, WATCH_TIMES } from './shows.js';
import { closesAt } from './stages.js';
import { json } from './http.js';
import { cashuGate, gigNow } from './gate.js';
import { artistKey } from './takings.js';
import { recordings, signToken, filmPlays, isStopped } from './live.js';
import { paidSoFar, lateSql } from './whole.js';

const DAY = 86_400_000;
const KEEP = 7 * DAY;
const seconds = () => Math.floor(Date.now() / 1000);
const TABLES = ['replay_free', 'replay_bought', 'replay_pieces', 'replay_minutes'];

// End night: the replay starts if the gig has one. Who held a ticket then watches it free. The rate is read afresh
// each time (the artist may change it, or turn it off, on Plan gig). Whoever's minutes come to its price has it from the start.
// Ended again after it was opened again (pauseReplay): whoever had the replay still has it, twice through from the top.
export async function startReplay() {
  const { show } = await currentShow();
  const { sats: price } = await replayPrice(show);
  if (!price) return endReplay();
  const start = await kv.get('nightStart', '');
  const was = await kv.get('replay', null);
  const again = was && was.start === start;
  const ended = (await kv.get('endedAt')) || new Date().toISOString();
  const closes = closesAt(stageDb()?.made); // a judge's stage closes 7 days after it was made
  let until = new Date(Date.parse(ended) + KEEP).toISOString();
  if (closes && closes < until) until = closes;
  const fresh = again ? ['replay_free', ...(was.off ? ['replay_pieces'] : [])] : TABLES;
  await batch([...fresh.map((t) => sql(`DELETE FROM ${t}`)), ...(again && was.off ? [sql('UPDATE replay_bought SET watched = 0, until = 0')] : []),
    sql('INSERT OR IGNORE INTO replay_free (pass) SELECT pass FROM tickets'),
    sql(`INSERT OR IGNORE INTO replay_bought (pass, sats, watched, until) SELECT pass, 0, 0, 0 FROM (${MINUTES} UNION ALL SELECT pass, sats FROM replay_minutes)
      WHERE pass NOT IN (SELECT pass FROM replay_free) GROUP BY pass HAVING SUM(sats) >= ?`, start, price)]);
  return kv.set('replay', { start, ended, until, recorded: !!(await kv.get('reachedAt')), deleted: null, gig: await gigNow() });
}

// The night opened again (End night pressed by mistake): no replay till it ends again, and nobody who paid loses theirs. Another gig's ends here.
export async function pauseReplay() {
  const r = await kv.get('replay', null);
  return r && r.start === (await kv.get('nightStart', '')) ? kv.set('replay', { ...r, off: true }) : endReplay();
}

// The replay is over (a new date, another gig on a judge's stage, or 7 days on): its rows go with it.
export async function endReplay() {
  await batch([...TABLES.map((t) => sql(`DELETE FROM ${t}`)), sql("DELETE FROM kv WHERE key = 'replay'")]);
  return null;
}

// The artist deleted the recording on Your takings: the replay ends now, and fans' pages say why.
export async function recordingDeleted(created) {
  const r = await kv.get('replay', null);
  if (r?.recorded && !r.deleted && (!r.start || created >= r.start)) await kv.set('replay', { ...r, deleted: new Date().toISOString() });
}

// What the gig page needs: 'on' (with the price and the days left), 'gone' (7 days on), 'deleted' (by the artist).
// Null: no replay (none set, turned off, or a new gig has started).
export async function replayNow(show = null) {
  const r = await kv.get('replay', null);
  if (!r || r.off || (await isStopped())) return null; // stopped (np01): the replay too, until it's put back
  show ??= (await currentShow()).show;
  const { sats, pence } = await replayPrice(show);
  const left = Date.parse(r.until) - Date.now();
  const state = r.deleted ? 'deleted' : left <= 0 ? 'gone' : sats ? 'on' : null;
  if (!state || (state === 'on' && !(await isThere(r)))) return null;
  return { state, price: sats, pence, times: WATCH_TIMES, days: Math.max(0, Math.ceil(left / DAY)), until: r.until, recorded: r.recorded, start: r.start, length: r.length };
}

// Something to play (sp01b): the clip, where a film may stand in; else the night's own recording, once Stream has finished it. Nobody
// pays before that. Stream is asked at most every ten seconds a Worker, and never again once it's there.
const looked = new Map(); // per stage: when
async function isThere(r) {
  if (!r.recorded) return filmPlays();
  if (r.ready) return true;
  const at = `${stageDb()?.id ?? ''}/${r.ended}`;
  if (Date.now() - (looked.get(at) || 0) < 10_000) return false;
  looked.set(at, Date.now());
  const v = await nightVideo(r).catch((e) => console.log(`replay: ${String(e.message || e).slice(0, 120)}`));
  if (!v) return false;
  looked.delete(at);
  await keepLength(r, Math.ceil(v.duration || 0));
  return true;
}
// It's there, and how long it is: a recording's seconds, or a clip's pieces. That night's alone, whatever else changed meanwhile.
async function keepLength(r, length) {
  if (r.ready && r.length === length) return;
  await run("UPDATE kv SET value = json_set(value, '$.ready', json('true'), '$.length', ?) WHERE key = 'replay' AND json_extract(value, '$.ended') = ?", length, r.ended);
}

// Which gig it's of (kp01): it sells on for days after the next gig has begun. Never sent to a page.
export const replayGig = async () => (await kv.get('replay', null))?.gig || null;

// The replay is what plays now: it's on, and no new gig has opened its stream (Start stream ends it, night.js).
export async function replayPlaying(c) {
  const show = await showOf(c);
  const r = await replayNow(show);
  return r?.state === 'on' && !['open', 'on'].includes(await stageNow(show)) ? r : null;
}

// closing.js, once a day: a replay past its end clears itself.
export async function closeReplay(at = Date.now()) {
  const r = await kv.get('replay', null);
  if (r && Date.parse(r.until) + DAY < at) await endReplay();
}

export const replayFree = async (pass) => !!(await one('SELECT 1 AS x FROM replay_free WHERE pass = ?', pass))
  || !!(await one('SELECT 1 AS x FROM tickets WHERE pass = ?', pass));
// Has this pass bought the replay (or, with a ticket, been let in free: sats 0)? And has it watched its two times?
export const replayBought = (pass) => one('SELECT sats, watched, until FROM replay_bought WHERE pass = ?', pass);
const letInSql = (pass, sats) => sql('INSERT OR IGNORE INTO replay_bought (pass, sats, watched, until) VALUES (?, ?, 0, 0)', pass, sats);
const letIn = (pass, sats) => letInSql(pass, sats).run();

// ---- The minutes somebody paid for count (session ty01b, part 2): a live stream's, and a film's ten seconds. Never free ones, tips or
// the mint's charge. They're read where they were paid until the gig is finished, which clears them; what it clears is kept in
// replay_minutes for as long as the replay is (minutesKept, shows.js clearGig). Value: the night's start.
const MINUTES = 'SELECT pass, sats FROM live_paid UNION ALL SELECT pass, sats FROM paid WHERE at >= ?';
export async function minutesKept() {
  const start = await kv.get('nightStart', '');
  if ((await kv.get('replay', null))?.start !== start) return [];
  return [sql(`INSERT INTO replay_minutes (pass, sats) SELECT pass, SUM(sats) FROM (${MINUTES}) WHERE true GROUP BY pass ON CONFLICT(pass) DO UPDATE SET sats = sats + excluded.sats`, start)];
}
// One paid for as the night ended, and sent after it (/api/late): it counts too, if it was this replay's night. at: when it was paid, in ms.
// The night still on, or ended with no replay yet: it counts with that night's others, towards the whole show as well (fz01a).
export async function lateMinute(pass, at, sats) {
  const [r, start] = [await kv.get('replay', null), await kv.get('nightStart', '')];
  if (pass && at >= (Date.parse(start) || 0) && (r?.start !== start || r.off)) return lateSql((await currentShow()).show, pass, sats);
  if (!r || !pass || !(at >= (Date.parse(r.start) || 0)) || (r.start !== start && at >= Date.parse(start))) return [];
  return [sql('INSERT INTO replay_minutes (pass, sats) SELECT id, ? FROM passes WHERE id = ? ON CONFLICT(pass) DO UPDATE SET sats = sats + excluded.sats', sats, pass)];
}
// The replay itself, paid for while the night was opened again, so there was none to give: it's theirs when it's back. of: that night's
// start, as the page had it, so a payment for an earlier gig's replay never buys this one.
export async function lateReplay(pass, of, sats) {
  const r = await kv.get('replay', null);
  return r && pass && of === r.start ? [sql('INSERT OR IGNORE INTO replay_bought (pass, sats, watched, until) SELECT id, ?, 0, 0 FROM passes WHERE id = ?', sats, pass)] : [];
}
// What's left of the price for this pass, in sats and pence: 0, it's theirs. A price they were asked never goes up for them (the pound
// moves, and the artist may change it), so a payment on its way always buys it.
async function restOf(r, pass) {
  const had = await one('SELECT sats, asked FROM replay_minutes WHERE pass = ?', pass);
  const minutes = (had?.sats || 0) + (r.start === (await kv.get('nightStart', '')) ? await paidSoFar(pass) : 0);
  const price = Math.max(0, Math.min(r.price, had?.asked || Infinity) - minutes);
  return { price, pence: Math.ceil((r.pence * price) / r.price), minutes };
}
const keepAsked = (pass, whole) => run('INSERT INTO replay_minutes (pass, sats, asked) VALUES (?, 0, ?) ON CONFLICT(pass) DO UPDATE SET asked = MIN(COALESCE(asked, excluded.asked), excluded.asked)', pass, whole);

// For the gig page: whether this pass watches free (a ticket) or has it (bought, or its minutes came to the price: kept as bought, so no
// later price takes it back); the price, less its minutes; and how many times through it has been (said after the first).
export async function replayFor(r, pass) {
  if (!r || !pass) return r;
  const free = await replayFree(pass);
  let b = await replayBought(pass);
  if (r.state !== 'on') return { ...r, free, bought: !!b };
  if (!b && !free) {
    const { minutes, ...rest } = await restOf(r, pass);
    if (rest.price) return { ...r, ...rest, free, bought: false };
    await letIn(pass, 0);
    b = await replayBought(pass);
  }
  const through = await timesThrough(r, pass, b);
  return { ...r, free, bought: !!b, ...(through ? { through } : {}) };
}
// 0, 1, or 2: twice, and nothing left to press for (a recording's last five minutes may be watched again until they run out).
async function timesThrough(r, pass, b) {
  if (!r.length) return 0;
  if (!r.recorded) return Math.min(WATCH_TIMES, Math.floor((await replayPieceNext(pass)) / r.length));
  if (!b || b.watched < r.length) return 0;
  return b.watched >= WATCH_TIMES * r.length && b.until - SLACK <= seconds() ? WATCH_TIMES : 1;
}
// May it watch? Theirs by any of the three ways.
const hasReplay = async (r, pass) => { const it = await replayFor(r, pass); return it.free || it.bought; };

// The clip's replay (set.js): from the top, each 10-second piece at most WATCH_TIMES times over (piece n < twice the
// clip's pieces). Free with a ticket or once bought; no payment per piece.
export const replayPieceSeen = async (pass, n) => !!(await one('SELECT 1 AS x FROM replay_pieces WHERE pass = ? AND piece = ?', pass, n));
export const replayPieceNext = async (pass) => (await one('SELECT COALESCE(MAX(piece) + 1, 0) AS n FROM replay_pieces WHERE pass = ?', pass)).n;
export async function replayPieceKeep(pass, n, clipPieces) {
  await run('INSERT OR IGNORE INTO replay_pieces (pass, piece, sats, at) VALUES (?, ?, 0, ?)', pass, n, new Date().toISOString());
  const r = await kv.get('replay', null);
  if (r) await keepLength(r, clipPieces);
}
// May this pass play the clip's piece n now? 'ok', 'unpaid' (buy first), 'watched' (twice through already) or 'over': the show's own next
// piece, from a page still playing as the night ended. The replay goes in order from the top, so none of it is used up by that.
export async function replayPieceOk(r, pass, n, clipPieces) {
  if (n > (await replayPieceNext(pass))) return 'over';
  if (!(await hasReplay(r, pass))) return 'unpaid';
  if (n >= WATCH_TIMES * clipPieces && !(await replayPieceSeen(pass, n))) return 'watched';
  return 'ok';
}

// The recording of the night: Stream's longest finished part since the gig began (a dropped stream makes several).
async function nightVideo(r) {
  const vs = (await recordings()).filter((v) => (!r.start || v.created >= r.start) && v.status?.state !== 'live-inprogress' && v.playback?.hls);
  return vs.sort((a, b) => (b.duration || 0) - (a.duration || 0))[0] || null;
}
const videoLink = async (v, exp) => v.playback.hls.replace(v.uid, await signToken(v.uid, exp));

// The recording's token: five minutes at a time, each counted towards the watching limit (twice the recording's
// length; the show's planned length if Stream doesn't know it yet). Bought once (or free with a ticket).
const STEP = 300;
const SLACK = 20;
const limitOf = (v, show) => WATCH_TIMES * (v.duration > 0 ? Math.ceil(v.duration) : showMinutes(show) * 60);
export function mountReplay(route, pass) {
  // The replay's one payment: the 402 for the whole replay, less the minutes already paid for, locked to the artist's key. A ticket lets you in free.
  route('GET', '/api/replay/buy', pass,
    async (c) => {
      const r = await replayNow();
      if (!r) return json({ error: 'no_replay' }, 409);
      if (r.state !== 'on') return json({ error: r.state }, 410);
      if (await replayBought(c.pass)) return json({ bought: true });
      if (await replayFree(c.pass)) { await letIn(c.pass, 0); return json({ bought: true, free: true }); }
      const { price, minutes } = await restOf(r, c.pass);
      if (!price) { await letIn(c.pass, 0); return json({ bought: true }); }
      if (!c.req.headers.get('X-Cashu')) await keepAsked(c.pass, price + minutes);
      c.price = price;
      return null;
    },
    cashuGate((c) => c.price, async (c) => `${(await showOf(c)).title || 'The show'}: the replay, twice through`, { lockTo: artistKey, kind: 'replay', place: () => 'home', gig: replayGig,
      grant: (c, sats) => [letInSql(c.pass, sats)] }),
    async (c) => json({ bought: true, paid: c.paid }));

  route('GET', '/api/replay/token', pass, async (c) => {
    const r = await replayNow();
    if (!r) return json({ error: 'no_replay' }, 409);
    if (r.state !== 'on') return json({ error: r.state }, 410);
    if (!r.recorded) return json({ error: 'clip', detail: 'This gig’s replay is its clip.' }, 409);
    if (!(await replayBought(c.pass))) {
      if (!(await hasReplay(r, c.pass))) return json({ error: 'replay_unpaid', detail: 'Buy the replay first.' }, 403);
      await letIn(c.pass, 0);
    }
    let v;
    try { v = await nightVideo(r); } catch (e) { return json({ error: 'stream', detail: String(e.message || e) }, 502); }
    if (!v) return json({ error: 'gone' }, 410);
    if (v.duration > 0) await keepLength({ ...r, ready: true }, Math.ceil(v.duration)); // ended again after a dropped stream: a longer part may be ready now
    const b = await replayBought(c.pass);
    const t = seconds();
    if (b.until - SLACK > t) return json({ url: await videoLink(v, b.until), every: b.until - SLACK - t });
    const limit = limitOf(v, (await currentShow()).show);
    if (b.watched >= limit) return json({ error: 'watched', detail: 'You’ve watched it twice through.' }, 409);
    const until = t + STEP + SLACK;
    await run('UPDATE replay_bought SET watched = watched + ?, until = ? WHERE pass = ?', STEP, until, c.pass);
    return json({ url: await videoLink(v, until), every: STEP });
  });
}
