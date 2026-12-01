// Cellar and Plan gig: the photos, the stretch goal's bar, the stream key and the live stream (Larix).
import { form, $, status, key, api, show, saved } from './main.js';

// ---- The photos: uploaded the moment one is dropped in or picked (the server checks type and size too).
function photos(all = {}) {
  for (const box of form.querySelectorAll('.slot[data-slot]')) { // the photos (Pre-roll's slot in Cellar isn't wired yet)
    const url = all[box.dataset.slot];
    box.classList.toggle('full', !!url);
    box.querySelector('label').style.backgroundImage = url ? `url("${url}")` : '';
    box.querySelector('.drop').hidden = !url;
  }
}
// A new photo shows at once in the ticket phone and on the small poster beside the form.
function photosChanged(data) {
  photos(data.photos);
  $('mini-photo').style.backgroundImage = `url("${data.photo || '/img/fp-32.jpg'}")`;
  $('preview-frame').contentWindow?.location.reload();
}
// Session 73: a big photo is made smaller in this browser before it's sent, so every fan doesn't load a phone's 3–5 MB:
// 1,600 px on the long side at quality 86 (Rajesh's own export settings), as a JPEG. Only a JPEG over 1 MB and over
// 1,600 px: a photo already exported for the web goes as it is. The camera's details (place, time, phone) stay behind
// too. If the browser can't, or the result isn't smaller, the photo goes as it was.
const LONG = 1600;
async function smaller(file) {
  if (file.type !== 'image/jpeg' || file.size <= 1024 * 1024 || !self.createImageBitmap) return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = LONG / Math.max(bmp.width, bmp.height);
    if (k >= 1) { bmp.close(); return file; }
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * k);
    canvas.height = Math.round(bmp.height * k);
    const g = canvas.getContext('2d');
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.86));
    return blob && blob.size < file.size ? new File([blob], file.name, { type: 'image/jpeg' }) : file;
  } catch { return file; }
}
async function upload(slot, picked) {
  if (!picked) return;
  if (!/^image\/(jpeg|png|webp)$/.test(picked.type)) return status('Use a JPEG, PNG or WebP photo.', 'bad');
  status('Uploading the photo…');
  const file = await smaller(picked);
  if (file.size > 5 * 1024 * 1024) return status('That photo is over 5 MB.', 'bad');
  try {
    const r = await fetch(`/api/admin/photo/${slot}`, { method: 'PUT', headers: { 'X-Admin': key || '', 'Content-Type': file.type }, body: file });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.detail || data.error || r.statusText);
    photosChanged(data);
    status('Photo saved.', 'ok');
  } catch (err) { status(`Photo not saved: ${err.message}`, 'bad'); }
}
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
  const k = show?.live?.key || '';
  if (k === larixFor) return;
  larixFor = k;
  $('make-stream').textContent = k ? 'Stream made ✓' : 'Make my stream';
  $('larix').hidden = !k;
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
  for (const box of form.querySelectorAll('.slot[data-slot]')) { // the photos (Pre-roll's slot in Cellar isn't wired yet)
    const { slot } = box.dataset;
    const label = box.querySelector('label');
    const input = box.querySelector('input');
    input.onchange = () => { const f = input.files[0]; input.value = ''; upload(slot, f); };
    label.ondragover = (e) => { e.preventDefault(); label.classList.add('over'); };
    label.ondragleave = () => label.classList.remove('over');
    label.ondrop = (e) => { e.preventDefault(); label.classList.remove('over'); upload(slot, e.dataTransfer.files[0]); };
    box.querySelector('.drop').onclick = async () => {
      try { photosChanged(await api('DELETE', `/api/admin/photo/${slot}`)); status('Photo removed.', 'ok'); }
      catch (err) { status(err.message, 'bad'); }
    };
  }
  // ---- The stream key: hidden like a password; Show reveals it.
  $('show-key').onclick = () => {
    const shown = $('live-key').type === 'text';
    $('live-key').type = shown ? 'password' : 'text';
    $('show-key').textContent = shown ? 'Show' : 'Hide';
  };
  $('make-stream').onclick = async () => {
    $('make-stream').disabled = true;
    status('Making your stream…', 'todo');
    try { saved(await api('POST', '/api/admin/live')); status('Your stream is ready: scan the code with Larix.', 'ok'); }
    catch (err) { status(`Stream not made: ${err.message}`, 'bad'); }
    $('make-stream').disabled = false;
  };
  $('copy-server').onclick = copy('live-server', 'Server');
  $('copy-key').onclick = copy('live-key', 'Key');
}

export { larix, photos, goalPreview, copied, copy };
