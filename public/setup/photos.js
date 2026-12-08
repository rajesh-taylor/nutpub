// The photos (tp03 part 3, Rajesh 6 Dec; the cards redesigned in part 4, 8 Dec). Fans see the artist's photos in three
// places: the Ticket (each gig's own, wide, picked in Plan gig with a tap on the face), the Gig page (a tall one, on
// fans' phones until the show) and Cheers (after the show); the last two set once, in Cellar. Cellar is the library:
// up to six photos at full size (the server keeps the original untouched and makes two sharp copies, server/photo.js),
// each labelled where it's used, with the three places listed under the strip. Each place offers only the photos that
// fit its shape, so nothing is cropped soft: wide for the Ticket, tall for the Gig page, either for Cheers.
import { form, $, status, key, read } from './main.js';

const MOST = 6;
const MAX = 25 * 1024 * 1024;
let info = { shelf: [], roles: {} }; // /api/show's photo answer: shelf, roles, photo, photos
let picking = ''; // Cellar: 'phone' or 'cheers' while Change waits for a tap on the strip
let arming = ''; // Cellar: the photo whose ✕ was pressed once (it now says Remove?)
let armTimer;
let addEl = null; // + Add: kept, as the strip is redrawn round it
const addTile = () => (addEl ||= $('ph-add'));
const longOf = (p) => Math.max(p.w || 0, p.h || 0);
const small = (p) => longOf(p) && longOf(p) < 2000;
const n = (v) => Number(v).toLocaleString('en-GB');
// The shape: from the original's size; older uploads without one by their old place's name (either if unknown).
const wide = (p) => (p.w && p.h ? p.w >= p.h : !p.id.startsWith('tall'));
const tall = (p) => (p.w && p.h ? p.h > p.w : !p.id.startsWith('wide'));
const FITS = { phone: tall, cheers: () => true };
const NAMES = { ticket: 'Ticket', phone: 'Gig page', cheers: 'Cheers' };
const byId = (id) => info.shelf.find((p) => p.id === id) || null;

// Where each photo is used, as fans see it: the gig's photo (or the first wide one the pages fall back to), the
// Gig page (else the gig's photo, round its face) and Cheers (else the gig's photo).
function used() {
  const ticket = gigPick();
  return { ticket: ticket?.id || '', phone: byId(info.roles.phone)?.id || '', cheers: byId(info.roles.cheers)?.id || '' };
}
const usesOf = (p, u = used()) => Object.keys(NAMES).filter((r) => u[r] === p.id).map((r) => NAMES[r]);

// ---- A photo at its own shape. In Plan gig, and in Cellar while picking, it's a button; else a picture with its ✕.
function thumb(p, { pressed, onPress, dim, label }) {
  const press = !!onPress;
  const el = document.createElement(press ? 'button' : 'div');
  el.className = 'ph-thumb';
  el.dataset.id = p.id;
  if (press) {
    el.type = 'button';
    el.setAttribute('aria-pressed', String(!!pressed));
    if (dim) el.disabled = true;
    el.onclick = () => onPress(p);
  }
  const pic = Object.assign(document.createElement('span'), { className: 'ph-pic' });
  const img = Object.assign(document.createElement('img'), { src: p.small || p.url, alt: '', decoding: 'async' });
  if (p.w && p.h) img.style.aspectRatio = `${p.w} / ${p.h}`; // older uploads: their own shape once loaded
  pic.append(img);
  el.append(pic);
  // Cellar labels every photo where it's used (or Not used yet); a photo under 2,000 px says its size.
  const px = small(p) ? [`${n(longOf(p))} px`] : [];
  const tags = label ? [...(label.length ? label : ['Not used yet']), ...px] : px;
  if (tags.length) el.append(Object.assign(document.createElement('span'), { className: `ph-cap${label && !label.length ? ' free' : ''}`, textContent: tags.join(' · ') }));
  const say = `Photo ${info.shelf.indexOf(p) + 1}${tags.length ? `, ${tags.join(', ')}` : ''}`;
  el.setAttribute('aria-label', say);
  return el;
}
// Cellar's ✕ on a photo: one press says Remove?, a second removes it; anything else, or 4 seconds, puts it back.
function cross(p) {
  const on = arming === p.id;
  const x = Object.assign(document.createElement('button'), { type: 'button', className: `ph-x${on ? ' armed' : ''}`, textContent: on ? 'Remove?' : '✕' });
  x.setAttribute('aria-label', on ? `Remove photo ${info.shelf.indexOf(p) + 1} for good` : `Remove photo ${info.shelf.indexOf(p) + 1}`);
  x.onclick = async () => {
    clearTimeout(armTimer);
    if (arming !== p.id) {
      disarm();
      arming = p.id;
      const uses = usesOf(p);
      status(uses.length ? `Used for ${uses.join(' and ')}. Press Remove? to delete it.` : 'Press Remove? to delete it.', 'todo');
      armTimer = setTimeout(disarm, 4000);
      x.classList.add('armed');
      x.textContent = 'Remove?';
      x.setAttribute('aria-label', `Remove photo ${info.shelf.indexOf(p) + 1} for good`);
      return;
    }
    arming = '';
    try { changed(await ask('DELETE', `/api/admin/photo/${p.id}`)); status('Photo removed.', 'ok'); }
    catch (err) { status(err.message, 'bad'); drawCellar(); }
  };
  return x;
}

