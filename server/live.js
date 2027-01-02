// Live video through Cloudflare Stream: one live input per artist, made through the Stream API. The account and its
// API token (Stream: Edit) are Worker secrets, STREAM_ACCOUNT and STREAM_TOKEN: nothing about them is in the repo.
// The artist streams to it from Larix or OBS; Stream records each broadcast. closing.js deletes each recording 7 days
// after it was made (Stream's own setting can't go below 30 days, kept as a backstop).
import QRCode from 'qrcode';
import { kv, stageDb } from './db.js';
import { UPFRONT } from './config.js';
import { mintTest } from './mint.js';
import { held } from './onsale.js';
import { current, showOf, saveShow, stageNow, freeStatus, notOpen } from './shows.js';
import { one, all, run, sql } from './db.js';
import { cashuGate } from './gate.js';
import { artistKey } from './takings.js';
import { hasTicket } from './tickets.js';
import { modOf } from './mods.js';
import { houseOf } from './house.js';
import { json } from './http.js';
import { closesAt } from './stages.js';
import { sitDown, half, heldUp, BUSY } from './limits.js';
import { recordingDeleted } from './replay.js';
import { nextPrice, sellsBoth } from '../client/ways.js';
import { minuteSent, minuteAsked, wholeSql, towards, paying } from './whole.js';

let ACCOUNT = '';
let TOKEN = '';
let KEY_ID = '';
let KEY_JWK = '';
export const useStream = (env) => {
  ACCOUNT = env.STREAM_ACCOUNT || ''; TOKEN = env.STREAM_TOKEN || '';
  KEY_ID = env.STREAM_KEY_ID || ''; KEY_JWK = env.STREAM_KEY_JWK || '';
};

