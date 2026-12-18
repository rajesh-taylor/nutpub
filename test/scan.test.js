// The door phone's own scanner (client/scan.js, wn14a): jsQR (Apache-2.0) reads a ticket's door QR as the fan's phone
// draws it (digits at level M, wn14c-test, with the icons' box over the middle), bright and as a dim, low-contrast camera picture in a dark room; and the
// door tells a ticket from an old ticket page, the gig's buy code and anything else. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { readDoorQr } from '../client/scan.js';
import { proofDigits, digitsProof, proofIn } from '../server/doorqr.js';
import { ticketFrom, makeGigKey, signBlind, unblind, doorProof } from '../server/blind.js';
import { stepAt } from '../server/totp.js';

// A QR drawn as pixels: `px` a module, a 4-module quiet zone, dark and light as grey levels.
function picture(text, { px = 6, dark = 20, light = 240, level = 'M' } = {}) {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: level });
  const n = modules.size + 8;
  const w = n * px;
  const data = new Uint8ClampedArray(w * w * 4);
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
    const mx = Math.floor(x / px) - 4; const my = Math.floor(y / px) - 4;
    const on = mx >= 0 && my >= 0 && mx < modules.size && my < modules.size && modules.get(my, mx);
    const box = Math.abs(mx + .5 - modules.size / 2) < modules.size * .2 && Math.abs(my + .5 - modules.size / 2) < modules.size * .075; // qr.js's icons, at worst all light
    const v = on && !box ? dark : light;
    data.set([v, v, Math.max(0, v - 10), 255], (y * w + x) * 4);
  }
  return { data, w };
}

test('jsQR reads a ticket’s door QR, bright and dim, and the door finds its proof', async () => {
  const gig = makeGigKey();
  const t = await ticketFrom(crypto.getRandomValues(new Uint8Array(32)));
  const proof = doorProof(t, unblind(t, signBlind(t.B_, gig), gig.pub), stepAt(Date.now()));
  const text = `https://k3f9x2.thenutpub.com/door.html#d=${proofDigits(proof)}`;
  assert.equal(QRCode.create(text, { errorCorrectionLevel: 'M' }).modules.size, 57); // it was 77 as letters at Q
  for (const look of [{}, { dark: 40, light: 95 }, { px: 3 }]) { // the screen; a dark room's dim picture; further away
    const { data, w } = picture(text, look);
    const got = jsQR(data, w, w, { inversionAttempts: 'dontInvert' });
    assert.ok(got, JSON.stringify(look));
    assert.deepEqual(readDoorQr(got.data), { kind: 'ticket', proof });
  }
});

test('the door tells a ticket from an old ticket page, the buy code, its own joining code and anything else', () => {
  assert.equal(readDoorQr(`https://k3f9x2.thenutpub.com/door.html#k=${'a'.repeat(32)}`).kind, 'join');
  assert.equal(readDoorQr('https://k3f9x2.thenutpub.com/door.html#t=abc').kind, 'old');
  assert.equal(readDoorQr('https://k3f9x2.thenutpub.com/ticket').kind, 'buy');
  assert.equal(readDoorQr('https://example.com/').kind, 'other');
  assert.equal(readDoorQr('not a link').kind, 'other');
});

test('the proof as digits comes back the same, and only a whole proof does', () => {
  for (const fill of [(i) => i * 7 % 256, () => 0, () => 255, (i) => (i < 40 ? 0 : 9)]) { // zeros in front are kept
    const proof = Buffer.from(Uint8Array.from({ length: 166 }, (_, i) => fill(i))).toString('base64url');
    assert.match(proofDigits(proof), /^\d{400}$/);
    assert.equal(digitsProof(proofDigits(proof)), proof);
  }
  for (const bad of ['', null, '12', '1'.repeat(399), '1'.repeat(401), '9'.repeat(400), `${'1'.repeat(399)}x`]) assert.equal(digitsProof(bad), null);
  assert.equal(proofIn(new URLSearchParams('b=abc')), 'abc'); // a ticket page opened before the change
  assert.equal(proofIn(new URLSearchParams('d=12')), null);
});
