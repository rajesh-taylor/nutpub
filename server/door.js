// The door: a ticket checked in once, Out and Back in, door words, the count and the messages to the artist. Who may open it is
// door-phones.js, what it did with no signal door-late.js, its list door-list.js. mountDoor puts up the whole night, each part
// in a file of its own (session se27).
import { one, all, run, sql, batch } from './db.js';
import { showOf, calledOff, current, barCollab } from './shows.js';
import { json, body, now, list, str } from './http.js';
import { SCAN_ID, counts, scanId, logOut, undoOut, logBack, doorCheck, markIn } from './door-list.js';
import { doorGuards, doorSession, practiceStage, who, mountPasses, mountDoorPhones } from './door-phones.js';
import { mountLate } from './door-late.js';
import { gigKey, mountTickets } from './tickets.js';
import { gigLine, drinkLine, mountBar } from './bar.js';
import { mountMessages, mountDelete } from './messages.js';
import { mountNight, mountTick } from './night.js';
import { againNow } from './rules.js';
import { mountDoorOpen, doorPresses, doorsOf, doorsNow, isShut, doorSays, bossOf, artistSays, presser } from './door-open.js';
import { tryNow } from './setlist.js';
import { dayShort } from '../client/ticketview.js';

// ---- The door check: blind-signed tickets (session 39, blind.js). The phone makes its ticket and sends only a blinded
// copy with the 402; tonight's gig key signs it blind. At the door the QR (new every 10 seconds) carries the ticket and
// a signature of the time step by the ticket's own key: the door checks the gig signed it, the QR is fresh and it's
// the first time in, and keeps the ticket's fingerprint (Y) in a list wiped by New night. It can't tell which
// purchase a ticket came from. The door link carries a key of its own: the server keeps only its SHA-256, and a new
// link cancels the old one. The artist's own browser opens the door page too.
const doorOn = async (c) => { const show = await showOf(c); return show.ticket.on && show.door.on; };

// Door words (No scanner? Show a door word): the fan's phone sends the same proof and gets a word like PUNTER-47; the
// artist lets that word in on Show Time. Good for ten minutes. The word says nothing about the purchase either.
const WORD_MS = 10 * 60 * 1000;
const WORDS = ['PUNTER', 'PINT', 'STOUT', 'LAGER', 'CIDER', 'ENCORE', 'CHORUS', 'RIFF', 'JUKEBOX', 'SNUG', 'ROUND', 'TAPROOM', 'BARREL', 'ANTHEM', 'GIG', 'AMP'];
const pick = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;

