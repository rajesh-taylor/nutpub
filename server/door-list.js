// The door's own list (session 39, wn14): who came in, who went out and back, each written in one statement, so two phones at
// once can't both let one ticket in or both take the last place. door.js and door-late.js ask; the rules are in rules.js.
import { one, run } from './db.js';
import { stepAt } from './totp.js';
import { readProof, checkProof } from './blind.js';
import { oldGigs, ukDate } from './shows.js';
import { now, randomHex, str } from './http.js';
import { gigKey } from './tickets.js';
import { scanAnswer, dayToCome } from './rules.js';

// Inside now (wn14 Part B): everyone let in, less one for each Out the door pressed, and one more for each back in. A count
// only: an Out never says whose ticket. An Out with nobody inside, or a back in with nobody out, changes nothing, but it's
// kept all the same ('out-none', 'back-none'): the same press sent again, once the room has changed, still changes nothing.
// 'out-kept': an Out whose Undo came after somebody had come back in by it; it counts as the Out it was.
const CAME = '(SELECT COUNT(*) FROM door_in)';
const INSIDE = `(${CAME} - MAX(0, (SELECT COALESCE(SUM(CASE kind WHEN 'out' THEN 1 WHEN 'out-kept' THEN 1 WHEN 'back' THEN -1 ELSE 0 END), 0) FROM door_log)))`;
export const counts = () => one(`SELECT ${INSIDE} AS inside, ${CAME} AS came, (SELECT COUNT(*) FROM tickets WHERE kind = 'room') AS sold`);
export const SCAN_ID = /^[0-9a-f]{32}$/; // a door phone's own id for a scan, an Out or a message: sent twice, it counts once
export const scanId = (b) => (SCAN_ID.test(str(b?.id)) ? b.id : randomHex(16));
export const logOut = (id, who, at = now()) => run(`INSERT OR IGNORE INTO door_log (id, kind, at, who) SELECT ?, CASE WHEN ${INSIDE} > 0 THEN 'out' ELSE 'out-none' END, ?, ?`, id, at, who);
// One Out taken back within a minute of its press (a thumb slips), once.
export const undoOut = (id, at = now()) => run(`UPDATE door_log SET kind = CASE WHEN ${INSIDE} < ${CAME} THEN 'undone' ELSE 'out-kept' END WHERE id = ? AND kind = 'out' AND at > ?`, id, new Date(Date.parse(at) - 60_000).toISOString());
// limit: full for someone coming back only when more were let in than fit. Otherwise they're one of the people counted
// already (the door may not have pressed Out for them), and there's room. One statement, so two phones can't both pass.
export const logBack = (id, who, { at = now(), limit = null } = {}) => run(`INSERT OR IGNORE INTO door_log (id, kind, at, who)
  SELECT ?, CASE WHEN ${INSIDE} < ${CAME} THEN 'back' ELSE 'back-none' END, ?, ? WHERE ? IS NULL OR ${INSIDE} < ? OR ${CAME} <= ?`, id, at, who, limit, limit, limit);
// The door's three checks on a QR (or a door word's proof). result 'ok': let in once marked (markIn). date: this gig's.
// demos: a demo's own door, on its own page (/try, door.js): its tickets come in there, and nowhere else.
export async function doorCheck(text, date, { demos = false } = {}) {
  const p = readProof(text);
  if (!p) return { result: 'unknown', checks: { signed: false } };
  const key = await gigKey();
  const { signed, fresh, y } = checkProof(p, key, stepAt(Date.now()));
  // Not signed by this gig: this stage's own ticket, for another night (its last 31 days of gigs): the night it's for. Anyone
  // else's: not this gig.
  const other = signed ? null : (await oldGigs()).find((g) => checkProof(p, g, stepAt(Date.now())).signed);
  const demo = !!(signed ? key : other)?.demo && !demos;
  const was = signed ? await one('SELECT at FROM door_in WHERE y = ?', y) : null;
  const early = dayToCome(date, ukDate()); // this gig's own ticket, days before: the night it's for, and it still works then
  const result = scanAnswer({ signed, otherNight: other, early, was, fresh, demo });
  if (demo) return { result, checks: { signed: false } };
  if (!signed) return other ? { result, date: other.date, checks: { signed } } : { result, checks: { signed } };
  if (early) return { result, date, checks: { signed } };
  const checks = { signed, fresh, first: !was };
  if (was) return { result, at: was.at, checks, y, ...(await counts()) };
  return result === 'ok' ? { result, y, checks } : { result, checks };
}
// Marked once, in one statement, so two scans of one ticket (or a QR and a door word) can't both pass; and never past the
// venue's limit (Plan gig's Max. capacity): a ticket held up at a full room isn't used up.
export async function markIn(y, checks, { limit = null, scan = null } = {}) {
  const done = limit ? await run(`INSERT OR IGNORE INTO door_in (y, at, scan) SELECT ?, ?, ? WHERE ${INSIDE} < ?`, y, now(), scan, limit)
    : await run('INSERT OR IGNORE INTO door_in (y, at, scan) VALUES (?, ?, ?)', y, now(), scan);
  if (done.meta.changes === 1) return { result: 'in', checks, ...(await counts()) };
  const was = await one('SELECT at, scan FROM door_in WHERE y = ?', y);
  if (!was) return { result: 'full', limit, ...(await counts()) };
  if (scan && was.scan === scan) return { result: 'in', checks, ...(await counts()) }; // this very scan, sent twice
  return { result: 'already', at: was.at, checks: { ...checks, first: false }, ...(await counts()) };
}
