// The setup page: read the show, edit it, save it to the server. Templates save and load whole shows.
import { tell } from '/js/ask.js';
import { templates, fixAfterSale, ticketsOut, pricesStart } from './prices.js';
import { larix, goalPreview, mediaStart } from './media.js';
import { photosFrom, photosShow, photosStart, posterNow } from './photos.js';
import { drawMods, drawCrew, keepOut, crewStart1, crewStart2 } from './crew.js';
import { drawArtists, artistsStart } from './artists.js';
import { drawPlans, plansStart, plansSay } from './plans.js';
import { timesSay, timesStart } from './times.js';
import { drawTips } from './tips.js';
import { waysSay, waysBack } from './ways.js';

const LANGS = { en: 'English', de: 'Deutsch', es: 'Español*', fr: 'Français*', pt: 'Português*' };
const PROBLEMS = {
  capacity: 'Max. capacity (a free ticket needs it)', artist: 'artist (in Cellar)', venue: 'venue', 'stream.perMinute': 'price a minute', 'goal.amount': 'goal', 'ticket.price': 'ticket price', 'online.price': 'price of the whole show', streamEnds: 'Ends', 'free.viewers': 'the most viewers at once (Free to watch)', unpaid: 'pay for the free stream (Free to watch)',
  date: 'date', 'date.past': 'a date that hasn\u2019t passed', 'drink.times': 'a date, Doors and Ends (Bar collab)', lastOrders: 'Ends', 'doors.late': 'Doors before Starts',
};

// The admin key comes after the # (so it never reaches a server log), then is kept on this computer only.
const hashArgs = new URLSearchParams(location.hash.slice(1));
let key = hashArgs.get('k');
// Sign in on your phone: the QR's one-time code (#h=), traded once for the key.
const handoff = hashArgs.get('h');
if (key || handoff) history.replaceState(null, '', location.pathname); // a key never stays in the address; a card's name (#door-card, #stripe) does, for the shelf
if (!key && handoff) {
  try {
    const r = await fetch('/api/handoff', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: handoff }) });
    if (r.ok) key = (await r.json()).key;
  } catch {}
}
let savedKey = null;
try { savedKey = localStorage.getItem('nutpub-admin'); } catch {}
// A link's key is tried before it takes the place of the one saved here: a wrong or old link signs nobody out. The right
// one is saved and the page opened again, so every part of it reads the new key. No answer: the saved one stays.
if (key && savedKey && key !== savedKey && !handoff) {
  const opens = await fetch('/api/admin/setlist', { headers: { 'X-Admin': key } }).then((r) => r.ok).catch(() => false);
  if (opens) { try { localStorage.setItem('nutpub-admin', key); } catch {} location.reload(); await new Promise(() => {}); }
  key = savedKey;
}
try { if (key) localStorage.setItem('nutpub-admin', key); } catch {}
key ||= savedKey;

const $ = (id) => document.getElementById(id);
const form = $('form');
// The Nutzap buttons' emoji (the server's list, server/shows.js NUTZAP_EMOJI), filled before the fields are read.
const NUTZAP_EMOJI = ['⚡', '🥜', '🍺', '🎸', '🎤', '🔥', '❤️', '🙌'];
for (const sel of form.querySelectorAll('.nz-emoji')) sel.innerHTML = NUTZAP_EMOJI.map((e) => `<option>${e}</option>`).join('');
const fields = [...form.querySelectorAll('[data-path]')];
let show = null;
let dirty = false;
// Plan a Gig | Meetup sits over the form: it presses the form's own box.
for (const el of document.querySelectorAll('[name="what"]')) el.onchange = () => { $('meetup').checked = el.value === 'meetup'; $('meetup').dispatchEvent(new Event('input', { bubbles: true })); };
const markDirty = () => { dirty = true; }; // typing in the form (setup/prices.js) marks it too
let artistReady = true;

async function api(method, path, body) {
  const r = await fetch(path, {
    method,
    headers: { 'X-Admin': key || '', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || r.statusText), { status: r.status, detail: data.detail, happened: data.happened, dearer: data.dearer });
  return data;
}

const get = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj);
function set(obj, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((o, k) => (o[k] ??= {}), obj)[last] = value;
}

