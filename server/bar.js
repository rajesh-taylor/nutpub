// The bar (session 85c): a Bar collab's drink, poured once on the ticket's own door QR.
import { one, all, run, kv } from './db.js';
import { stepAt } from './totp.js';
import { readProof, checkProof } from './blind.js';
import { showOf, barCollab, barHours } from './shows.js';
import { json, body, now, randomHex, str } from './http.js';
import { gigKey } from './tickets.js';
import { barIsShut } from './rules.js';

const barCounts = () => one("SELECT (SELECT COUNT(*) FROM pours) AS poured, (SELECT COUNT(*) FROM tickets WHERE kind = 'room') AS sold");
// ---- The bar (session 85c, board dk01): a Bar collab's drink, poured once, on the ticket's own door QR. The bar's
// phone scans the same QR as the door; the checks, each a test (test/bar.test.js): a Bar collab on this gig; within
// the bar's hours (Doors to the drink's own time, or Ends); told to the room, if the artist chose to say it on stage;
// signed by this gig's key; checked in at this gig's door tonight; fresh (a screenshot or an old QR fails); not
// poured before. A yes holds the ticket for two minutes for Pour one, which marks it once, in one statement, and
// never more pours than room tickets sold: two bar phones pressing at once pour once.
const HOLD_MS = 2 * 60 * 1000;
const sec = () => Date.now() / 1000;
const barShut = async (c) => {
  const show = await showOf(c);
  const on = !!(show.ticket.on && barCollab(show));
  const reveal = show.drink?.reveal;
  return barIsShut({ on, hours: on ? barHours(show) : null, reveal, said: on && reveal === 'stage' ? await kv.get('drinkSaid', null) : null, sec: sec() });
};
// The bar's check on a proof (its scan) or a door word's ticket (Pour by hand): the ticket's Y, or the no.
async function barCheck(c, y, fresh = true) {
  const shut = await barShut(c);
  if (shut) return shut;
  if (!y) return { result: 'unknown', ...(await barCounts()) };
  if (!(await one('SELECT 1 AS x FROM door_in WHERE y = ?', y))) return { result: 'door', ...(await barCounts()) };
  const was = await one('SELECT at FROM pours WHERE y = ?', y);
  if (was) return { result: 'already', at: was.at, ...(await barCounts()) };
  if (!fresh) return { result: 'stale', ...(await barCounts()) };
  return { result: 'ok', y };
}
async function pourOnce(y) {
  const done = await run(`INSERT OR IGNORE INTO pours (y, at) SELECT ?, ? WHERE EXISTS (SELECT 1 FROM door_in WHERE y = ?)
    AND (SELECT COUNT(*) FROM pours) < (SELECT COUNT(*) FROM tickets WHERE kind = 'room')`, y, now(), y);
  if (done.meta.changes === 1) return { result: 'poured', at: (await one('SELECT at FROM pours WHERE y = ?', y)).at, ...(await barCounts()) };
  const was = await one('SELECT at FROM pours WHERE y = ?', y);
  return was ? { result: 'already', at: was.at, ...(await barCounts()) } : { result: 'full', ...(await barCounts()) };
}
// The gig's line on the BAR (and DOOR) screen: the artist, the venue and the night, so an old pass can't be mixed up.
export const gigLine = async (c) => {
  const s = await showOf(c);
  return { artist: s.artist || '', venue: (s.venue || '').split(',')[0].trim(), date: s.date || '', doors: s.doors || s.streams || '', ends: s.drink?.until || s.lastOrders || '', reveal: s.drink?.reveal || 'door', collab: !!(s.ticket.on && barCollab(s)) };
};
// The door phone's drink line (wn14b): only once the artist has pressed Announce the drink, and only until it ends.
export const drinkLine = async (show) => {
  if (!(show.ticket.on && barCollab(show)) || !(await kv.get('drinkSaid', null))) return null;
  const h = barHours(show);
  return h.ends && sec() >= h.ends ? null : { until: h.endsAt };
};

export function mountBar(route, crew, barman) {
  route('GET', '/api/bar/count', barman, async (c) => json({ gig: await gigLine(c), shut: await barShut(c), ...(await barCounts()) }));
  route('POST', '/api/bar/scan', barman, async (c) => {
    const p = readProof(str((await body(c))?.proof));
    let y = null; let fresh = false;
    const key = await gigKey();
    if (p) { const k = checkProof(p, key, stepAt(Date.now())); if (k.signed && key.demo) return json({ result: 'demo', ...(await barCounts()) }); if (k.signed) { y = k.y; fresh = k.fresh; } }
    const out = await barCheck(c, y, fresh);
    if (out.result !== 'ok') return json(out);
    const hold = randomHex(16);
    await kv.set(`pourHold:${hold}`, { y: out.y, until: Date.now() + HOLD_MS });
    return json({ result: 'ok', hold, ...(await barCounts()) });
  });
  route('POST', '/api/bar/pour', barman, async (c) => {
    const hold = str((await body(c))?.hold);
    const h = /^[0-9a-f]{32}$/.test(hold) ? await kv.get(`pourHold:${hold}`, null) : null;
    if (!h || h.until < Date.now()) return json({ result: 'expired' });
    const out = await barCheck(c, h.y);
    if (out.result !== 'ok') return json(out);
    const done = await pourOnce(h.y);
    await run('DELETE FROM kv WHERE key = ?', `pourHold:${hold}`);
    return json(done);
  });
  // No camera at the bar? Pour by hand (Show Time): the fan's door word, once they're in.
  route('POST', '/api/admin/bar/pour-word', crew, async (c) => {
    const word = str((await body(c))?.word).toUpperCase();
    const w = await one('SELECT y FROM door_words WHERE word = ?', word);
    const out = await barCheck(c, w?.y ?? null);
    return json(out.result === 'ok' ? await pourOnce(out.y) : out);
  });
  // Announce the drink (Show Time): the door phone's line, and the fans' phones if it was to be said on stage.
  route('POST', '/api/admin/bar/say', crew, async () => json({ said: (await kv.get('drinkSaid', null)) ?? (await kv.set('drinkSaid', now())) }));
  route('GET', '/api/admin/bar', crew, async (c) => json({ gig: await gigLine(c), shut: await barShut(c), said: await kv.get('drinkSaid', null), ...(await barCounts()),
    words: await all('SELECT w.word, i.at AS in_at, p.at AS poured_at FROM door_words w JOIN door_in i ON i.y = w.y LEFT JOIN pours p ON p.y = w.y ORDER BY i.at') }));
}
