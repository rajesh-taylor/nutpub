// Now make yours (dg01c, dg01d), on a demo's stage only: what a visitor put on the blank ticket at a demo's end, their
// night's name, its place and a picture, stands where the demo's own does on the ticket page. It's kept in this tab and goes
// with it. It is never sent: the page reads it here, before anything is drawn (base.js), and the server only knows the demo's
// own words.
// A real gig's page never loads this file.
const KEEP = 'nutpub-yours';
export const MOST = 48; // letters, for each: what the ticket holds in two lines
const tidy = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, MOST).trim() : '');
const NAVY = '#1f3350'; const GROUND = '#1c1611';

// The two prices on Longy's blank ticket (dg01e2), in whole pounds, three figures at most; '' when there's none.
export const pound = (s) => String(s ?? '').replace(/\D/g, '').replace(/^0+/, '').slice(0, 3);
export const written = (name, place, room, home) => ({ name: tidy(name), place: tidy(place), room: pound(room), home: pound(home) });
export function keepYours(w) { try { if (w) sessionStorage.setItem(KEEP, JSON.stringify(w)); else sessionStorage.removeItem(KEEP); } catch {} }
export function yoursHere() {
  try { const w = JSON.parse(sessionStorage.getItem(KEEP) || 'null'); const mine = written(w?.name, w?.place, w?.room, w?.home); return mine.name ? mine : null; } catch { return null; }
}
export const forget = () => { keepYours(null); dropPic(); };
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
    try { sessionStorage.setItem(PIC, JSON.stringify({ url: c.toDataURL('image/jpeg', quality), logo: ratio > 0.9 && ratio < 1.11, tall: ratio <= 0.9, ratio })); return; } catch { /* full */ }
  }
  throw new Error('no room');
}
// One of Rajesh's own, for whoever has no picture to hand. Never the same one on two demos (his, 26 Dec): a new one goes in here
// under its demo's name, tall if it's taller than it's wide. look: a class of its own in try.css, if it needs placing.
const MASK = { url: '/img/lent-mask.jpg', lent: true, tall: true, look: 'pt-mask' }; // the mask on Peggy Sue's wall
const LENT = { ficklepickle: MASK };
const lentFor = (demo) => LENT[demo] || MASK; // the mask stands in until the others have their own
export const lend = (demo) => { try { sessionStorage.setItem(PIC, JSON.stringify(lentFor(demo))); } catch {} };
// The demo's gig as this visitor's, in the phones on the last screen: their name and place, no support act, no line about it.
// Free, unless the demo sells both tickets (Longy at The Fickle Pickle): then the prices they wrote, in sats at the demo's own
// pound, worked out here. No price for home: a night in a room only. Neither: free, as the others are.
export function putOn(info) {
  const mine = yoursHere();
  if (!mine) return null;
  const { ticket, stream, online } = info.show;
  const both = stream?.mode === 'ticket' && ticket?.fiat > 0;
  const minute = stream?.mode === 'pay' && !ticket?.on; // Frankie's (dg01f): online only, their own sats a minute, or free
  const priced = (t, fiat) => Object.assign(t, { fiat: Number(fiat), price: Math.round(Number(fiat) * (t.price / t.fiat)) });
  const room = both && mine.room;
  if (room) priced(ticket, room);
  if (room && mine.home) priced(online, mine.home);
  else if (minute) Object.assign(stream, mine.home ? { perMinute: Number(mine.home) } : { mode: 'free', perMinute: null });
  else if (stream) stream.mode = 'off';
  Object.assign(info.show, { artist: mine.name, venue: mine.place || 'Your address here', town: '', postcode: '', support: '', description: '' });
  if (!room && !minute) Object.assign(ticket, { free: true, price: null, fiat: null, locked: false }); // what anybody invited can run now
  info.show.capacity ||= 100;
  const { url, logo } = picHere() || lentFor(info.demo); // never a hole on the finished page
  info.show.poster = { ...info.show.poster, tx: 50, ty: 24 };
  info.pictures = logo ? { logo: { url, small: url, id: 'yours' } } : { phone: { url, small: url, id: 'yours' } };
  info.colours = { ...info.colours, edge: NAVY, eye: NAVY, ground: GROUND };
  document.body.classList.add('tp-yours'); // no Share, no Add to calendar: the night isn't on sale (try.css)
  return mine;
}
