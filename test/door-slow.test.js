// A door phone with no signal waits up to 4 seconds for the site before it checks the ticket itself (session mo36a: the
// first scan of Rajesh's door run said Try again). The QR is judged by when it was held up, never by when the wait ended.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ticketFrom, signBlind, unblind, doorProof, makeGigKey } from '../server/blind.js';
import { stepAt, STEP } from '../server/totp.js';
import { doorPhone } from '../client/door-phone.js';

const T0 = Math.floor(Date.UTC(2026, 11, 22, 18) / (STEP * 1000)) * STEP * 1000;
const gig = makeGigKey();
async function qr(step) {
  const t = await ticketFrom(crypto.getRandomValues(new Uint8Array(32)));
  return doorProof(t, unblind(t, signBlind(t.B_, gig), gig.pub), step);
}
function phone({ waits }) {
  const kept = new Map();
  const s = { clock: T0 };
  s.p = doorPhone({ host: 'k3f9x2.thenutpub.com', now: () => s.clock,
    store: { get: (k) => kept.get(k) ?? null, set: (k, v) => { if (v == null) kept.delete(k); else kept.set(k, String(v)); }, keys: () => [...kept.keys()] },
    fetch: async () => { s.clock += waits; throw new DOMException('timed out', 'TimeoutError'); } });
  s.p.setGig('k3f9x2.thenutpub.com 2026-12-22');
  s.p.setOpen('a'.repeat(64));
  return s;
}

test('a QR good when it was held up is let in, however long the site took not to answer', async () => {
  const s = phone({ waits: 4000 });
  s.clock = T0 + (STEP - 1) * 1000; // the QR's last second but one of a step, showing the step before
  const at = s.clock;
  const [said] = await s.p.scan(await qr(stepAt(at) - 1));
  assert.equal(said, 'in');
  assert.equal(s.p.queue[0].at, at, 'kept at the moment it was scanned');
});

test('an old QR still says Try again, with or without the wait', async () => {
  for (const waits of [0, 4000]) {
    const s = phone({ waits });
    assert.equal((await s.p.scan(await qr(stepAt(T0) - 2)))[0], 'retry');
    assert.equal(s.p.queue.length, 0);
  }
});