export function mountDoor(route, admin, pass, crew = admin) { // crew: the artist or their producer (session 55)
  const { doorman, barman } = doorGuards(crew);
  mountPasses(route, crew);
  // Tonight's gig key, its public half: the same for everyone, so the phone checks its ticket's DLEQ proof against it.
  route('GET', '/api/door/gig', async () => json({ pub: (await gigKey()).pub }));
  const touched = async (c) => { if (c.helper) await doorSession(c.req.headers.get('X-Door'), { touch: true }); };
  // The scan: the ticket's QR opens /door.html#b=<proof> on the doorman's phone (blind.js has the proof's layout).
  route('POST', '/api/door/scan', doorman, async (c) => {
    if (!(await doorOn(c))) return json({ result: 'off' });
    const off = calledOff(await current(c));
    if (off) return json({ result: off }); // postponed or cancelled (plans.js)
    await touched(c);
    const b = await body(c);
    const { capacity: limit, date } = await showOf(c);
    const { y, ...out } = await doorCheck(str(b?.proof), date);
    // Closed (dr01): a ticket that would come in isn't used up. This very scan sent twice, let in before that: as it was.
    if (['ok', 'already', 'stale'].includes(out.result) && !againNow({ result: out.result, fresh: out.checks.fresh, at: out.at, now: Date.now() })) {
      const doors = await doorsNow();
      if (doors.is === 'shut') return json({ result: 'shut', doors, ...(await counts()) });
    }
    if (out.result === 'ok') return json(await markIn(y, out.checks, { limit, scan: scanId(b) }));
    if (againNow({ result: out.result, fresh: out.checks.fresh, at: out.at, now: Date.now() })) return json({ ...out, result: 'in', again: true });
    return json(out);
  });
  // dg01a: a demo's own door, pressed on the ticket page itself, on a demo's stage only. The same three checks and the same
  // list; only the day is let off, as the demo's night is weeks away (a real door says Not tonight).
  route('POST', '/api/door/try', async (c) => {
    if (!(await tryNow())) return json({ error: 'not_found' }, 404);
    const { y, ...out } = await doorCheck(str((await body(c))?.proof), '', { demos: true });
    return json(out.result === 'ok' ? await markIn(y, out.checks, { limit: (await showOf(c)).capacity }) : out);
  });
  // ---- Inside now (wn14 Part B). One out: a press, a count. Undo takes a press back.
  route('POST', '/api/door/out', doorman, async (c) => {
    await touched(c);
    const b = await body(c);
    if (b?.undo) await undoOut(str(b.id));
    else await logOut(scanId(b), who(c));
    return json(await counts());
  });
  // Back in by their stamp or wristband: the helper looked, and pressed Back in on Already in.
  route('POST', '/api/door/back', doorman, async (c) => {
    await touched(c);
    const { door, capacity: limit } = await showOf(c);
    if (!['stamp', 'wrist'].includes(door.reentry)) return json({ error: 'no_reentry' }, 409);
    const doors = await doorsNow();
    if (doors.is === 'shut') return json({ result: 'shut', doors, ...(await counts()) });
    const id = scanId(await body(c));
    const { meta } = await logBack(id, who(c), { limit });
    const back = meta.changes === 1 || (await one('SELECT 1 AS x FROM door_log WHERE id = ?', id)); // this very press, sent twice
    return json({ ...(back ? { result: 'back' } : { result: 'full', limit }), ...(await counts()) });
  });
  mountLate(route, doorman);
  mountDoorOpen(route, doorman, { doorOn, touched });
  // ---- A message to the artist (wn14 Part B): one of three set lines, to Show Time only. Nothing the door asks for
  // (/api/door/*) ever carries one back, so the queue can't read it. The same line again from the same helper replaces theirs;
  // another helper's stays, so each phone hears when somebody's on it.
  route('POST', '/api/door/message', doorman, async (c) => {
    await touched(c);
    const b = await body(c);
    if (!['full', 'help', 'queue'].includes(b?.which)) return json({ error: 'bad_message' }, 400);
    await batch([sql("DELETE FROM door_log WHERE kind = ? AND COALESCE(who, '') = ?", `msg-${b.which}`, who(c)),
      sql('INSERT OR IGNORE INTO door_log (id, kind, at, who) VALUES (?, ?, ?, ?)', scanId(b), `msg-${b.which}`, now(), who(c))]);
    return json({ ok: true });
  });
  // No scanner? Show a door word: from the fan's own phone, with no pass (so the word isn't tied to the purchase).
  route('POST', '/api/door/word', async (c) => {
    if (!(await doorOn(c)) || calledOff(await current(c))) return json({ result: 'off' });
    const { y, ...said } = await doorCheck(str((await body(c))?.proof), (await showOf(c)).date);
    // In already, with a Bar collab's drink (session 85c): the same word pours it by hand at a bar with no camera.
    if (said.result === 'night') return json({ ...said, detail: `This ticket is for ${dayShort(said.date)}.` });
    const forBar = said.result === 'already' && said.checks?.fresh && barCollab(await showOf(c));
    if (said.result !== 'ok' && !forBar) return json(said);
    if (!forBar && (await isShut())) return json({ result: 'shut' }); // Close door entry
    const out = { ...said, y };
    const since = Date.now() - WORD_MS;
    await run('DELETE FROM door_words WHERE at < ? AND y NOT IN (SELECT y FROM door_in)', since);
    const had = await one('SELECT word, at FROM door_words WHERE y = ? AND (at >= ? OR y IN (SELECT y FROM door_in))', out.y, since);
    if (had) return json({ result: 'word', word: had.word, until: forBar ? Date.now() + WORD_MS : had.at + WORD_MS });
    for (let i = 0; i < 20; i++) {
      const word = `${WORDS[pick(WORDS.length)]}-${10 + pick(90)}`;
      const at = Date.now();
      if ((await run('INSERT OR IGNORE INTO door_words (word, y, at) VALUES (?, ?, ?)', word, out.y, at)).meta.changes === 1) return json({ result: 'word', word, until: at + WORD_MS });
    }
    return json({ error: 'busy', detail: 'Try again in a moment.' }, 503);
  });
  // Let in by hand (Rajesh 14 Nov: "I don't have my phone on me"): Show Time lists the door words waiting, and lets one
  // in; the same once-only mark as a scan. It can't list tickets by buyer any more: the NutPub doesn't know whose is whose.
  // lines: the door opened and closed, by whom and when. phone: somebody's phone is on the door, or has let somebody in.
  route('GET', '/api/admin/door', crew, async (c) => { const lines = await doorPresses(); return json({ ...(await counts()), limit: (await showOf(c)).capacity,
    messages: (await all("SELECT id, kind, at, who FROM door_log WHERE kind LIKE 'msg-%' AND seen = 0 ORDER BY at DESC, id")).map((m) => ({ ...m, kind: m.kind.slice(4) })).filter((m, i, every) => every.findIndex((x) => x.kind === m.kind) === i),
    flags: await all("SELECT id, kind, at, who FROM door_log WHERE kind IN ('forged', 'twice', 'after', 'after-shut') AND seen = 0 ORDER BY at"),
    lines, doors: doorsOf(lines), state: await doorSays(c, doorsOf(lines)), phone: !!(await one("SELECT (SELECT COUNT(*) FROM kv WHERE key LIKE 'door:%') + (SELECT COUNT(*) FROM kv WHERE key = 'doorMine' AND value = 'true') + (SELECT COUNT(*) FROM door_in WHERE scan IS NOT NULL) AS n")).n,
    words: await all('SELECT w.word, w.at, i.at AS in_at FROM door_words w LEFT JOIN door_in i ON i.y = w.y WHERE w.at >= ? OR i.y IS NOT NULL ORDER BY w.at', Date.now() - WORD_MS) }); });
  // I'm on my way, or Somebody's coming, on Show Time: a message, whichever phones sent the same one, with who pressed (seen: 1, or
  // 2 for somebody else coming; rh01). Got it: the late scans that
  // didn't check out.
  route('POST', '/api/admin/door/seen', crew, async (c) => {
    const b = await body(c);
    const ids = JSON.stringify(list(b?.ids).filter(str).slice(0, 200));
    await run("UPDATE door_log SET seen = ?, seen_by = ? WHERE seen = 0 AND (id IN (SELECT value FROM json_each(?)) OR (kind LIKE 'msg-%' AND kind IN (SELECT kind FROM door_log WHERE id IN (SELECT value FROM json_each(?)))))", b?.how === 'coming' ? 2 : 1, await presser(c), ids, ids);
    return json({ ok: true });
  });
  route('POST', '/api/admin/door/let-in', crew, async (c) => {
    const word = str((await body(c))?.word).toUpperCase();
    const w = await one('SELECT y, at FROM door_words WHERE word = ?', word);
    if (!w) return json({ result: 'unknown' });
    if (await one('SELECT 1 AS x FROM door_in WHERE y = ?', w.y)) return json({ result: 'already' });
    if (w.at < Date.now() - WORD_MS) return json({ result: 'old' });
    if (await isShut()) return json({ result: 'shut' });
    return json(await markIn(w.y, { signed: true, fresh: true, first: true }, { limit: (await showOf(c)).capacity }));
  });
  // used: the phone has been used since it last asked (Sell a ticket), so its session lives on; asking alone doesn't count.
  // msg: the last message this phone sent, by its own id: whether somebody's on it, and who, and never which one it was.
  const seenIt = async (id, show) => { const m = SCAN_ID.test(id || '') ? await one("SELECT seen, seen_by FROM door_log WHERE id = ? AND kind LIKE 'msg-%'", id) : null; return m?.seen ? { seen: true, by: m.seen_by || artistSays(show), how: m.seen === 2 ? 'coming' : 'way' } : {}; };
  route('GET', '/api/door/count', doorman, async (c) => { if (c.url.searchParams.get('used')) await touched(c); const show = await showOf(c); const doors = await doorsNow(); return json({ ...(await seenIt(c.url.searchParams.get('msg'), show)), on: await doorOn(c), gig: await gigLine(c), state: await doorSays(c, doors), doors, boss: await bossOf(show, c), limit: show.capacity, reentry: show.door.reentry, drink: await drinkLine(show), now: Date.now(), ...(await counts()) }); });
  // Screen 1 (wn14a), before the passkey: only what the gig's own ticket page shows anyone (the page reads /api/show for
  // the rest), and the door's state. practice: a demo's door, opened without a passkey.
  route('GET', '/api/door/front', async (c) => { const doors = await doorsNow(); return json({ state: await doorSays(c, doors), doors: { is: doors.is }, on: await doorOn(c), practice: await practiceStage(), called: calledOff(await current(c)) }); });
  mountDoorPhones(route);
  mountNight(route, crew);
  mountTickets(route, pass);
  mountBar(route, crew, barman);
  mountMessages(route, pass);
  mountTick(route, crew);
  mountDelete(route, crew);
}
