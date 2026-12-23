// The gig's QR, drawn our own way (tp09, Rajesh's pick "Joined", 23 Dec): every square keeps its full size and only the
// free corners are round, so squares that touch flow into each other; the three corner squares carry the picture's own
// colour, a ticket's door QR a peanut in the middle. The code itself never changes, only how it's drawn. Dark on the
// ticket's paper always (the door's reader doesn't try light on dark). Tested in hard light with jsQR: read as often as
// plain squares (test/qr-art.test.js). Drawn in the fan's browser for the door QR, and on the server for the page's.
import QRCode from 'qrcode';

export const INK = '#050914';
export const PAPER = '#f2e5ca'; // the ticket's paper (ticket.css, app.css .qf)
// Peanut-outline's outer line, from Material Design Icons (Apache 2.0), on a 24-unit square.
const PEANUT = 'M12 23c-.47 0-.93-.05-1.39-.15c-3.51-.75-5.74-4.21-4.99-7.72c.25-1.18.83-2.26 1.66-3.13a.93.93 0 0 0 0-1.28c-2.08-2.58-1.68-6.36.9-8.44s6.36-1.673 8.44.91c1.77 2.19 1.77 5.31 0 7.53c-.29.41-.25.98.1 1.34c2.45 2.62 2.32 6.74-.31 9.19A6.44 6.44 0 0 1 12 23';
const HEX = /^#[0-9a-f]{6}$/;

// eye: the corners' middle colour (client/colour.js), dark enough on paper; peanut: the mark in the middle; quiet: the
// clear edge, in squares (the ticket's cream frame adds the rest).
export function qrArt(text, { eye = INK, peanut = false, level = 'M', quiet = 2 } = {}) {
  const { modules: m } = QRCode.create(text, { errorCorrectionLevel: level });
  const n = m.size;
  const N = n + quiet * 2;
  const tint = HEX.test(eye || '') ? eye : INK;
  const f = (v) => +v.toFixed(3);
  const inEye = (r, c) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
  const R = peanut ? n * .085 : 0; // a round window in the middle: about 2% of the code
  const hole = (r, c) => R && Math.hypot(c + .5 - n / 2, r + .5 - n / 2) < R + .35;
  const on = (r, c) => r >= 0 && c >= 0 && r < n && c < n && !!m.get(r, c) && !inEye(r, c) && !hole(r, c);
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (!on(r, c)) continue;
    const [up, down, left, right] = [on(r - 1, c), on(r + 1, c), on(r, c - 1), on(r, c + 1)];
    const [tl, tr, br, bl] = [!up && !left, !up && !right, !down && !right, !down && !left].map((free) => (free ? .5 : 0));
    const x = c + quiet;
    const y = r + quiet;
    d += `M${f(x + tl)} ${f(y)}H${f(x + 1 - tr)}${tr ? 'a.5 .5 0 0 1 .5 .5' : ''}V${f(y + 1 - br)}${br ? 'a.5 .5 0 0 1 -.5 .5' : ''}H${f(x + bl)}${bl ? 'a.5 .5 0 0 1 -.5 -.5' : ''}V${f(y + tl)}${tl ? 'a.5 .5 0 0 1 .5 -.5' : ''}z`;
  }
  const box = (x, y, s, rx, fill) => `<rect x="${f(x)}" y="${f(y)}" width="${s}" height="${s}" rx="${rx}" fill="${fill}"/>`;
  const eyes = [[0, 0], [0, n - 7], [n - 7, 0]].map(([r, c]) => box(c + quiet, r + quiet, 7, 2.2, INK) + box(c + quiet + 1, r + quiet + 1, 5, 1.4, PAPER) + box(c + quiet + 2, r + quiet + 2, 3, 1.05, tint)).join('');
  const s = R * 1.75;
  const mark = peanut ? `<path fill="${tint}" transform="translate(${f(N / 2 - s / 2)} ${f(N / 2 - s / 2)}) scale(${f(s / 24)})" d="${PEANUT}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${N} ${N}" shape-rendering="geometricPrecision"><rect width="${N}" height="${N}" fill="${PAPER}"/><path fill="${INK}" d="${d}"/>${eyes}${mark}</svg>`;
}
export const qrArtSrc = (text, opts) => `data:image/svg+xml,${encodeURIComponent(qrArt(text, opts))}`;
