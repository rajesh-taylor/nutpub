// A photo with nothing in it but the picture (photo.js): what fans get when Cloudflare's copies couldn't be made. The
// camera's notes go (where it was taken, when, with what, by whom), and so does anything after the picture's end, where
// phones keep a second picture with notes of its own. The picture's own data is copied as it is, so nothing is lost or
// softened. Two things stay: the colour profile, and which way up it is, as a note with only that in it.
// JPEG, PNG and WebP. A file that doesn't read as one gives null, and nothing is sent.
const ascii = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
const join = (parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
const viewOf = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

// Which way up (1 to 8) an Exif note says; 1 when it says nothing that can be read. t: the note from its byte order on.
function wayUp(t) {
  if (t.length < 14) return 1;
  const v = viewOf(t);
  const le = ascii(t, 0, 2) === 'II';
  if ((!le && ascii(t, 0, 2) !== 'MM') || v.getUint16(2, le) !== 42) return 1;
  const at = v.getUint32(4, le);
  if (at + 2 > t.length) return 1;
  for (let i = 0, n = v.getUint16(at, le); i < n && at + 14 + i * 12 <= t.length; i += 1) {
    const e = at + 2 + i * 12;
    if (v.getUint16(e, le) === 0x0112) { const o = v.getUint16(e + 8, le); return o >= 1 && o <= 8 ? o : 1; }
  }
  return 1;
}
// An Exif note that says only which way up.
const onlyWayUp = (o) => Uint8Array.of(0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, o, 0, 0, 0, 0, 0, 0);
const EXIF = Uint8Array.of(0x45, 0x78, 0x69, 0x66, 0, 0); // "Exif", then two empty bytes

function jpeg(b) {
  const v = viewOf(b);
  const out = [];
  let way = 1, at = 2, drawn = false;
  while (at + 4 <= b.length) {
    if (b[at] !== 0xff) return null;
    const m = b[at + 1];
    if (m === 0xff) { at += 1; continue; } // padding
    if (m === 0xd9) break; // the picture's end
    const end = at + 2 + v.getUint16(at + 2);
    if (end < at + 4 || end > b.length) return null;
    const app = m >= 0xe0 && m <= 0xef;
    if (m === 0xe1 && way === 1 && ascii(b, at + 4, 4) === 'Exif') way = wayUp(b.subarray(at + 10, end));
    // Of the notes (APP0 to APP15, comments): the plain JFIF header, the colour profile and Adobe's colour note stay.
    const stays = m === 0xe0 ? ascii(b, at + 4, 5) === 'JFIF\0' : m === 0xe2 ? ascii(b, at + 4, 12) === 'ICC_PROFILE\0' : m === 0xee ? ascii(b, at + 4, 5) === 'Adobe' : !app && m !== 0xfe;
    if (stays) out.push(b.subarray(at, end));
    at = end;
    if (m !== 0xda) continue;
    drawn = true; // the picture itself, to the next marker that isn't part of it
    for (at = b.indexOf(0xff, at); at >= 0 && at + 1 < b.length && (b[at + 1] === 0 || (b[at + 1] >= 0xd0 && b[at + 1] <= 0xd7)); at = b.indexOf(0xff, at + 2));
    if (at < 0 || at + 1 >= b.length) at = b.length; // cut short
    out.push(b.subarray(end, at));
  }
  if (!drawn) return null;
  const tiff = onlyWayUp(way);
  const note = way === 1 ? [] : [Uint8Array.of(0xff, 0xe1, 0, 2 + EXIF.length + tiff.length), EXIF, tiff];
  const jfif = out[0]?.[1] === 0xe0 ? [out.shift()] : []; // JFIF goes first
  return join([Uint8Array.of(0xff, 0xd8), ...jfif, ...note, ...out, Uint8Array.of(0xff, 0xd9)]);
}

const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const PNG = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'cICP', 'mDCV', 'cLLI', 'sBIT', 'pHYs', 'bKGD', 'acTL', 'fcTL', 'fdAT']);
function png(b) {
  const v = viewOf(b);
  const out = [b.subarray(0, 8)];
  let way = 1, ended = false;
  for (let at = 8; at + 12 <= b.length && !ended;) {
    const end = at + 12 + v.getUint32(at);
    const name = ascii(b, at + 4, 4);
    if (end > b.length) return null;
    if (name === 'eXIf') way = wayUp(b.subarray(at + 8, end - 4));
    if (PNG.has(name)) out.push(b.subarray(at, end));
    ended = name === 'IEND';
    at = end;
  }
  if (!ended || ascii(out[1], 4, 4) !== 'IHDR') return null;
  if (way !== 1) {
    const note = join([new Uint8Array(4), Uint8Array.from('eXIf', (x) => x.charCodeAt(0)), onlyWayUp(way), new Uint8Array(4)]);
    viewOf(note).setUint32(0, note.length - 12);
    viewOf(note).setUint32(note.length - 4, crc(note.subarray(4, note.length - 4)));
    out.splice(2, 0, note);
  }
  return join(out);
}

const WEBP = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF', 'ICCP']);
function webp(b) {
  const v = viewOf(b);
  const stop = Math.min(b.length, 8 + v.getUint32(4, true));
  const out = [];
  let way = 1, head = null, drawn = false;
  for (let at = 12; at + 8 <= stop;) {
    const name = ascii(b, at, 4), size = v.getUint32(at + 4, true);
    const end = at + 8 + size + (size % 2);
    if (at + 8 + size > stop) return null;
    if (name === 'EXIF') { const t = b.subarray(at + 8, at + 8 + size); way = wayUp(ascii(t, 0, 4) === 'Exif' ? t.subarray(6) : t); }
    if (WEBP.has(name)) out.push(name === 'VP8X' ? (head = b.slice(at, end)) : b.subarray(at, Math.min(end, stop)));
    if (['VP8 ', 'VP8L', 'ANMF'].includes(name)) drawn = true;
    at = end;
  }
  if (!drawn) return null;
  if (head) {
    head[8] &= ~0x0c; // no Exif, no XMP
    if (way !== 1) { head[8] |= 0x08; const t = onlyWayUp(way); out.push(Uint8Array.of(0x45, 0x58, 0x49, 0x46, t.length, 0, 0, 0), t); }
  }
  const all = join([b.subarray(0, 12), ...out]);
  viewOf(all).setUint32(4, all.length - 8, true);
  return all;
}

export function plainPhoto(bytes, type) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  try { return { 'image/jpeg': jpeg, 'image/png': png, 'image/webp': webp }[type]?.(b) ?? null; } catch { return null; }
}
