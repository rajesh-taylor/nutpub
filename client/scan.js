// The scanner inside the door page (wn14a): the camera's picture in the page and a QR reader, so a door phone opened from
// its home-screen icon scans without a trip to the camera app and back (an iPhone's camera app opens links in Safari,
// not in the home-screen app). The browser's own reader (BarcodeDetector: Android's Chrome and its kin) where it has
// one; else jsQR (Apache-2.0, the NutPub's own licence; about 47 KB gzipped), loaded on this page only. The middle of
// the picture is read about eight times a second, by turns close up (the very middle, every pixel: a ticket at arm's
// length) and wide (scaled down: a ticket near the phone); nothing leaves the phone but the QR's text.
// The phone's camera app stays the fallback: a ticket's QR is a link to /door.html#d=…, which this page answers too.
import { proofIn } from '../server/doorqr.js';

const EVERY = 120; // ms between reads
const SIDE = 540; // px: the square handed to jsQR

// Reads one text out of a QR in `canvas`'s picture (ImageData) with whichever reader this browser has.
async function reader() {
  try {
    if ('BarcodeDetector' in window && (await window.BarcodeDetector.getSupportedFormats?.())?.includes('qr_code')) {
      const d = new window.BarcodeDetector({ formats: ['qr_code'] });
      return { native: true, read: async (src) => (await d.detect(src))[0]?.rawValue || null };
    }
  } catch {}
  const { default: jsQR } = await import('jsqr');
  return { native: false, read: async (_src, img) => jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data || null };
}

export const cameraWorks = () => !!navigator.mediaDevices?.getUserMedia && window.isSecureContext !== false;

// Starts the camera in `video` and calls onText(text) for each QR read. Returns { stop(), pause(), resume(), native }.
// Throws the browser's own error when the camera is refused or missing (NotAllowedError, NotFoundError), and NoReader when
// the QR reader didn't load (no signal): the reader first, so the camera is never left on with nothing to read it.
export async function startScanner(video, onText) {
  const r = await reader().catch(() => { throw Object.assign(new Error('not loaded'), { name: 'NoReader' }); });
  const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
  video.setAttribute('playsinline', '');
  video.muted = true;
  video.srcObject = stream;
  await video.play().catch(() => {});
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let paused = false;
  let stopped = false;
  let timer = 0;
  let close = false;
  const tick = async () => {
    if (stopped) return;
    if (!paused && video.readyState >= 2 && video.videoWidth) {
      const w = video.videoWidth;
      const h = video.videoHeight;
      const wide = Math.min(w, h) * 0.8; // the middle, where the frame on screen is
      close = !close && wide > SIDE;
      const s = close && !r.native ? SIDE : wide;
      const side = r.native ? Math.round(s) : Math.min(SIDE, Math.round(s)); // the browser's own reader takes every pixel
      canvas.width = side; canvas.height = side;
      ctx.drawImage(video, (w - s) / 2, (h - s) / 2, s, s, 0, 0, side, side);
      try {
        const text = await r.read(canvas, r.native ? null : ctx.getImageData(0, 0, side, side));
        if (text && !paused && !stopped) onText(text);
      } catch {}
    }
    timer = setTimeout(tick, EVERY);
  };
  tick();
  return {
    native: r.native,
    pause() { paused = true; },
    resume() { paused = false; },
    stop() { stopped = true; clearTimeout(timer); for (const t of stream.getTracks()) t.stop(); video.srcObject = null; },
  };
}

// What a QR's text is to the door: a ticket (its proof), an old ticket page, the gig's buy code, or something else.
export function readDoorQr(text) {
  let u;
  try { u = new URL(String(text)); } catch { return { kind: 'other' }; }
  const hash = new URLSearchParams(u.hash.slice(1));
  if (/\/door\.html$/.test(u.pathname) && proofIn(hash)) return { kind: 'ticket', proof: proofIn(hash) };
  if (/\/door\.html$/.test(u.pathname) && hash.get('t')) return { kind: 'old' };
  if (/\/door\.html$/.test(u.pathname) && hash.get('k')) return { kind: 'join' }; // the code that made this the door phone: not a ticket, not a no
  if (/^\/ticket\/?$/.test(u.pathname)) return { kind: 'buy' };
  return { kind: 'other' };
}
