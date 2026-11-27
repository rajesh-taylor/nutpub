// The setup page: read the show, edit it, save it to the server. Templates save and load whole shows.
import { satsFrom } from '/js/money.js';
import { ask, tell } from '/js/ask.js'; // session 56: the site's own sheet, not the browser's boxes
const LANGS = { en: 'English', de: 'Deutsch', es: 'Español*', fr: 'Français*', pt: 'Português*' };
const PROBLEMS = {
  artist: 'artist (in Cellar)', venue: 'venue', 'stream.perMinute': 'price a minute', 'goal.amount': 'goal', 'ticket.price': 'ticket price', 'online.price': 'Watch online price', streamEnds: 'the stream\u2019s end time (Ends at)', 'free.viewers': 'the most viewers at once (Free to watch)', unpaid: 'pay for the free stream (Free to watch)',
  date: 'date', 'date.past': 'a date that hasn\u2019t passed', 'drink.price': 'drink price', 'drink.over': 'a drink price below the ticket price (the drink is included in it)', lastOrders: 'date and last orders',
};

// The admin key comes after the # (so it never reaches a server log), then is kept on this computer only.
const hashArgs = new URLSearchParams(location.hash.slice(1));
let key = hashArgs.get('k');
// Sign in on your phone: the QR's one-time code (#h=), traded once for the key.
const handoff = hashArgs.get('h');
if (location.hash) history.replaceState(null, '', location.pathname);
if (!key && handoff) {
  try {
    const r = await fetch('/api/handoff', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: handoff }) });
    if (r.ok) key = (await r.json()).key;
  } catch {}
}
try {
  if (key) localStorage.setItem('nutpub-admin', key);
  else key = localStorage.getItem('nutpub-admin');
} catch {}

const $ = (id) => document.getElementById(id);
const form = $('form');
// The Nutzap buttons' emoji (the server's list, server/shows.js NUTZAP_EMOJI), filled before the fields are read.
const NUTZAP_EMOJI = ['⚡', '🥜', '🍺', '🎸', '🎤', '🔥', '❤️', '🙌'];
for (const sel of form.querySelectorAll('.nz-emoji')) sel.innerHTML = NUTZAP_EMOJI.map((e) => `<option>${e}</option>`).join('');
const fields = [...form.querySelectorAll('[data-path]')];
let show = null;
let dirty = false;
let artistReady = true;

async function api(method, path, body) {
  const r = await fetch(path, {
    method,
    headers: { 'X-Admin': key || '', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || r.statusText), { status: r.status, detail: data.detail });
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

// The second stretch goal shows once it's filled in or + Add a stretch is pressed (two at most, Rajesh 13 Nov).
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

// ---- The show's splits: the artist gets what's left of 95%, and The NutPub's 5% never changes.
const NUTPUB = 5;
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
    share.append(make('input', { className: 'share', type: 'number', min: 1, max: 94, step: 1, inputMode: 'numeric', value: s.percent ?? '', ariaLabel: 'Their share, in percent' }), '%');
    row.append(make('input', { className: 'name', value: s.name ?? '', placeholder: 'e.g. the drummer', maxLength: 40, ariaLabel: 'Who' }), share);
    const to = make('input', { className: 'to', type: 'email', value: s.lightning ?? '', placeholder: 'name@wallet.example', maxLength: 120, ariaLabel: 'Their Lightning address' });
    to.autocapitalize = 'off'; to.spellcheck = false;
    to.dataset.of = i;
    const toBox = make('div', { className: 'to-box' });
    toBox.dataset.g = i;
    toBox.append(to, drop);
    box.append(row, toBox);
  });
  const ours = make('input', { placeholder: 'Fixed', readOnly: true, tabIndex: -1, ariaLabel: 'The NutPub\u2019s 5% is fixed' }); // a box like the Lightning address's, with nothing to type
  ours.dataset.g = 'nutpub';
  box.append(line([make('b', { textContent: 'The NutPub' }), make('span', { className: 'pct', textContent: `${NUTPUB}%` })], 'nutpub'), ours);
  orderSplits();
}

// Most to least, The NutPub after anyone on the same 5%. Not while a share is being typed: the row moves when it's done.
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
  show.languages = [...$('langs').querySelectorAll('[data-lang]:checked')].map((el) => el.dataset.lang);
  if (!show.languages.length) show.languages = ['en'];
  if (!show.languages.includes(show.language)) show.language = show.languages[0];
}