// ---- Show -> form
function fill(s) {
  show = structuredClone(s);
  for (const el of fields) {
    if (el === document.activeElement) continue; // still being typed in
    const v = get(show, el.dataset.path);
    if (el.type === 'checkbox') el.checked = !!v;
    else if (el.type === 'radio') el.checked = el.value === String(v);
    else if (el.tagName !== 'SELECT' || el.classList.contains('nz-emoji')) el.value = v ?? '';
  }
  $('langs').innerHTML = Object.entries(LANGS).map(([code, name]) =>
    `<label class="choice inline"><input type="checkbox" data-lang="${code}"${show.languages.includes(code) ? ' checked' : ''}> ${name}</label>`).join('');
  languageChoices();
  drawSplits();
  drawGoals();
  refresh();
}

// The second stretch goal shows once it's filled in or + Add a stretch goal is pressed (two at most, Rajesh 13 Nov).
let secondGoal = false;
function drawGoals() {
  const two = secondGoal || !!(show.goals?.[1]?.label || show.goals?.[1]?.at);
  $('goal-2').hidden = !two;
  $('add-goal').hidden = two;
}
$('add-goal').onclick = () => { secondGoal = true; drawGoals(); $('goal-2').querySelector('input').focus(); };

// The artist's own Lightning address is an ordinary field; the rows are drawn round it.
const fieldLightning = Object.assign(document.createElement('input'), { type: 'email', placeholder: 'e.g. longy@walletofsatoshi.com', maxLength: 120, ariaLabel: 'The artist\u2019s Lightning address' });
fieldLightning.dataset.path = 'lightning';
fieldLightning.dataset.g = 'artist';
fieldLightning.autocapitalize = 'off'; fieldLightning.spellcheck = false;
fields.push(fieldLightning);
$('add-split').onclick = () => {
  if (show.splits.length >= 8) return status('Eight splits at most.', 'bad');
  show.splits.push({ name: '', percent: null, lightning: '' });
  drawSplits();
  refresh();
  $('split-rows').querySelector(`[data-split="${show.splits.length - 1}"] .name`).focus();
};

// ---- The show's splits: the artist gets what's left after the NutPub's fee (10%, /api/show's fee), which never changes.
let NUTPUB = 10;
const artistShare = () => 100 - NUTPUB - (show.splits || []).reduce((sum, s) => sum + (s.percent || 0), 0);
function drawSplits() {
  const box = $('split-rows');
  const rows = box.querySelectorAll('[data-split]');
  if (box.children.length && rows.length === show.splits.length) { // same rows: new values only, not under the typing
    rows.forEach((row, i) => {
      for (const [cls, k] of [['name', 'name'], ['share', 'percent'], ['to', 'lightning']]) {
        const el = row.querySelector(`.${cls}`);
        const to = cls === 'to' ? box.querySelector(`[data-of="${i}"]`) : el;
        if (to !== document.activeElement) to.value = show.splits[i][k] ?? '';
      }
    });
    orderSplits();
    return;
  }
  const line = (kids, g) => { const d = document.createElement('div'); d.className = 'who-share'; d.dataset.g = g; d.append(...kids); return d; };
  const make = (tag, props) => Object.assign(document.createElement(tag), props);
  const lightning = fieldLightning;
  box.replaceChildren(
    make('span', { className: 'head' }), make('span', { className: 'head', textContent: 'Lightning address' }),
    line([make('b', { id: 'split-artist' }), make('span', { className: 'pct', id: 'split-artist-pct' })], 'artist'), lightning,
  );
  show.splits.forEach((s, i) => {
    const row = make('div', { className: 'who-share' });
    row.dataset.split = i;
    row.dataset.g = i;
    const drop = make('button', { type: 'button', className: 'btn quiet drop', textContent: '✕' });
    drop.setAttribute('aria-label', 'Remove this split');
    drop.onclick = () => { show.splits.splice(i, 1); drawSplits(); refresh(); form.requestSubmit(); };
    const share = make('span', { className: 'share-box' });
    share.append(make('input', { className: 'share', type: 'number', min: 1, max: 99 - NUTPUB, step: 1, inputMode: 'numeric', value: s.percent ?? '', ariaLabel: 'Their share, in percent' }), '%');
    row.append(make('input', { className: 'name', value: s.name ?? '', placeholder: 'e.g. the drummer', maxLength: 40, ariaLabel: 'Who' }), share);
    const to = make('input', { className: 'to', type: 'email', value: s.lightning ?? '', placeholder: 'name@wallet.example', maxLength: 120, ariaLabel: 'Their Lightning address' });
    to.autocapitalize = 'off'; to.spellcheck = false;
    to.dataset.of = i;
    const toBox = make('div', { className: 'to-box' });
    toBox.dataset.g = i;
    toBox.append(to, drop);
    box.append(row, toBox);
  });
  const ours = make('input', { placeholder: 'Fixed', readOnly: true, tabIndex: -1, ariaLabel: `The NutPub\u2019s ${NUTPUB}% is fixed` }); // a box like the Lightning address's, with nothing to type
  ours.dataset.g = 'nutpub';
  box.append(line([make('b', { textContent: 'The NutPub' }), make('span', { className: 'pct', textContent: `${NUTPUB}%` })], 'nutpub'), ours);
  orderSplits();
}

