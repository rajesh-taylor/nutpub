// Now make yours (dg01c), on a demo's stage only: what a visitor wrote on the blank ticket at a demo's end, their night's name
// and its place, stands where the demo's own does on the ticket page. It's kept in this tab and goes with it. It is never
// sent: the page reads it here, before anything is drawn (base.js), and the server only knows the demo's own words.
// A real gig's page never loads this file.
const KEEP = 'nutpub-yours';
export const MOST = 48; // letters, for each: what the ticket holds in two lines
const tidy = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, MOST).trim() : '');
const NAVY = '#1f3350';

export const written = (name, place) => ({ name: tidy(name), place: tidy(place) });
export function keepYours(w) { try { if (w) sessionStorage.setItem(KEEP, JSON.stringify(w)); else sessionStorage.removeItem(KEEP); } catch {} }
export function yoursHere() {
  try { const w = JSON.parse(sessionStorage.getItem(KEEP) || 'null'); const mine = written(w?.name, w?.place); return mine.name ? mine : null; } catch { return null; }
}
// Up to three first letters: what stands for a logo until they have one.
export function letters(name) {
  const words = name.split(' ').filter((w) => /[\p{L}\p{N}]/u.test(w));
  const most = words.length > 1 && /^the$/i.test(words[0]) ? words.slice(1) : words;
  return most.slice(0, 3).map((w) => /[\p{L}\p{N}]/u.exec(w)[0]).join('').toUpperCase() || [...name][0] || '';
}
function logo(name) {
  const c = Object.assign(document.createElement('canvas'), { width: 1080, height: 1080 }); const x = c.getContext('2d');
  x.fillStyle = NAVY; x.fillRect(0, 0, 1080, 1080);
  x.strokeStyle = x.fillStyle = '#efe3c8'; x.lineWidth = 14;
  x.beginPath(); x.arc(540, 540, 464, 0, 7); x.stroke();
  const t = letters(name); const size = [...t].length > 2 ? 430 : [...t].length > 1 ? 540 : 680;
  x.font = `400 ${size}px "Bebas Neue"`; x.textAlign = 'center'; x.textBaseline = 'alphabetic';
  x.fillText(t, 540, 540 + size * 0.35, 800);
  return c.toDataURL('image/png');
}
// The demo's gig, as this visitor's: their name and place, no support act, no line about it. The date, the times, the price
// and every press stay the demo's. was: the demo's own pictures, for its ticket on the last screen.
export async function putOn(info, fresh) {
  if (fresh) keepYours(null); // opened again from the demo's own address: from the start
  const mine = yoursHere();
  info.was = { pictures: info.pictures };
  if (!mine) return null;
  await Promise.race([document.fonts.load('400 60px "Bebas Neue"', mine.name), new Promise((ok) => setTimeout(ok, 1500))]).catch(() => {});
  Object.assign(info.show, { artist: mine.name, venue: mine.place || 'Your place', town: '', postcode: '', support: '', description: '' });
  const url = logo(mine.name);
  info.pictures = { logo: { url, small: url, id: 'yours' } };
  info.colours = { ...info.colours, edge: NAVY, eye: NAVY, ground: NAVY };
  document.body.classList.add('tp-yours'); // no Share, no Add to calendar: the night isn't on sale (try.css)
  return mine;
}

