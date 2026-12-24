// ---- The countdown to the start time, on the artist's picture: days, then hours, then minutes and seconds (viewer.js).
import { opensAt, skew } from '../viewer.js';
import { $ } from './base.js';

let cdTimer = null;
let cdShape = '';
const pad = (v) => String(v).padStart(2, '0');
function countdown() {
  const box = $('countdown');
  if (box.hidden) { clearInterval(cdTimer); cdTimer = null; return; }
  cdTimer ??= setInterval(countdown, 250);
  const left = opensAt ? Math.ceil(opensAt - (Date.now() + skew) / 1000) : null;
  let units = null;
  if (left > 0) {
    const d = Math.floor(left / 86400), h = Math.floor(left / 3600) % 24, m = Math.floor(left / 60) % 60, sec = left % 60;
    units = d ? [[d, d === 1 ? 'day' : 'days'], [pad(h), 'hrs'], [pad(m), 'min']]
      : h ? [[pad(h), 'hrs'], [pad(m), 'min'], [pad(sec), 'sec']] : [[pad(m), 'min'], [pad(sec), 'sec']];
  }
  const shape = units ? units.map((u) => u[1]).join() : left === null ? 'soon' : 'now';
  if (shape !== cdShape) { // a new layout: build it once, then only the numbers change
    cdShape = shape;
    const digits = $('cd-digits');
    if (units) {
      digits.replaceChildren(...units.flatMap(([, label], i) => {
        const unit = Object.assign(document.createElement('span'), { className: 'cd-unit' });
        unit.append(document.createElement('b'), Object.assign(document.createElement('small'), { textContent: label }));
        return i ? [Object.assign(document.createElement('span'), { className: 'cd-sep', textContent: ':', ariaHidden: 'true' }), unit] : [unit];
      }));
    } else digits.replaceChildren(Object.assign(document.createElement('span'), { className: 'cd-soon', textContent: left === null ? 'Starting soon' : 'Starting now' }));
    $('cd-label').hidden = !units;
    $('cd-when').textContent = opensAt ? `${new Date(opensAt * 1000).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} your time` : '';
  }
  if (units) {
    const bs = $('cd-digits').querySelectorAll('b');
    units.forEach(([v], i) => {
      if (bs[i].textContent === String(v)) return;
      bs[i].textContent = v;
      bs[i].classList.remove('tick'); void bs[i].offsetWidth; bs[i].classList.add('tick');
    });
    box.setAttribute('aria-label', `Live in ${units.map(([v, l]) => `${Number(v)} ${l}`).join(' ')}`);
  } else box.setAttribute('aria-label', left === null ? 'Starting soon' : 'Starting now');
  box.classList.toggle('final', left !== null && left > 0 && left <= 60);
  box.classList.toggle('last10', left !== null && left > 0 && left <= 10);
  box.classList.toggle('now', left !== null && left <= 0);
}

export { countdown };
