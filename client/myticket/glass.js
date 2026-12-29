// The phone on Your ticket (up01b): the guest's own page in a frame, /ticket?mine, the live page and never a copy. That page
// draws itself once, as it loads, so there are two: the one on show, and the next one behind it, loaded and waiting to be told
// what's typed. It draws out of sight and takes the other's place, so nothing blinks at a letter.
import { el } from '../paper.js';
import { fromHere, tell } from '../ticket-frame.js';

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const LATE = 9000; // a page that hasn't come by then: no signal. Another one's asked for

// box: where the frames go. press(part): a part of the one on show was pressed. first: a page already on its way (my-ticket.html).
export function glass(box, press, first = null) {
  let on = null; let next = null; let want = null; let busy = false; let n = 0; let last = { key: '', at: null };
  addEventListener('message', (e) => {
    const f = [on, next].find((x) => x && fromHere(e, x.contentWindow));
    if (!f) return;
    const { says, part, ...at } = e.data;
    if (says === 'ready') f.isReady(); else if (says === 'drawn') f.isDrawn?.(at); else if (says === 'press' && f === on) press(String(part));
  });
  const heard = (f) => { f.ready = new Promise((ok) => { f.isReady = () => ok(true); }); return f; };
  const load = () => {
    const f = heard(el('iframe', { className: 'wait', src: '/ticket?mine', tabIndex: -1 }));
    f.setAttribute('aria-hidden', 'true');
    box.append(f);
    return f;
  };
  if (first) { next = heard(first); tell(first.contentWindow, { again: true }); } // it may have said ready before anybody was listening
  const inTime = (p) => Promise.race([p, wait(LATE).then(() => null)]);
  const seen = (it, mine) => { it.place(on, last.at); on.title = it.title; box.dataset.drawn = String(mine); };
  async function go() {
    if (busy) return;
    busy = true;
    while (want) {
      const it = want; want = null; const mine = it.n;
      const key = JSON.stringify([it.night, it.w, it.h]);
      if (on && key === last.key) { seen(it, mine); continue; } // the same ticket: only where it's looked at may have moved
      const f = next ??= load();
      let at = await inTime(f.ready);
      if (at) {
        Object.assign(f.style, { width: `${it.w}px`, height: `${it.h}px` });
        const drawn = new Promise((ok) => { f.isDrawn = (a) => { if (a.n === mine) ok(a); }; });
        tell(f.contentWindow, { night: { ...it.night, n: mine } });
        at = await inTime(drawn);
      }
      if (!at) { f.remove(); next = null; want ??= it; await wait(1500); continue; } // the one on show stays as it was meanwhile
      const old = on;
      on = f; next = null; last = { key, at };
      f.classList.remove('wait'); f.removeAttribute('aria-hidden'); f.removeAttribute('tabindex');
      seen(it, mine);
      if (!old) performance.mark('ticket');
      old?.remove();
      next = load(); // ready for the next letter
    }
    busy = false;
  }
  // night: guest.js guestOf. w, h: the page inside. place(frame, at): how it's seen; at: where its parts are (look.js drawn).
  return { show: (it) => { want = { ...it, n: n += 1 }; box.dataset.asked = String(n); go(); } };
}