async function stream(method, path, data) {
  if (!ACCOUNT || !TOKEN) throw new Error('Stream isn’t set up: the Worker secrets STREAM_ACCOUNT and STREAM_TOKEN are missing.');
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/stream${path}`, {
    method, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined, signal: AbortSignal.timeout(10000),
  });
  // A delete comes back 200 with no body at all (15 Nov: Delete on Takings said server_error, and closing.js's daily
  // deletes had been failing the same way since 2 Nov): an empty 2xx is a success.
  const text = await res.text();
  if (res.ok && !text.trim()) return null;
  let out = {};
  try { out = JSON.parse(text); } catch {}
  if (!out.success) throw Object.assign(new Error(out.errors?.[0]?.message || `Stream said ${res.status}`), { status: res.status });
  return out.result;
}

// The artist's live input: made once, then read back. Deleted in the dashboard: a new one.
export async function liveInput(page) {
  const uid = await kv.get(`live:${page}`);
  if (uid) {
    try { return await stream('GET', `/live_inputs/${uid}`); } catch (e) { if (e.status !== 404) throw e; }
  }
  const input = await stream('POST', '/live_inputs', {
    meta: { name: `nutpub-${stageDb()?.id ? `${stageDb().id}-` : ''}${page}` },
    recording: { mode: 'automatic', requireSignedURLs: true }, // the plain link is refused: only a token plays it
    deleteRecordingAfterDays: 30,
  });
  await kv.set(`live:${page}`, input.uid);
  console.log(`live input made for /${page}`);
  return input;
}

// The artist's recordings (one a broadcast), and deleting one: closing.js deletes each 7 days after it was made.
export async function recordings() {
  const uids = (await all("SELECT value FROM kv WHERE key LIKE 'live:%'")).map((r) => JSON.parse(r.value));
  const out = [];
  for (const uid of uids.filter(Boolean)) out.push(...(await stream('GET', `/live_inputs/${uid}/videos`)));
  return out;
}
export const deleteRecording = (uid) => stream('DELETE', `/${uid}`);

// A stage closing for good (stages.js): every recording, then the live input itself, so Stream keeps nothing of it.
export async function closeStream() {
  if (!ACCOUNT || !TOKEN) return;
  for (const r of await all("SELECT value FROM kv WHERE key LIKE 'live:%'")) {
    const uid = JSON.parse(r.value);
    if (!uid) continue;
    try {
      for (const v of await stream('GET', `/live_inputs/${uid}/videos`)) await deleteRecording(v.uid);
      await stream('DELETE', `/live_inputs/${uid}`);
    } catch (e) { if (e.status !== 404) throw e; }
  }
}

// Practice stages (every <id>.thenutpub.com) stop a stream 20 minutes after it first comes on air in a gig: Stream bills
// by the minute, and a phone left streaming for hours would run up the bill. The input is switched off (Stream refuses
// the phone), by whichever comes first: a page asking (liveNow) or the stage's alarm. A new gig switches it back on.
export const PRACTICE_MINUTES = 20;
const enable = (uid, on) => stream('PUT', `/live_inputs/${uid}`, { enabled: on });
async function practiceCap(uid, input, live) {
  const st = stageDb();
  if (!st?.id) return live;
  let from = await kv.get('onAirFrom');
  if (!from && input.enabled === false) await enable(uid, true); // a new gig: on again (it shows as live at the next ask)
  if (live && !from) { from = await kv.set('onAirFrom', seconds()); await st.alarmAt?.(Date.now() + PRACTICE_MINUTES * 60_000 + 5_000); }
  if (from && seconds() - from >= PRACTICE_MINUTES * 60) {
    if (input.enabled !== false) await enable(uid, false);
    return false;
  }
  return live;
}
// The stage's alarm: 20 minutes on, switch its stream off, whether or not anyone is looking.
export async function stopPractice() {
  const from = await kv.get('onAirFrom');
  if (!stageDb()?.id || !from || seconds() - from < PRACTICE_MINUTES * 60 - 30) return;
  await inputsAre(false);
}

// ---- Stopped by the NutPub (np01, landlord.js): nothing of this stage's plays, sells or is paid for until it's put back: the stream, a
// film in its place, the replay. It outlasts the gig, so a new one doesn't lift it. The stream itself is switched off at Stream too,
// and if Stream can't say it has, it's asked again. off: it has.
export const NOT_OPEN = { error: 'not_open', detail: 'This gig isn’t on sale yet.' };
export const isStopped = async () => !!(await kv.get('houseStop'));
export const STOPPED = { error: 'stopped', detail: 'The stream has stopped.' };
const inputs = async () => (await all("SELECT value FROM kv WHERE key LIKE 'live:%'")).map((r) => JSON.parse(r.value)).filter(Boolean);
async function inputsAre(on) {
  if (!ACCOUNT || !TOKEN) return true;
  let done = true;
  for (const uid of await inputs()) await enable(uid, on).catch((e) => { if (e.status !== 404) { done = false; console.log(`stream ${on ? 'on' : 'off'}: ${String(e.message || e).slice(0, 120)}`); } });
  return done;
}
const askedOff = new Map(); // per stage: when Stream was last asked
async function switchOff() {
  const id = stageDb()?.id ?? '';
  if (Date.now() - (askedOff.get(id) || 0) < 10_000) return;
  askedOff.set(id, Date.now());
  if (await inputsAre(false)) await run("UPDATE kv SET value = json_set(value, '$.off', json('true')) WHERE key = 'houseStop'"); // put back meanwhile: nothing to say it to
}
// True if it changed anything.
export async function stopStream(on) {
  const id = stageDb()?.id ?? '';
  if (on === (await isStopped())) return false;
  if (on) { await kv.set('houseStop', { at: new Date().toISOString() }); askedOff.delete(id); await switchOff(); return true; }
  await run("DELETE FROM kv WHERE key = 'houseStop'");
  const from = await kv.get('onAirFrom');
  if (!(id && from && seconds() - from >= PRACTICE_MINUTES * 60)) await inputsAre(true); // a practice stream whose time ran out stays off, as it would have
  for (const k of onAir.keys()) if (k.startsWith(`${id}/`)) onAir.delete(k); // seen again at once
  return true;
}

// Is the artist streaming right now? Stream's word on the input, asked at most every 10 s per Worker: every phone
// polls the stage every 2 s, and that mustn't become a Stream API call each time.
const ON_AIR = ['connected', 'reconnected'];
const onAir = new Map(); // per stage: { live, at }
export async function liveNow(page) {
  if (!page || !ACCOUNT || !TOKEN || held()) return false; // held to free tickets (onsale.js): a film plays, never a stream
  const stop = await kv.get('houseStop');
  if (stop) { if (!stop.off) await switchOff(); return false; }
  const seen = onAir.get(`${stageDb()?.id ?? ''}/${page}`);
  if (seen && Date.now() - seen.at < 10_000) return seen.live;
  let live = false;
  try {
    const uid = await kv.get(`live:${page}`);
    if (uid) {
      const input = await stream('GET', `/live_inputs/${uid}`);
      live = await practiceCap(uid, input, ON_AIR.includes(input.status?.current?.state ?? input.status));
    }
  } catch (e) {
    console.log(`live status: ${String(e.message || e).slice(0, 120)}`);
  }
  onAir.set(`${stageDb()?.id ?? ''}/${page}`, { live, at: Date.now() });
  return live;
}

// A film stands in for a stream only where nothing is for real (sp01b): a Demo on an invited stage (onsale.js), and any other stage on
// the test mint. Where an artist sells for real, nothing plays, sells or is paid for until their own stream is there.
export const filmPlays = () => (stageDb()?.kept ? held() : mintTest());
// The show's time has come, and its stream isn't there: no Watch online ticket is sold until it is.
// Why not, or null. Stopped (np01): none at all, whatever the time.
export const NOT_LIVE = { error: 'not_live', detail: 'The stream isn’t on just now. Try again in a minute.' };
export async function noStreamYet(show) {
  if (await isStopped()) return STOPPED;
  return !filmPlays() && show.stream.mode !== 'off' && ['open', 'on'].includes(await stageNow(show)) && !(await liveNow(show.page)) ? NOT_LIVE : null;
}

// Larix Grove: one link (or its QR) sets Larix up: where to stream, 720p, a keyframe every 4 s (Stream wants ≤ 8),
// and Larix's own copy on the phone off, so a gig doesn't fill it. Scanned again: it replaces the one of that name.
// Larix keeps any other connection ticked, and streams to every ticked one.
export const larixLink = ({ server, key }, name) => 'larix://set/v1?'
  + `conn[][url]=${encodeURIComponent(server + key)}&conn[][name]=${encodeURIComponent(name)}&conn[][overwrite]=on`
  + '&enc[vid][res]=1280x720&enc[vid][keyframe]=4&enc[record][enabled]=off';

// A playback token, signed here with the signing key (RS256): no API call, so no rate limit. It goes in the link in
// place of the video's id, and stops working at `exp` (Unix seconds).
const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const utf8 = new TextEncoder();
let signer = null;
export async function signToken(sub, exp, extra = {}) {
  signer ??= crypto.subtle.importKey('jwk', JSON.parse(atob(KEY_JWK)), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const part = (o) => b64url(utf8.encode(JSON.stringify(o)));
  const signed = `${part({ alg: 'RS256', kid: KEY_ID })}.${part({ sub, kid: KEY_ID, exp, ...extra })}`;
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', await signer, utf8.encode(signed));
  return `${signed}.${b64url(new Uint8Array(sig))}`;
}

// The gate on the live picture. A token for the input's id lasts 80 s, and a paid 402 every minute renews it: the 20 s
// between is slack for a slow payment. Once it runs out Stream refuses the playlists and the segments, so the picture
// stops with no word from here. Stream's segment links carry their own signature, so only the playlists need a new token.
const MINUTE = 60;
const SLACK = 20;
const FREE_FOR = 60; // a ticket or a free show: nothing to pay, so a longer token, renewed every 30 s
const seconds = () => Math.floor(Date.now() / 1000);
const liveLink = async (show, exp) => {
  const uid = await kv.get(`live:${show.page}`);
  return show.live.playback.replace(uid, await signToken(uid, exp));
};

// A seat at the live picture, so Stream's bill has a ceiling. One row per pass, kept for a little longer than the
// longest gap between renewals. Who counts: everyone on a free stream (up to the most viewers the artist paid for,
// upfront.js), and on the test mint everyone (test sats cost nothing, Stream's minutes do). People already watching are
// never turned away, and nobody is cut off for running late (session 35: the free stream's three-hour stop went). A ticket opens one screen at a time:
// the newest takes over (`start=1` on its first token) and the old one is told at its next renewal.
export const VIEWER_LIMIT = 10;
const SEAT = 90;
export async function takeSeat(c, show, ticketed) {
  const t = seconds();
  const free = show.stream.mode === 'free';
  const screen = c.req.headers.get('X-Screen') || '';
  const mine = await one('SELECT screen FROM watchers WHERE pass = ? AND until > ?', c.pass, t);
  if (ticketed && mine && mine.screen !== screen && c.url.searchParams.get('start') !== '1') {
    return json({ error: 'moved', detail: 'Now playing on another screen.' }, 409);
  }
  const until = (t + SEAT) * 1000;
  if (mine && (free || mintTest())) await sitDown(c, until, null); // still there
  if (!mine && (free || mintTest())) {
    const { n } = await one('SELECT COUNT(*) AS n FROM watchers WHERE until > ?', t);
    const cap = free && UPFRONT ? (mintTest() ? Math.min(show.free?.viewers || VIEWER_LIMIT, VIEWER_LIMIT) : show.free?.viewers || 0) : VIEWER_LIMIT;
    if (n >= cap) return json({ error: 'full', detail: `Full. Up to ${cap} watch at once: try again in a minute.` }, 409);
    if ((await sitDown(c, until, half(cap))).share) { await heldUp(c, 'stream'); return json({ error: 'busy', detail: BUSY.stream }, 409); } // half of them at most, from one address (limits.js)
  }
  await run(`INSERT INTO watchers (pass, screen, until) VALUES (?, ?, ?)
             ON CONFLICT(pass) DO UPDATE SET screen = excluded.screen, until = excluded.until`, c.pass, screen, t + SEAT);
  await countSeats(t).catch((e) => console.log(`seats: ${String(e.message || e).slice(0, 120)}`));
  return null;
}
// How many are watching at home, counted by the first of them to renew in each five minutes (kp01): a number, never whose. Kept
// with the gig's line at the end (closing.js nightNumbers).
export const EVERY = 300;
export const countSeats = (t = seconds()) => run(`INSERT OR IGNORE INTO kv (key, value) SELECT ?1, (SELECT COUNT(*) FROM watchers WHERE until > ?2)
  WHERE NOT EXISTS (SELECT 1 FROM kv WHERE key = ?1)`, `seats:${t - (t % EVERY)}`, t);

// Free, then paid (Pay as you watch only): the first minutes are free for everyone, timed from the first moment the
// stream is both on air and public (a sound check before the start time doesn't count). One clock for the night: a
// dropped stream doesn't restart it; the next gig does (clearGig). Returns when the free part ends (server seconds),
// null while it hasn't started, undefined when the gig has no free minutes.
export async function freeUntil(show, stage, live) {
  const mins = show.stream.mode === 'pay' && show.stream.freeMinutes;
  if (!mins) return undefined;
  let from = await kv.get('liveFrom');
  if (!from && live && (stage === 'open' || stage === 'on')) from = await kv.set('liveFrom', seconds());
  return from ? from + mins * 60 : null;
}

// ---- Your recordings (Takings): Stream records every broadcast; the artist downloads it as an MP4 or deletes it.
// Kept 7 days after it was made (closing.js), or until the stage closes, whichever is first. A download is made once
// on Stream's side (a few minutes for a long set), then fetched through a link signed for an hour with
// "downloadable": the recordings refuse plain links (requireSignedURLs).
const DAY = 86_400_000;
const mine = async (uid) => (await recordings()).find((v) => v.uid === uid) || null;
export async function recordingList(closes = null) {
  if (!ACCOUNT || !TOKEN) return [];
  return (await recordings()).sort((a, b) => (a.created < b.created ? 1 : -1)).map((v) => {
    const gone = new Date(Date.parse(v.created) + 7 * DAY).toISOString();
    return { uid: v.uid, created: v.created, minutes: Math.max(1, Math.round((v.duration || 0) / 60)),
      recording: v.status?.state === 'live-inprogress', gone: closes && closes < gone ? closes : gone };
  });
}
async function download(uid, name) {
  let d = (await stream('GET', `/${uid}/downloads`))?.default;
  if (!d) d = (await stream('POST', `/${uid}/downloads`))?.default;
  if (d?.status !== 'ready') return { status: d?.status || 'inprogress', percent: Math.round(d?.percentComplete || 0) };
  const token = await signToken(uid, seconds() + 60 * MINUTE, { downloadable: true });
  return { status: 'ready', url: `${d.url.replace(uid, token)}?filename=${encodeURIComponent(name)}` };
}

export function mountLive(route, admin, pass, crew = admin) { // crew: the artist or their producer (session 55)
  route('GET', '/api/admin/recordings', admin, async () => {
    try { return json(await recordingList(closesAt(stageDb()?.made))); } catch (e) { return json({ error: String(e.message || e) }, 502); }
  });
  // Download: the first ask starts the MP4; the page asks again every few seconds until it's ready, then opens the link.
  route('POST', /^\/api\/admin\/recordings\/(?<uid>[a-f0-9]{32})\/download$/, admin, async (c) => {
    const v = await mine(c.params.uid);
    if (!v) return json({ error: 'not_found' }, 404);
    if (v.status?.state === 'live-inprogress') return json({ error: 'recording', detail: 'Still recording: End the stream first.' }, 409);
    const { show } = await current(c);
    const name = `${show.page || 'gig'}-${v.created.slice(0, 10)}-${v.uid.slice(0, 6)}`.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 100);
    try { return json(await download(v.uid, name)); } catch (e) { return json({ error: String(e.message || e) }, 502); }
  });
  route('POST', /^\/api\/admin\/recordings\/(?<uid>[a-f0-9]{32})\/delete$/, admin, async (c) => {
    const v = await mine(c.params.uid);
    if (!v) return json({ error: 'not_found' }, 404);
    if (v.status?.state === 'live-inprogress') return json({ error: 'recording', detail: 'Still recording: End the stream first.' }, 409);
    await deleteRecording(v.uid);
    await recordingDeleted(v.created); // the replay ends now, and fans' pages say so
    return json({ deleted: v.uid });
  });

  route('GET', '/api/live/token', pass,
    async (c) => {
      const show = await showOf(c);
      if (await isStopped()) return json(STOPPED, 409); // np01
      if (!show.live.playback || !(await liveNow(show.page))) return json({ error: 'not_live' }, 409); // never charged for nothing
      const stage = await stageNow(show);
      if (stage === 'closed') return json({ error: 'closed', detail: 'The show has ended.' }, 409);
      if (show.stream.mode === 'off') return json({ error: 'not_streamed', detail: 'This gig isn’t streamed.' }, 409);
      // A moderator watches from before the start time, free, and takes none of the viewers' places.
      if ((await modOf(c)) || (await houseOf(c))) return json({ url: await liveLink(show, seconds() + FREE_FOR), every: 30 }); // and so does the NutPub (np01)
      // Before the start time the artist may be streaming (a sound check): nobody watches it, so nobody pays for it.
      if (stage === 'doors') return json({ error: 'soon', detail: 'The stream hasn’t started yet.' }, 409);
      if (notOpen(await current(c))) return json(NOT_OPEN, 409); // its time has come, and it isn't on sale yet (myticket.js)
      if (show.stream.mode === 'off') return json({ error: 'not_streamed', detail: 'This gig isn’t streamed.' }, 409);
      if (show.stream.mode === 'free' && !(await freeStatus(show)).covered) return json({ error: 'unpaid_stream', detail: 'This free stream hasn’t been paid for yet.' }, 409);
      const ticketed = await hasTicket(c.pass);
      if (show.stream.mode === 'ticket' && !ticketed) return json({ error: 'no_ticket', detail: 'Buy a ticket to watch online.' }, 403);
      if (show.stream.mode === 'pay' && !ticketed && !show.stream.perMinute) return json({ error: 'not_ready', detail: 'No price a minute set yet.' }, 409);
      const refused = await takeSeat(c, show, ticketed); // before any payment: nobody pays for a seat they can't have
      if (refused) return refused;
      if (show.stream.mode === 'free' || ticketed) return json({ url: await liveLink(show, seconds() + FREE_FOR), every: 30, ...(ticketed && sellsBoth(show) ? { whole: true } : {}) }); // whole: a page still counting by the minute hears it (ww01)
      // The free minutes: a token that runs out when they do. After them, a viewer who hasn't said yes to paying
      // (X-Free-Only) is told so instead of being asked for a payment their page would make by itself.
      const freeEnd = await freeUntil(show, stage, true);
      if (freeEnd) {
        const left = freeEnd - seconds();
        if (left > 0) return json({ url: await liveLink(show, freeEnd), every: Math.min(30, left), freeUntil: freeEnd });
        if (c.req.headers.get('X-Free-Only')) return json({ error: 'free_over', freeUntil: freeEnd }, 409);
      }
      // Still inside a paid minute (a rejoin, or a lost reply asked for again): the same token, no charge.
      const last = await one('SELECT until, sats FROM live_paid WHERE pass = ?', c.pass);
      const left = last ? last.until - SLACK - seconds() : 0;
      if (left > 0) return json({ url: await liveLink(show, last.until), every: left, spent: last.sats });
      const whole = await (c.req.headers.get('X-Cashu') ? minuteSent : minuteAsked)(show, c.pass); // both ways on sale (ww01): theirs already, or being paid for just now
      if (whole === 'in') return json({ url: await liveLink(show, seconds() + FREE_FOR), every: 30, whole: true });
      if (whole) return paying();
      return null;
    },
    cashuGate(async (c) => { const show = await showOf(c); return nextPrice(show, show.stream.perMinute, await towards(show, c.pass)); }, async (c) => `${(await showOf(c)).title || 'The show'}: a minute live`,
      { lockTo: artistKey, kind: 'piece', place: () => 'home',
        grant: async (c, sats) => [sql(`INSERT INTO live_paid (pass, until, sats) VALUES (?, ?, ?)
          ON CONFLICT(pass) DO UPDATE SET until = excluded.until, sats = sats + excluded.sats`, c.pass, seconds() + MINUTE + SLACK, sats), ...(await wholeSql(await showOf(c), c.pass))] }),
    async (c) => {
      const { sats, until } = await one('SELECT sats, until FROM live_paid WHERE pass = ?', c.pass);
      return json({ url: await liveLink(await showOf(c), until), every: MINUTE, spent: sats, paid: c.paid, ...((await hasTicket(c.pass)) ? { whole: true } : {}) });
    });

  // The artist's own look at the stream on Show Time, before and during the show: no seat, no charge. Renewed every
  // minute; the token lasts two.
  route('GET', '/api/admin/live/preview', crew, async (c) => {
    const show = await showOf(c);
    if (!show.live.playback || !(await liveNow(show.page))) return json({ off: true });
    return json({ url: await liveLink(show, seconds() + 2 * MINUTE), every: MINUTE });
  });

  // Make (or read back) the artist's stream: its server and key go into the show, on the host's pages only.
  route('POST', '/api/admin/live', crew, async (c) => {
    const { show } = await current(c);
    if (!show.page) return json({ error: 'Give the artist a name first: the stream is made for their page.' }, 400);
    const forRole = async (out) => (c.producer && (await c.producer) ? { ...out, show: { ...out.show, lightning: '', splits: [] } } : out);
    if (await isStopped()) return json({ ...STOPPED, detail: 'The NutPub stopped your stream. Write to support@refueler.io.' }, 409);
    if (held()) return json({ ...(await forRole(await current(c))), demo: true }); // a Demo's stream is a film: nothing is made (fr01)
    try {
      const input = await liveInput(show.page);
      const out = await saveShow({ ...show, live: { server: input.rtmps.url, key: input.rtmps.streamKey, playback: input.playback?.hls || show.live.playback } });
      // A producer's copy has no splits or Lightning address in it (session 55).
      return json(await forRole(out));
    } catch (e) {
      return json({ error: String(e.message || e) }, 502);
    }
  });

  // The Larix link and its QR. Host only: both carry the stream key.
  route('GET', '/api/admin/live/larix', crew, async (c) => {
    const { show } = await current(c);
    if (held()) return json({ error: 'A demo plays a film here.', demo: true }, 409);
    if (!show.live.server || !show.live.key) return json({ error: 'No stream yet: press Make my stream.' }, 409);
    const link = larixLink(show.live, `NutPub · ${show.artist || show.page}`);
    const svg = await QRCode.toString(link, { type: 'svg', margin: 2, color: { dark: '#050914', light: '#efe3c8' } });
    return json({ link, svg });
  });
}
