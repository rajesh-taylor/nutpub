// Pictures (tp09, Rajesh 23 Dec): one tall for phones, one wide for laptops, one logo, all on Plan gig. One is enough: each
// page shows the one that fits it best (client/ticketview.js shotOf). A photo is cropped round the face the artist taps; a
// logo is never cropped. The server keeps the original untouched and makes two sharp copies (server/photo.js). Once a
// picture is in, its colours are read here (client/colour.js) for the door phone's edge and the ticket's QR.
import { form, $, status, key, read } from './main.js';
import { coloursOf } from '/js/colour.js';

const MAX = 25 * 1024 * 1024;
const NAMES = ['phone', 'laptop', 'logo'];
const FACES = { phone: ['tx', 'ty'], laptop: ['x', 'y'] }; // each photo's focus point in show.poster, % across and down
let info = { pictures: {}, colours: null }; // /api/show's photo answer
let point = { x: 50, y: 24, tx: 50, ty: 24 };
let wide = ''; // a gig saved before tp09: its pick on the old strip, sent back as it came
const sending = {}; // name: what its box says while a picture is on its way
let arming = ''; // the picture whose ✕ was pressed once (it now says Remove?)
let armTimer;
let held = null; // the photo a finger is on: { name, at: turns a press into a point }
const box = (name) => $('pics')?.querySelector(`[data-pic="${name}"]`);
const n = (v) => Number(v).toLocaleString('en-GB');
const mine = () => document.body.dataset.crew !== 'producer'; // a producer moves the faces; the pictures are the artist's

export function posterNow(was = {}) { return { photo: wide || was?.photo || '', ...point }; }

// ---- The three boxes
function draw() {
  if (!$('pics')) return;
  const has = NAMES.filter((k) => info.pictures?.[k]);
  $('pic-say').textContent = has.some((k) => FACES[k]) ? 'One is enough. Tap the face.' : 'One is enough.';
  for (const name of NAMES) {
    const fig = box(name);
    const p = info.pictures?.[name];
    const view = fig.querySelector('.pic-view');
    const img = view.querySelector('img');
    fig.classList.toggle('empty', !p);
    view.hidden = !p;
    fig.querySelector('.pic-add').hidden = !!p;
    fig.querySelector('.pic-change').hidden = !p || !mine();
    const x = fig.querySelector('.ph-x');
    x.hidden = !p || !mine();
    x.classList.toggle('armed', arming === name);
    x.textContent = arming === name ? 'Remove?' : '✕';
    x.setAttribute('aria-label', arming === name ? `Remove the ${name} picture for good` : `Remove the ${name} picture`);
    const busy = fig.querySelector('.pic-busy');
    busy.hidden = !sending[name];
    busy.textContent = sending[name] || '';
    if (!p) { img.removeAttribute('src'); continue; }
    const src = name === 'laptop' ? p.url : p.small || p.url;
    if (img.getAttribute('src') !== src) img.src = src;
    if (name === 'logo') view.style.background = info.colours?.ground || '';
    else if (held?.name !== name) place(name);
  }
  $('pic-small').textContent = soft();
  $('pic-small').hidden = !$('pic-small').textContent;
}
// The face's ring, and the photo cropped round it: a point 30% down a photo sits 30% down its box (CSS object-position).
function place(name) {
  const [x, y] = FACES[name].map((k) => point[k]);
  const view = box(name).querySelector('.pic-view');
  view.querySelector('img').style.objectPosition = `${x}% ${y}%`;
  Object.assign(view.querySelector('.pic-ring').style, { left: `${x}%`, top: `${y}%` });
  view.setAttribute('aria-valuetext', `${Math.round(x)}% across, ${Math.round(y)}% down`);
}
// A picture too small for where it's shown (an export for the web): said once, quietly.
function soft() {
  const { phone, laptop, logo } = info.pictures || {};
  if (laptop?.w && laptop.w < 2000) return `The laptop picture is ${n(laptop.w)} px wide. It may look soft on a big screen.`;
  if (phone?.w && Math.min(phone.w * 1.3, phone.h) < 1200) return `The phone picture is ${n(phone.w)} px wide. It may look soft.`;
  if (logo?.w && Math.max(logo.w, logo.h) < 600) return `The logo is ${n(logo.w)} px wide. It may look soft.`;
  return '';
}