// Show or hide the fields that belong to a choice; redraw the tip button preview.
// The kind of night (Rajesh 11 Nov): Room only, Room + live stream, Live stream only. It's not saved itself: it sets
// Venue tickets and the stream's mode, which are.
const nightOf = (s) => (s.ticket.on ? (s.stream.mode === 'off' ? 'room' : 'both') : s.stream.mode === 'off' ? '' : 'stream');
let lastMode = 'free'; // the stream's way to pay, kept while a Room only night has it off
function applyNight(kind) {
  $('ticket-on').checked = kind !== 'stream';
  const mode = kind === 'room' ? 'off' : show.stream.mode !== 'off' ? show.stream.mode : lastMode;
  form.querySelector(`[data-path="stream.mode"][value="${mode}"]`).checked = true;
}
function refresh() {
  const night = nightOf(show);
  if (show.stream.mode !== 'off') lastMode = show.stream.mode;
  for (const el of form.querySelectorAll('[name="night"]')) el.checked = el.value === night;
  for (const el of form.querySelectorAll('[data-night]')) el.hidden = !el.dataset.night.split(' ').includes(night);
  for (const el of form.querySelectorAll('[data-when]')) {
    const [path, want] = el.dataset.when.split('=');
    const v = get(show, path);
    el.hidden = want ? String(v) !== want : !v;
  }
  $('split-artist').textContent = show.artist || 'The artist';
  $('split-artist-pct').textContent = `${artistShare()}%`;
  $('takings-link').textContent = `${show.artist || 'The artist'}’s takings`;
  // The small poster follows the form, like the A4 one.
  $('mini-artist').textContent = show.artist || '';
  $('mini-title').textContent = (show.title || '').replace(show.artist || '\u0000', '').replace(/^\s*[·-]?\s*/, '');
  const d = show.date ? new Date(`${show.date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '';
  $('mini-when').textContent = [d, show.streams].filter(Boolean).join(' · ');
  const n = (v) => Number(v || 0).toLocaleString('en-GB');
  $('tip-preview').textContent = `Tip ${show.artist || 'the artist'} · ${n(show.tip.price)} sats`;
  const drink = show.drink?.mode === 'artist' ? show.drink.price || 0 : 0;
  // The drink's price stays in sight; it only counts (and can only be typed) when the free drink is on.
  for (const box of $('drink-price').querySelectorAll('input')) box.disabled = show.drink?.mode !== 'artist';
  $('drink-on').checked = show.drink?.mode === 'artist';
  // When its QR reaches the phone (Rajesh 18 Nov): no time, when the show starts.
  for (const r of form.querySelectorAll('[name="drink-when"]')) r.checked = r.value === (show.drink?.at ? 'time' : 'show');
  $('drink-at').hidden = !show.drink?.at;
  // Short (Rajesh 18 Nov): the rest is the judges' story line.
  replayCard();
  freeCard();
  $('ends-note').hidden = show.stream.mode === 'off';
  $('split').textContent = drink ? `Included in the ticket price. Not poured by ${show.lastOrders || 'the end'}? It goes to ${show.artist || 'the artist'}.` : '';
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
  $('replay-min').textContent = replayWarn && on ? replayWarn : !on ? '' : !mins ? 'Fill in Ends at above: the lowest price goes by the show\u2019s length.'
    : min ? `${pounds(min)} is the lowest for ${lengthOf(mins)}.` : '';
  $('replay-note').textContent = !on ? 'Off: after End night the page says Cheers, as now.'
    : 'Ticket holders watch free. Everyone else pays once. Each fan can watch it twice through.';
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
  $('free-note').textContent = !mins ? 'Fill in Ends at above: the price goes by the show\u2019s length.'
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
}

let phoneKind = '';
let practice = false; // a judge's practice gig: its Nostr listing starts off (session 55d)
function saved(res) {
  if (res.replay) replayNow = res.replay;
  if (res.free) freeNow = res.free;
  if (typeof res.practice === 'boolean') practice = res.practice;
  fill(res.show);
  // Not saved yet: on, but off on a practice gig (the server decides the same way, nostrlive.js).
  if (res.show.nostrLive == null) form.querySelector('[data-path="nostrLive"]').checked = !practice;
  $('nostr-practice').hidden = !practice;
  if (replayFloorCheck('start')) { read(); setTimeout(() => form.requestSubmit(), 0); } // turned on: it starts at the minimum
  shareLink(res.path);
  larix();
  dirty = false;
  // The phone shows the door or the home view by these two: reload it when either changes.
  const kind = `${res.show.ticket.on}/${res.show.stream.mode}`;
  if (phoneKind && kind !== phoneKind) $('preview-frame').contentWindow?.location.reload();
  phoneKind = kind;
  const at = res.updated ? new Date(res.updated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
  const todo = [...res.problems, ...(res.free && !res.free.covered && res.free.pence ? ['unpaid'] : [])].map((p) => PROBLEMS[p] || p);
  const head = res.updated ? `Saved ${at}.` : 'A new show.';
  if ('artistKey' in res) artistReady = !!res.artistKey;
  if (!artistReady) todo.push('open Cellar once (it makes the key payments lock to; nothing can be sold until then)');
  status(todo.length ? `${head} Still to do before going live: ${todo.join(', ')}.` : `${head} Ready to go live.`,
    todo.length ? 'todo' : 'ok');
  // The box under the page's title says the same, where the artist starts.
  $('ready-box').classList.toggle('ok', !todo.length);
  $('ready-head').textContent = todo.length ? 'Still to fill in' : 'Ready to go live';
  const list = todo.join(', ');
  $('ready-text').textContent = todo.length ? `${list[0].toUpperCase()}${list.slice(1)}.` : 'Everything is filled in.';
}

// ---- Prices: £ beside sats. Typing £ fills the sats from the rate (CoinGecko, kept 30 minutes on the server), unless
// the lock is on: then the sats are the artist's own figure (some give 5–10% off for bitcoin). Typing in the sats turns
// the lock on; turning it off fills them from £ again. Once filled, the sats stay put: they don't follow the rate.
let rate = null;
async function loadRate() {
  try { rate = await (await fetch('/api/rate')).json(); } catch { rate = null; }
  const at = rate?.at ? new Date(rate.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
  $('rate-line').textContent = !rate ? 'No bitcoin rate just now: type the sats yourself.'
    : `1 BTC = £${Math.round(rate.gbp).toLocaleString('en-GB')}` + (rate.at ? ` (last updated: ${at} on ${rate.source === 'coingecko' ? 'CoinGecko' : rate.source})` : ' (a rough figure: the price feeds are out of reach)');
}
loadRate();
setInterval(loadRate, 30 * 60 * 1000);
function priceRow(e) {
  const row = e.target.closest('[data-price]');
  if (!row) return;
  const [fiat, sats, lock] = ['input[step="0.01"]', 'input[step="1"]', 'input[type=checkbox]'].map((q) => row.querySelector(q));
  if (![fiat, sats, lock].includes(e.target)) return;
  if (e.target === sats) lock.checked = true;
  if (!lock.checked && fiat.value !== '' && rate?.gbp) sats.value = satsFrom(fiat.value, rate.gbp) ?? '';
}

// After a sale: the name and address are fixed (the server holds to this too); a date can still move, with a warning.
let soldCount = 0;
let soldWhen = '';
const whenNow = () => [show.date, show.streams].join(' ');
function fixAfterSale(n) {
  soldCount = n;
  soldWhen = whenNow();
  for (const id of ['field-artist', 'field-page']) {
    const box = $(id);
    box.classList.toggle('fixed', n > 0);
    box.title = n > 0 ? 'Locked: tickets have sold. A new date after the gig unlocks it.' : '';
    box.querySelector('input').readOnly = n > 0;
  }
}
function dateWarning() {
  const moved = soldCount > 0 && whenNow() !== soldWhen;
  $('date-warn').hidden = !moved;
  $('date-warn').textContent = moved ? `${soldCount} ticket${soldCount === 1 ? '' : 's'} sold. Buyers see the new date when they open their link, but nobody is told: announce it yourself too.` : '';
}
form.addEventListener('input', (e) => {
  if (e.target.type === 'file' || ['mod-name', 'mod-icon', 'pin-text', 'chat-words', 'mute-npub'].includes(e.target.id) || e.target.closest('.mod-row')) return; // saved on their own, not with the form
  if (e.target.name === 'night') applyNight(e.target.value);
  // Comments need a tip: on by default for a free stream, off for the others (session 55c); the artist may change it.
  const modeNow = form.querySelector('[data-path="stream.mode"]:checked')?.value;
  if (modeNow && modeNow !== show.stream.mode) form.querySelector('[data-path="tipWords"]').checked = modeNow === 'free';
  if (e.target.name === 'drink-when') $('drink-at').value = e.target.value === 'time' ? (show.drink?.at || show.streams || '20:00') : '';
  if (e.target.id === 'drink-on') for (const r of form.querySelectorAll('[name="drink"]')) r.checked = r.value === (e.target.checked ? 'artist' : 'off');
  priceRow(e);
  read();
  dateWarning();
  if (e.target.dataset.lang) languageChoices();
  refresh();
  dirty = true;
  status('Saving…', 'todo');
  clearTimeout(autosave); // saved as you type, so the ticket page on every phone follows within seconds
  autosave = setTimeout(() => form.requestSubmit(), 700);
});
let autosave;
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  read();
  try {
    saved(await api('PUT', '/api/admin/show', show));
    // A new date after the gig has just cleared it: the page starts again for the next one.
    if (!$('next-gig').hidden && !(await api('GET', '/api/admin/sold')).over) location.reload();
  } catch (err) { status(`Not saved: ${err.message}`, 'bad'); }
});
addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });
// Next gig moved to Takings as Finish gig (13 Nov): the money first, then the next gig.

// ---- Templates
async function templates(list) {
  list ??= await api('GET', '/api/admin/templates');
  // The word Template until there are two saved shows; then the word heads a drop-down, and choosing one loads it.
  $('tpl-list').innerHTML = `<option value="">Start from a saved gig</option>${list.map((t) => `<option>${t.name.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)}</option>`).join('')}`;
  $('tpl-list').hidden = list.length < 2;
  $('tpl-word').hidden = true; // no word "Template" (Rajesh 11 Nov): the drop-down only, with two or more saved shows
  $('tpl-box').hidden = list.length < 2;
  $('tpl-load').disabled = $('tpl-delete').disabled = !list.length;
}
$('tpl-list').onchange = () => { $('tpl-load').click(); $('tpl-list').value = ''; };
$('tpl-save').addEventListener('click', async () => {
  read();
  const name = $('tpl-name').value.trim() || show.title;
  if (!name) return status('Give the template a name first.', 'bad');
  try {
    await templates(await api('POST', '/api/admin/templates', { name, show }));
    $('tpl-list').value = name;
    $('tpl-name').value = '';
    status(`Template “${name}” saved.`, 'ok');
  } catch (err) { status(err.message, 'bad'); }
});
$('tpl-load').addEventListener('click', async () => {
  const name = $('tpl-list').value;
  if (!name || (dirty && !(await ask({ title: `Load “${name}”?`, text: 'It replaces the changes you haven’t saved.', yes: 'Load it' })))) return;
  try { saved(await api('POST', '/api/admin/templates/load', { name })); status(`Loaded “${name}”. ${$('status').textContent}`, $('status').className); }
  catch (err) { status(err.message, 'bad'); }
});
$('tpl-delete').addEventListener('click', async () => {
  const name = $('tpl-list').value;
  if (!name || !(await ask({ title: `Delete “${name}”?`, text: 'The template goes for good.', yes: 'Delete it', no: 'Keep it' }))) return;
  try { await templates(await api('POST', '/api/admin/templates/delete', { name })); status(`Template “${name}” deleted.`); }
  catch (err) { status(err.message, 'bad'); }
});

// ---- The photos: uploaded the moment one is dropped in or picked (the server checks type and size too).
function photos(all = {}) {
  for (const box of form.querySelectorAll('.slot[data-slot]')) { // the photos (Pre-roll's slot in Cellar isn't wired yet)
    const url = all[box.dataset.slot];
    box.classList.toggle('full', !!url);
    box.querySelector('label').style.backgroundImage = url ? `url("${url}")` : '';
    box.querySelector('.drop').hidden = !url;
  }
}
// A new photo shows at once in the ticket phone and on the small poster beside the form.
function photosChanged(data) {
  photos(data.photos);
  $('mini-photo').style.backgroundImage = `url("${data.photo || '/img/fp-32.jpg'}")`;
  $('preview-frame').contentWindow?.location.reload();
}
async function upload(slot, file) {
  if (!file) return;
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return status('Use a JPEG, PNG or WebP photo.', 'bad');
  if (file.size > 5 * 1024 * 1024) return status('That photo is over 5 MB.', 'bad');
  status('Uploading the photo…');
  try {
    const r = await fetch(`/api/admin/photo/${slot}`, { method: 'PUT', headers: { 'X-Admin': key || '', 'Content-Type': file.type }, body: file });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.detail || data.error || r.statusText);
    photosChanged(data);
    status('Photo saved.', 'ok');
  } catch (err) { status(`Photo not saved: ${err.message}`, 'bad'); }
}
for (const box of form.querySelectorAll('.slot[data-slot]')) { // the photos (Pre-roll's slot in Cellar isn't wired yet)
  const { slot } = box.dataset;
  const label = box.querySelector('label');
  const input = box.querySelector('input');
  input.onchange = () => { const f = input.files[0]; input.value = ''; upload(slot, f); };
  label.ondragover = (e) => { e.preventDefault(); label.classList.add('over'); };
  label.ondragleave = () => label.classList.remove('over');
  label.ondrop = (e) => { e.preventDefault(); label.classList.remove('over'); upload(slot, e.dataTransfer.files[0]); };
  box.querySelector('.drop').onclick = async () => {
    try { photosChanged(await api('DELETE', `/api/admin/photo/${slot}`)); status('Photo removed.', 'ok'); }
    catch (err) { status(err.message, 'bad'); }
  };
}

// ---- The stretch goal's bar, filled by the tips so far.
async function goalPreview() {
  const { tipped, goals } = await fetch('/api/tick?after=999999999').then((r) => r.json()).catch(() => ({ tipped: 0, goals: [] }));
  const g = goals.find((x) => tipped < x.at) || goals[goals.length - 1];
  const n = (v) => Number(v).toLocaleString('en-GB');
  document.getElementById('goal-bar').style.width = g ? `${Math.min(100, (tipped / g.at) * 100)}%` : '0';
  document.getElementById('goal-note').textContent = !g ? `Tips so far: ${n(tipped)} sats` : tipped >= g.at ? `All goals met: ${n(tipped)} sats` : `${g.label}: ${n(tipped)} of ${n(g.at)} sats`;
}

// ---- The stream key: hidden like a password; Show reveals it.
$('show-key').onclick = () => {
  const shown = $('live-key').type === 'text';
  $('live-key').type = shown ? 'password' : 'text';
  $('show-key').textContent = shown ? 'Show' : 'Hide';
};

// ---- The live stream: made through Cloudflare Stream; Larix is set up by scanning its QR.
let larixFor = null;
async function larix() {
  const k = show?.live?.key || '';
  if (k === larixFor) return;
  larixFor = k;
  $('make-stream').textContent = k ? 'Stream made ✓' : 'Make my stream';
  $('larix').hidden = !k;
  if (!k) return;
  try {
    const { link, svg } = await api('GET', '/api/admin/live/larix');
    $('larix-qr').innerHTML = svg; // our own server's QR, made from the show's own fields
    $('larix-link').href = link;
  } catch (err) { $('larix').hidden = true; status(err.message, 'bad'); }
}
$('make-stream').onclick = async () => {
  $('make-stream').disabled = true;
  status('Making your stream…', 'todo');
  try { saved(await api('POST', '/api/admin/live')); status('Your stream is ready: scan the code with Larix.', 'ok'); }
  catch (err) { status(`Stream not made: ${err.message}`, 'bad'); }
  $('make-stream').disabled = false;
};
// A Copy button says so where it is (session 55b's snag from 55: the status line can be off-screen): ✓ Copied, for 2 s.
function copied(btn) {
  if (!btn) return;
  btn.dataset.label ??= btn.textContent;
  btn.textContent = '✓ Copied';
  clearTimeout(btn.copiedTimer);
  btn.copiedTimer = setTimeout(() => { btn.textContent = btn.dataset.label; }, 2000);
}
const copy = (id, what) => async (e) => {
  try { await navigator.clipboard.writeText($(id).value); copied(e?.currentTarget); status(`${what} copied.`, 'ok'); } catch { status(`Couldn't copy the ${what.toLowerCase()}.`, 'bad'); }
};
$('copy-server').onclick = copy('live-server', 'Server');
$('copy-key').onclick = copy('live-key', 'Key');

// ---- Moderators: a private link each. The server keeps only a hash of each key, so the links are kept in this
// browser to show again; on another browser, cancel the link and make a new one.
const MOD_KEYS = 'nutpub-mod-keys';
const modKeys = () => { try { return JSON.parse(localStorage.getItem(MOD_KEYS) || '{}'); } catch { return {}; } };
const keepModKey = (id, k) => { const all = modKeys(); if (k) all[id] = k; else delete all[id]; try { localStorage.setItem(MOD_KEYS, JSON.stringify(all)); } catch {} };
const modLink = (k) => `${site}${show?.page ? `/${show.page}` : ''}?as=home#mod=${k}`;
const iconPicker = (icons, value) => {
  const sel = document.createElement('select');
  sel.append(...icons.map((i) => Object.assign(document.createElement('option'), { value: i, textContent: i, selected: i === value })));
  return sel;
};
let pinShown = null;
// Invites (producers' and, since 55b, mods'): the server keeps their SHA-256; this browser keeps each link so it can be
// copied again until it's used.
const CREW_LINKS = 'nutpub-crew-links';
const crewLinks = () => { try { return JSON.parse(localStorage.getItem(CREW_LINKS) || '{}'); } catch { return {}; } };
const keepCrewLink = (id, link) => { const all = crewLinks(); if (link) all[id] = link; else delete all[id]; try { localStorage.setItem(CREW_LINKS, JSON.stringify(all)); } catch {} };
const frontDoor = `${location.protocol}//${location.host.split('.').slice(1).join('.')}`; // thenutpub.com, from <id>.thenutpub.com
const untilDay = (ms) => new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/London' });
// Session 55b: the rows are every mod (the example gig's scripted one, links made before, mods by invite) and then the
// invites still waiting. crewOn: this is an artist's stage, where moderators come by invite (Longy's own keeps links).
let crewOn = false;
const modInviteLink = (code) => `${location.origin}${show?.page ? `/${show.page}` : ''}?as=home#invite=${code}`; // this gig's own address, as the artist sees it
async function drawMods() {
  const [{ mods: list, icons, pin, max = 3 }, crew] = await Promise.all([api('GET', '/api/admin/mods'), api('GET', '/api/admin/crew').catch(() => null)]);
  crewOn = !!crew;
  const waiting = (crew?.crew || []).filter((m) => m.role === 'mod' && !m.joined);
  const keys = modKeys();
  const links = crewLinks();
  if (pinShown === null || document.activeElement !== $('pin-text')) { $('pin-text').value = pin; pinShown = pin; }
  if (!$('mod-icon').options.length) $('mod-icon').replaceWith(Object.assign(iconPicker(icons, icons[0]), { id: 'mod-icon' }));
  const used = [...list, ...waiting].map((m) => m.icon);
  if (!$('mod-name').value) $('mod-icon').value = icons.find((i) => !used.includes(i)) || icons[0]; // a new icon for each new mod
  const el = (tag, props) => Object.assign(document.createElement(tag), props);
  const drop = (text, sure, path, done, after = () => {}) => { // sure: the sheet's { title, text, yes, no }
    const b = el('button', { type: 'button', className: 'btn quiet', textContent: text });
    b.onclick = async () => {
      if (!(await ask(sure))) return;
      await api('DELETE', path);
      after();
      status(done, 'ok');
      drawMods();
    };
    return b;
  };
  const rows = list.map((m) => {
    const row = el('div', { className: 'mod-row' });
    const icon = iconPicker(icons, m.icon);
    icon.setAttribute('aria-label', `${m.name}'s icon`);
    icon.onchange = async () => { await api('POST', `/api/admin/mods/${m.id}`, { icon: icon.value }); status(`${m.name}'s icon changed.`, 'ok'); };
    const main = el('label', { className: 'mod-main', title: 'The main mod can also change the pinned message' });
    const radio = el('input', { type: 'radio', name: 'mod-main', checked: !!m.main });
    radio.onchange = async () => { await api('POST', `/api/admin/mods/${m.id}`, { main: true }); status(`${m.name} is the main mod.`, 'ok'); drawMods(); };
    main.append(radio, 'Main');
    main.hidden = list.length < 2; // one mod is the main mod anyway
    const name = el('b', { textContent: m.name });
    // By invite: how they sign in, and Remove (their crew row: their passkey or npub stops opening the gig).
    if (m.via === 'passkey' || m.via === 'nostr') {
      row.append(icon, name, el('span', { className: 'said', textContent: m.via === 'nostr' ? '✓ Signs in with Nostr' : '✓ Signs in with a passkey' }), main, el('span'),
        drop('Remove', { title: `Remove ${m.name}?`, text: 'They’re signed out at once and can’t moderate this gig again without a new invite.', yes: 'Remove', no: 'Keep them' }, `/api/admin/crew/${m.crew}`, `${m.name} is removed.`));
      return row;
    }
    // An example gig's mod (Aaron of Essex, setlist.js) has no link: his lines are scripted (Rajesh 19 Nov). A link made
    // before 55b keeps working until it's cancelled.
    const link = el('input', { readOnly: true, value: keys[m.id] ? modLink(keys[m.id]) : m.seed ? `Scripted for this example gig: ${m.name}’s lines come in by themselves.` : 'Made on another browser: cancel it and invite them instead.' });
    link.setAttribute('aria-label', `${m.name}'s moderator link`);
    const copyBtn = el('button', { type: 'button', className: 'btn quiet', textContent: 'Copy', disabled: !keys[m.id] });
    copyBtn.onclick = async () => { try { await navigator.clipboard.writeText(link.value); copied(copyBtn); status(`${m.name}'s link copied. Send it to them privately.`, 'ok'); } catch { link.select(); } };
    const cancel = drop('Cancel', { title: `Cancel ${m.name}’s link?`, text: 'It stops working at once.', yes: 'Cancel the link', no: 'Keep it' }, `/api/admin/mods/${m.id}`, `${m.name}'s link is cancelled.`, () => keepModKey(m.id, null));
    row.append(icon, name, link, main, copyBtn, cancel);
    return row;
  });
  // Invites still waiting: the link (kept in this browser until it's used), Copy, Share…, Cancel.
  for (const m of waiting) {
    const row = el('div', { className: 'mod-row' });
    const link = links[m.id];
    const what = link ? Object.assign(el('input', { readOnly: true, value: link }), { ariaLabel: `${m.name}'s invite` })
      : el('span', { className: 'said wait', textContent: `Invited · until ${untilDay(m.until)} · made on another browser: cancel it and invite again to see the link.` });
    const copyBtn = el('button', { type: 'button', className: 'btn quiet', textContent: 'Copy', hidden: !link });
    copyBtn.onclick = async () => { try { await navigator.clipboard.writeText(link); copied(copyBtn); status(`${m.name}'s invite copied. Send it however you like: it works once, until ${untilDay(m.until)}.`, 'ok'); } catch { what.select?.(); } };
    const share = el('button', { type: 'button', className: 'btn quiet', textContent: 'Share…', hidden: !link || !navigator.share });
    share.onclick = () => navigator.share({ title: 'The NutPub', text: show?.artist ? `Moderate ${show.artist}’s chat on the NutPub` : 'Moderate my chat on the NutPub', url: link }).catch(() => {});
    const cancel = drop('Cancel', { title: `Cancel ${m.name}’s invite?`, text: 'The link stops working at once.', yes: 'Cancel the invite', no: 'Keep it' }, `/api/admin/crew/${m.id}`, `${m.name}'s invite is cancelled.`, () => keepCrewLink(m.id, null));
    row.append(el('span', { className: 'mod-icon-now', textContent: m.icon || '', title: `${m.name}'s icon` }), el('b', { textContent: m.name }), what, share, copyBtn, cancel);
    rows.push(row);
  }
  $('mod-rows').replaceChildren(...rows);
  $('mod-make').textContent = crewOn ? 'Invite a moderator' : '+ Make a link';
  const modsFull = list.length + waiting.length >= max; // at the cap: the add row gives way to a line (session 67)
  $('mod-make').disabled = modsFull;
  $('mod-make').parentElement.hidden = modsFull;
  $('mod-full').hidden = !modsFull;
}
// ---- Producers (session 55): an invite each, a link that works once, for 7 days (thenutpub.com/crew#i=<stage>.<code>).
// The server keeps its SHA-256; this browser keeps the link so it can be copied again until it's used.
// Cellar: Words to keep out and the Nostr mute list (session 55c), saved on their own. The mute list is read from
// public relays by this browser (client/mute.js); the gig checks its signature and keeps the newest.
async function keepOut() {
  const [{ words }, mute] = await Promise.all([api('GET', '/api/admin/chat-words'), api('GET', '/api/admin/mute-list')]);
  $('chat-words').value = words.join('\n');
  muteLine(mute);
}
const many = (n, one, more) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : more}`;
function muteLine(m) {
  $('mute-on').hidden = !m.pubkey;
  $('mute-off').hidden = !!m.pubkey;
  if (!m.pubkey) return;
  const when = m.at ? new Date(m.at * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '';
  const what = [m.people && many(m.people, 'person', 'people'), m.words && many(m.words, 'word', 'words')].filter(Boolean).join(' and ') || 'Nobody';
  $('mute-what').textContent = m.found ? `✓ ${what}, from ${when}. Kept out of your chat.` : `No mute list found for ${m.npub.slice(0, 12)}…${m.npub.slice(-4)} yet.`;
}
const muteSay = (text) => { $('mute-say').textContent = text; };
async function findMute(m) {
  muteSay('Looking on Nostr…');
  const { refreshMuteList } = await import('/js/mute.js');
  const fresh = await refreshMuteList(api, m.pubkey).catch((e) => { muteSay(e.detail || e.message); return undefined; });
  if (fresh === undefined) return;
  muteLine(fresh || m);
  muteSay(fresh ? '' : m.found ? 'No newer list on Nostr.' : '');
}
$('chat-words-save').onclick = async () => {
  try {
    const { words } = await api('PUT', '/api/admin/chat-words', { words: $('chat-words').value });
    $('chat-words').value = words.join('\n');
    $('chat-words-say').textContent = `✓ Saved: ${many(words.length, 'word', 'words')}.`;
  } catch (e) { $('chat-words-say').textContent = e.detail || 'Not saved: try again.'; }
};
$('chat-words').addEventListener('input', () => { $('chat-words-say').textContent = 'Not saved yet.'; }); // the ✓ stays until the next change (Rajesh 23 Nov)
$('mute-use').onclick = async () => {
  try { const m = await api('PUT', '/api/admin/mute-list', { npub: $('mute-npub').value }); muteLine(m); await findMute(m); } catch (e) { muteSay(e.detail || e.message); }
};
$('mute-refresh').onclick = async () => { try { await findMute(await api('GET', '/api/admin/mute-list')); } catch (e) { muteSay(e.detail || e.message); } };
$('mute-stop').onclick = async () => { await api('DELETE', '/api/admin/mute-list').catch(() => {}); $('mute-npub').value = ''; muteLine({}); muteSay('Your Nostr mute list no longer applies here.'); };

async function drawCrew() {
  const { crew: list, max } = await api('GET', '/api/admin/crew');
  const links = crewLinks();
  const producers = list.filter((m) => m.role === 'producer');
  for (const id of Object.keys(links)) if (!list.some((m) => String(m.id) === id && !m.joined)) keepCrewLink(id, null); // used or gone (a mod's invite too)
  const el = (tag, props) => Object.assign(document.createElement(tag), props);
  $('crew-rows').replaceChildren(...producers.map((m) => {
    const row = el('div', { className: 'crew-row' });
    const link = links[m.id];
    const what = m.joined ? el('span', { className: 'said', textContent: '✓ Signs in with a passkey' })
      : link ? Object.assign(el('input', { readOnly: true, value: link }), { ariaLabel: `${m.name}'s invite` })
        : el('span', { className: 'said wait', textContent: `Invited · until ${untilDay(m.until)} · made on another browser: cancel it and invite again to see the link.` });
    const copy = el('button', { type: 'button', className: 'btn quiet', textContent: 'Copy', hidden: m.joined || !link });
    copy.onclick = async () => { try { await navigator.clipboard.writeText(link); copied(copy); status(`${m.name}'s invite copied. Send it however you like: it works once, until ${untilDay(m.until)}.`, 'ok'); } catch { what.select?.(); } };
    const share = el('button', { type: 'button', className: 'btn quiet', textContent: 'Share…', hidden: m.joined || !link || !navigator.share });
    share.onclick = () => navigator.share({ title: 'The NutPub', text: show?.artist ? `Produce ${show.artist}’s gigs on the NutPub` : 'Produce my gigs on the NutPub', url: link }).catch(() => {});
    const drop = el('button', { type: 'button', className: 'btn quiet', textContent: m.joined ? 'Remove' : 'Cancel' });
    drop.onclick = async () => {
      if (!(await ask(m.joined ? { title: `Remove ${m.name}?`, text: 'They’re signed out at once and their passkey stops opening this gig.', yes: 'Remove', no: 'Keep them' } : { title: `Cancel ${m.name}’s invite?`, text: 'The link stops working at once.', yes: 'Cancel the invite', no: 'Keep it' }))) return;
      await api('DELETE', `/api/admin/crew/${m.id}`);
      keepCrewLink(m.id, null);
      status(m.joined ? `${m.name} is removed.` : `${m.name}'s invite is cancelled.`, 'ok');
      drawCrew();
    };
    row.append(el('b', { textContent: m.name }), what, copy, share, drop);
    return row;
  }));
  const crewFull = producers.length >= (max?.producer || 2); // at the cap: the add row gives way to a line (session 67)
  $('crew-make').disabled = crewFull;
  $('crew-make').parentElement.hidden = crewFull;
  $('crew-full').hidden = !crewFull;
  $('crew-card').hidden = false;
}
$('crew-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('crew-make').click(); } });
$('crew-make').onclick = async () => {
  const name = $('crew-name').value.trim();
  if (!name) return $('crew-name').focus();
  try {
    const m = await api('POST', '/api/admin/crew', { role: 'producer', name });
    keepCrewLink(m.id, `${frontDoor}/crew#i=${m.stage}.${m.code}`);
    $('crew-name').value = '';
    status(`${m.name}'s invite is ready: copy it and send it however you like. It works once, until ${untilDay(m.until)}. Whoever opens it first becomes your producer.`, 'ok');
    drawCrew();
  } catch (err) { status(err.message === 'too_many' ? 'Two producers at most.' : `Not made: ${err.message}`, 'bad'); }
};

// Scan at the door needs the venue's yes: turning it on asks first (a click that's cancelled leaves it off, unsaved).
$('door-on').addEventListener('click', async (e) => {
  if (!$('door-on').checked || judgeStage) return;
  e.preventDefault(); // off until the venue's yes (the sheet can't hold the click, as confirm did)
  if (!(await ask({ title: 'Has the venue agreed?', text: 'Each venue ticket gets a QR on the gig day, and whoever is on the door scans it once with a phone.', yes: 'Yes, scan at the door', no: 'Not yet' }))) return;
  $('door-on').checked = true;
  for (const t of ['input', 'change']) $('door-on').dispatchEvent(new Event(t, { bubbles: true }));
});

// A judge's stage (session 36): turning the door on makes the door scanner at once and shows its DOOR pass, so the
// judge's phone can scan it straight away. No venue to ask there.
let judgeStage = false;
$('door-on').addEventListener('change', async () => {
  if (!judgeStage || !$('door-on').checked) return;
  if ($('copy-door').disabled) await $('new-door').onclick();
  drawDoorQr(true);
});

// ---- The door link: a key of its own, which opens the door page only. Kept in this browser, like the mod links.
const DOOR_KEY = 'nutpub-door-link';
function doorLink(made) {
  let k = null;
  try { k = localStorage.getItem(DOOR_KEY); } catch {}
  $('door-link').value = k ? `${site}/door.html#k=${k}` : made ? 'Made on another browser: make a new one to see it here.' : 'No door scanner yet.';
  $('copy-door').disabled = $('qr-door').disabled = !k;
  if (!k || !$('door-link-qr').hidden) drawDoorQr(); // a new link redraws an open QR
  $('new-door').textContent = made ? 'New one' : 'Make it';
}
// The door link as a QR, for the door phone's camera: drawn here, hidden until asked for (it carries the key).
async function drawDoorQr(show = !$('door-link-qr').hidden) {
  const link = $('copy-door').disabled ? '' : $('door-link').value;
  $('door-link-qr').hidden = !(show && link);
  $('door-pass-card').hidden = $('door-link-qr').hidden; // the QR sits on the DOOR pass
  $('qr-door').setAttribute('aria-expanded', String(show && !!link));
  $('qr-door').textContent = show && link ? 'Hide QR' : 'Show QR';
  if (show && link) {
    const { qrSvg } = await import('/js/qr.js');
    $('door-link-qr').src = `data:image/svg+xml,${encodeURIComponent(await qrSvg(link))}`;
  }
}
$('qr-door').onclick = () => drawDoorQr($('door-link-qr').hidden);
$('copy-door').onclick = async () => { try { await navigator.clipboard.writeText($('door-link').value); copied($('copy-door')); status('Door scanner link copied. Send it to the door privately.', 'ok'); } catch { $('door-link').select(); } };
$('new-door').onclick = async () => {
  const made = $('new-door').textContent === 'New one';
  if (made && !(await ask({ title: 'Make a new door scanner?', text: 'The old one stops working at once.', yes: 'Make a new one', no: 'Keep the old one' }))) return;
  const { key: k } = await api('POST', '/api/admin/door-link');
  try { localStorage.setItem(DOOR_KEY, k); } catch {}
  doorLink(true);
  status('The door scanner is ready: press Show QR for the door phone, or copy the link.', 'ok');
};

// The pinned message: saved on its own as you type, like the rest of the page.
let pinTimer = null;
$('pin-text').addEventListener('input', () => {
  clearTimeout(pinTimer);
  status('Saving…', 'todo');
  pinTimer = setTimeout(async () => {
    try { pinShown = (await api('PUT', '/api/admin/pin', { text: $('pin-text').value })).pin; status('Pinned message saved.', 'ok'); }
    catch (err) { status(`Not saved: ${err.message}`, 'bad'); }
  }, 700);
});
// Inside the gig's own form (which saves as you type), so it's a button, not a form of its own.
$('mod-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('mod-make').click(); } });
$('mod-make').onclick = async () => {
  const name = $('mod-name').value.trim();
  if (!name) return $('mod-name').focus();
  try {
    if (crewOn) { // an artist's stage (session 55b): an invite that opens the gig page, once, for 7 days
      const m = await api('POST', '/api/admin/crew', { role: 'mod', name, icon: $('mod-icon').value });
      keepCrewLink(m.id, modInviteLink(m.code));
      $('mod-name').value = '';
      status(`${m.name}'s invite is ready: copy it and send it however you like. It works once, until ${untilDay(m.until)}. Whoever opens it first becomes your moderator.`, 'ok');
    } else {
      const m = await api('POST', '/api/admin/mods', { name, icon: $('mod-icon').value });
      keepModKey(m.id, m.key);
      $('mod-name').value = '';
      status(`${m.name}'s link is ready: copy it and send it to them privately.`, 'ok');
    }
    drawMods();
  } catch (err) { status(err.message === 'too_many' ? '3 moderators at most: one main mod and two helpers.' : `Not made: ${err.message}`, 'bad'); }
};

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
  // A show producer (session 55): the artist's own parts aren't drawn (app.css, data-artist); the server keeps them as stored.
  const producer = first.role === 'producer';
  if (producer) {
    document.body.dataset.crew = 'producer';
    const who = first.show.artist || 'the artist';
    $('crew-intro').textContent = `The stream is here. ${who === 'the artist' ? 'The artist’s' : `${who}’s`} passkey, 12 words, photos and crew stay with ${who}.`;
    $('next-gig').querySelector('p').textContent = `This gig is over. ${who === 'the artist' ? 'The artist moves' : `${who} moves`} the money and presses Finish gig on Takings; then Plan gig opens for the next one, same settings. Or give the next gig its date here.`;
  }
  saved(first);
  judgeStage = !!first.judge;
  // Rajesh 19 Nov: on a judge's stage the drink is Longy's deal with the venue, already in the ticket: no Drink at bar card.
  // An artist's own stage keeps it (venue deals: Refueler Pass, after 27 Nov).
  if (judgeStage) document.querySelector('.drink-step')?.style.setProperty('display', 'none');
  photos(first.photos);
  const sold = await api('GET', '/api/admin/sold');
  fixAfterSale((sold.room || 0) + (sold.home || 0));
  $('next-gig').hidden = !sold.over;
  $('mini-photo').style.backgroundImage = `url("${first.photo || '/img/fp-32.jpg'}")`;
  $('takings-link').href = '/takings'; // 3 · Takings (the old artist-only page forwards there)
  $('bar-link').href = `/bar.html#k=${encodeURIComponent(key)}`;
  form.hidden = false;
  // The phone beside the form: the real show page. Not inside the demo page, which has its own phone.
  // The phone beside the form: the real show page. Inside the demo page, the demo's own phone is beside it instead.
  if (top === self) { $('preview-frame').src = `${first.path}?view=ticket`; $('preview').hidden = false; }
  else document.querySelector('.board-head')?.remove(); // inside the old demo page, which has its own tabs
  goalPreview();
  setInterval(goalPreview, 5000);
  $('phone-in-row').hidden = false;
  drawMods().catch(() => {});
  // Cellar (session 46): the artist's key, made here the first time, and its 12 words (client/cellar.js).
  if (document.body.dataset.room === 'cellar' && !producer) drawCrew().catch(() => {}); // stages only: Longy's own has no crew (404)
  if (document.body.dataset.room === 'cellar' && !producer) keepOut().catch(() => {});
  if (document.body.dataset.room === 'cellar' && !producer) {
    import('/js/cellar.js').then((m) => m.cellarWords(key)).catch((e) => { $('words-line').textContent = `Couldn’t open this browser’s wallet: ${e.message || e}`; });
  }
  api('GET', '/api/admin/door-link').then((d) => { doorLink(d.made); if (judgeStage && $('door-on').checked && !$('copy-door').disabled) drawDoorQr(true); }).catch(() => {});
} catch (err) {
  // An artist's stage, signed out (session 54): its front page has both ways in, Back to your gigs and the 12 words.
  if (err.status === 403 && /^(?=[a-z0-9]*\d)[a-z][a-z0-9]{5}$/.test(location.hostname.split('.')[0])) { location.replace('/'); throw err; }
  $('locked').hidden = false;
  if (err.status !== 403) $('signin-note').textContent = `Couldn't reach the server: ${err.message}`;
  else if (key) $('signin-note').textContent = 'That link didn’t work. Check it and try again.';
}
// Sign in: the private link (or just its key), kept in this browser like the link itself would be.
$('locked').onsubmit = (e) => {
  e.preventDefault();
  const v = $('signin-link').value.trim();
  const k = new URLSearchParams(v.split('#')[1] || '').get('k') || v;
  try { localStorage.setItem('nutpub-admin', k); } catch {}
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
