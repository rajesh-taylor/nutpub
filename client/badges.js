// The chat's own small drawings (as01c): the peanut on a tip for the chat, and the artist's badge, a mic on a plectrum in the gig's colour
// (--gig, set where it's drawn). Used on the gig page, Show Time and the Mod page. A mod's whistle: viewer/pints.js.
import { PEANUT } from './peanut.js';

const span = (cls, html) => { const s = Object.assign(document.createElement('span'), { className: cls }); s.innerHTML = html; return s; };
export const nut = (fill) => span('nut', `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="${fill}" d="${PEANUT}"/></svg>`);
const MIC = '<svg class="mic-i" viewBox="0 0 24 24" aria-hidden="true"><g transform="rotate(38 12 12)" fill="#f2e5ca"><path d="M12 .6a4.9 4.9 0 0 1 4.9 4.9v1.6H7.1V5.5A4.9 4.9 0 0 1 12 .6z"/><path d="M7.6 9h8.8l-1.7 13a1.4 1.4 0 0 1-1.4 1.2h-2.6A1.4 1.4 0 0 1 9.300 22z"/></g></svg>';
const PLECTRUM = '<svg class="pk" viewBox="0 0 24 24" aria-hidden="true"><path fill="var(--gig, #a52f1d)" d="M12 23.400C9.200 23.400 1 12.200 1 6.500 1 2.400 5.900.8 12 .8s11 1.600 11 5.700c0 5.700-8.200 16.900-11 16.900z"/></svg>';
// A meetup's host isn't playing: the mic alone (Rajesh 29 Dec). Said once by the page, and gifts.css draws it.
export const hostIs = (show) => document.documentElement.classList.toggle('host-mic', !!show?.meetup);
export const pick = (cls = '') => span(`plec ${cls}`.trim(), PLECTRUM + MIC);