// ---- The face: a tap, a drag, or the arrow keys. Saved with the form, as everything in Plan gig is.
let soon;
function keep() {
  read();
  status('Saving…', 'todo');
  clearTimeout(soon);
  soon = setTimeout(() => form.requestSubmit(), 500);
}
const pct = (v) => Math.round(Math.min(100, Math.max(0, v)) * 10) / 10;
function setPoint(name, x, y) { const [kx, ky] = FACES[name]; point = { ...point, [kx]: pct(x), [ky]: pct(y) }; }
function wireFace(name) {
  const view = box(name).querySelector('.pic-view');
  const img = view.querySelector('img');
  const ring = view.querySelector('.pic-ring');
  // The crop as it stands when the finger lands holds still until it lifts: the ring follows the finger, then the photo
  // moves to its new crop.
  const grip = () => {
    const r = view.getBoundingClientRect();
    const [w, h] = [img.naturalWidth || r.width, img.naturalHeight || r.height];
    const k = Math.max(r.width / w, r.height / h);
    const [px, py] = FACES[name].map((f) => point[f] / 100);
    const [left, top] = [(r.width - w * k) * px, (r.height - h * k) * py];
    return (e) => {
      const [dx, dy] = [Math.min(r.width, Math.max(0, e.clientX - r.left)), Math.min(r.height, Math.max(0, e.clientY - r.top))];
      Object.assign(ring.style, { left: `${dx}px`, top: `${dy}px` });
      setPoint(name, ((dx - left) / (w * k)) * 100, ((dy - top) / (h * k)) * 100);
    };
  };
  view.addEventListener('pointerdown', (e) => { if (!info.pictures?.[name]) return; held = { name, at: grip() }; view.setPointerCapture(e.pointerId); view.classList.add('held'); held.at(e); });
  view.addEventListener('pointermove', (e) => { if (held?.name === name) held.at(e); });
  const up = () => { if (held?.name !== name) return; held = null; view.classList.remove('held'); place(name); keep(); };
  view.addEventListener('pointerup', up);
  view.addEventListener('pointercancel', up);
  // The keyboard: the arrows move the point, 2% a press (Shift: 10%).
  view.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 10 : 2;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    const [x, y] = FACES[name].map((k) => point[k]);
    setPoint(name, x + d[0], y + d[1]);
    place(name);
    keep();
  });
}

// ---- A picture in, or out
async function add(name, file) {
  if (!file) return;
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return status('Use a JPEG, PNG or WebP.', 'bad');
  if (file.size > MAX) return status('That picture is over 25 MB. Export it at quality 90 to 95.', 'bad');
  const say = (t) => { sending[name] = t; draw(); };
  try {
    const data = await send(name, file, (p) => say(p < 100 ? `Sending ${p}%` : 'Nearly there…'));
    if (FACES[name]) { setPoint(name, 50, 24); keep(); } // a new photo, a new face
    delete sending[name];
    await changed(data);
    status('Picture saved.', 'ok');
  } catch (err) { delete sending[name]; status(`Picture not saved: ${err.message}`, 'bad'); draw(); }
}
// XMLHttpRequest, not fetch: it says how much of the picture has gone.
function send(name, file, progress) {
  return new Promise((ok, fail) => {
    const x = new XMLHttpRequest();
    x.open('PUT', `/api/admin/picture/${name}`);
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
// The ✕: one press says Remove?, a second removes it; anything else, or 4 seconds, puts it back.
function disarm() { clearTimeout(armTimer); if (arming) { arming = ''; draw(); } }
async function cross(name) {
  clearTimeout(armTimer);
  if (arming !== name) { arming = name; armTimer = setTimeout(disarm, 4000); return draw(); }
  arming = '';
  try { await changed(await ask('DELETE', `/api/admin/picture/${name}`)); status('Picture removed.', 'ok'); } catch (err) { status(err.message, 'bad'); draw(); }
}

// ---- The colours, read from a 48-pixel copy: the photo's strongest (the phone's, else the laptop's, else the logo's), and
// a logo's own ground.
async function pixels(p) {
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
async function readColours() {
  const { phone, laptop, logo } = info.pictures || {};
  if (!mine() || !(phone || laptop || logo)) return;
  const ofLogo = logo ? coloursOf(...(await pixels(logo)), { logo: true }) : null;
  const photo = phone || laptop;
  const main = photo ? coloursOf(...(await pixels(photo))) : ofLogo;
  info = { ...info, ...(await ask('PUT', '/api/admin/photo-colours', { edge: main.edge, eye: main.eye, ground: ofLogo?.ground || '' })) };
}

async function changed(data) {
  info = { ...info, ...data };
  draw();
  await readColours().catch(() => {}); // without them: the page's own cream and brown
  draw();
  $('mini-photo').style.backgroundImage = `url("${info.photo || '/img/fp-32.jpg'}")`;
  $('preview-frame')?.contentWindow?.location.reload();
}
// From the setup page's first answer, and after each save (the show's poster comes back from the server).
export function photosFrom(first) {
  info = { pictures: first.pictures || {}, colours: first.colours || null, photo: first.photo };
  photosShow(first.show);
  if (!info.colours && document.body.dataset.room === 'night') readColours().then(draw, () => {}); // pictures from before tp09
}
export function photosShow(s) {
  if (!s) return;
  if (!held) { wide = s.poster?.photo || ''; point = { x: s.poster?.x ?? 50, y: s.poster?.y ?? 24, tx: s.poster?.tx ?? 50, ty: s.poster?.ty ?? 24 }; }
  draw();
}
export function photosStart() {
  if (!$('pics')) return;
  for (const name of NAMES) {
    const fig = box(name);
    const input = fig.querySelector('input[type="file"]');
    input.onchange = () => { const f = input.files[0]; input.value = ''; add(name, f); };
    fig.addEventListener('dragover', (e) => { e.preventDefault(); if (mine()) fig.classList.add('over'); });
    fig.addEventListener('dragleave', () => fig.classList.remove('over'));
    fig.addEventListener('drop', (e) => { e.preventDefault(); fig.classList.remove('over'); if (mine()) add(name, e.dataTransfer.files[0]); });
    fig.querySelector('.ph-x').onclick = () => cross(name);
    if (FACES[name]) wireFace(name);
  }
  document.addEventListener('pointerdown', (e) => { if (arming && !e.target.closest?.('.ph-x.armed')) disarm(); });
}
