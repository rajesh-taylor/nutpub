// The gig's QR drawn joined (client/qr-art.js, tp09): the code itself is never changed, only its drawing. Every square is
// where it was, the corners are dark enough on the ticket's paper whatever the picture, and a scanner reads it as it is
// drawn, bright or dim, peanut and all. The drawing is filled in here square by square (no browser). Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { qrArt, qrArtSrc, INK, PAPER } from '../client/qr-art.js';
import { contrast } from '../client/colour.js';

const DOOR = `HTTPS://THENUTPUB.COM/D/${'0123456789'.repeat(20)}`; // about as long as a ticket's door QR
const LINK = 'https://thenutpub.com/ticket';
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

// The svg as pixels: the joined squares (each path piece fills its square's middle), the three corners, the mark's window.
function pixels(svg, { size = 5, tint = (v) => v } = {}) {
  const N = Number(svg.match(/viewBox="0 0 (\d+)/)[1]);
  const S = N * size;
  const px = new Uint8ClampedArray(S * S * 4);
  const fill = (x, y, w, h, hex) => { const c = rgb(hex).map(tint); for (let r = Math.round(y * size); r < Math.round((y + h) * size); r++) for (let k = Math.round(x * size); k < Math.round((x + w) * size); k++) px.set([...c, 255], (r * S + k) * 4); };
  fill(0, 0, N, N, PAPER);
  for (const [, x, y] of svg.match(/<path fill="#050914" d="([^"]*)"/)[1].matchAll(/M([\d.]+) ([\d.]+)H/g)) fill(Math.floor(Number(x)), Number(y), 1, 1, INK);
  for (const [, x, y, w, h, hex] of svg.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" rx="[\d.]+" fill="(#[0-9a-f]{6})"/g)) fill(Number(x), Number(y), Number(w), Number(h), hex);
  return { px, S, N };
}
const readBack = (svg, opts) => { const { px, S } = pixels(svg, opts); return jsQR(px, S, S)?.data; };

test('the code is never changed: every square is where a plain QR has it', () => {
  for (const text of [LINK, DOOR]) {
    const { modules: m } = QRCode.create(text, { errorCorrectionLevel: 'M' });
    const { px, S, N } = pixels(qrArt(text), { size: 3 });
    assert.equal(N, m.size + 4); // two squares clear all round
    for (let r = 0; r < m.size; r++) for (let c = 0; c < m.size; c++) assert.equal(px[(((r + 2) * 3 + 1) * S + (c + 2) * 3 + 1) * 4] < 100, !!m.get(r, c), `${r},${c}`);
  }
});

test('a scanner reads it: plain, with the peanut, in the picture’s colour, bright and dim', () => {
  const washed = (v) => 120 + v * .53; // hard light on the glass
  const dim = (v) => v * .3;
  for (const text of [LINK, DOOR]) for (const eye of [undefined, '#ad1f30', '#3d26d9', '#2c3341']) for (const tint of [undefined, washed, dim]) {
    assert.equal(readBack(qrArt(text, { eye }), { tint }), text, `${eye} ${tint}`);
    if (text === DOOR) assert.equal(readBack(qrArt(text, { eye, peanut: true }), { tint }), text, `peanut ${eye} ${tint}`);
  }
});

test('an invoice, as long as a real mint’s, is read with the peanut in it: Add sats and Pay in Bitcoin (as01b)', () => {
  const letters = 'QPZRY9X8GF2TVDW0S3JN54KHCE6MUA7L'; let seed = 7; const next = () => letters[(seed = (seed * 1103515245 + 12345) % 2147483648) % 32];
  for (const long of [190, 258, 330]) for (const eye of [undefined, '#ad1f7d']) for (const tint of [undefined, (v) => 120 + v * .53, (v) => v * .3]) {
    const text = `LIGHTNING:LNBC99U1P${Array.from({ length: long }, next).join('')}`;
    assert.equal(readBack(qrArt(text, { eye, peanut: true, quiet: 2 }), { tint }), text, `${long} ${eye} ${tint}`);
  }
});

test('the peanut takes about 2% of the code, far inside what level M mends', () => {
  const count = (svg) => svg.match(/M[\d.]+ [\d.]+H/g).length;
  const [all, holed] = [count(qrArt(DOOR)), count(qrArt(DOOR, { peanut: true }))];
  assert.ok(holed < all && (all - holed) / all < .04, `${all} ${holed}`);
  assert.match(qrArt(DOOR, { peanut: true }), /<path fill="#050914" transform=/);
});

test('its corners take a colour or nothing: never markup from a picture’s record', () => {
  for (const bad of ['', null, 'red', '"/><script>', '#fff']) assert.equal(qrArt(LINK, { eye: bad }), qrArt(LINK));
  assert.ok(contrast(rgb(INK), rgb(PAPER)) > 15);
  assert.match(qrArtSrc(LINK), /^data:image\/svg\+xml,%3Csvg/);
});
