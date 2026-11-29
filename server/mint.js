// Which mint this request's stage uses (session 72). Longy's stage and the practice and demo stages: the Worker's own
// MINT_URL (the public test mint, the TEST banner on every page). An invited artist's stage made with real sats: the
// mint its invite named (REAL_MINT_URL when it was made), kept in the stage itself (stage.js), so a later change to
// REAL_MINT_URL never moves a stage's coins to another mint. Read per request through the stage (db.js), never a
// module setting: two stages can share one Worker.
import { stageDb } from './db.js';
import { MINT_URL, MINT_TEST, DLEQ_OFF } from './config.js';

export const mintUrl = () => stageDb()?.mint || MINT_URL;
// A stage with a mint of its own is on real sats: no TEST banner, Send to my Lightning wallet on.
export const mintTest = () => (stageDb()?.mint ? false : MINT_TEST);
// Every coin's DLEQ proof checked at the 402 (gate.js). Off only with DLEQ=0 on a test-mint stage.
export const dleqOn = () => !(mintTest() && DLEQ_OFF);
