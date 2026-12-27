// The gig's own colours, from its picture (tp09, 23 Dec): Plan gig reads them once from a small copy, as the picture is
// added, and they're saved beside the pictures (server/photo.js), so every page has them at once, the door phone with no
// signal too.
//   edge:   the picture's strongest colour, evened out so it never glares: the line round the ticket's QR, and the door
//           phone's when it can't be read as an answer (doorEdge)
//   eye:    a colour from the same picture dark enough on the ticket's paper for any scanner: the QR's corners
//   ground: a logo's own background, from its corners: the page behind it, so it never sits in a box
// px: RGBA bytes of a w × h copy (getImageData). Tested: test/plan-simple.test.js.
const PAPER = [0xf2, 0xe5, 0xca];
const BROWN = [0x2a, 0x21, 0x19];
const DARK_ENOUGH = 5.5; // to 1, on the ticket's paper

export const hex = (rgb) => `#${rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
const light = (rgb) => rgb.map((v) => v / 255).map((v) => (v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)).reduce((t, v, i) => t + v * [.2126, .7152, .0722][i], 0);
export const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
const hueOf = ([r, g, b]) => {
  const [mx, mn] = [Math.max(r, g, b), Math.min(r, g, b)];
  if (mx === mn) return 0;
  const h = mx === r ? ((g - b) / (mx - mn)) % 6 : mx === g ? (b - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4;
  return (h * 60 + 360) % 360;
};
const fromHsl = (h, s, l) => { const a = s * Math.min(l, 1 - l); return [0, 8, 4].map((o) => { const k = (o + h / 30) % 12; return (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255; }); };
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const mean = (list) => [0, 1, 2].map((i) => list.reduce((t, p) => t + p[i], 0) / list.length);

// The strongest hue: 24 slices of the wheel, each pixel weighed by how colourful and bright it is. null: no colour in it.
function strongest(pixels) {
  const slices = Array.from({ length: 24 }, () => ({ w: 0, sum: [0, 0, 0] }));
  for (const p of pixels) {
    const [mx, mn] = [Math.max(...p), Math.min(...p)];
    const sat = mx ? (mx - mn) / mx : 0;
    if (sat < .25 || mx < 60) continue;
    const s = slices[Math.floor(hueOf(p) / 15) % 24];
    s.w += sat * mx;
    p.forEach((v, i) => { s.sum[i] += v * sat * mx; });
  }
  const top = slices.sort((a, b) => b.w - a.w)[0];
  return top.w ? hueOf(top.sum.map((v) => v / top.w)) : null;
}
// The door phone's edge (Rajesh 23 Dec): at a door, red, orange, yellow and green look like answers, so a picture of those
// gets the cream line ('' : door.css's own). Blues and purples stay. The ticket's own QR keeps the picture's colour.
export function doorEdge(edge) {
  if (!/^#[0-9a-f]{6}$/i.test(edge || '')) return '';
  const hue = hueOf([1, 3, 5].map((i) => parseInt(edge.slice(i, i + 2), 16)));
  return hue >= 180 && hue <= 330 ? edge : '';
}
// The same hue, brought down until a scanner is sure of it.
function deep(hue) {
  for (let l = .5; l > .05; l -= .01) { const c = fromHsl(hue, .7, l); if (contrast(c, PAPER) >= DARK_ENOUGH) return c; }
  return null;
}

export function coloursOf(px, w, h, { logo = false } = {}) {
  const solid = [];
  for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 200) solid.push([px[i], px[i + 1], px[i + 2]]);
  if (!solid.length) return { edge: '', eye: '', ground: '' };
  const hue = strongest(solid);
  const out = { edge: hue == null ? '' : hex(fromHsl(hue, .68, .56)), eye: '', ground: '' };
  if (logo) {
    const at = [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]].map(([x, y]) => { const i = (y * w + x) * 4; return [px[i], px[i + 1], px[i + 2], px[i + 3]]; });
    // See-through corners: the ground that shows the logo best. A dark logo on the ticket's paper, a light one on its brown.
    const ground = at.some((p) => p[3] < 200) ? (light(mean(solid)) < .3 ? PAPER : BROWN) : mean(at);
    out.ground = hex(ground);
    // A colourful ground is the line itself.
    if (Math.max(...ground) >= 120 && 1 - Math.min(...ground) / Math.max(...ground) >= .4) out.edge = out.ground;
    // The logo's own dark colour, when it has one: what's drawn on the ground, its blurred edges left out.
    const most = Math.max(...solid.map((p) => far(p, ground)));
    const drawn = most > 90 ? solid.filter((p) => far(p, ground) > most * .85) : [];
    const ink = drawn.length >= solid.length * .01 ? mean(drawn) : null;
    if (ink && contrast(ink, PAPER) >= DARK_ENOUGH) out.eye = hex(ink);
  }
  if (!out.eye && hue != null) { const c = deep(hue); if (c) out.eye = hex(c); }
  return out;
}

// A picture's pixels, from a 48-pixel copy drawn here: what coloursOf reads (Plan gig, Your ticket). p: { url, small }.
export async function pixelsOf(p) {
  const im = new Image();
  im.src = p.small || p.url;
  await im.decode();
  const k = 48 / Math.max(im.naturalWidth, im.naturalHeight);
  const [w, h] = [im.naturalWidth, im.naturalHeight].map((v) => Math.max(1, Math.round(v * k)));
  const g = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(im, 0, 0, w, h);
  return [g.getImageData(0, 0, w, h).data, w, h];
}
