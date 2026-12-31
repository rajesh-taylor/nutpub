// Plan gig: £ beside sats, typing saves as you go, the date warning, and templates.
import { satsFrom } from '/js/money.js';
import { ask } from '/js/ask.js';
import { $, show, form, applyNight, read, languageChoices, refresh, markDirty, status, saved, api, dirty } from './main.js';
import { calledNow } from './plans.js';
import { waysFrom, wayKept, tickOf, KEPT } from './ways.js';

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
const soldWord = () => (show.ticket?.free ? 'out' : 'sold'); // a free ticket (wn15) isn't sold
const ticketsOut = () => soldCount; // main.js: free or paid is fixed from the first ticket
const whenNow = () => [show.date, show.streams].join(' ');
function fixAfterSale(n) {
  soldCount = n;
  soldWhen = whenNow();
  for (const id of ['field-artist', 'field-page']) {
    const box = $(id);
    box.classList.toggle('fixed', n > 0);
    box.title = n > 0 ? 'Locked: tickets are out. A new date after the gig unlocks it.' : '';
    box.querySelector('input').readOnly = n > 0;
  }
}
function dateWarning() {
  const moved = soldCount > 0 && whenNow() !== soldWhen && !!show.date;
  $('date-warn').hidden = !moved;
  $('date-warn').textContent = moved ? `${soldCount} ticket${soldCount === 1 ? '' : 's'} ${soldWord()}. Fans see the new date when they open their link, but nobody is told: announce it yourself too.` : '';
}
// A new date once the old one has gone, with tickets sold and End night never pressed: moved, or the next gig? Only the
// artist knows, so nothing is saved until they say. Closed with neither: the old date goes back.
const dayOf = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
async function didItHappen({ was, sold }) {
  const moved = await ask({ both: true, title: `Did ${dayOf(was)} go ahead?`, yes: 'No, it moved', no: 'Yes, it went ahead',
    text: `${sold} ticket${sold === 1 ? '' : 's'} ${soldWord()}.\n\nMoved: ${sold === 1 ? 'it works' : 'they all work'} on ${dayOf(show.date)}.\n\nWent ahead: this is your next gig, and the old tickets stop working.` });
  if (moved === null) {
    form.querySelector('[data-path="date"]').value = was;
    read(); dateWarning(); refresh();
    status('Nothing changed: the date is as it was.', 'todo');
    return null;
  }
  return api('PUT', '/api/admin/show', { ...show, happened: moved ? 'no' : 'yes' });
}
// A price that can't go up now (fx04): said right under it, and it stays until a save goes through. The line at the foot is
// out of sight from here (Rajesh 24 Dec).
function priceNo(path, text) {
  const old = document.getElementById('price-no');
  old?.remove();
  const box = path && (tickOf(path) || form.querySelector(`[data-path="${path}"]:checked`) || form.querySelector(`[data-path="${path}"]`));
  if (!box) return;
  const p = Object.assign(document.createElement('p'), { id: 'price-no', className: 'price-no', textContent: text });
  const row = box.closest('.price-row');
  const cap = row?.querySelector('.cap'); // Max. capacity, on a line of its own in a narrow window: the price's line comes first
  if (row) row.insertBefore(p, cap && cap.offsetTop > row.firstElementChild.offsetTop + 20 ? cap : null); else (box.closest('label') || box).after(p);
  if (!old) p.scrollIntoView({ block: 'nearest' }); // the price at the window's foot: up just enough to read it, once
}
let autosave;
let edits = 0; // counts what's typed or pressed, so a save's answer never overwrites something newer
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

// Run by the main file where this code was, so everything happens in the same order as before.
export function pricesStart() {
  loadRate();
  setInterval(loadRate, 30 * 60 * 1000);
  form.addEventListener('input', (e) => {
    if (e.target.type === 'file' || ['mod-name', 'pin-text', 'chat-words', 'mute-npub', 'refund-days'].includes(e.target.id) || e.target.name === 'refunds' || e.target.closest('.mod-row, #chat-tips')) return; // saved on their own, not with the form
    if (e.target.name === 'night') applyNight(e.target.value);
    waysFrom(e.target); // the whole show, by the minute, or both (ww01)
    // Comments need a tip: on by default for a free stream, off for the others (session 55c); the artist may change it.
    const modeNow = form.querySelector('[data-path="stream.mode"]:checked')?.value;
    if (modeNow && (modeNow === 'free') !== (show.stream.mode === 'free') && show.stream.mode !== 'off') form.querySelector('[data-path="tipWords"]').checked = modeNow === 'free';
    if (e.target.id === 'drink-on') for (const r of form.querySelectorAll('[name="drink"]')) r.checked = r.value === (e.target.checked ? 'artist' : 'off');
    if (e.target.id === 'drink-on' && e.target.checked) $('door-on').checked = true; // Bar collab: the bar scans the door QR
    if (e.target.id === 'replay-on') for (const r of form.querySelectorAll('[name="replay"]')) r.checked = r.value === (e.target.checked ? 'on' : 'off');
    if (e.target.name === 'talk') { form.querySelector('[data-path="comments"]').checked = e.target.value !== 'off'; form.querySelector('[data-path="tipWords"]').checked = e.target.value === 'tip'; }
    if (e.target.id === 'free-on' && e.target.checked) $('door-on').checked = true; // a free ticket is always scanned (wn15)
    edits += 1;
    priceRow(e);
    read();
    dateWarning();
    if (e.target.dataset.lang) languageChoices();
    refresh();
    markDirty();
    status('Saving…', 'todo');
    clearTimeout(autosave); // saved as you type, so the ticket page on every phone follows within seconds
    autosave = setTimeout(() => form.requestSubmit(), 700);
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    read();
    const at = edits;
    try {
      let res;
      try { res = await api('PUT', '/api/admin/show', { ...show, newDate: calledNow()?.at }); } catch (err) {
        if (!err.happened) throw err;
        res = await didItHappen(err.happened);
        if (!res) return;
      }
      const kept = wayKept(show, res.show);
      saved(res, edits !== at);
      priceNo(kept, KEPT);
      // A new date after the gig has just cleared it: the page starts again for the next one.
      if (!$('next-gig').hidden && !(await api('GET', '/api/admin/sold')).over) location.reload();
    } catch (err) { status(`Not saved: ${err.message}`, 'bad'); priceNo(err.dearer, `Not saved: ${err.message}`); }
  });
  addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });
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
}

export { templates, fixAfterSale, ticketsOut };
