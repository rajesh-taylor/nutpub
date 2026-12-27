// The bar scanner (session 85c, board dk01; it was the Bar wallet): a Bar collab's drink, poured once, on the ticket's
// own door QR. /bar.html#k=<the BAR pass's key> makes this phone the bar's; then its camera opens each ticket's QR
// (/door.html#d=<proof>, which comes here on a bar phone). The server checks the ticket was signed by tonight's gig,
// let in at this gig's door, fresh, not poured, and that the bar is open (server/bar.js); a yes holds it for two
// minutes for Pour one, which pours it once, whoever else scans it. The artist's own browser opens it too.
import { proofIn } from '../server/doorqr.js';

const $ = (id) => document.getElementById(id);
const first = new URLSearchParams(location.hash.slice(1));
let key = null;
let artist = null;
try {
  if (first.get('k')) { localStorage.setItem('nutpub-bar-pass', first.get('k')); localStorage.setItem('nutpub-scan', 'bar'); }
  key = localStorage.getItem('nutpub-bar-pass');
  artist = localStorage.getItem('nutpub-admin');
} catch {}
if (first.get('k')) history.replaceState(null, '', location.pathname); // the key stays out of the address bar

async function api(method, path, body) {
  const r = await fetch(path, { method, headers: { 'X-Bar': key || '', 'X-Admin': artist || '', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.detail || r.statusText), { status: r.status });
  return data;
}
// "19:30" → "7:30pm"; an ISO time → the same, in London.
const clock = (hhmm) => { const m = /^(\d\d):(\d\d)$/.exec(hhmm || ''); if (!m) return ''; const h = Number(m[1]); return `${h % 12 || 12}${m[2] === '00' ? '' : `:${m[2]}`}${h < 12 ? 'am' : 'pm'}`; };
const atClock = (iso) => clock(new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
const day = (date) => (date ? new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/London' }).replace(',', '') : '');
let gig = {};
const on = () => gig.artist || 'the artist';

// The answers, 12 to 18 words a screen (84's spec): [look, mark, big, small].
const WORDS = {
  ok: () => ['go', '✓', `On ${on()}`, 'Once only.'],
  poured: () => ['go', '✓', 'Poured', 'Cheers.'],
  already: (o) => ['stop', '✕', 'Already poured', `At ${atClock(o.at)}. Don’t pour.`],
  door: () => ['stop', '✕', 'Door first', 'Not scanned in yet.'],
  unknown: () => ['stop', '✕', 'Not tonight’s gig', 'Don’t pour.'],
  demo: () => ['stop', '✕', 'Demo ticket', 'Don’t pour.'],
  stale: () => ['retry', '↻', 'Old QR', 'A screenshot or a sleeping phone. Ask them to open their ticket, then scan again.'],
  expired: () => ['retry', '↻', 'Scan again', 'That scan is over two minutes old.'],
  full: () => ['stop', '✕', 'Don’t pour', 'Every ticket sold has had its drink.'],
  closed: (o) => ['stop', '✕', 'Bar’s closed', `Drinks ended ${clock(o.ends)}.`],
  early: (o) => ['off', '', 'Not yet', `Pours open at ${clock(o.opens)}.`],
  wait: () => ['off', '', 'Not yet', `${on()} says when, on stage.`],
  off: () => ['off', '', 'No drink tonight', 'This gig has no Bar collab.'],
  retry: (o) => ['retry', '↻', 'Try again', o.detail || ''],
};
const READY = ['ready', '', 'Ready', 'Open this phone’s camera and point it at the ticket’s QR.'];
const HOLD = 15_000;
const hhmm = (ms) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
let back = null;
let hold = null;
function show([look, mark, big, small], { at = null, pour = false } = {}) {
  clearTimeout(back);
  $('result').dataset.look = look;
  $('mark').textContent = mark;
  $('big').textContent = big;
  $('small').textContent = small;
  $('small').hidden = !small;
  $('pour').hidden = !pour;
  $('pour').disabled = false;
  $('pour').textContent = 'Pour one';
  $('when').textContent = at ? `Scanned ${hhmm(at)}` : '';
  $('when').hidden = !at;
  $('last').hidden = true;
  // Back to Ready after 15 seconds (a yes waits two minutes for Pour one), the last answer small under it.
  if (at) back = setTimeout(() => { hold = null; show(READY); $('last').textContent = `Last: ${big} · ${hhmm(at)}`; $('last').hidden = false; }, pour ? 120_000 : HOLD);
}
function counts(c) {
  if (c.poured == null) return;
  $('poured').textContent = c.poured; $('sold').textContent = c.sold; $('sold-w').textContent = c.sold === 1 ? 'ticket' : 'tickets'; $('count').hidden = false;
}
const answer = (out) => { counts(out); show((WORDS[out.result] || WORDS.unknown)(out), { at: Date.now(), pour: out.result === 'ok' }); };

async function scan(proof) {
  try {
    const out = await api('POST', '/api/bar/scan', { proof });
    hold = out.hold || null;
    answer(out);
  } catch (e) { show(WORDS.retry(e), { at: Date.now() }); }
}
$('pour').onclick = async () => {
  if (!hold) return;
  $('pour').disabled = true;
  $('pour').textContent = 'Pouring…';
  try {
    const out = await api('POST', '/api/bar/pour', { hold });
    hold = null;
    answer(out);
  } catch (e) { $('pour').disabled = false; $('pour').textContent = 'Pour one'; $('small').textContent = e.message; }
};
function fromHash() {
  const b = proofIn(new URLSearchParams(location.hash.slice(1)));
  if (b) { history.replaceState(null, '', location.pathname); scan(b); }
}
async function awake() {
  if (document.hidden) return;
  try { await navigator.wakeLock?.request('screen'); } catch {}
}
async function count() {
  const c = await api('GET', '/api/bar/count');
  gig = c.gig || {};
  // The gig on the pass (Rajesh: so an old pass can't be mixed up): Longy · The Fickle Pickle · Fri 11 Dec.
  $('gig').textContent = [gig.artist, gig.venue, day(gig.date)].filter(Boolean).join(' · ');
  counts(c);
  return c;
}

try {
  const c = await count();
  if (c.shut && $('result').dataset.look === 'ready') show(WORDS[c.shut.result](c.shut));
} catch (e) {
  $('locked').hidden = false;
  if (e.status !== 403) $('locked').textContent = `Couldn't reach the server: ${e.message}`;
  else if (key) $('locked').textContent = e.message;
  throw e;
}
$('result').hidden = false;
fromHash();
awake();
addEventListener('hashchange', fromHash);
document.addEventListener('visibilitychange', awake);
setInterval(() => { if (!document.hidden) count().catch(() => {}); }, 30_000);