// The picture they keep: the same two phones, their page and their door, square for a message. SAMPLE where the pay buttons
// are, and no date and no price, so nobody takes it for a night on sale. word: the door's own answer (door-words.js).
export async function picture({ name, place, word }) {
  const c = Object.assign(document.createElement('canvas'), { width: 1200, height: 1200 }); const x = c.getContext('2d');
  const table = x.createRadialGradient(600, 660, 0, 600, 660, 900);
  table.addColorStop(0, '#4a3826'); table.addColorStop(0.5, '#33271b'); table.addColorStop(1, '#1c1611');
  x.fillStyle = table; x.fillRect(0, 0, 1200, 1200);
  const [W, H, T] = [440, 908, 90]; const [L, R] = [130, 630];
  const phone = (at, colour) => {
    x.save(); x.shadowColor = 'rgba(0,0,0,.6)'; x.shadowBlur = 70; x.shadowOffsetY = 40;
    x.fillStyle = '#0b0d12'; x.beginPath(); x.roundRect(at, T, W, H, 62); x.fill(); x.restore();
    x.strokeStyle = 'rgba(242,229,202,.28)'; x.lineWidth = 3; x.stroke();
    x.fillStyle = colour; x.beginPath(); x.roundRect(at + 14, T + 14, W - 28, H - 28, 48); x.fill();
  };
  phone(L, '#1c1611'); phone(R, '#236b41');
  // Their page: the logo, the name as big as it goes in three lines at most (a word too long is cut into lines), the place.
  const [left, most] = [L + 38, W - 76];
  const mark = Object.assign(new Image(), { src: logo(name) }); await mark.decode();
  x.save(); x.beginPath(); x.roundRect(left, T + 38, most, most, 16); x.clip(); x.drawImage(mark, left, T + 38, most, most); x.restore();
  const wrap = (size) => {
    x.font = `400 ${size}px "Bebas Neue"`;
    const lines = [''];
    for (const word of name.toUpperCase().split(' ')) {
      const next = `${lines.at(-1)} ${word}`.trim();
      if (x.measureText(next).width <= most) { lines[lines.length - 1] = next; continue; }
      if (lines.at(-1)) lines.push('');
      for (const ch of word) { if (lines.at(-1) && x.measureText(lines.at(-1) + ch).width > most) lines.push(''); lines[lines.length - 1] += ch; }
    }
    return lines;
  };
  const whole = (size) => { x.font = `400 ${size}px "Bebas Neue"`; return name.toUpperCase().split(' ').every((w) => x.measureText(w).width <= most); };
  let size = 76; let lines = wrap(size);
  while (size > 34 && (lines.length > 3 || (!whole(size) && size > 44))) { size -= 2; lines = wrap(size); }
  x.fillStyle = '#efe3c8'; x.textAlign = 'left'; x.font = `400 ${size}px "Bebas Neue"`;
  const top = T + 38 + most + 30;
  lines.forEach((t, i) => x.fillText(t, left, top + size * 0.74 + i * size * 0.94));
  if (place) { let s = 28; do { x.font = `400 ${s}px "IBM Plex Sans"`; s -= 1; } while (s > 18 && x.measureText(place).width > most); x.fillStyle = '#cfc6b4'; x.fillText(place, left, top + lines.length * size * 0.94 + 34, most); }
  x.textAlign = 'center';
  x.strokeStyle = 'rgba(242,229,202,.4)'; x.lineWidth = 2.5; x.beginPath(); x.roundRect(left, T + H - 146, most, 96, 18); x.stroke();
  x.fillStyle = '#efe3c8'; x.font = '400 56px "Bebas Neue"'; x.fillText('SAMPLE', L + W / 2, T + H - 79);
  // Their door: the ring, the tick and the word.
  const [mx, my] = [R + W / 2, T + H / 2 - 70];
  x.strokeStyle = x.fillStyle = '#efe3c8'; x.lineWidth = 15; x.beginPath(); x.arc(mx, my, 88, 0, 7); x.stroke();
  x.lineCap = x.lineJoin = 'round'; x.beginPath(); x.moveTo(mx - 30, my + 6); x.lineTo(mx - 8, my + 32); x.lineTo(mx + 34, my - 32); x.stroke();
  let big = 136; do { x.font = `400 ${big}px "Bebas Neue"`; big -= 4; } while (big > 60 && x.measureText(word.toUpperCase()).width > W - 70);
  x.fillText(word.toUpperCase(), mx, my + 226);
  x.font = '400 44px "Bebas Neue"'; x.fillStyle = 'rgba(242,229,202,.8)'; x.fillText('THENUTPUB.COM', 600, 1110);
  return new Promise((ok, no) => { c.toBlob((b) => (b ? ok(b) : no(new Error('no picture'))), 'image/jpeg', 0.92); });
}