// Most to least, The NutPub after anyone on the same share. Not while a share is being typed: the row moves when it's done.
function orderSplits(force) {
  if (!force && document.activeElement?.classList.contains('share')) return;
  const rank = [['artist', artistShare()], ...show.splits.map((s, i) => [String(i), s.percent || 0]), ['nutpub', NUTPUB]]
    .sort((a, b) => b[1] - a[1]);
  const place = new Map(rank.map(([g], i) => [g, i + 1]));
  for (const el of $('split-rows').querySelectorAll('[data-g]')) el.style.order = place.get(el.dataset.g);
}
$('split-rows').addEventListener('change', (e) => { if (e.target.classList.contains('share')) { read(); orderSplits(true); } });

function languageChoices() {
  const sel = $('language');
  sel.innerHTML = show.languages.map((c) => `<option value="${c}">${LANGS[c].replace('*', '')}</option>`).join('');
  sel.value = show.language;
}

// ---- Form -> show
function read() {
  for (const el of fields) {
    if (el.type === 'radio' && !el.checked) continue;
    const v = el.type === 'checkbox' ? el.checked
      : el.type === 'number' ? (el.value === '' ? null : Number(el.value))
      : el.value;
    set(show, el.dataset.path, v);
  }
  show.splits = [...$('split-rows').querySelectorAll('[data-split]')].map((row) => {
    const percent = row.querySelector('.share').value;
    return { name: row.querySelector('.name').value, percent: percent === '' ? null : Number(percent),
      lightning: $('split-rows').querySelector(`[data-of="${row.dataset.split}"]`).value };
  });
  show.tip.label = `Tip ${show.artist || 'the artist'}`; // the button takes the artist's name
  // The gig's photo and its focus point (tp03 part 3, photos.js).
  show.poster = posterNow(show.poster);
  show.languages = [...$('langs').querySelectorAll('[data-lang]:checked')].map((el) => el.dataset.lang);
  if (!show.languages.length) show.languages = ['en'];
  if (!show.languages.includes(show.language)) show.language = show.languages[0];
}

