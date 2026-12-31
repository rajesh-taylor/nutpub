// Show Time: sign-in, the two views, the artist's own look at the stream, and three big buttons. Only the next step
// is lit: Start stream (the public sees it from now; it opens by itself at the start time), Start show (room
// phones change to the picture), End night.
import { ask, whyNot } from './ask.js'; // session 56: the site's own sheet, not the browser's boxes
import { stayAwake } from './awake.js';
import { STOPPED } from './house-words.js';
const $ = (id) => document.getElementById(id);
let key = null;
try { key = localStorage.getItem('nutpub-admin'); } catch {}
const api = (method, url, body, more = {}) => fetch(url, { method, headers: { 'X-Admin': key || '', 'Content-Type': 'application/json' }, body: body && JSON.stringify(body), ...more })
  .then(async (r) => {
    if (r.ok) return r.json();
    const { error, detail } = await r.json().catch(() => ({}));
    throw Object.assign(new Error(r.statusText), { status: r.status, error, detail });
  });

try { await api('GET', '/api/admin/door-link'); } catch (e) {
  // An artist's stage, signed out (session 54): its front page has both ways in, Back to your gigs and the 12 words.
  if (e.status === 403 && /^(?![\d.]+$)[a-z0-9-]+\.(?:localhost|[^.]+\.[^.]+)$/.test(location.hostname)) location.replace('/');
  else $('locked').hidden = false;
  throw new Error('signed out');
}
$('page').hidden = false;
stayAwake();
const info = await fetch('/api/show').then((r) => r.json());
// Session 73: each view of the fan page loads only once it's on screen (What fans see opened, the phone in view): each
// is the whole fan page with a wallet of its own, about 900 KB of script, so The chat or Door and bar alone loads none.
// On screen for half a second: the page opens on What fans see for a moment before it knows the night is on.
const whenSeen = (frame, src) => {
  let wait = null;
  const io = new IntersectionObserver((seen) => {
    clearTimeout(wait);
    if (seen.some((e) => e.isIntersecting)) wait = setTimeout(() => { if (frame.offsetParent) { io.disconnect(); frame.src = src; } }, 500);
  });
  io.observe(frame);
};
whenSeen($('home'), `${info.path}?as=home`);
whenSeen($('phone'), info.path);
// The room's tippers screen: the venue opens it on their TV before doors.
const screenLink = `${location.origin}${info.path}/screen`;
$('screen-open').href = screenLink;
$('screen-copy').addEventListener('click', async () => {
  const b = $('screen-copy');
  const icon = b.innerHTML;
  try { await navigator.clipboard.writeText(screenLink); b.textContent = '✓'; b.style.color = 'var(--amber)'; } catch { ask({ title: 'The room screen’s link', text: 'Copy it, then open it on the room’s screen.', link: screenLink }); }
  setTimeout(() => { b.innerHTML = icon; b.style.color = ''; }, 2000);
});
const streamed = info.show.stream.mode !== 'off';
if (!streamed) $('home-cap').textContent = 'On a laptop'; // wn15: nobody watches a room only night from home
if (info.show.ticket?.on && info.show.ticket.free) $('phone-note').textContent = 'Fans keep their ticket on this page all night.'; // wn15
// An example gig (a stage's setlist): its set plays from a recording, so no Larix. The stream button becomes a status
// light, ● On air, and the signal box says so (Rajesh 14 Nov).
const LIST = await api('GET', '/api/admin/setlist').then((r) => r.setlist).catch(() => null);
const FILM = !!info.asDemo; // an invited stage's streamed gig (fr01): a film too, until it sells for real
const EXAMPLE = !!LIST || FILM;
$('stream-btn').hidden = !streamed;
$('signal').hidden = !streamed;

const clock = (at) => new Date(at * 1000).toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' });
const NEXT = { doors: streamed ? 'open' : 'on', open: 'on', on: 'closed', closed: null };
const buttons = [...document.querySelectorAll('[data-stage]')];
let now = { stage: 'doors' };

async function stage() {
  const was = now.stage;
  now = await fetch('/api/stage').then((r) => r.json());
  if (now.stage !== was) nostrNow(); // a step, or the start time came: the listing says so (planned, live, ended)
  steps();
  $('after').hidden = now.stage !== 'closed';
  document.body.dataset.stage = now.stage;
  signal();
}

