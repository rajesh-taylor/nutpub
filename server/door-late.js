// The door with no signal (wn14 Part B, wn14e): what a door phone did by its own checks, sent when the signal's back.
import { one, run, kv } from './db.js';
import { STEP } from './totp.js';
import { readProof, checkProof } from './blind.js';
import { showOf } from './shows.js';
import { json, body, list, str } from './http.js';
import { SCAN_ID, counts, logOut, undoOut, logBack } from './door-list.js';
import { who } from './door-phones.js';
import { gigKey } from './tickets.js';
import { dayToCome, doorIs } from './rules.js';
import { doorPresses, doorsNow, keepPress, presser } from './door-open.js';
import { ukTime } from '../client/ticketview.js';

export function mountLate(route, doorman) {
  // ---- No signal (wn14 Part B): the door phone let people in by its own checks (the QR fresh, not on its own list) and
  // kept each scan, Out and Undo with its own id; here they come, once each, when the signal's back. What it couldn't check
  // alone is checked now: signed by tonight's gig. One that isn't, or a ticket another door let in too, adds nobody to the
  // count and is flagged to the artist. Freshness was the phone's to check, at the time. Anything from before this gig: dropped.
  // An ended session's list (wn14e): tickets shown at the door before it ended count, by the time in their own signature;
  // a later one is flagged, and its Outs and Back ins are dropped.
  // The door opened or closed with no signal (dr01): kept with the time it was pressed. A ticket let in after the door closed,
  // by a phone that couldn't know, adds nobody to the count, isn't used up, and is shown to whoever runs the night.
  const isLate = async (c) => { const ago = (await body(c))?.ago; c.late = { late: true, ago: typeof ago === 'number' ? ago : null }; return null; };
  route('POST', '/api/door/late', isLate, doorman, async (c) => {
    const items = list((await body(c))?.items).slice(0, 50);
    const ended = c.helper?.ended ?? null;
    const start = Math.max(Date.parse(await kv.get('nightStart', '')) || 0, Date.parse(await kv.get('doorFrom', '')) || 0); // doorFrom: the gig moved (shows.js)
    const key = await gigKey();
    const { capacity, date } = await showOf(c);
    const done = [];
    let full = false;
    let flagged = 0;
    const flag = async (id, kind, at) => { flagged += (await run('INSERT OR IGNORE INTO door_log (id, kind, at, who) VALUES (?, ?, ?, ?)', id, kind, at, who(c))).meta.changes; };
    for (const i of items) {
      const id = str(i?.id);
      if (!SCAN_ID.test(id)) continue;
      done.push(id);
      const ms = Math.min(typeof i.at === 'number' ? i.at : 0, Date.now());
      if (ms < Math.max(start, Date.now() - 86_400_000)) continue;
      if (dayToCome(date, ukTime(ms).slice(0, 10))) continue; // tried at the door before the gig's day: nobody came in
      const at = new Date(ms).toISOString();
      if (ended !== null && i.kind !== 'scan') continue;
      if (i.kind === 'out') { await logOut(id, who(c), at); continue; }
      if (i.kind === 'back') { // pressed just now: a full room holds them, and that press never counts later. Pressed with no signal: they're inside already
        const limit = Date.now() - ms < 10_000 ? capacity : null;
        if (!(await logBack(id, who(c), { at, limit })).meta.changes) await run("INSERT OR IGNORE INTO door_log (id, kind, at, who) VALUES (?, 'back-full', ?, ?)", id, at, who(c));
        if ((await one('SELECT kind FROM door_log WHERE id = ?', id))?.kind === 'back-full') full = true;
        continue;
      }
      if (i.kind === 'open' || i.kind === 'shut') { await keepPress(id, i.kind, at, await presser(c)); continue; }
      if (i.kind === 'undo') { // of: the Out's id. Its own row first, so the same Undo sent twice is one Undo.
        if ((await run("INSERT OR IGNORE INTO door_log (id, kind, at, who) VALUES (?, 'undo', ?, ?)", id, at, who(c))).meta.changes === 1) await undoOut(str(i.of), at);
        continue;
      }
      const p = readProof(str(i.proof));
      const { signed, y } = p ? checkProof(p, key, p.step) : {};
      if (!signed || key.demo) { await flag(id, 'forged', at); continue; }
      if (ended !== null && p.step * STEP * 1000 > ended) { await flag(id, 'after', at); continue; }
      const was = await one('SELECT scan FROM door_in WHERE y = ?', y);
      if (was) { if (was.scan !== id) await flag(id, 'twice', at); continue; }
      if (await one("SELECT 1 AS x FROM door_log WHERE id = ? AND kind = 'after-shut'", id)) continue; // this very scan, shown already
      if (doorIs(await doorPresses(), at) === 'shut') { await flag(id, 'after-shut', at); continue; }
      if ((await run('INSERT OR IGNORE INTO door_in (y, at, scan) VALUES (?, ?, ?)', y, at, id)).meta.changes === 1) continue;
      if ((await one('SELECT scan FROM door_in WHERE y = ?', y))?.scan !== id) await flag(id, 'twice', at);
    }
    return json({ done, flagged, ...(full ? { full } : {}), ...(ended !== null ? { ended: true } : {}), doors: await doorsNow(), ...(await counts()) });
  });
}
