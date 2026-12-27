// The paper ticket (dg01c; drawn in fp01, 25 Dec): a thick card ticket with a stub that lifts, on a dark table. public/paper.css
// draws it; this makes its pieces. The blank one is at the end of a demo (ticketpage/try.js); the printed ones are for
// the homepage next (fd01). Words are
// always set as text: a visitor writes on one.
export const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null)); return e; };
const span = (cls, ...kids) => el('span', { className: cls }, ...kids);

// face and stub: what's printed on each half. look: '' (cream paper, punched ends), 'raven' (midnight), 'gig' (a photo's face).
export function paper({ tag = 'div', look = '', photo = '', face = [], stub = [] }) {
  const edge = [5, 4, 3, 2, 1].flatMap((z) => ['pt-e', 'pt-se'].map((c) => { const e = span(c); e.style.setProperty('--z', z); return e; }));
  const body = span('pt-b', span('pt-w', ...face));
  if (photo) body.style.setProperty('--photo', `url("${photo}")`);
  return el(tag, { className: `pt ${look}`.trim() }, span('pt-ss'), span('pt-sh'), ...edge, body, span('pt-s', ...stub));
}
// The face's words: the name big, up to two lines under it, the price; the logo at the right.
export const printed = ({ name, day = null, lines = [], big = '', sats = '', art = '' }) => [
  el('span', {}, span('pt-name', name), span('pt-bits', ...(day || []), ...lines.flatMap((t) => [t || '\u00a0', el('br')]), span('pt-big', big),
    sats ? el('br') : null, sats ? span('pt-sat', el('i', { textContent: '₿ ', ariaHidden: 'true' }), sats) : null)),
  art ? el('img', { className: 'pt-art', src: art, alt: '' }) : null,
];
// The night, the same on every ticket: the date in the poster's letters, the time small under it, as on the ticket page, so
// neither runs across a photo (Rajesh, 25 Dec).
export const night = (day, time) => [span('pt-day', day), time ? span('pt-time', `Starts ${time}`) : null];
export const admit = (words = 'Admit one') => span('pt-admit', words);
export const inTick = () => span('pt-in', 'In'); // the door's own tick, on the torn stub

// The biggest letters that fit a width in two lines (three, if a size for them is given), never breaking a word (one far too long breaks, at the smallest).
let pen;
export function nameSize(text, width, { one = 72, two = 66, three = 0, least = 20 } = {}) {
  pen ??= document.createElement('canvas').getContext('2d');
  const words = text.toUpperCase().trim().split(/\s+/);
  for (let size = one; size > least; size -= 2) {
    pen.font = `400 ${size}px "Bebas Neue"`;
    const wide = (t) => pen.measureText(t).width + t.length * size * 0.02 + 2;
    if (words.some((w) => wide(w) > width)) continue;
    let lines = 1; let line = '';
    for (const w of words) { const next = `${line} ${w}`.trim(); if (line && wide(next) > width) { lines += 1; line = w; } else line = next; }
    if (lines === 1 || (lines === 2 && size <= two) || (lines === 3 && size <= three)) return size;
  }
  return least;
}
