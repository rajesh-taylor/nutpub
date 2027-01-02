// A date and a time as they're typed (tp09's rule: Rajesh on a laptop, in Safari). With a keyboard, each is a box of words:
// the whole of it is picked on the way in, so typing over a date that's there replaces it, in Safari as in Chrome (Safari's
// own box takes a part at a time). Beside the date, the browser's calendar. A phone keeps its own calendar and clock.
import { el } from '../paper.js';
import { clock, timeFrom, dateFrom } from '../ticketview.js';

export const typed = () => matchMedia('(hover: hover) and (pointer: fine)').matches;
const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
// "11 March", "thu 11 mar 2027", "March 11", "11/3", "1103", "11": the next one from today, unless its year is said.
export function dayFrom(text, today) {
  let t = String(text ?? '').toLowerCase().replace(/\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b/g, ' ').replace(/(\d)(st|nd|rd|th)\b/g, '$1').trim();
  if (/^tod/.test(t) || /^tom/.test(t)) return new Date(Date.parse(`${today}T12:00Z`) + (/^tom/.test(t) ? 86_400_000 : 0)).toISOString().slice(0, 10);
  const word = /[a-z]{3,}/.exec(t);
  if (word) {
    const m = MONTHS.indexOf(word[0].slice(0, 3)) + 1;
    const [d, y] = t.match(/\d+/g) || [];
    if (!m || !d) return '';
    t = `${d}/${m}${y ? `/${y}` : ''}`;
  }
  if (/[a-z]/.test(t)) return '';
  const year = (all, day, yy) => (`20${yy}` >= today.slice(0, 4) ? `${day}20${yy}` : day); // 11/3/27, 110327; the 20 of a year half typed isn't 2020
  t = t.replace(/^(\d{1,2}\D+\d{1,2}\D+)(\d\d)$/, year).replace(/^(\d{4})(\d\d)$/, year);
  if (/\d{3}/.test(t) && !/^(\d{3,4}|\d{8})$|\d{1,2}\D+\d{1,2}\D+\d{4}$/.test(t)) return '';
  const parts = /\D/.test(t) ? t.split(/\D+/).filter(Boolean) : [t.slice(0, 2), t.slice(2, 4)];
  if (parts[1] && !(Number(parts[1]) >= 1 && Number(parts[1]) <= 12)) return '';
  return dateFrom(t, today);
}
export const dayWords = (date) => (date ? new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/London' }).replace(',', '') : '');

// One box of words. read(text): the value, or ''. words(value): how it's said back. set(value): each time it changes.
function wordBox({ label, eg, value, read, words, set, wrong }) {
  const box = el('input', { type: 'text', autocomplete: 'off', spellcheck: false, maxLength: 24, placeholder: eg, value: words(value) });
  box.ariaLabel = label;
  let last = value;
  box.addEventListener('input', () => { const v = read(box.value); box.removeAttribute('aria-invalid'); if (v !== last) { last = v; set(v); } });
  let fresh = false, soon = 0;
  const all = () => { clearTimeout(soon); soon = 0; box.select(); };
  box.addEventListener('focus', () => { fresh = true; box.select(); });
  box.addEventListener('click', () => { if (fresh) soon = setTimeout(all); fresh = false; }); // Safari puts its cursor back in just after
  box.addEventListener('keydown', (e) => { fresh = false; if (soon && e.key !== 'Tab') all(); });
  box.addEventListener('blur', () => {
    const v = read(box.value);
    if (box.value.trim() && !v) { box.setAttribute('aria-invalid', 'true'); wrong(); return; }
    box.value = words(v);
  });
  box.say = (v) => { last = v; box.value = words(v); box.removeAttribute('aria-invalid'); };
  return box;
}

const field = (label, ...kids) => el('label', { className: 'f' }, label, ...kids);
const CALENDAR = 'M4 7.5A1.5 1.5 0 0 1 5.5 6h13A1.5 1.5 0 0 1 20 7.5v11a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5zM4 10.5h16M8 3.5v4M16 3.5v4';
export function dateField({ label, value, min, set, wrong }) {
  const native = el('input', { type: 'date', value, min });
  native.dataset.k = 'date';
  if (!typed()) {
    native.classList.toggle('empty', !value);
    native.addEventListener('input', () => { native.classList.toggle('empty', !native.value); set(native.value); });
    return field(label, native);
  }
  const box = wordBox({ label, eg: 'e.g. 11 March', value, read: (t) => dayFrom(t, min), words: dayWords, set, wrong });
  box.classList.add('plain-day');
  box.dataset.k = 'date';
  delete native.dataset.k;
  native.className = 'native'; native.tabIndex = -1; native.ariaHidden = 'true';
  native.addEventListener('input', () => { box.say(native.value); set(native.value); });
  const pick = el('button', { type: 'button', title: 'Calendar', tabIndex: -1 });
  pick.ariaLabel = 'Calendar';
  pick.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${CALENDAR}"/></svg>`;
  pick.addEventListener('click', () => { native.value = dayFrom(box.value, min); try { native.showPicker(); } catch { box.focus(); } });
  return el('div', { className: 'f' }, el('span', { textContent: label, ariaHidden: 'true' }), el('span', { className: 'day' }, box, native, pick));
}
export function timeField({ label, k, value, after = () => '', set, wrong }) {
  if (!typed()) {
    const native = el('input', { type: 'time', value });
    native.dataset.k = k;
    native.addEventListener('input', () => set(native.value));
    return field(label, native);
  }
  const box = wordBox({ label, eg: `e.g. ${{ doors: '7pm', ends: '11pm' }[k] || '8pm'}`, value, read: (t) => timeFrom(t, after()), words: clock, set, wrong });
  box.dataset.k = k;
  return field(label, box);
}