// The ✕ back, in place: the strip isn't redrawn, so a press on another photo's ✕ still lands.
function disarm() {
  clearTimeout(armTimer);
  if (!arming) return;
  const x = $('ph-strip')?.querySelector(`[data-id="${arming}"] .ph-x`);
  arming = '';
  if (x) { x.classList.remove('armed'); x.textContent = '✕'; x.setAttribute('aria-label', x.getAttribute('aria-label').replace(' for good', '')); }
}

// The picked one in view on a narrow strip (sideways only: the page itself never moves).
function showPicked(strip) {
  const el = strip?.querySelector('[aria-pressed="true"]');
  if (!el) return;
  const left = el.getBoundingClientRect().left - strip.getBoundingClientRect().left + strip.scrollLeft;
  if (left < strip.scrollLeft || left + el.offsetWidth > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = Math.max(0, left - 8);
}

// ---- Cellar: the library
function drawCellar() {
  const strip = $('ph-strip');
  if (!strip) return;
  if (arming && !byId(arming)) arming = '';
  const u = used();
  strip.classList.toggle('picking', !!picking);
  strip.replaceChildren(...info.shelf.map((p) => {
    if (picking) {
      const fits = FITS[picking](p);
      return thumb(p, { label: usesOf(p, u), pressed: u[picking] === p.id, dim: !fits, onPress: (q) => setRole(picking, q.id) });
    }
    const t = thumb(p, { label: usesOf(p, u) });
    t.querySelector('.ph-pic').append(cross(p));
    return t;
  }));
  if (!picking && info.shelf.length < MOST) strip.append(addTile());
  // Change: the strip asks for a photo; the row's button says Cancel.
  $('ph-ask').hidden = !picking;
  if (picking) $('ph-ask').textContent = picking === 'phone' ? 'Tap a tall photo for the Gig page.' : 'Tap a photo for Cheers.';
  for (const b of document.querySelectorAll('#ph-roles .ph-change')) {
    const on = b.dataset.role === picking;
    b.textContent = on ? 'Cancel' : 'Change';
    b.setAttribute('aria-pressed', String(on));
    // The Gig page wants a tall photo: with none on the strip there's nothing to change to.
    b.hidden = b.dataset.role === 'phone' && !info.shelf.some(tall);
  }
  // Each place's small preview: what fans see there now.
  const gig = gigPick();
  const pos = `${point.x}% ${point.y}%`;
  for (const li of document.querySelectorAll('#ph-roles li')) {
    const role = li.dataset.role;
    const p = byId(u[role]) || gig;
    const img = li.querySelector('img');
    li.classList.toggle('picking', role === picking);
    li.querySelector('.ph-pv').classList.toggle('none', !p);
    if (!p) { img.removeAttribute('src'); continue; }
    const src = p.small || p.url;
    if (img.getAttribute('src') !== src) img.src = src;
    img.style.objectPosition = p === gig ? pos : '';
  }
  // A small photo (an old upload, or an export for the web): said once, quietly, under the strip.
  $('ph-note').textContent = info.shelf.some(small) ? 'A photo under 2,000 px looks soft on big screens. Full size is sharpest.' : '';
}
async function setRole(role, id) {
  picking = '';
  try { changed(await ask('PUT', '/api/admin/photo-roles', { [role]: id })); status(`${NAMES[role]} photo set.`, 'ok'); }
  catch (err) { status(err.message, 'bad'); drawCellar(); }
}

// One or more photos, sent one at a time, with how far each has got (a full-size photo takes a few seconds).
async function addFiles(files) {
  const list = [...files].filter(Boolean);
  if (!list.length) return;
  for (const [i, file] of list.entries()) {
    if (info.shelf.length >= MOST) return status('Six photos at most. Remove one first.', 'bad');
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { status('Use a JPEG, PNG or WebP photo.', 'bad'); continue; }
    if (file.size > MAX) { status(`That photo is over 25 MB. Export it at quality 90 to 95.`, 'bad'); continue; }
    const which = list.length > 1 ? ` ${i + 1} of ${list.length}` : '';
    try {
      const data = await send(file, (pct) => status(pct < 100 ? `Sending photo${which}… ${pct}%` : `Making its copies${which}…`, 'todo'));
      changed(data);
      status(`Photo saved${which}.`, 'ok');
    } catch (err) { status(`Photo not saved: ${err.message}`, 'bad'); }
  }
}
// XMLHttpRequest, not fetch: it says how much of the photo has gone.
function send(file, progress) {
  return new Promise((ok, fail) => {
    const x = new XMLHttpRequest();
    x.open('POST', '/api/admin/photos');
    x.setRequestHeader('X-Admin', key || '');
    x.setRequestHeader('Content-Type', file.type);
    x.upload.onprogress = (e) => { if (e.lengthComputable) progress(Math.round((e.loaded / e.total) * 100)); };
    x.onload = () => {
      let data = {};
      try { data = JSON.parse(x.responseText); } catch {}
      if (x.status >= 200 && x.status < 300) ok(data); else fail(new Error(data.detail || data.error || x.statusText || 'Not sent'));
    };
    x.onerror = () => fail(new Error('The connection dropped.'));
    progress(0);
    x.send(file);
  });
}
async function ask(method, path, body) {
  const r = await fetch(path, { method, headers: { 'X-Admin': key || '', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.detail || data.error || r.statusText);
  return data;
}

// ---- Plan gig: the gig's photo and its focus point
let point = { x: 50, y: 24 };
let pickId = '';
export function posterNow(was = {}) {
  return { photo: pickId || was?.photo || '', x: point.x, y: point.y };
}
// The gig's photo: a wide one (a tall photo in the laptop's strip would be about 1,700 px wide: soft). The pick, else
// the first wide one, as the pages fall back to.
const wides = () => info.shelf.filter(wide);
const gigPick = () => wides().find((p) => p.id === pickId) || wides()[0] || null;
function drawGig() {
  const box = $('gig-photo');
  if (!box) return;
  const p = gigPick();
  const list = wides();
  const none = !list.length;
  $('gp-say').textContent = none ? 'Add a wide photo in Cellar.' : list.length > 1 ? 'Fans see this first: on the ticket and the poster. Pick one, then tap the face.' : 'Fans see this first: on the ticket and the poster. Tap the face.';
  $('gp-cellar').hidden = !none;
  $('gp-work').hidden = none;
  $('gp-more').hidden = none;
  $('gp-strip').hidden = list.length < 2;
  $('gp-strip').replaceChildren(...list.map((q) => thumb(q, { pressed: p?.id === q.id, onPress: (r) => { if (r.id === p?.id) return; pickId = r.id; drawGig(); keep(); } })));
  showPicked($('gp-strip'));
  $('gp-small').hidden = !(p && small(p));
  if (p && small(p)) $('gp-small').textContent = `This photo is ${n(longOf(p))} px. It will look soft on big screens: send it full size in Cellar.`;
  if (!p) return;
  const pos = `${point.x}% ${point.y}%`;
  for (const img of box.querySelectorAll('.gp-big img, .gp-v img')) {
    const src = img.closest('.gp-big') ? p.url : p.small || p.url;
    if (img.getAttribute('src') !== src) img.src = src;
    if (!img.closest('.gp-big')) img.style.objectPosition = pos;
  }
  $('gp-img').style.aspectRatio = p.w && p.h ? `${p.w} / ${p.h}` : '';
  $('gp-ring').style.left = `${point.x}%`;
  $('gp-ring').style.top = `${point.y}%`;
  $('gp-big').setAttribute('aria-valuetext', `${Math.round(point.x)}% across, ${Math.round(point.y)}% down`);
}
// Saved with the form, as everything in Plan gig is.
let soon;
function keep() {
  read();
  status('Saving…', 'todo');
  clearTimeout(soon);
  soon = setTimeout(() => form.requestSubmit(), 500);
}
function setPoint(x, y) {
  const r1 = (v) => Math.round(Math.min(100, Math.max(0, v)) * 10) / 10;
  point = { x: r1(x), y: r1(y) };
  drawGig();
}
function wireGig() {
  const big = $('gp-big');
  if (!big) return;
  const at = (e) => { const r = $('gp-img').getBoundingClientRect(); setPoint(((e.clientX - r.left) / r.width) * 100, ((e.clientY - r.top) / r.height) * 100); };
  let down = false;
  big.addEventListener('pointerdown', (e) => { down = true; big.setPointerCapture(e.pointerId); big.classList.add('held'); at(e); });
  big.addEventListener('pointermove', (e) => { if (down) at(e); });
  const up = () => { if (!down) return; down = false; big.classList.remove('held'); keep(); };
  big.addEventListener('pointerup', up);
  big.addEventListener('pointercancel', up);
  // The keyboard: the arrows move the point, 2% a press (Shift: 10%).
  big.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 10 : 2;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    setPoint(point.x + d[0], point.y + d[1]);
    keep();
  });
}

// ---- Both pages
function changed(data) {
  info = { ...info, ...data };
  drawCellar();
  drawGig();
  $('mini-photo').style.backgroundImage = `url("${data.photo || '/img/fp-32.jpg'}")`;
  $('preview-frame')?.contentWindow?.location.reload();
}
// From the setup page's first answer, and after each save (the show's poster comes back from the server).
export function photosFrom(first) {
  info = { shelf: first.shelf || [], roles: first.roles || {}, photo: first.photo, photos: first.photos };
  photosShow(first.show);
  drawCellar();
}
export function photosShow(s) {
  if (!s) return;
  if (!down()) { pickId = s.poster?.photo || ''; point = { x: s.poster?.x ?? 50, y: s.poster?.y ?? 24 }; }
  drawGig();
}
const down = () => $('gp-big')?.classList.contains('held');
export function photosStart() {
  const add = addTile();
  if (add) {
    const input = add.querySelector('input');
    input.onchange = () => { const f = [...input.files]; input.value = ''; addFiles(f); };
    const strip = $('ph-strip');
    strip.addEventListener('dragover', (e) => { e.preventDefault(); strip.classList.add('over'); });
    strip.addEventListener('dragleave', () => strip.classList.remove('over'));
    strip.addEventListener('drop', (e) => { e.preventDefault(); strip.classList.remove('over'); addFiles(e.dataTransfer.files); });
    for (const b of document.querySelectorAll('#ph-roles .ph-change')) {
      b.onclick = () => { picking = picking === b.dataset.role ? '' : b.dataset.role; arming = ''; drawCellar(); };
    }
    // Esc leaves Change; a press anywhere but the Remove? button puts the ✕ back.
    $('images-card').addEventListener('keydown', (e) => { if (e.key === 'Escape' && picking) { picking = ''; drawCellar(); } });
    document.addEventListener('pointerdown', (e) => { if (arming && !e.target.closest?.('.ph-x.armed')) disarm(); });
  }
  wireGig();
}
