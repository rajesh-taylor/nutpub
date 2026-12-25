// Now make yours (dg01c, dg01d), on a demo's stage only: what a visitor put on the blank ticket at a demo's end, their
// night's name, its place and a picture, stands where the demo's own does on the ticket page. It's kept in this tab and goes
// with it. It is never sent: the page reads it here, before anything is drawn (base.js), and the server only knows the demo's
// own words.
// A real gig's page never loads this file.
const KEEP = 'nutpub-yours';
export const MOST = 48; // letters, for each: what the ticket holds in two lines
const tidy = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, MOST).trim() : '');
const NAVY = '#1f3350'; const GROUND = '#1c1611';

export const written = (name, place) => ({ name: tidy(name), place: tidy(place) });
export function keepYours(w) { try { if (w) sessionStorage.setItem(KEEP, JSON.stringify(w)); else sessionStorage.removeItem(KEEP); } catch {} }
export function yoursHere() {
  try { const w = JSON.parse(sessionStorage.getItem(KEEP) || 'null'); const mine = written(w?.name, w?.place); return mine.name ? mine : null; } catch { return null; }
}
// ---- The picture (dg01d): a photo or a logo they add, or one of Rajesh's.
const PIC = 'nutpub-yours-pic';
export const picHere = () => { try { return JSON.parse(sessionStorage.getItem(PIC) || 'null'); } catch { return null; } };
export const dropPic = () => { try { sessionStorage.removeItem(PIC); } catch {} };
// Their own picture, made smaller here and kept in this tab. Square is a logo, shown whole; anything else is a photo.
export async function keepPic(file) {
  const im = await createImageBitmap(file);
  const ratio = im.width / im.height;
  // A tab holds about 5 MB: a busy picture that doesn't fit is tried smaller.
  for (const [most, quality] of [[1600, 0.88], [1200, 0.84], [900, 0.8]]) {
    const k = Math.min(1, most / Math.max(im.width, im.height));
    const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(im.width * k)), height: Math.max(1, Math.round(im.height * k)) });
    const x = c.getContext('2d');
    x.fillStyle = GROUND; x.fillRect(0, 0, c.width, c.height); // under a logo with no ground of its own
    x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, c.width, c.height);
    try { sessionStorage.setItem(PIC, JSON.stringify({ url: c.toDataURL('image/jpeg', quality), logo: ratio > 0.9 && ratio < 1.11, tall: ratio <= 0.9 })); return; } catch { /* full */ }
  }
  throw new Error('no room');
}
// One of Rajesh's own, with nobody in it, for whoever has no picture to hand: the mask on Peggy Sue's wall.
const LENT = { url: '/img/lent-mask.jpg', lent: true, tall: true };
export const lend = () => { try { sessionStorage.setItem(PIC, JSON.stringify(LENT)); } catch {} };
// The demo's gig, as this visitor's: their name and place, free, no support act, no line about it.
// was: the demo's own pictures, for its ticket on the last screen. fresh: opened again from the demo's own address.
export async function putOn(info, fresh) {
  if (fresh) { keepYours(null); dropPic(); }
  const mine = yoursHere();
  info.was = { pictures: info.pictures };
  if (!mine) return null;
  Object.assign(info.show, { artist: mine.name, venue: mine.place || 'Your address here', town: '', postcode: '', support: '', description: '' });
  Object.assign(info.show.ticket, { free: true, price: null, fiat: null, locked: false }); // what anybody invited can run now
  info.show.capacity ||= 100;
  const { url, logo } = picHere() || LENT; // never a hole on the finished page
  info.show.poster = { ...info.show.poster, tx: 50, ty: 24 };
  info.pictures = logo ? { logo: { url, small: url, id: 'yours' } } : { phone: { url, small: url, id: 'yours' } };
  info.colours = { ...info.colours, edge: NAVY, eye: NAVY, ground: GROUND };
  document.body.classList.add('tp-yours'); // no Share, no Add to calendar: the night isn't on sale (try.css)
  return mine;
}
