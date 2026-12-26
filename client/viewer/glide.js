// The new show page's chat, moving (dg01e3). A new comment glides in and lifts the ones above it, never a jump: drawn frame by
// frame here, because the browser's own animation jumped 48 px in Safari's engine. Never faster than one every second and a half;
// when more than six are waiting they come in together. Scrolled up to read, the chat stays where it is, and says New comments.
const GAP = 1500; // between two comments
const MANY = 6; // more than this waiting: all of them at once
const KEPT = 60; // the lines the page holds
const FAST = 114; // px a second at most: under 2 px a frame
const SPRING = 5.5;

// One frame of the glide: off is how far the list still has to rise, v how fast it's going. Slows into place, never past it.
export function step({ off, v }, dt) {
  let speed = v + (-SPRING * SPRING * off - 2 * SPRING * v) * dt;
  speed = Math.max(-FAST, Math.min(FAST, speed));
  const to = off + speed * dt;
  return to < 0.15 && Math.abs(speed) < 4 ? { off: 0, v: 0 } : { off: Math.max(0, to), v: speed };
}
// How many come in next, of those waiting.
export const nextIn = (waiting) => (waiting > MANY ? waiting : Math.min(1, waiting));

// box scrolls, list (inside it) is lifted, more is the New comments button.
export function glide({ box, list, more }) {
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const waiting = [];
  let at = { off: 0, v: 0 }, running = false, before = 0;
  let timer = 0, lastIn = -GAP, down = true; // down: at the newest line
  const foot = () => Math.max(0, list.offsetHeight - box.clientHeight);
  const hold = () => { box.scrollTop = foot(); };
  // Where a line's top is. A wide film on an upright phone turns the page on its side (full.js), and down is then to the left.
  const topOf = (li) => { const at = li.getBoundingClientRect(); return document.body.classList.contains('turned') ? -at.right : at.top; };
  const draw = () => { list.style.transform = at.off ? `translate3d(0, ${at.off.toFixed(2)}px, 0)` : ''; };
  const frame = (t) => {
    at = step(at, Math.min(0.034, (t - before) / 1000 || 0.016));
    before = t;
    draw();
    if (at.off) requestAnimationFrame(frame); else running = false;
  };
  function put(lines, moving) {
    const lifts = moving && down && !still.matches && !document.hidden && box.clientHeight > 0;
    const above = lifts && list.lastElementChild;
    const was = above ? topOf(above) : 0;
    for (const li of lines) { if (lifts) li.classList.add('new'); list.append(li); }
    if (!down) { more.hidden = false; return; }
    while (list.children.length > KEPT && list.firstElementChild !== above) list.firstElementChild.remove();
    hold();
    if (!above) return;
    at.off += was - topOf(above); // where the line above really was, to the fraction of a pixel: it starts from there
    draw();
    if (!running) { running = true; before = performance.now(); requestAnimationFrame(frame); }
  }
  function next() {
    if (timer || !waiting.length) return;
    timer = setTimeout(() => {
      timer = 0;
      put(waiting.splice(0, nextIn(waiting.length)), true);
      lastIn = performance.now();
      next();
    }, Math.max(0, lastIn + GAP - performance.now()));
  }
  box.addEventListener('scroll', () => {
    if (!box.clientHeight) return;
    down = box.scrollTop >= foot() - 24;
    if (down) more.hidden = true;
  }, { passive: true });
  more.onclick = () => { box.scrollTo({ top: foot(), behavior: still.matches ? 'auto' : 'smooth' }); };
  // The box gets shorter or taller (a longer comment being typed, the card box, a phone turned): the newest line stays in sight.
  new ResizeObserver(() => { if (down && box.clientHeight) hold(); }).observe(box);
  return {
    // The first ones are there already, still; the rest come in one by one. mine: the visitor's own, at once.
    first: (lines) => put(lines, false),
    later: (lines) => { waiting.push(...lines); next(); },
    mine: (li) => { if (!down) { down = true; more.hidden = true; } put([li], true); lastIn = performance.now(); },
    // The list has been moved, into full screen or out of it: at the newest line, still.
    settle: () => { at = { off: 0, v: 0 }; down = true; more.hidden = true; draw(); hold(); },
    drop: (id) => { const n = waiting.findIndex((li) => li.dataset.id === String(id)); if (n >= 0) waiting.splice(n, 1); },
  };
}