// Option 3 (14 Nov): the buttons say where you are, and one line under them says since when. Done steps get a tick,
// the step you're on is lit, the next one is the only one to press. The stream's own clock comes first: it's when
// the stream first reached us (Stream records from then).
const ORDER = ['doors', 'open', 'on', 'closed'];
const LABEL = { open: ['Start stream', 'Stream on', 'Stream on'], on: ['Start show', 'The show is on', 'Show on'], closed: ['End night', 'Night over', 'Night over'] };
const SHORT = { open: ['Start stream', 'Streaming', 'Stream'], on: ['Start show', 'Show on', 'Show'], closed: ['End night', 'Ended', 'Ended'] }; // one line each on a phone
const phone = matchMedia('(max-width: 700px)');
phone.onchange = () => steps();
addEventListener('gig-called', () => { if (now) steps(); }); // postponed or cancelled: nothing to start (the server says no too)
const TICK = '\u2713 ';
const hhmm = (iso) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' });
const lasted = (iso) => { const m = Math.max(0, Math.floor((now.now - Date.parse(iso)) / 60_000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
function steps() {
  const at = ORDER.indexOf(now.stage);
  for (const b of buttons) {
    const i = ORDER.indexOf(b.dataset.stage);
    const [next, current, past] = (phone.matches ? SHORT : LABEL)[b.dataset.stage];
    const isNow = i === at && now.stage !== 'doors';
    b.disabled = b.dataset.stage !== NEXT[now.stage] || (!!document.body.dataset.called && b.dataset.stage !== 'closed');
    b.classList.toggle('now', isNow);
    b.classList.toggle('done', i < at || (isNow && now.stage === 'closed'));
    b.textContent = i < at || (isNow && now.stage === 'closed') ? TICK + past : isNow ? current : next;
    const light = EXAMPLE && b.dataset.stage === 'open' && now.stage !== 'doors';
    b.classList.toggle('on-air', light);
    if (light) b.textContent = now.stage === 'closed' ? '\u25cf Off air' : '\u25cf On air';
  }
  const t = now.times || {};
  const open = t.open || (now.stage !== 'doors' && now.opensAt ? new Date(now.opensAt * 1000).toISOString() : null);
  const parts = [];
  if (now.stage === 'on' && t.on) parts.push(['b', `The show is on, since ${hhmm(t.on)}`]);
  if (now.stage === 'closed' && t.closed) parts.push(['b', `Night over at ${hhmm(t.closed)}`]);
  if (streamed && open && now.stage !== 'doors') parts.push([now.stage === 'open' ? 'b' : '', `stream on since ${hhmm(open)}`]);
  if (now.reachedAt && now.live) parts.push(['', `streaming for ${lasted(now.reachedAt)} (since ${hhmm(now.reachedAt)})`]);
  $('times').hidden = !parts.length;
  $('times').replaceChildren(...parts.flatMap(([tag, text], i) => {
    const out = i ? text : text.charAt(0).toUpperCase() + text.slice(1);
    return [...(i ? [' · '] : []), tag ? Object.assign(document.createElement('b'), { textContent: out }) : out];
  }));
}

// What the artist needs to know before going out: is the stream reaching us, and can viewers see it yet.
function signal() {
  if (now.stopped) { // by the NutPub (np01): on a film too, and nothing here can start it again
    $('signal').classList.remove('on');
    $('signal-head').textContent = STOPPED.head;
    $('signal-text').textContent = STOPPED.text;
    preview();
    return;
  }
  const before = now.stage === 'doors';
  if (EXAMPLE && !now.live) {
    $('signal').classList.toggle('on', now.stage !== 'closed' && !before);
    $('signal-head').textContent = now.stage === 'closed' ? 'Off air' : FILM ? 'Demo: a film plays' : before ? 'Ready: the set is a recording' : 'On air: the set plays from a recording';
    $('signal-text').textContent = now.stage === 'closed' ? 'The night is over.' : FILM ? (before ? 'Press Start stream when you like.' : 'Fans at home can watch now.') : 'No Larix needed on an example gig. Viewers can watch now.';
    preview();
    return;
  }
  $('signal').classList.toggle('on', !!now.live);
  $('signal-head').textContent = now.live
    ? (before ? 'Your stream is reaching us' : now.stage === 'closed' ? 'Your stream is still coming in' : 'You’re live')
    : 'No stream coming in yet';
  $('signal-text').textContent = now.live
    ? (before ? `Viewers see the countdown and nobody pays yet. ${now.opensAt ? `It opens by itself at ${clock(now.opensAt)}, or press Start stream.` : 'It opens when you press Start stream.'}`
      : now.stage === 'closed' ? 'The night is over: stop streaming in Larix, OBS or Ecamm.' : 'Viewers can watch now.')
    : `Start streaming from Larix, OBS or Ecamm (the server and key are on Plan gig).${before && now.opensAt ? ` The stream opens to viewers at ${clock(now.opensAt)}.` : ''}`;
  preview();
}

// The preview: the real picture, muted until the artist turns the sound up. A token from the host's own route,
// renewed every minute: no seat and no charge.
let hls = null;
let Hls = null;
let token = '';
let renewTimer = null;
const withToken = (url) => url.replace(/^(https:\/\/[^/]+\/)[^/]+(\/manifest\/)/, `$1${token}$2`);
async function preview() {
  const v = $('preview');
  if (!now.live) {
    if (hls) { hls.destroy(); hls = null; v.removeAttribute('src'); v.load(); }
    clearTimeout(renewTimer); renewTimer = null;
    $('preview-box').hidden = true;
    return;
  }
  if (hls || renewTimer) return;
  $('preview-box').hidden = false;
  const renew = async () => {
    let reply = { off: true };
    try { reply = await api('GET', '/api/admin/live/preview'); } catch {}
    if (reply.off) { renewTimer = setTimeout(renew, 10_000); return; }
    token = new URL(reply.url).pathname.split('/')[1];
    if (!hls) {
      Hls ??= (await import('hls.js')).default;
      if (Hls.isSupported()) {
        hls = new Hls({ lowLatencyMode: false, xhrSetup: (xhr, url) => xhr.open('GET', withToken(url)) });
        hls.loadSource(reply.url);
        hls.attachMedia(v);
      } else { v.src = reply.url; hls = { destroy() {} }; } // Safari without MSE: its own player
      v.play().catch(() => {});
    }
    renewTimer = setTimeout(renew, reply.every * 1000);
  };
  renew();
}

// A free stream opens only once it's paid for on Plan gig (session 35, upfront.js): until then, say so.
const freeNow = info.show.stream.mode === 'free' ? await api('GET', '/api/admin/free-stream').catch(() => null) : null;
const unpaid = () => !!freeNow && !freeNow.covered;
$('unpaid-note').hidden = !unpaid();
// Rajesh 21 Nov (session 47): the browser's own confirm box looked out of place, so End night and Open now ask in the
// page's own look; since session 56 it's the site's one sheet (ask.js), the safe answer outlined, the go-ahead amber.
// A press that didn't go through says why, under the buttons, until the next press (fx01).
const said = (text = '') => { $('stage-said').textContent = text; $('stage-said').hidden = !text; };
for (const b of buttons) {
  b.onclick = async () => {
    said();
    const s = b.dataset.stage;
    if (['open', 'on'].includes(s) && unpaid()) { $('unpaid-note').hidden = false; $('unpaid-note').classList.add('flash'); return; }
    if (s === 'closed' && !(await ask({ title: 'End night?', text: 'Every phone goes to Cheers and everyone watching stops.', yes: 'End night', no: 'Not yet' }))) return;
    if (s === 'open' && now.opensAt && Date.now() / 1000 < now.opensAt
      && !(await ask({ title: 'Open the stream now?', text: `It would open to viewers by itself at ${clock(now.opensAt)}.`, yes: 'Open it now', no: 'Not yet' }))) return;
    try { await api('POST', '/api/admin/stage', { stage: s }, { signal: AbortSignal.timeout(15_000) }); } catch (e) {
      if (e.error === 'unpaid_stream') $('unpaid-note').hidden = false; else said(whyNot(e));
      return;
    }
    stage().catch(() => {}); // it went through: if this one can't, the page asks again every 5 seconds
  };
}
// Nutzaps are always on: this page sends the artist's "Nutzap me here" note when the NutPub has none (artist-nostr.js).
// Not in a show producer's browser (session 55): the note is signed with the artist's own key, which never comes there.
// Then the gig's live listing on Nostr (session 55d), signed with that same key: on load, at each step, and every 5
// minutes (a live listing is signed again every 30, and a Plan gig switch is picked up).
let nostrOn = false;
let nostrBusy = false;
async function nostrNow() {
  if (!nostrOn || nostrBusy) return;
  nostrBusy = true;
  try { nostrShown(await (await import('./artist-nostr.js')).listLive(api)); } catch {} finally { nostrBusy = false; }
}
function nostrShown(r) {
  const s = r?.sent;
  $('nostr-line').hidden = !s;
  if (!s) return;
  const at = { planned: s.starts, live: s.starts, ended: s.ends || s.at }[s.status];
  const words = { planned: at ? `Planned on Nostr for ${clock(at)}` : 'Planned on Nostr', live: at ? `Live on Nostr since ${clock(at)}` : 'Live on Nostr', ended: `Ended on Nostr at ${clock(at)}` }[s.status];
  $('nostr-text').textContent = `${words}${r.local ? ' (not sent from localhost)' : ''}`;
  $('nostr-dot').hidden = s.status !== 'live';
}
api('GET', '/api/admin/setlist').then(async (r) => {
  if (r.role === 'producer') return;
  await (await import('./artist-nostr.js')).nutzapsOn(api, info.artistKey);
  nostrOn = true;
  nostrNow();
  setInterval(() => { if (!document.hidden) nostrNow(); }, 5 * 60_000);
}).catch(() => {});
await stage();
setInterval(() => { if (!document.hidden) stage().catch(() => {}); }, 5_000);
