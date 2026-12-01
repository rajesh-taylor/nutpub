// The curved pub sign as images (session 75). Safari on a 5K iMac sometimes drew nothing of the live SVG sign's worn
// paint (its feTurbulence filter) but the ₿, so the home page, /demo and Pub TV show these images instead: the worn
// gold sign with its ₿, and the pale copy that the shimmer's moving mask shows. Drawn here by Chromium from the same
// SVG the pages carried (the source stays in this file), 800, 1000, 1600 and 2400 px wide, WebP at quality 90 with its
// transparency. Run after changing the sign, with a new version in the names (and the pages' srcset):
//   node scripts/sign.js
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = `${ROOT}public/sign`;
const V = 'v1';
const WIDTHS = [800, 1000, 1600, 2400];
const QUALITY = 0.9;

async function playwright() { // as scripts/pages.js finds it
  const tries = [process.env.PLAYWRIGHT, `${ROOT}node_modules/playwright`, `${ROOT}../refueler-share/node_modules/playwright`].filter(Boolean);
  for (const dir of tries) {
    if (!existsSync(`${dir}/package.json`)) continue;
    return (await import(pathToFileURL(createRequire(`${dir}/`).resolve(dir)).href)).default;
  }
  console.log('✕ Playwright not found: set PLAYWRIGHT=<its folder>');
  process.exit(1);
}

// The sign as it was in public/home.html: Georgia bold on a curve, the gold gradient, the worn-paint filter.
const TEXT = 'x="86.7 146.3 220.8 318.6 391.7 462.6 522.6 583.3 653.9" y="151.2 143.2 135.6 129.6 128.0 128.9 131.6 135.9 143.2" rotate="-7.7 -5.9 -4.1 -1.3 0.7 2.4 4.1 5.8 7.6"';
const FONT = "font:700 80px Georgia,'Times New Roman',serif";
const DEFS = `<defs><linearGradient id="gold" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="#ffe6a6"/><stop offset="0.45" stop-color="#e8a845"/><stop offset="1" stop-color="#9a5e1a"/></linearGradient>
<filter id="worn-sign" filterUnits="userSpaceOnUse" x="-20" y="-20" width="840" height="240"><feTurbulence type="fractalNoise" baseFrequency=".7" numOctaves="2" seed="7" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 9 -1.5" result="m"/><feComposite in="SourceGraphic" in2="m" operator="in"/></filter></defs>`;
const BODY = {
  sign: `<text ${TEXT} filter="url(#worn-sign)" style="${FONT};fill:url(#gold)">THENUTPU<tspan style="fill:#f7931a">₿</tspan></text>`,
  shine: `<text ${TEXT} style="${FONT};fill:#fff3d0">THENUTPU</text>`,
};
const svg = (w, kind) => `<svg id="s" xmlns="http://www.w3.org/2000/svg" width="${w}" height="${(w * 170) / 800}" viewBox="0 10 800 170" style="display:block">${DEFS}${BODY[kind]}</svg>`;

mkdirSync(OUT, { recursive: true });
const { chromium } = await playwright();
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 2600, height: 700 } });
for (const kind of Object.keys(BODY)) {
  for (const w of WIDTHS) {
    await page.setContent(`<html><body style="margin:0;background:transparent">${svg(w, kind)}</body></html>`);
    await page.evaluate(() => document.fonts.ready);
    const png = await page.locator('#s').screenshot({ omitBackground: true });
    const webp = await page.evaluate(async ({ b64, q }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
      c.getContext('2d').drawImage(img, 0, 0);
      const blob = await new Promise((ok) => c.toBlob(ok, 'image/webp', q));
      let s = '';
      for (const b of new Uint8Array(await blob.arrayBuffer())) s += String.fromCharCode(b);
      return btoa(s);
    }, { b64: png.toString('base64'), q: QUALITY });
    const file = `${OUT}/${kind}-${V}-${w}.webp`;
    writeFileSync(file, Buffer.from(webp, 'base64'));
    console.log(`${file.slice(ROOT.length)}  ${Math.round(Buffer.from(webp, 'base64').length / 1024)} KB`);
  }
}
await browser.close();
