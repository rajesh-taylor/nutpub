// Your ticket's picture: a photo or a logo, one of them. A tall photo goes in the phone's place and a wide one in the
// laptop's; every page shows whichever is there (ticketview.js shotOf). A new one takes the old one's place once it's safely
// in. The server keeps the original untouched and makes sharp copies (server/photo.js).
import { coloursOf, pixelsOf } from '../colour.js';

const MAX = 25 * 1024 * 1024;
export const TYPES = 'image/jpeg,image/png,image/webp';
export const FACE = { phone: ['tx', 'ty'], laptop: ['x', 'y'] };
const isTall = async (file) => {
  const im = new Image();
  im.src = URL.createObjectURL(file);
  try { await im.decode(); return im.naturalHeight > im.naturalWidth; } finally { URL.revokeObjectURL(im.src); }
};
export const mainPhoto = (pictures = {}) => (pictures.phone ? 'phone' : pictures.laptop ? 'laptop' : '');

// XMLHttpRequest, not fetch: it says how much has gone.
const send = (key, name, file, progress) => new Promise((ok, no) => {
  const x = new XMLHttpRequest();
  x.open('PUT', `/api/admin/picture/${name}`);
  x.setRequestHeader('X-Admin', key);
  x.setRequestHeader('Content-Type', file.type);
  x.upload.onprogress = (e) => { if (e.lengthComputable) progress(Math.round((e.loaded / e.total) * 100)); };
  x.onload = () => { let d = {}; try { d = JSON.parse(x.responseText); } catch {} if (x.status === 200) ok(d); else no(new Error(d.detail || 'Not sent. Try again.')); };
  x.onerror = () => no(new Error('No signal. Try again.'));
  x.send(file);
});
const ask = async (key, method, path, data) => {
  const r = await fetch(path, { method, headers: { 'X-Admin': key, 'Content-Type': 'application/json' }, body: data ? JSON.stringify(data) : undefined });
  if (!r.ok) throw new Error('Not saved. Try again.');
  return r.json();
};

// what: 'photo' or 'logo'; also: a second photo beside the one there, its place the other one. Answers { pictures, colours, name }.
export async function putPicture({ key, what, file, also = false, pictures = {}, say = () => {} }) {
  if (!TYPES.split(',').includes(file.type)) throw new Error('Use a JPEG, PNG or WebP.');
  if (file.size > MAX) throw new Error('That picture is over 25 MB.');
  const main = mainPhoto(pictures);
  let name = 'logo';
  if (what === 'photo') {
    const tall = await isTall(file).catch(() => { throw new Error('That picture won’t open. Try another.'); });
    name = also ? (main === 'phone' ? 'laptop' : 'phone') : tall ? 'phone' : 'laptop';
  }
  say('Sending…');
  let got = await send(key, name, file, (p) => say(p < 100 ? `Sending ${p}%` : 'Nearly there…'));
  if (!also) for (const other of ['phone', 'laptop', 'logo']) if (other !== name && got.pictures?.[other]) got = await ask(key, 'DELETE', `/api/admin/picture/${other}`);
  const p = got.pictures;
  // Its colours, for the door phone's edge and the QR (tp09). Without them the pages keep their own cream and brown.
  try {
    const logo = p.logo ? coloursOf(...(await pixelsOf(p.logo)), { logo: true }) : null;
    const photo = p.phone || p.laptop;
    const own = photo ? coloursOf(...(await pixelsOf(photo))) : logo;
    got = await ask(key, 'PUT', '/api/admin/photo-colours', { edge: own.edge, eye: own.eye, ground: logo?.ground || '' });
  } catch {}
  return { pictures: got.pictures || p, colours: got.colours || null, name };
}