// Show or hide the fields that belong to a choice; redraw the tip button preview.
// The kind of night (Rajesh 11 Nov): Room only, Room + live stream, Live stream only. It's not saved itself: it sets
// Venue tickets and the stream's mode, which are. A room only night has no chat, so no comments (tp09); a stream turned
// back on has them as they were.
const nightOf = (s) => (s.ticket.on ? (s.stream.mode === 'off' ? 'room' : 'both') : s.stream.mode === 'off' ? '' : 'stream');
let lastMode = 'free'; // the stream's way to pay, kept while a Room only night has it off
let lastTalk = null; // and its comments: { comments, tipWords }
function applyNight(kind) {
  $('ticket-on').checked = kind !== 'stream';
  const mode = kind === 'room' ? 'off' : show.stream.mode !== 'off' ? show.stream.mode : lastMode;
  form.querySelector(`[data-path="stream.mode"][value="${mode}"]`).checked = true;
  if (show.stream.mode === 'off') waysBack(mode);
  if (show.stream.mode === 'off' && mode !== 'off') {
    const talk = lastTalk || { comments: !show.meetup, tipWords: mode === 'free' };
    for (const k of ['comments', 'tipWords']) form.querySelector(`[data-path="${k}"]`).checked = talk[k];
  }
}
// What to expect (tp09): one line of words, never past its limit; the count says how many are used.
function expectCount() { const n = $('expect').value.length; $('expect-count').textContent = n ? `${n} of ${$('expect').maxLength}` : ''; }
$('expect').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
$('expect').addEventListener('input', () => { if (/[\r\n]/.test($('expect').value)) $('expect').value = $('expect').value.replace(/\s*[\r\n]+\s*/g, ' '); expectCount(); });
function refresh() {
  const night = nightOf(show);
  if (show.stream.mode !== 'off') { lastMode = show.stream.mode; lastTalk = { comments: show.comments !== false, tipWords: !!show.tipWords }; }
  for (const el of document.querySelectorAll('[name="what"]')) el.checked = (el.value === 'meetup') === !!show.meetup; // Plan a Gig | Meetup, over the form
  for (const el of form.querySelectorAll('[name="night"]')) el.checked = el.value === night;
  for (const el of form.querySelectorAll('[data-night]')) el.hidden = !el.dataset.night.split(' ').includes(night);
  for (const el of form.querySelectorAll('[data-when]')) {
    const [path, want] = el.dataset.when.split('=');
    const v = get(show, path);
    el.hidden = want ? String(v) !== want : !v;
  }
  waysSay(minutesOf(show));
  timesSay();
  // A free ticket (wn15): no price, no rate, no Bar collab, no chat page to comment on; a max. capacity instead. Free or
  // paid is fixed once the first ticket is out (the server holds to it too).
  const free = night === 'room' && !!show.ticket?.free;
  const out = ticketsOut() > 0;
  if (free) form.querySelector('[data-price="ticket"]').hidden = true;
  form.querySelector('.drink-step').hidden = $('rate-line').hidden = free;
  $('extras').hidden = free; // goals, splits, tips, the pinned message: money and chat, so none of it here (tp09)
  // Max. capacity: beside Free ticket, or in the price's row. 18+ only: by the door, or under Tickets with no door.
  const put = (el, where, before = null) => { if (el.parentElement !== where) where.insertBefore(el, before); };
  put($('cap-field'), free ? $('free-row') : form.querySelector('[data-price="ticket"]'));
  put($('age-row'), night === 'stream' ? $('tickets-step') : form.querySelector('.door-step'), night === 'stream' ? null : $('door-set'));
  $('door-switch').hidden = free; // a free ticket is always scanned
  $('expect-field').hidden = !free;
  $('expect').placeholder = show.meetup ? 'e.g. Two short talks, then the bar. New to this? You’re who it’s for.' : 'e.g. An hour of songs, then requests. All ages, dogs welcome.';
  expectCount();
  plansSay();
  $('free-on').disabled = out;
  for (const el of form.querySelectorAll('[name="night"]')) el.disabled = out && (free || (roomOut && el.value === 'stream' && night !== 'stream'));
  $('free-ticket-note').textContent = out ? 'Fixed: tickets are out.' : '';
  $('free-ticket-note').hidden = !out || night !== 'room';
  $('capacity').placeholder = free ? 'Needed' : 'No limit';
  // 1 BTC = £… right under the price boxes (Rajesh's note from 81, session 82): the venue's when it shows, else Watch
  // online's; with neither, it waits at the foot of the card.
  const priced = ['ticket', 'online'].map((k) => form.querySelector(`[data-price="${k}"]`)).find((r) => r && !r.closest('[hidden]:not(#form)')); // the form itself waits hidden until the gig loads
  const rateLine = $('rate-line');
  if (priced && rateLine.previousElementSibling !== priced) priced.after(rateLine);
  $('split-artist').textContent = show.artist || 'The artist';
  $('split-artist-pct').textContent = `${artistShare()}%`;
  $('takings-link').textContent = `${show.artist || 'The artist'}’s takings`;
  // The small poster follows the form, like the A4 one.
  $('mini-artist').textContent = show.artist || '';
  $('mini-title').textContent = (show.title || '').replace(show.artist || '\u0000', '').replace(/^\s*[·-]?\s*/, '');
  const d = show.date ? new Date(`${show.date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '';
  $('mini-when').textContent = [d, show.streams].filter(Boolean).join(' · ');
  const n = (v) => Number(v || 0).toLocaleString('en-GB');
  const minutes = show.stream.mode === 'pay' && show.stream.perMinute; // they fill the goal too (sp01)
  $('goal-minutes').hidden = !minutes;
  $('goal-minutes').textContent = minutes ? `Paid minutes too: 10 people watching for an hour adds ${n(minutes * 600)} sats.` : '';
  $('drink-on').checked = show.drink?.mode === 'artist';
  // Bar collab needs the door on: the bar scans the door QR.
  $('door-on').disabled = (show.drink?.mode === 'artist' && !!show.ticket?.on) || (!!show.ticket?.free && show.stream.mode === 'off'); // a free ticket is always scanned (wn15)
  if ($('door-on').disabled) $('door-on').checked = true; // never shown off while it can't be turned on (8 Dec)
  $('door-why').hidden = !$('door-on').disabled;
  $('replay-on').checked = show.replay?.mode === 'on';
  const talk = !show.comments ? 'off' : show.tipWords ? 'tip' : 'on';
  for (const r of form.querySelectorAll('[name="talk"]')) r.checked = r.value === talk;
  // Short (Rajesh 18 Nov): the rest is the judges' story line.
  replayCard();
  freeCard();
  $('ends-note').hidden = show.stream.mode === 'off';
}

// The show's length as people say it: "a 2-hour show", "a 2 h 10 show".
const lengthOf = (mins) => (!mins ? '' : mins % 60 ? `a ${Math.floor(mins / 60)} h ${mins % 60} show` : `a ${mins / 60}-hour show`);
const pounds = (p) => `£${(p / 100).toFixed(2).replace(/\.00$/, '')}`;
const satsText = (n) => `${Number(n || 0).toLocaleString('en-GB')} sats`;

// The Replay card (sessions 34-35): Off or one price, £ ≈ sats as Watch online, starting at the minimum for the
// show's length and never below it (/api/show's replay: server/shows.js replayPrice, which the server holds to).
let replayNow = { minPence: 0, minSats: 0 };
let replayWarn = ''; // "Back to £4": kept through the save it causes, until the price is typed in again
function replayCard() {
  const mode = show.stream.mode;
  const paid = mode === 'pay' || mode === 'ticket';
  $('replay-card').hidden = !paid; // a free stream has the Free to watch card here instead; Room only, neither
  const on = show.replay?.mode === 'on';
  const mins = minutesOf(show);
  const min = replayNow.minPence;
  $('replay-min').classList.toggle('low', !!replayWarn);
  $('replay-min').textContent = replayWarn && on ? replayWarn : !on ? '' : !mins ? 'Fill in Ends above: the lowest price goes by the show\u2019s length.'
    : min ? `${pounds(min)} is the lowest for ${lengthOf(mins)}.` : '';
  $('replay-note').textContent = !on ? 'Off: after End night the page says Cheers, as now.'
    : `Ticket holders watch free. Everyone else pays once${mode === 'pay' ? ', less what they paid by the minute' : ''}. Each fan can watch it twice through.`;
}
// The show's length in minutes (shows.js showMinutes): past midnight counts.
function minutesOf(s) {
  const t = /^\d\d:\d\d$/;
  if (!t.test(s.streams || '') || !t.test(s.lastOrders || '')) return 0;
  const m = (x) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3));
  return (m(s.lastOrders) - m(s.streams) + 1440) % 1440;
}
// Turned on, or left below the minimum: back to the minimum, and say so.
function replayFloorCheck(why) {
  if (show.replay?.mode !== 'on' || !replayNow.minSats) return false;
  const sats = Number($('replay-sats').value) || 0;
  if (sats >= replayNow.minSats) return false;
  const low = sats > 0 && sats < replayNow.minSats;
  $('replay-fiat').value = (replayNow.minPence / 100).toFixed(2);
  $('replay-sats').value = replayNow.minSats;
  form.querySelector('[data-path="replay.locked"]').checked = false;
  if (low || why === 'typed') replayWarn = `The lowest for ${lengthOf(minutesOf(show))} is ${pounds(replayNow.minPence)}. Back to ${pounds(replayNow.minPence)}.`;
  return true;
}
for (const id of ['replay-fiat', 'replay-sats']) $(id).addEventListener('input', () => { replayWarn = ''; });
for (const id of ['replay-fiat', 'replay-sats']) $(id).addEventListener('change', () => { if (replayFloorCheck('typed')) { read(); form.requestSubmit(); } });

// The Free to watch card (session 35): the most viewers at once, the price (by viewers and hours, plus the spare
// hour) and one Pay, from the artist's own wallet in this browser (client/upfront.js), locked to the NutPub's key.
let freeNow = null;
function freeCard() {
  const on = show.stream.mode === 'free' && !!freeNow?.upfront; // off for NutNovember (server/config.js UPFRONT)
  $('free-card').hidden = !on;
  if (!on || !freeNow) return;
  const f = freeNow;
  const v = show.free?.viewers;
  const mins = minutesOf(show);
  const hours = (m) => (m % 60 ? `${Math.floor(m / 60)} h ${m % 60}` : `${m / 60} hour${m === 60 ? '' : 's'}`);
  const ready = !!(v && mins && f.pence);
  $('free-sum').hidden = !ready || (f.covered && !f.due);
  $('free-what').textContent = ready ? `${v} viewers × ${hours(mins + 60)}` : '';
  $('free-why').textContent = ready ? `your ${lengthOf(mins).replace(/^a /, '')}, plus a spare hour` : '';
  $('free-pounds').textContent = ready ? pounds(f.due || f.pence) : '';
  $('free-sats').textContent = ready ? `≈ ${satsText(f.dueSats)}` : '';
  const paid = f.paid;
  $('free-paid').hidden = !paid;
  if (paid) {
    const day = new Date(paid.at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    $('free-paid').textContent = `✓ Paid ${pounds(paid.pence)} · ${satsText(paid.sats)} · ${day} · up to ${paid.viewers} viewers at once`;
  }
  $('free-pay-row').hidden = !ready || f.covered;
  $('free-pay').textContent = paid ? `Pay the difference: ${pounds(f.due)}` : `Pay ${pounds(f.due)}`;
  $('free-note').textContent = !mins ? 'Fill in Ends above: the price goes by the show\u2019s length.'
    : !v ? 'How many people may watch at once? You pay for that many.'
      : paid && !f.covered ? 'More viewers or a longer show: you pay the difference. Fewer: nothing back.'
        : `Past ${v}, new viewers see Full. Nobody watching is ever cut off, even if you overrun.${f.covered ? '' : ' Paid from your wallet on this page, locked to the NutPub\u2019s key.'}`;
}
$('free-pay').onclick = async () => {
  $('free-pay').disabled = true;
  const say = (t) => { $('free-say').textContent = t; };
  try {
    const { payUpfront } = await import('/js/upfront.js');
    freeNow = await payUpfront(key, say);
    say('');
    freeCard();
    saved(await api('GET', '/api/show'));
    status('Paid: the free stream is ready.', 'ok');
  } catch (e) { say(`Not paid: ${e.message}`); }
  $('free-pay').disabled = false;
};

function status(text, kind = '') {
  $('status').textContent = text;
  $('status').className = kind;
}

// ---- Share the show: its public address (the tunnel's, not this page's, when there is one).
let site = location.origin;
function shareLink(path) {
  const link = `${site}${path}`;
  $('site-host').textContent = `${site.replace(/^https?:\/\//, '')}/`;
  $('open-show').href = link;
  $('poster-link').href = `${path}/poster`;
  $('qr').src = `/api/show/qr.svg?t=${Date.now()}`;
  $('share-link').hidden = !navigator.share;
  $('copy-link').onclick = async () => {
    try { await navigator.clipboard.writeText(link); status('Link copied.', 'ok'); } catch { status(link); }
  };
  $('share-link').onclick = () => navigator.share({ title: show.title || 'The NutPub', url: link }).catch(() => {});
  $('share-url').textContent = link.replace(/^https?:\/\//, '');
  for (const b of [$('copy-ticket-top'), $('copy-ticket')]) {
    b.onclick = async () => {
      try { await navigator.clipboard.writeText(link); b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy ticket link'; }, 2000); }
      catch { tell('Your ticket link', link); }
    };
  }
}

let phoneKind = '';
let roomOut = false; // somebody holds a ticket for the room: Live stream only waits (or01b; shows.js saveShow holds to it)
let practice = false; // a judge's practice gig: its Nostr listing starts off (session 55d)
// typing: something was typed or pressed while this save was on its way. The form stays as it is; the next save, already
// on its way, brings the server's answer to all of it.
function saved(res, typing = false) {
  if (res.replay) replayNow = res.replay;
  if (res.free) freeNow = res.free;
  if (typeof res.practice === 'boolean') practice = res.practice;
  if (!typing) { fill(res.show); photosShow(res.show); }
  drawPlans(res);
  // Not saved yet: on, but off on a practice gig (the server decides the same way, nostrlive.js).
  if (res.show.nostrLive == null) form.querySelector('[data-path="nostrLive"]').checked = !practice;
  $('nostr-practice').hidden = !practice;
  if (replayFloorCheck('start')) { read(); setTimeout(() => form.requestSubmit(), 0); } // turned on: it starts at the minimum
  shareLink(res.path);
  larix();
  if (!typing) dirty = false;
  // The phone beside the form is the ticket page (session 85): it reloads when anything it shows changes.
  const s = res.show;
  const kind = JSON.stringify([s.artist, s.venue, s.town, s.date, s.doors, s.streams, s.lastOrders, s.ticket, s.ticket?.free && [s.capacity, s.description], s.online, s.stream, s.drink?.mode, s.poster, s.door?.on, s.meetup, s.age, res.called ?? null]);
  if (phoneKind && kind !== phoneKind) $('preview-frame').contentWindow?.location.reload();
  phoneKind = kind;
  const at = res.updated ? new Date(res.updated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
  const todo = [...res.problems, ...(res.free && !res.free.covered && res.free.pence ? ['unpaid'] : [])].map((p) => PROBLEMS[p] || p);
  const head = res.updated ? `Saved ${at}.` : 'A new show.';
  if ('artistKey' in res) artistReady = !!res.artistKey;
  const cellar = !artistReady && !show.ticket?.free; // the artist's key is made there: nothing can be sold before it
  if (cellar) todo.push('your payments');
  // One status line at the top (session 84): "Ready to sell · Saved 17:02", or what's still to fill in.
  status(todo.length && res.updated ? head : '', todo.length ? 'todo' : 'ok');
  const held = !todo.length && !!res.draft; // or01b: made on Your ticket, not opened there yet, so no ticket is given
  $('ready-box').classList.toggle('ok', !todo.length && !held);
  $('copy-top').hidden = held || !!todo.length || $('ready-box').hidden; // a page worth sharing: whole, and not called off (rh01c, Rajesh 24 Dec)
  $('ready-head').textContent = todo.length ? 'Still to fill in' : held ? 'Not open yet' : [show.ticket?.free ? 'Ready' : 'Ready to sell', res.updated && `Saved ${at}`].filter(Boolean).join(' · ');
  const list = todo.join(', ');
  $('ready-text').textContent = todo.length ? `${list[0].toUpperCase()}${list.slice(1)}${cellar ? ': ' : '.'}` : '';
  if (held) $('ready-text').append(Object.assign(document.createElement('a'), { href: '/my-ticket', textContent: 'Open it on your ticket' }));
  if (cellar) $('ready-text').append(Object.assign(document.createElement('a'), { href: '/cellar', textContent: 'open Cellar once' }), '.');
}
// ---- Prices, the date warning and templates (setup/prices.js); the date and time boxes (setup/times.js)
pricesStart();
timesStart();
// ---- Photos, the goal's bar, the stream key and Larix (setup/media.js)
mediaStart();
photosStart();
// ---- Moderators, producers and the door link (setup/crew.js)
crewStart1();

// A judge's stage (session 36): turning the door on makes the door scanner at once and shows its DOOR pass, so the
// judge's phone can scan it straight away. No venue to ask there.
let judgeStage = false;
// ---- Moderators, producers and the door link (setup/crew.js)
crewStart2();
artistsStart(); // Invite an artist: the NutPub's own Cellar only (setup/artists.js, session 70)

// ---- The show: page 2 (a plain link). Inside the old demo page it switches the tab instead.
$('doors-open').onclick = (e) => {
  if (top === self) return;
  e.preventDefault();
  parent.postMessage({ nutpub: 'tab', tab: '2' }, location.origin);
};

// ---- Start: the key must work, or the page stays locked.
try {
  site = (await fetch('/api/health').then((r) => r.json())).site || location.origin;
  await templates();
  const first = await api('GET', '/api/show');
  if (Number.isFinite(first.fee)) NUTPUB = first.fee;
  // A show producer (session 55): the artist's own parts aren't drawn (app.css, data-artist); the server keeps them as stored.
  const producer = first.role === 'producer';
  if (producer) {
    document.body.dataset.crew = 'producer';
    const who = first.show.artist || 'the artist';
    $('crew-intro').textContent = `The stream is here. ${who === 'the artist' ? 'The artist’s' : `${who}’s`} passkey, 12 words, photos and crew stay with ${who}.`;
    $('next-gig').querySelector('p').textContent = `This gig is over. ${who === 'the artist' ? 'The artist moves' : `${who} moves`} the money and presses Finish gig on Takings; then Plan gig opens for the next one, same settings. Or give the next gig its date here.`;
  }
  document.body.classList.toggle('test-money', !!first.mint?.test); // Demo, beside the prices and the tips (fr01)
  document.body.classList.toggle('free-only', !!first.freeOnly); // and by the stream and the card, on an invited stage
  if (first.judge) document.body.dataset.judge = '1'; // Cellar's shelf leaves a judge's cards to the Judges line (shelf.js)
  judgeStage = !!first.judge; // a judge's stage turns the door on without asking the venue (crew.js)
  saved(first);
  photosFrom(first);
  const sold = await api('GET', '/api/admin/sold');
  roomOut = !!sold.room && !first.asDemo;
  fixAfterSale((sold.room || 0) + (sold.home || 0));
  refresh();
  $('next-gig').hidden = !sold.over || !!document.body.dataset.called;
  plansStart().catch(() => {}); // Postpone and Cancel (setup/plans.js)
  $('mini-photo').style.backgroundImage = `url("${first.photo || '/img/fp-32.jpg'}")`;
  $('takings-link').href = '/takings'; // 3 · Takings (the old artist-only page forwards there)
  $('bar-link').href = `/bar.html#k=${encodeURIComponent(key)}`;
  form.hidden = false;
  $('plan-head').hidden = false;
  // The phone beside the form: the real show page. Not inside the demo page, which has its own phone.
  // The phone beside the form: the real show page. Inside the demo page, the demo's own phone is beside it instead.
  // Session 73: the phone's fan page loads once it's on screen (it's the whole fan page, with a wallet of its own).
  // Session 77 (Rajesh 1 Dec): Plan gig only; Cellar and Keys are one column of cards, no phone.
  if (top === self && document.body.dataset.room === 'night') {
    const frame = $('preview-frame');
    const io = new IntersectionObserver((seen) => { if (seen.some((e) => e.isIntersecting)) { io.disconnect(); frame.src = '/ticket'; } });
    io.observe(frame);
    $('preview').hidden = false;
  }
  if (top !== self) document.querySelector('.board-head')?.remove(); // inside the old demo page, which has its own tabs
  goalPreview();
  setInterval(goalPreview, 5000);
  $('phone-in-row').hidden = false;
  drawMods().catch(() => {});
  if (document.body.dataset.room === 'night' && !producer) drawTips(first.colours?.eye).catch(() => {}); // tips for the chat (as01c)
  // Cellar (session 46): the artist's key, made here the first time, and its 12 words (client/cellar.js).
  if (document.body.dataset.room === 'cellar' && !producer) drawCrew().catch(() => {}); // stages only: Longy's own has no crew (404)
  if (document.body.dataset.room === 'cellar' && !producer) keepOut().catch(() => {});
  if (document.body.dataset.room === 'cellar' && !producer) drawArtists().catch(() => {}); // Longy's own only: a stage says 404
  if (['cellar', 'keys'].includes(document.body.dataset.room) && !producer) {
    import('/js/cellar.js').then((m) => m.cellarWords(key)).catch((e) => { for (const id of ['words-line', 'sum-words']) $(id).textContent = `Couldn’t open this browser’s wallet: ${e.message || e}`; $('keys-sum').dataset.state = 'unknown'; });
  }
} catch (err) {
  // An artist's stage, signed out (session 54): its front page has both ways in, Back to your gigs and the 12 words.
  if (err.status === 403 && /^(?![\d.]+$)[a-z0-9-]+\.(?:localhost|[^.]+\.[^.]+)$/.test(location.hostname)) { location.replace('/'); throw err; }
  $('locked').hidden = false;
  if (err.status !== 403) $('signin-note').textContent = `Couldn't reach the server: ${err.message}`;
  else if (key) $('signin-note').textContent = 'That link didn’t work. Check it and try again.';
}
// Sign in: the private link (or just its key), kept in this browser like the link itself would be.
$('locked').onsubmit = (e) => {
  e.preventDefault();
  const v = $('signin-link').value.trim();
  const k = new URLSearchParams(v.split('#')[1] || '').get('k') || v;
  location.hash = `k=${encodeURIComponent(k)}`; // as the link itself: tried before a key saved here is replaced
  location.reload();
};

// ---- Sign in on your phone: a QR with a one-time code, made on tap and gone after 5 minutes or Done.
let phoneInTimer = null;
$('phone-in-btn').onclick = async () => {
  $('phone-in-btn').disabled = true;
  try {
    const { code, ms } = await api('POST', '/api/admin/handoff');
    const { qrSvg } = await import('/js/qr.js');
    $('phone-in-qr').src = `data:image/svg+xml,${encodeURIComponent(await qrSvg(`${location.origin}/setup#h=${code}`))}`;
    $('phone-in').hidden = false;
    $('phone-in-row').hidden = true;
    clearTimeout(phoneInTimer);
    phoneInTimer = setTimeout(() => $('phone-in-close').onclick(), ms);
  } catch (e) { tell('Couldn’t make the QR', e.message); }
  $('phone-in-btn').disabled = false;
};
$('phone-in-close').onclick = () => {
  clearTimeout(phoneInTimer);
  $('phone-in').hidden = true;
  $('phone-in-qr').removeAttribute('src');
  $('phone-in-row').hidden = false;
};

export { $, show, form, get, applyNight, read, languageChoices, refresh, markDirty, status, saved, api, dirty, key, site, judgeStage };
