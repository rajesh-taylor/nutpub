// The door opened and closed (dr01): Open the doors, Close door entry, Open it again, by a door helper, the artist or their
// producer. Each press is a line in the door's log (kind 'open' or 'shut') with the phone's own id, who pressed it and when:
// what the door is now, and was at any moment, is worked out from those lines (rules.js doorLines, doorIs), so a press made
// with no signal and sent an hour later falls into its place. Nobody has to press anything: with no line, tickets scan.
import { all, one, run } from './db.js';
import { showOf, current, calledOff, doorState, ukDate } from './shows.js';
import { json, body } from './http.js';
import { counts, scanId } from './door-list.js';
import { producerOf } from './crew.js';
import { dayToCome, doorLines, doorIs } from './rules.js';

export const doorPresses = async () => doorLines(await all("SELECT id, kind, at, who FROM door_log WHERE kind IN ('open', 'shut')"));
// { is: 'open' | 'shut' | '', at, who }. who: a helper's or the producer's name; '' is the artist.
export const doorsOf = (lines) => { const l = lines.at(-1); return l ? { is: l.kind, at: l.at, who: l.who || '' } : { is: '' }; };
export const doorsNow = async () => doorsOf(await doorPresses());
export const isShut = async () => doorIs(await doorPresses()) === 'shut';
// Whose press it is, for the lines Show Time reads out.
export const presser = async (c) => c.helper?.name || (await producerOf(c))?.name || '';
export const keepPress = (id, to, at, who) => run('INSERT OR IGNORE INTO door_log (id, kind, at, who) VALUES (?, ?, ?, ?)', id, to, at, who);
// The show's state on the door phone: opened early, the doors are open.
export const doorSays = async (c, doors) => calledOff(await current(c)) || ((s) => (s === 'before' && doors.is === 'open' ? 'doors' : s))(await doorState(await showOf(c)));
// Who the door's messages go to: the producer, if there is one, else the artist. A meetup's: '' (the organiser). null: the
// phone asking is theirs, so there's nobody to tell.
export const artistSays = (show) => (show.meetup ? '' : show.artist || '');
export async function bossOf(show, c) {
  const jo = (await one("SELECT name FROM crew WHERE role = 'producer' AND who IS NOT NULL ORDER BY id LIMIT 1").catch(() => null))?.name;
  return c.own && (!jo || (await producerOf(c))) ? null : jo || artistSays(show);
}

export function mountDoorOpen(route, doorman, { doorOn, touched }) {
  route('POST', '/api/door/doors', doorman, async (c) => {
    const b = await body(c);
    if (!['open', 'shut'].includes(b?.to)) return json({ error: 'bad_press' }, 400);
    const { date } = await showOf(c);
    if (!(await doorOn(c)) || calledOff(await current(c))) return json({ error: 'off', detail: 'The door is off for this one.' }, 409);
    if (dayToCome(date, ukDate())) return json({ error: 'not_today', detail: 'The doors open on the day.' }, 409);
    await touched(c);
    // Pressed now, so it's the last word: after anything already there, even in the same millisecond.
    const last = await one("SELECT kind, at FROM door_log WHERE kind IN ('open', 'shut') ORDER BY at DESC, kind LIMIT 1"); // 'open' before 'shut': in the same millisecond, open is the later (doorLines)
    const at = Math.max(Date.now(), last && last.kind !== b.to ? Date.parse(last.at) + 1 : 0);
    await keepPress(scanId(b), b.to, new Date(at).toISOString(), await presser(c));
    const doors = await doorsNow();
    return json({ ok: true, doors, state: await doorSays(c, doors), ...(await counts()) });
  });
}
