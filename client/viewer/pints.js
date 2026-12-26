// The show page's drawings (dg01e3): the glasses on the goal line, a guest's face, the mod's whistle and the pin. No picture
// files, and nothing in here is anybody's text.
let made = 0;

// A glass, the pub sign's own shape. The beer rises by its --off (level, below): how far it's down from full.
const INSIDE = 'M27 42 L46 282 Q100 292 154 282 L173 42';
const beer = (id) => `<g clip-path="url(#${id}c)"><g class="beer"><rect x="-10" y="56" width="220" height="520" fill="url(#${id}b)"/><path d="M-10 62 V40 Q30 30 60 39 T120 39 T210 38 V62 Z" fill="#fff6e1"/></g>`
  + '<g class="bub" fill="#fff3cf" fill-opacity=".55"><circle cx="72" cy="230" r="3"/><circle cx="104" cy="250" r="2.4"/><circle cx="128" cy="220" r="3"/><circle cx="90" cy="190" r="2.2"/><circle cx="140" cy="255" r="2"/></g>'
  + '<path d="M48 60 L62 262" stroke="#fff" stroke-opacity=".22" stroke-width="9" stroke-linecap="round"/></g>';
const defs = (id) => `<clipPath id="${id}c"><path d="${INSIDE} Z"/></clipPath><linearGradient id="${id}b" x1="0" x2="1"><stop offset="0" stop-color="#c9771a"/><stop offset=".45" stop-color="#f3b54a"/><stop offset="1" stop-color="#b8650f"/></linearGradient>`;
const rim = `<path d="${INSIDE}" fill="none" stroke="#f2e5ca" stroke-opacity=".78" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"/>`;
const cap = '<path class="cap" d="M18 50 C16 28 40 22 52 28 C60 14 84 14 92 24 C102 12 124 14 130 24 C142 16 172 20 172 34 C186 36 186 52 178 54 C180 78 164 82 164 60 L30 54 Z" fill="#fff6e1"/>';
const back = `<path d="${INSIDE} Z" fill="rgb(242 229 202 / .06)"/>`;

// The first goal's half, and the small one on a phone's tab: filled, it gets a head and stays full.
export function glass(cls = '') {
  const id = `g${made += 1}`;
  return `<svg class="gls ${cls}" viewBox="8 10 184 284" aria-hidden="true"><defs>${defs(id)}</defs>${back}${beer(id)}${cap}${rim}</svg>`;
}
// The last goal's pint: met, its foam runs over (.over, with .now while it's running).
export function pint(cls = '') {
  const id = `g${made += 1}`;
  const foam = `fill="url(#${id}f)"`;
  return `<svg class="gls last ${cls}" viewBox="-14 -44 228 352" aria-hidden="true"><defs>${defs(id)}<linearGradient id="${id}f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fffaf0"/><stop offset="1" stop-color="#f3dfb4"/></linearGradient></defs>`
    + `<path class="pud" d="M20 292 Q30 282 60 287 T120 286 T182 290 Q188 300 160 300 H40 Q14 300 20 292Z" ${foam}/>${back}${beer(id)}${cap}${rim}`
    + `<path class="dr dr1" d="M22 34 Q14 70 22 112 Q24 128 32 126 Q40 122 37 104 Q34 74 42 40Z" ${foam}/><path class="dr dr2" d="M160 34 Q162 80 158 146 Q158 166 167 165 Q176 163 175 142 Q176 86 182 36Z" ${foam}/><path class="dr dr3" d="M92 34 Q90 60 93 84 Q96 96 103 94 Q110 91 109 78 Q108 58 114 34Z" ${foam}/>`
    + `<g class="dome"><path d="M14 40 Q4 16 28 8 Q34 -18 62 -12 Q80 -38 108 -22 Q136 -34 148 -8 Q176 -14 180 12 Q198 24 184 42 Q170 54 150 47 Q126 56 104 48 Q80 56 58 47 Q34 56 14 40Z" ${foam}/><path d="M40 14 Q50 4 62 10 M92 -6 Q104 -14 116 -4 M140 12 Q152 4 162 14" fill="none" stroke="#e6cf9e" stroke-width="3" stroke-linecap="round" opacity=".7"/></g></svg>`;
}
// How full, 0 to 1. Empty: right out of the glass, its head too.
export function level(svg, part) {
  const p = Math.max(0, Math.min(1, part || 0));
  svg.style.setProperty('--off', `${p ? Math.round((1 - p) * 206) : 262}px`);
  svg.classList.toggle('met', p >= 1);
}

// A face beside each comment: a pint for a guest, in one of six quiet colours that their name picks.
export const CUP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 4h11l-1.6 16.2a1 1 0 0 1-1 .8H9.1a1 1 0 0 1-1-.8z"/><path d="M7 8.6h10"/></svg>';
const COLOURS = ['#3c5a78', '#6a4a35', '#3e6157', '#5b4a6e', '#75503f', '#48596b'];
export const colourOf = (name) => COLOURS[[...String(name)].reduce((a, c) => a + c.codePointAt(0), 0) % COLOURS.length];
export const WHISTLE = '<svg class="wh" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" stroke="none" d="M9 8h13.5v5.2h-6.6A7 7 0 1 1 9 8zm-.2 4.6a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z" fill-rule="evenodd"/><path d="M13 5V2M8.8 5.2 7.4 2.6M17.2 5.2l1.4-2.6"/></svg>';
export const PIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6l-1 7 4 4H6l4-4zM12 14v7"/></svg>';
