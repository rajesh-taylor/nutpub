// Fans never get a photo with the camera's notes in it (where it was taken, when, with what), even when Cloudflare's copies
// couldn't be made (server/photo-plain.js): JPEG, PNG and WebP, the picture's own data untouched, still the right way up.
// Run: npm test
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { plainPhoto } from '../server/photo-plain.js';
import { kit, people, PEOPLE as P } from './stage-kit.js';

// A real picture of each kind, 24 × 16, made in a browser.
const PLAIN = Object.fromEntries(Object.entries({
  'image/jpeg': '/9j/4AAQSkZJRgABAQAAAQABAAD/4gHYSUNDX1BST0ZJTEUAAQEAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADb/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAQABgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFgEBAQEAAAAAAAAAAAAAAAAABgQF/8QAIhEAAQIEBwEAAAAAAAAAAAAAEQASAQUGQRMUFSIjUWEx/9oADAMBAAIRAxEAPwAlgSzKZZ5u1rTc/R5DpMadp3RMTke8WAB9j2gDLSZf/9k=',
  'image/png': 'iVBORw0KGgoAAAANSUhEUgAAABgAAAAQCAYAAAAMJL+VAAAAQUlEQVR4AezRwQkAMAgDwOBKGaoz2ZncyW5gHqX0EyE/UbgEs3pKkX2TwOPxAwlsIk2Ue2GKvCAW3IEAAkz0n+gAAAD//3VSbYgAAAAGSURBVAMAf5pEuVMSZ6sAAAAASUVORK5CYII=',
  'image/webp': 'UklGRjACAABXRUJQVlA4WAoAAAAgAAAAFwAADwAASUNDUMgBAAAAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADZWUDggQgAAAPACAJ0BKhgAEAA+bSqRRaQioZgEAEAGxKALsugACBsAAP7qG/aXYt//aXN/8bxGJWk0//Owf/OA/+cB/K02CAAAAA==',
}).map(([t, b]) => [t, Buffer.from(b, 'base64')]));
const u32 = (n, le) => { const b = Buffer.alloc(4); if (le) b.writeUInt32LE(n); else b.writeUInt32BE(n); return b; };
const SECRET = 'GPS 51.5412N 0.7110E Canon EOS R5 0123456789';
// An Exif note as a camera writes one: which way up, and more after it. le: Intel's byte order, as phones differ.
const exif = (way, le = false) => {
  const n16 = (n) => (le ? [n & 255, n >> 8] : [n >> 8, n & 255]);
  return Buffer.concat([Buffer.from(le ? 'II' : 'MM'), Buffer.from(n16(42)), u32(8, le), Buffer.from(n16(2)),
    Buffer.from([...n16(0x010f), ...n16(2)]), u32(SECRET.length, le), u32(38, le),
    Buffer.from([...n16(0x0112), ...n16(3)]), u32(1, le), Buffer.from([...n16(way), 0, 0]), u32(0, le), Buffer.from(SECRET)]);
};
const app = (m, data) => Buffer.concat([Buffer.from([0xff, m, (data.length + 2) >> 8, (data.length + 2) & 255]), data]);
const chunk = (name, data) => Buffer.concat([u32(data.length), Buffer.from(name), data, u32(0)]);
const riff = (name, data) => Buffer.concat([Buffer.from(name), u32(data.length, true), data, Buffer.alloc(data.length % 2)]);
const XMP = Buffer.from(`<x:xmpmeta exif:GPSLatitude="51,32.4N">${SECRET}</x:xmpmeta>`);
const ICC = Buffer.concat([Buffer.from('ICC_PROFILE\0\x01\x01'), Buffer.alloc(40, 5)]);
const withNotes = {
  'image/jpeg': (way, le) => { const p = PLAIN['image/jpeg'];
    return Buffer.concat([p.subarray(0, 2), app(0xe1, Buffer.concat([Buffer.from('Exif\0\0'), exif(way, le)])), app(0xe1, Buffer.concat([Buffer.from('http://ns.adobe.com/xap/1.0/\0'), XMP])),
      app(0xe2, ICC), app(0xe2, Buffer.from(`MPF\0${SECRET}`)), app(0xed, Buffer.from(`Photoshop 3.0\0${SECRET}`)), app(0xfe, Buffer.from(SECRET)), p.subarray(2),
      p.subarray(0, 2), app(0xe1, Buffer.concat([Buffer.from('Exif\0\0'), exif(1)])), p.subarray(2)]); }, // and a phone's second picture after the first
  'image/png': (way, le) => { const p = PLAIN['image/png'];
    return Buffer.concat([p.subarray(0, 33), chunk('eXIf', exif(way, le)), chunk('tEXt', Buffer.from(`Comment\0${SECRET}`)), chunk('iTXt', XMP), p.subarray(33), Buffer.from(SECRET)]); },
  'image/webp': (way, le) => { const p = PLAIN['image/webp'];
    const all = Buffer.concat([p.subarray(0, 12), riff('VP8X', Buffer.from([0x0c, 0, 0, 0, 23, 0, 0, 15, 0, 0])), p.subarray(12), riff('EXIF', exif(way, le)), riff('XMP ', XMP), Buffer.from(SECRET)]);
    all.writeUInt32LE(all.length - 8 - SECRET.length, 4); return all; },
};
const clean = (b, what) => { const t = Buffer.from(b).toString('latin1'); for (const s of ['GPS', '51', 'Canon', '0123456789', 'xmp', 'Photoshop', 'MPF']) assert.ok(!t.includes(s), `${what}: ${s}`); };
const wayOf = (b) => { const at = Buffer.from(b).indexOf(Buffer.from([0x4d, 0x4d, 0, 42])); return at < 0 ? 1 : b[at + 19]; };

