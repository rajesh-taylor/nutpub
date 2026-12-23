// The date and time boxes with a keyboard (tp09, Rajesh 23 Dec, on a laptop in Safari). Safari's own mislead: an empty one
// shows today, or 12:30, as if it were set; typing 1930 never leaves the hours; and a half-typed one counts as nothing. So
// each time is a plain box that reads 7:30pm, 1930 or 8, and says back what it read. The date keeps Safari's calendar, but
// typing in an empty one always makes a whole date. A phone keeps its own clock and calendar.
import { clock, timeFrom, dateFrom } from '/js/ticketview.js';
import { form, get, show, status } from './main.js';

const EG = { doors: 'e.g. 7pm', streams: 'e.g. 8pm', lastOrders: 'e.g. 11pm', 'drink.until': 'e.g. 10:45pm' };
const AFTER = { streams: ['doors'], lastOrders: ['streams', 'doors'], 'drink.until': ['streams', 'doors'] }; // "12" after an 8pm start is midnight
const boxes = new Map(); // the form's own time input: the plain box in front of it
const change = (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };

// Each redraw of the form: what's saved, said as people say it, unless it's being typed in.
export function timesSay() {
  for (const el of form.querySelectorAll('input[type="time"], input[type="date"]')) el.classList.toggle('empty', !el.value); // setup.css
  for (const [el, box] of boxes) if (box !== document.activeElement) box.value = clock(el.value);
}

function plainTime(el) {
  const path = el.dataset.path;
  const box = Object.assign(document.createElement('input'), { type: 'text', className: 'clock-in', placeholder: EG[path] || 'e.g. 8pm', autocomplete: 'off', spellcheck: false, maxLength: 12 });
  if (el.ariaLabel) box.ariaLabel = el.ariaLabel;
  el.before(box);
  el.classList.add('behind');
  el.tabIndex = -1;
  boxes.set(el, box);
  const take = (done) => {
    const said = box.value.trim();
    const v = timeFrom(said, (AFTER[path] || []).map((p) => get(show, p)).find(Boolean));
    if (said && !v) { if (done) { box.value = clock(el.value); status('A time looks like 7:30pm.', 'bad'); } return; }
    if (v !== el.value) change(el, v);
    if (done) box.value = clock(el.value);
  };
  // Saved as it's typed once it can only be a time ("7:30", "1930", "8pm"); a bare "8" waits until the box is left.
  box.addEventListener('input', (e) => { e.stopPropagation(); if (!box.value.trim() || /^\d{1,2}[:.]\d\d|^\d{4}$|\d\s*[ap]m$/i.test(box.value.trim())) take(false); });
  let fresh = false; // the click that lands in it selects it all, so typing replaces the time
  box.addEventListener('focus', () => { fresh = true; box.select(); });
  let soon = 0; // Safari puts its cursor back in just after the click: selected again then, or at the first key
  const all = () => { clearTimeout(soon); soon = 0; box.select(); };
  box.addEventListener('click', () => { if (fresh) soon = setTimeout(all); fresh = false; });
  box.addEventListener('blur', () => take(true));
  box.addEventListener('keydown', (e) => { fresh = false; if (soon) all(); if (e.key === 'Enter') { e.preventDefault(); take(true); box.select(); } });
}

// Safari only: digits typed in an empty date build a whole one, day first ("21" → the next 21st, "2101" → 21 January).
function wholeDate(el) {
  let typed = null; // null: a date was there already, so Safari's own typing, a part at a time
  el.addEventListener('focus', () => { typed = el.value ? null : ''; });
  el.addEventListener('keydown', (e) => {
    if (typed === null || e.metaKey || e.ctrlKey || e.altKey) return;
    if (/^[\d/.\- ]$/.test(e.key)) {
      e.preventDefault();
      typed += e.key;
      const v = dateFrom(typed);
      if (v && v !== el.value) change(el, v);
    } else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); typed = ''; change(el, ''); }
    else if (e.key === 'ArrowRight' || e.key === 'Tab') { if (typed && !/\D$/.test(typed)) typed += '/'; }
    else if (/^Arrow/.test(e.key)) typed = null;
  }, true);
}

export function timesStart() {
  if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  for (const el of form.querySelectorAll('input[type="time"]')) plainTime(el);
  if (CSS.supports('font: -apple-system-body')) for (const el of form.querySelectorAll('input[type="date"]')) wholeDate(el);
}
