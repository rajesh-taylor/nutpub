// The door phone with no signal (wn14 Part B): what it can check alone. A ticket's QR is fresh (its own key signed this
// 10-second step) and isn't on this phone's own list yet; tonight's gig's signature needs the server's half, so that
// waits: each scan is kept with an id of its own, sent once when the signal's back, and checked then (server/door-late.js,
// /api/door/late). Loaded as soon as the door opens, so it's here before the signal goes.
import { readProof, freshProof, demoProof } from '../server/blind.js';
import { stepAt } from '../server/totp.js';

// null: a fresh door QR; else the answer's name in door-words.js.
export function checkAlone(proof, at) {
  const p = readProof(proof);
  if (!p) return 'nope';
  if (freshProof(p, stepAt(at))) return null;
  return demoProof(p) ? 'demo' : 'retry'; // a Demo ticket's phone signs with a mark of its own (fr01), whatever gig it's for
}
