// Cellar and Plan gig: the photos, the stretch goal's bar, the stream key and the live stream (Larix).
import { $, status, api, show, saved } from './main.js';

// The pictures are photos.js's (tp09: a phone's, a laptop's and a logo, all on Plan gig).
// ---- The stretch goal's bar, filled by the tips so far.
async function goalPreview() {
  const { tipped, goals } = await api('GET', '/api/tick?after=999999999').catch(() => ({ tipped: 0, goals: [] })); // with the setup key: the bar still fills once the night is over
  const g = goals.find((x) => tipped < x.at) || goals[goals.length - 1];
  const n = (v) => Number(v).toLocaleString('en-GB');
  document.getElementById('goal-bar').style.width = g ? `${Math.min(100, (tipped / g.at) * 100)}%` : '0';
  document.getElementById('goal-note').textContent = !g ? `Tips so far: ${n(tipped)} sats` : tipped >= g.at ? `All goals met: ${n(tipped)} sats` : `${g.label}: ${n(tipped)} of ${n(g.at)} sats`;
}
// ---- The live stream: made through Cloudflare Stream; Larix is set up by scanning its QR.
let larixFor = null;
async function larix() {
  const k = document.body.classList.contains('free-only') ? '' : show?.live?.key || ''; // a Demo's stream is a film: no key (fr01)
  if (k === larixFor) return;
  larixFor = k;
  $('make-stream').textContent = k ? 'Stream made ✓' : 'Make my stream';
  $('larix').hidden = $('key-private').hidden = !k;
  if (!k) return;
  try {
    const { link, svg } = await api('GET', '/api/admin/live/larix');
    $('larix-qr').innerHTML = svg; // our own server's QR, made from the show's own fields
    $('larix-link').href = link;
  } catch (err) { $('larix').hidden = true; status(err.message, 'bad'); }
}
// A Copy button says so where it is (session 55b's snag from 55: the status line can be off-screen): ✓ Copied, for 2 s.
function copied(btn) {
  if (!btn) return;
  btn.dataset.label ??= btn.textContent;
  btn.textContent = '✓ Copied';
  clearTimeout(btn.copiedTimer);
  btn.copiedTimer = setTimeout(() => { btn.textContent = btn.dataset.label; }, 2000);
}
const copy = (id, what) => async (e) => {
  try { await navigator.clipboard.writeText($(id).value); copied(e?.currentTarget); status(`${what} copied.`, 'ok'); } catch { status(`Couldn't copy the ${what.toLowerCase()}.`, 'bad'); }
};

// Run by the main file where this code was, so everything happens in the same order as before.
export function mediaStart() {
  // ---- The stream key: hidden like a password; Show reveals it.
  $('show-key').onclick = () => {
    const shown = $('live-key').type === 'text';
    $('live-key').type = shown ? 'password' : 'text';
    $('show-key').textContent = shown ? 'Show' : 'Hide';
  };
  $('make-stream').onclick = async () => {
    $('make-stream').disabled = true;
    status('Making your stream…', 'todo');
    try {
      const made = await api('POST', '/api/admin/live');
      if (made.demo) status('Ready: a film plays on your show page.', 'ok');
      else { saved(made); $('larix').open = true; status('Your stream is ready: scan the code with Larix.', 'ok'); }
    }
    catch (err) { status(`Stream not made: ${err.message}`, 'bad'); }
    $('make-stream').disabled = false;
  };
  $('copy-server').onclick = copy('live-server', 'Server');
  $('copy-key').onclick = copy('live-key', 'Key');
}

export { larix, goalPreview, copied, copy };
