// A free ticket (ticketpage.js; wn15, tp09): one press on a phone; on a laptop the press shows one QR, and the scan is the asking.
import { FREE_WORDS, expectOf, freeAfter } from '../ticketview.js';
import { blindFor } from '../ticket.js';
import { DEMO_WORDS } from '../demo.js';
import { $, body, wait, PREVIEW, onPhone, say, show, KEEP, FREE, DEMO, pass, dropPass, ensurePass, myDoor, door, setDoor, setOver } from './base.js';
import { view, render } from '../ticketpage.js';

const here = () => onPhone() || DEMO; // where the ticket opens: a demo's opens on a laptop too (dg01a)
let scanning = false; // a laptop, Get my ticket pressed: the one QR, and what it does
function drawFree() {
  if (!FREE) return;
  if (here()) scanning = false; // the window made as narrow as a phone's: the button again
  const on = scanning && view === 'buy';
  body.classList.toggle('tp-free', view === 'buy');
  body.classList.toggle('tp-qr', on);
  $('tp-scanme').hidden = !on;
  $('tp-expect').hidden = view !== 'buy' || on || !expectOf(show); // the QR takes its place
  $('tp-after').textContent = DEMO ? DEMO_WORDS.after : freeAfter(onPhone());
  $('tp-open').hidden = PREVIEW || (view === 'buy' && !on);
}

// ---- Get my ticket (wn15): a free ticket, given by the server with nothing to pay. Pressed again after a dropped signal,
// the same browser gets the same ticket back.
async function getFree() {
  if (PREVIEW) return;
  const b = $('get-free');
  b.disabled = true;
  b.classList.add('busy');
  say('');
  try {
    let r = null, forgotten = false;
    for (;;) {
      await ensurePass();
      const res = await fetch('/api/door/free', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Pass': pass }, body: JSON.stringify({ blind: await blindFor(pass, KEEP) }) });
      r = { ok: res.ok, status: res.status, ...(await res.json().catch(() => ({}))) };
      if (r.error === 'soon') { say(r.detail); await wait(r.wait + 300); continue; } // lots of people at once: its turn comes by itself
      if (r.status !== 403 || forgotten) break;
      forgotten = true; // a pass the server has forgotten: once more with a new one
      dropPass();
    }
    say('');
    if (r.ok) setDoor(await myDoor());
    else if (r.error === 'full') door.soldOut = true;
    else if (r.error === 'over') setOver(true);
    else return say(r.detail || FREE_WORDS.noSignal);
    render();
  } catch { say(FREE_WORDS.noSignal); } finally { b.disabled = false; b.classList.remove('busy'); }
}
export function freeStart() {
  // On a phone the ticket opens here. On a laptop the press takes nothing yet: it shows the QR, and the scan is the asking.
  $('get-free').onclick = () => {
    if (PREVIEW) return;
    if (here()) { getFree(); return; }
    scanning = true;
    drawFree();
    $('scan-h').focus({ preventScroll: true });
    $('tp-row').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  $('get-here').onclick = getFree;
}

export { drawFree, getFree };