for (const type of Object.keys(PLAIN)) {
  test(`${type}: the notes go, the picture stays, byte for byte, and still the right way up`, () => {
    for (const way of [1, 3, 6, 8]) for (const le of [false, true]) {
      const full = withNotes[type](way, le);
      assert.ok(full.includes('GPS'));
      const out = plainPhoto(full, type);
      clean(out, `${type} ${way}`);
      assert.equal(wayOf(out), way);
      assert.ok(Buffer.from(out).length <= PLAIN[type].length + ICC.length + 80);
    }
    const again = plainPhoto(PLAIN[type], type); // one with no notes: the same file
    assert.deepEqual(Buffer.from(again), PLAIN[type]);
  });
  test(`${type}: cut short or changed anywhere, it says nothing of the camera, or isn’t sent`, () => {
    const full = withNotes[type](6);
    for (let i = 0; i < full.length; i += 1) { const out = plainPhoto(full.subarray(0, i), type); if (out) clean(out, `cut at ${i}`); }
    let seed = 7; const some = (n) => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed % n; };
    for (let i = 0; i < 3000; i += 1) { const b = Buffer.from(full); b[some(b.length)] = some(256); plainPhoto(b, type); } // never throws, never hangs
  });
}
test('the picture’s own data and its colour profile are untouched in a JPEG', () => {
  const p = PLAIN['image/jpeg']; const out = Buffer.from(plainPhoto(withNotes['image/jpeg'](6), 'image/jpeg'));
  const scan = p.subarray(p.indexOf(Buffer.from([0xff, 0xda])));
  assert.ok(out.includes(scan)); assert.ok(out.includes(ICC)); assert.deepEqual(out.subarray(-2), Buffer.from([0xff, 0xd9]));
});
test('anything else isn’t sent at all', () => {
  for (const [b, t] of [[Buffer.from('hello'), 'image/jpeg'], [Buffer.alloc(0), 'image/png'], [PLAIN['image/png'], 'image/gif'], [PLAIN['image/jpeg'], undefined]]) assert.equal(plainPhoto(b, t), null);
});

let k;
beforeEach(() => { k = kit(); console.log = () => {}; });
test('uploaded with no copies made: fans get the picture without the notes, the artist’s original is kept whole', async () => {
  await k.on(() => people());
  for (const type of Object.keys(PLAIN)) {
    const full = withNotes[type](6);
    assert.equal((await k.call('PUT', '/api/admin/picture/phone', { ...P.artist, 'Content-Type': type }, new Uint8Array(full))).status, 200);
    for (const path of ['/api/show/photo/phone', '/api/show/photo/phone/small']) {
      const r = await k.raw('GET', path);
      assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), type);
      clean(new Uint8Array(await r.arrayBuffer()), path);
    }
    assert.deepEqual(Buffer.from(k.photos.get('k3f9x2:photo-phone')), full);
  }
  const odd = new Uint8Array(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff]), Buffer.from(SECRET)]));
  await k.call('PUT', '/api/admin/picture/phone', { ...P.artist, 'Content-Type': 'image/jpeg' }, odd);
  assert.equal((await k.raw('GET', '/api/show/photo/phone')).status, 404); // can't be read: not sent
});
