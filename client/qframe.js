// The door QR's frame (tp04, Rajesh's pick b), on the ticket page and the gig page alike: a cream card round the code,
// the artist's name on top, THE NUTPU₿ small at the foot, and the 10 seconds as a line running round the frame's edge,
// clockwise from the top left. The ring is the frame's own size in pixels, so its corners stay round; its length is
// measured, not set (browsers differ on that). Markup: public/ticket.html and public/index.html; styles: public/app.css.
const fitted = new WeakSet();
function fit(ring) {
  const { width: w, height: h } = ring.getBoundingClientRect();
  ring.setAttribute('viewBox', `0 0 ${w} ${h}`);
  for (const r of ring.querySelectorAll('rect')) Object.entries({ x: 3, y: 3, width: Math.max(0, w - 6), height: Math.max(0, h - 6), rx: 11 }).forEach(([k, v]) => r.setAttribute(k, v));
}
// A long name on one line: smaller type until it all fits, never under `min` pixels; only then the dots (Rajesh, 20 Dec).
const lines = new WeakMap();
export function fitLine(el, min = 20) {
  const go = () => {
    el.style.fontSize = '';
    if (!el.clientWidth || el.scrollWidth <= el.clientWidth) return;
    el.style.fontSize = `${Math.max(min, Math.floor(parseFloat(getComputedStyle(el).fontSize) * (el.clientWidth / el.scrollWidth)))}px`;
  };
  if (!lines.has(el)) {
    lines.set(el, go);
    let was = 0; // its box's width only: the type changing size changes the height
    new ResizeObserver(([e]) => { const w = e.contentRect.width; if (w !== was) { was = w; go(); } }).observe(el.parentElement);
    document.fonts?.load(getComputedStyle(el).font).then(go, () => {}); // measured again in its own type, if that came late
  }
  go();
}
// The artist's name on the frame; written only when it changes.
export function frameName(qf, artist) {
  const b = qf.querySelector('.qf-name');
  if (b.textContent !== (artist || '')) { b.textContent = artist || ''; fitLine(b); }
}
// How far through the step (0 to 1): drawn every frame while the frame is on screen.
export function frameRun(qf, part) {
  const ring = qf.querySelector('.qf-ring');
  if (!fitted.has(ring)) { fitted.add(ring); new ResizeObserver(() => fit(ring)).observe(ring); }
  const run = ring.querySelector('.qf-run');
  const L = run.getTotalLength();
  if (L) run.style.strokeDasharray = `${(part * L).toFixed(1)} ${L.toFixed(1)}`;
}
