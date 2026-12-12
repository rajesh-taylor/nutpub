// Show Time's Door and bar tab (session 85c; Let in by hand since 14 Nov): the DOOR and BAR passes, each naming the
// gig; Tell fans now, for a Bar collab said on stage; the door words waiting, each with Let in; and once they're in,
// Pour by hand with the same word, for a bar with no camera. The door and the bar can't tell whose ticket is whose
// (blind-signed), so nothing here lists tickets by buyer.
import { unlockAudio, trombone, clink } from './sound.js';
import { ask } from './ask.js';

const $ = (id) => document.getElementById(id);
let key = null;
try { key = localStorage.getItem('nutpub-admin'); } catch {}
async function api(method, path, body) {
  const r = await fetch(path, {
    method,
    headers: { 'X-Admin': key || '', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.detail || data.error || r.statusText), { status: r.status });
  return data;
}
const clock = (hhmm) => { const m = /^(\d\d):(\d\d)$/.exec(hhmm || ''); if (!m) return ''; const h = Number(m[1]); return `${h % 12 || 12}${m[2] === '00' ? '' : `:${m[2]}`}${h < 12 ? 'am' : 'pm'}`; };
const day = (date) => (date ? new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/London' }).replace(',', '') : '');

// ---- The passes: their keys kept in this browser (as the mod links), the QRs drawn here on a press.
const KEYS = { door: 'nutpub-door-link', bar: 'nutpub-bar-link' };
const keyOf = (which) => { try { return localStorage.getItem(KEYS[which]); } catch { return null; } };
const linkOf = (which) => (keyOf(which) ? `${location.origin}/${which}.html#k=${keyOf(which)}` : '');
let passesOpen = false;
let made = { door: false, bar: false };
async function makePass(which) {
  const { key: k } = await api('POST', `/api/admin/${which}-link`);
  try { localStorage.setItem(KEYS[which], k); } catch {}
  made[which] = true;
}
async function drawPasses(bar) {
  for (const which of ['door', 'bar']) {
    const img = $(`${which}-pass-qr`);
    const link = linkOf(which);
    const on = passesOpen && !!link;
    img.hidden = !on;
    img.parentElement.querySelector('[data-wait]').hidden = on;
    img.parentElement.querySelector('[data-wait]').textContent = link ? 'QR hidden' : made[which] ? 'Made on another browser' : 'Not made yet';
    if (on && img.dataset.link !== link) {
      const { qrSvg } = await import('./qr.js');
      img.src = `data:image/svg+xml,${encodeURIComponent(await qrSvg(link))}`;
      img.dataset.link = link;
    }
    $(`copy-${which}`).disabled = !link;
  }
  $('bar-pass').hidden = !bar;
  $('copy-bar').hidden = !bar;
  // wn14a: the DOOR pass opens the door on a practice stage only; elsewhere each door helper's passkey does.
  $('door-pass').hidden = !practice;
  $('copy-door').hidden = !practice;
  $('door-helpers').hidden = practice;
  $('passes-show').hidden = $('passes-new').hidden = $('passes-say').hidden = !practice && !bar;
  $('passes-show').textContent = passesOpen ? 'Hide passes' : 'Show passes';
  $('passes-show').setAttribute('aria-expanded', String(passesOpen));
}
$('passes-show').onclick = async () => {
  // None made in this browser yet: made now (a first press, or a judge's stage), so the QRs have something to show.
  if (!passesOpen && practice && !keyOf('door') && !made.door) await makePass('door').catch(() => {});
  if (!passesOpen && !keyOf('bar') && !made.bar && night.collab) await makePass('bar').catch(() => {});
  passesOpen = !passesOpen;
  await drawPasses(night.collab);
};
$('passes-new').onclick = async () => {
  if ((made.door || made.bar) && !(await ask({ title: 'Make new passes?', text: 'The old DOOR and BAR passes stop working at once.', yes: 'Make new passes', no: 'Keep the old ones' }))) return;
  $('passes-new').disabled = true;
  try {
    await makePass('door');
    if (night.collab) await makePass('bar');
    passesOpen = true;
    await drawPasses(night.collab);
    $('passes-say').textContent = 'New passes ready. The old ones no longer work.';
  } catch (e) { $('passes-say').textContent = e.message; }
  $('passes-new').disabled = false;
};
for (const which of ['door', 'bar']) {
  $(`copy-${which}`).onclick = async () => {
    try { await navigator.clipboard.writeText(linkOf(which)); $('passes-say').textContent = `${which === 'door' ? 'Door' : 'Bar'} link copied. Send it privately.`; } catch {}
  };
}

// ---- Tell fans now: a Bar collab said on stage.
$('say-drink-btn').onclick = async () => {
  $('say-drink-btn').disabled = true;
  $('say-drink-btn').textContent = 'Telling…';
  try { await api('POST', '/api/admin/bar/say'); night.said = true; } catch (e) { $('say-drink-line').textContent = e.message; }
  drawSay();
};
function drawSay() {
  $('say-drink').hidden = !(night.collab && night.reveal === 'stage');
  $('say-drink-btn').hidden = !!night.said;
  $('say-drink-btn').disabled = false;
  $('say-drink-btn').textContent = 'Tell fans now';
  $('say-drink-line').textContent = night.said ? `Told. Fans’ phones show the drink until ${clock(night.ends) || 'the end'}.`
    : `Say it on stage, then press. Fans’ phones then show “A drink on ${night.artist || 'you'}.”`;
}

// ---- The door: a fan with no scanner shows a door word on their phone (PUNTER-47); Let in marks that ticket in.
let doorSaid = 0; // when Let in last said something: the strip's own line waits 15 s
async function letIn(word) {
  doorSaid = Date.now();
  try {
    const { result } = await api('POST', '/api/admin/door/let-in', { word });
    $('door-say').textContent = result === 'in' ? `${word} let in. Watch the phone.` : result === 'already' ? `${word} is already in.`
      : result === 'old' ? `${word} is more than 10 minutes old: ask for a new one.` : `No door word ${word}.`;
  } catch (e) { $('door-say').textContent = e.message; }
  refresh().catch(() => {});
}
// ---- The bar, by hand: the same word, once they're in (Rajesh 14 Nov: no camera at the bar).
let barSaid = 0;
const BAR_NO = { already: 'Already poured, mate. One per ticket.', door: 'Door first: not let in yet.', unknown: 'No such door word.', closed: 'Bar’s closed for the drink.', early: 'The bar isn’t open for the drink yet.', wait: 'Tell fans first, then pour.', off: 'No Bar collab on this gig.', full: 'Every ticket sold has had its drink.' };
async function pourBy(word) {
  unlockAudio();
  barSaid = Date.now();
  $('bar-say').textContent = 'Pouring…';
  try {
    const out = await api('POST', '/api/admin/bar/pour-word', { word });
    if (out.result === 'poured') { clink(); $('bar-say').textContent = `${word}: poured, once. Watch the phone.`; }
    else {
      trombone();
      if (out.result === 'already') { try { localStorage.setItem('nutpub-second-pint', location.host); } catch {} } // gig 3's Judges step
      $('bar-say').textContent = `${word}: ${BAR_NO[out.result] || out.result}`;
    }
  } catch (e) { $('bar-say').textContent = e.message; }
  refresh().catch(() => {});
}

let night = { collab: false };
let practice = true;
async function refresh() {
  practice = (await fetch('/api/door/front').then((r) => r.json()).catch(() => ({ practice: true }))).practice !== false;
  const show = await fetch('/api/show').then((r) => r.json()).then((s) => s.show);
  const doorOn = show.ticket.on && show.door.on;
  const collab = show.ticket.on && show.drink?.mode === 'artist';
  const [d, b, links] = await Promise.all([
    doorOn ? api('GET', '/api/admin/door') : { words: [], sold: 0 },
    collab ? api('GET', '/api/admin/bar') : null,
    api('GET', '/api/admin/door-link').catch(() => ({})),
  ]);
  made = { door: !!links.made, bar: !!links.bar };
  night = { collab, reveal: show.drink?.reveal, said: !!b?.said, artist: show.artist, ends: b?.gig?.ends };
  // The passes, with the gig on them: Longy · The Fickle Pickle · Fri 11 Dec · 7:30pm to 11pm.
  const g = b?.gig || { artist: show.artist, venue: String(show.venue || '').split(',')[0].trim(), date: show.date, doors: show.doors || show.streams, ends: show.lastOrders };
  const line = [[g.artist, g.venue].filter(Boolean).join(' · '), [day(g.date), g.doors && g.ends ? `${clock(g.doors)} to ${clock(g.ends)}` : ''].filter(Boolean).join(' · ')].filter(Boolean).join('\n');
  for (const el of document.querySelectorAll('[data-gig]')) el.textContent = line;
  $('passes').hidden = !doorOn;
  await drawPasses(collab);
  drawSay();
  $('door-tickets').replaceChildren(...d.words.filter((w) => !w.in_at).map((w) => {
    const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'btn', textContent: `${w.word} · waiting at the door · Let in` });
    btn.onclick = () => letIn(w.word);
    return btn;
  }));
  if (Date.now() - doorSaid > 15_000) $('door-say').textContent = `${d.inside ?? 0} in of ${d.sold} sold. The doormen’s phone scans each ticket’s QR. No phone? The fan shows a door word: Let in.`;
  $('door-strip').hidden = !doorOn || !d.sold;
  // Pour by hand: each door word let in, with its pour.
  const words = b?.words || [];
  $('bar-drinks').replaceChildren(...words.map((w) => {
    const btn = Object.assign(document.createElement('button'), { type: 'button', className: w.poured_at ? 'btn quiet' : 'btn',
      textContent: w.poured_at ? `${w.word} · poured · pour again` : `Pour by hand · ${w.word}` });
    btn.onclick = () => pourBy(w.word);
    return btn;
  }));
  if (b && Date.now() - barSaid > 15_000) $('bar-say').textContent = `${b.poured} poured of ${b.sold} ticket${b.sold === 1 ? "" : "s"}. The bar’s phone scans each ticket’s QR. No camera? Pour by hand with the fan’s door word.`;
  $('bar-strip').hidden = !collab || !b?.sold;
}

await refresh();
setInterval(() => { if (!document.hidden) refresh().catch(() => {}); }, 4_000); // a door word shows within seconds
