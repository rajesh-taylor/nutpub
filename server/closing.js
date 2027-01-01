// Closing the gig: a night's records are kept 7 days after it ends, then deleted, and so is its recording. Run once a
// day by the Worker's cron (wrangler.jsonc, `triggers`). Stream's own setting (deleteRecordingAfterDays) can't go below
// 30, so the recordings are deleted here. Sats the artist hasn't collected (`locked`, collected_at null) stay: they're
// the artist's money, sealed to their key, until they take them.
import { one, all, run, sql, batch, kv } from './db.js';
import { tidyDoor } from './crew.js';
import { currentShow, gigOver, calledOff, dropOldKeys, ukDate, doorsAt } from './shows.js';
import { cancelItself } from './plans.js';
import { recordings, deleteRecording, EVERY } from './live.js';
import { gigNow } from './gate.js';
import { demoGig } from './onsale.js';
import { FEE_PERCENT } from './config.js';
import { closeReplay } from './replay.js';
import { cardMoney } from './stripe.js';
import { midnightAfter } from './rules.js';
import { settlePlaces } from './places.js';
import { giftsBackIfOver } from './gifts.js';
import { doorPresses } from './door-open.js';

export const KEEP_DAYS = 7; // after a gig that happened
export const KEEP_LONG = 30; // after a cancelled one, or one nobody said happened: its date gone, tickets out, End night never pressed and nobody let in (board room, 20 Dec)
// Every table that points at a pass: a pass still named in one of them stays.
const PASS_TABLES = ['paid', 'live_paid', 'replay_free', 'replay_bought', 'replay_pieces', 'replay_minutes', 'watchers', 'tips', 'tickets', 'card_tickets', 'blinded', 'places', 'drinks', 'messages', 'nostr', 'passkeys', 'gift_takers'];
const DAY = 86_400_000;

// The night's records, all at once (the gig ended 7 days ago).
const NIGHT = ['tickets', 'card_tickets', 'card_tips', 'blinded', 'door_in', 'door_words', 'door_log', 'pours', 'passkeys', 'nostr', 'nutzaps', 'drinks', 'live_paid', 'watchers', 'paid', 'tips', 'messages', 'gift_takers'];

// The gig's line as it stands: the date, the venue and the totals, nothing about anyone. Takings draws its receipt from
// this while the gig is on (takings.js), and keepGigLine keeps the same one, so a receipt never changes after Finish gig
// (kp01). card: cardMoney()'s answer. tickets.room counts everyone with a ticket for the room; roomCard, of those by card.
export async function gigLine(show, c) {
  const start = await kv.get('nightStart', '');
  const gig = await gigNow();
  const t = await one(`SELECT
    (SELECT COUNT(*) FROM tickets WHERE kind = 'room') AS room, (SELECT COUNT(*) FROM tickets WHERE kind = 'home') AS home,
    (SELECT COUNT(*) FROM tickets t JOIN card_tickets c ON c.pass = t.pass WHERE t.kind = 'room') AS roomCard,
    (SELECT COUNT(*) FROM tickets t JOIN card_tickets c ON c.pass = t.pass WHERE t.kind = 'home') AS homeCard,
    (SELECT COUNT(*) FROM door_in) AS inside,
    (SELECT COALESCE(SUM(sats), 0) FROM tickets WHERE kind = 'room') AS roomSats,
    (SELECT COALESCE(SUM(sats), 0) FROM locked WHERE kind = 'ticket' AND at >= ?1) AS ticketSats,
    (SELECT COALESCE(SUM(sats), 0) FROM locked WHERE kind = 'tip' AND gift IS NOT 'artist' AND at >= ?1) AS tips,
    (SELECT COUNT(*) FROM locked WHERE kind = 'tip' AND gift IS NOT 'artist' AND at >= ?1) AS tipsN,
    (SELECT COALESCE(SUM(sats), 0) FROM locked WHERE kind IN ('tip', 'back') AND gift = 'artist' AND at >= ?1) AS own,
    (SELECT COALESCE(SUM(fee), 0) FROM locked WHERE kind IN ('tip', 'back') AND gift = 'artist' AND at >= ?1) AS ownFee,
    (SELECT COUNT(*) FROM locked WHERE kind = 'tip' AND gift = 'artist' AND at >= ?1) AS ownN,
    (SELECT COALESCE(SUM(sats), 0) FROM locked WHERE kind = 'piece' AND at >= ?1) AS homeSats,
    (SELECT COALESCE(SUM(sats), 0) FROM locked WHERE kind = 'replay' AND at >= ?1) AS replaySats,
    (SELECT COALESCE(SUM(sats), 0) FROM locked WHERE kind = 'drink' AND collected_by = 'artist' AND at >= ?1) AS drinks,
    (SELECT COUNT(*) FROM locked WHERE kind = 'drink' AND collected_by = 'artist' AND at >= ?1) AS drinksN,
    (SELECT COALESCE(SUM(sats), 0) FROM moves WHERE gig = ?2) AS moved, (SELECT COALESCE(SUM(fee), 0) FROM moves WHERE gig = ?2) AS movedFee,
    (SELECT COUNT(*) FROM pours) AS poured`, start, gig); // a Bar collab's drinks poured (session 85c)
  const sats = t.ticketSats + t.tips + t.homeSats + t.replaySats + t.drinks + t.own; // the artist's: drinks poured are the bar's
  // Card tips (session 62b), Stripe's own figures; Stripe away: the tips without its fee.
  const card = c?.count || c?.tickets ? { count: c.count, pence: c.pence, nutpub: c.nutpub, stripeFee: c.stripeFee, net: c.net,
    tipPence: c.tipPence, ...(c.tickets ? { tickets: c.tickets, ticketPence: c.ticketPence } : {}), // tickets by card: session 80
    ...(c.refunds ? { refunds: c.refunds, refundPence: c.refundPence, ticketsBack: c.ticketsBack } : {}), // refunds in Stripe: session 81
  } : null;
  return { start, gig, ...(demoGig(show) ? { demo: true } : {}), date: show.date, page: show.page, artist: show.artist, venue: (show.venue || '').split(',')[0].trim(),
    tickets: { room: t.room, home: t.home, roomCard: t.roomCard, homeCard: t.homeCard, inside: t.inside, sats: t.ticketSats, roomSats: t.roomSats, ...(show.ticket.free ? { free: true } : {}) }, tips: t.tips, tipsN: t.tipsN, ...(t.own ? { own: t.own, ownN: t.ownN, ownFee: t.ownFee } : {}), // own: the artist's tips for the chat, taken or not, back again (as01c)
    home: t.homeSats, replay: t.replaySats,
    drinks: t.drinks, drinksN: t.drinksN, poured: t.poured, ...(show.drink?.mode === 'artist' ? { drinksAll: t.room } : {}), sats, feePercent: FEE_PERCENT, ...(card ? { card } : {}),
    upfront: (await kv.get('freePaid', null))?.sats || 0, // a free stream, paid before the gig (session 35)
    moved: t.moved ? { amount: t.moved, fee: t.movedFee } : await kv.get('moved', null) };
}

// The night in numbers (kp01), for good on the gig's line: how many were in, and watching at home, at each five minutes from
// `from`; and when the doors opened (the press, or else the time set, or the first one in if that was sooner) and closed (Close door entry, if it stayed closed, or End night). Worked out
// from the door's list and the seats counted (live.js) before they're cleared: numbers and times, no name and no ticket.
export async function nightNumbers(show) {
  const came = (await all('SELECT at FROM door_in')).map((r) => [Date.parse(r.at), 1, 0]);
  const wentOut = (await all("SELECT at, kind FROM door_log WHERE kind IN ('out', 'out-kept', 'back')")).map((r) => [Date.parse(r.at), 0, r.kind === 'back' ? -1 : 1]);
  const seats = new Map((await all("SELECT key, value FROM kv WHERE key LIKE 'seats:%'")).map((r) => [Number(r.key.slice(6)) * 1000, Number(r.value)]));
  const scans = [...came, ...wentOut].filter(([at]) => at).sort((a, b) => a[0] - b[0]);
  if (!came.length && !seats.size) return null;
  const step = EVERY * 1000, times = [...scans.map(([at]) => at), ...seats.keys()];
  const last = Math.ceil(Math.max(...times) / step) * step;
  const from = Math.max(Math.floor(Math.min(...times) / step) * step, last - DAY); // a day of it at most
  const inside = [], home = [];
  for (let at = from; at <= last; at += step) {
    const sofar = scans.filter(([when]) => when <= at);
    inside.push(sofar.reduce((n, [, x]) => n + x, 0) - Math.max(0, sofar.reduce((n, [, , x]) => n + x, 0))); // as the door counts (door-list.js)
    home.push(seats.get(at) || 0);
  }
  const firstIn = came.length ? Math.min(...came.map(([at]) => at).filter(Boolean)) : 0, set = doorsAt(show);
  const stage = await kv.get('stageTimes', {});
  const presses = await doorPresses(), pressed = Date.parse(presses.find((p) => p.kind === 'open')?.at) || 0, last_ = presses.at(-1);
  const opened = came.length ? Math.min(...[firstIn, pressed || set].filter(Boolean)) : pressed;
  return { every: EVERY / 60, from: new Date(from).toISOString(), inside, home,
    doors: { opened: opened ? new Date(opened).toISOString() : null, closed: opened ? (last_?.kind === 'shut' && last_.at) || stage.closed || null : null }, stage };
}

// One line per gig kept for good (Takings' Past gigs, and its receipt): the totals above and the night's numbers. Written by
// Finish gig (or a new date) before the gig is cleared, or here 7 days on, once per gig: the gig's start (nightStart) is its id.
export async function keepGigLine(ended = new Date().toISOString()) {
  const start = await kv.get('nightStart', '');
  const gigs = await kv.get('gigs', []);
  if (gigs.some((g) => (g.start ?? null) === start && start)) return null;
  const { show, called } = await currentShow();
  if (calledOff({ called }) === 'cancelled') return null; // it didn't happen
  const line = await gigLine(show, await cardMoney().catch(() => null));
  if (line.sats === (line.own || 0) && !line.ownN && !line.tickets.room && !line.tickets.home && !line.card) return null; // nothing happened: no line
  // Stream's minutes for budgeting: how long this gig's recordings run (Stream bills storage by the minute).
  const recorded = await recordings().then((vs) => vs.filter((v) => !start || v.created >= start)
    .reduce((m, v) => m + Math.max(0, v.duration || 0) / 60, 0)).catch(() => null);
  // Its payments and moves stay until 7 days after Watch again ends, whenever it was sold (closeNights).
  const until = (await kv.get('replay', null))?.until;
  const kept = { ...line, ended, night: await nightNumbers(show).catch(() => null), recordedMinutes: recorded === null ? null : Math.round(recorded),
    keepUntil: new Date(Math.max(Date.parse(ended), Date.parse(until) || 0) + KEEP_DAYS * DAY).toISOString() };
  await kv.set('gigs', [...gigs, kept]);
  return kept;
}

// What Takings' Move took out for this gig ({ amount, fee } in sats), sent with Finish gig for the receipt, for moves made
// before each was kept as it happened (kp01, takings.js); true: moved, from a browser that can't say how much. Cleared with
// the gig (shows.js, clearGig).
export async function keepMoved(m) {
  if (m === true) await kv.set('moved', true);
  const amount = Math.max(0, Math.floor(Number(m?.amount) || 0));
  const fee = Math.max(0, Math.floor(Number(m?.fee) || 0));
  if (amount) await kv.set('moved', { amount, fee });
}

export async function closeNights(at = Date.now()) {
  const cutoff = new Date(at - KEEP_DAYS * DAY).toISOString();
  const done = [];
  // When the gig ended: End night's own time (night.js), or the midnight after its date once that has gone, whenever this
  // looks (an Undo doesn't start the days again). Never before its own day, whatever was pressed: until then nothing has
  // ended and nothing goes. A gig opened again, or a next gig, takes the stamp away.
  await dropOldKeys(at);
  await batch([...tidyDoor(at), sql('DELETE FROM places WHERE coins IS NULL AND until < ?', at)]); // the door phones' sessions (wn14e); places nobody paid for (fx04)
  await settlePlaces(); // and those whose phone went quiet while it paid
  await giftsBackIfOver(); // tips for the chat nobody took (as01c)
  // Postponed (plans.js): its tickets are kept, up to 90 days; then it cancels itself, and the 30 days start here.
  if (await cancelItself((await currentShow()).called, at)) done.push('cancelled itself');
  const settled = await currentShow();
  const over = await gigOver(settled, at); // the clean-up runs at 4am, UTC: a gig that ran past midnight isn't over yet, and waits for tomorrow's
  let ended = await kv.get('endedAt');
  if (!over && ended) { await run("DELETE FROM kv WHERE key = 'endedAt'"); ended = null; }
  if (over && calledOff(settled) && ended !== settled.called.at) ended = await kv.set('endedAt', settled.called.at);
  const { date } = settled.show;
  if (over && !calledOff(settled) && date) {
    if (ended && ukDate(Date.parse(ended)) < date) ended = null;
    if (!ended && date < ukDate(at)) ended = await kv.set('endedAt', midnightAfter(date));
  } else if (over && !ended) ended = await kv.set('endedAt', new Date(at).toISOString());
  const said = !calledOff(settled) && ((await kv.get('stage')) === 'closed' || !!(await one('SELECT 1 AS x FROM door_in LIMIT 1')) || !(await one('SELECT 1 AS x FROM tickets LIMIT 1')));
  if (ended && ended < (said ? cutoff : new Date(at - KEEP_LONG * DAY).toISOString()) && (await kv.get('clearedFor')) !== ended) {
    await keepGigLine(ended);
    await batch([...NIGHT.map((t) => sql(`DELETE FROM ${t}`)), sql("DELETE FROM kv WHERE key LIKE 'seal:%'"), sql("DELETE FROM kv WHERE key LIKE 'cardSaid:%'"), sql("DELETE FROM kv WHERE key LIKE 'seats:%'"), sql('DELETE FROM locked WHERE collected_at IS NOT NULL AND gig IS NULL')]); // seal: the sealed tickets' copies (session 59) go with their passkeys
    await kv.set('clearedFor', ended); // once per gig
    done.push('night');
  }
  // Each gig's payments (once collected) and moves, for its receipt: until its line says, 7 days after Watch again ended (kp01).
  const lines = (await kv.get('gigs', [])).filter((g) => g.gig && g.keepUntil);
  const [gone, stay] = [lines.filter((g) => Date.parse(g.keepUntil) < at), lines.filter((g) => Date.parse(g.keepUntil) >= at)].map((l) => l.map((g) => g.gig));
  const now = (await kv.get('gigKey'))?.id;
  if (now && !gone.includes(now)) stay.push(now);
  if (gone.length) await batch([sql('DELETE FROM locked WHERE collected_at IS NOT NULL AND gig IN (SELECT value FROM json_each(?))', JSON.stringify(gone)), sql('DELETE FROM moves WHERE gig IN (SELECT value FROM json_each(?))', JSON.stringify(gone))]);
  const theirs = '(gig IS NULL OR gig NOT IN (SELECT value FROM json_each(?)))';
  // Earlier nights (before the current gig's New night): their chat, tips and collected payments, 7 days on.
  const since = await kv.get('nightStart', '');
  if (since) {
    const old = since < cutoff ? since : cutoff;
    await batch([sql('DELETE FROM messages WHERE at < ?', old), sql('DELETE FROM tips WHERE at < ?', old),
      sql('DELETE FROM paid WHERE at < ?', old), sql(`DELETE FROM locked WHERE collected_at IS NOT NULL AND at < ? AND ${theirs}`, old, JSON.stringify(stay)), sql(`DELETE FROM moves WHERE at < ? AND ${theirs}`, old, JSON.stringify(stay)),
      // Session 68: a card tip whose Stripe box was closed before it was checked leaves the fan's words behind; and a
      // pass nothing points at any more (a random id and a time) has no reason to stay. The page makes a new one.
      sql("DELETE FROM kv WHERE key LIKE 'cardSaid:%' AND json_extract(value, '$.at') < ?", old),
      // Session 80: a card ticket's payment started but never checked (Stripe's box closed, or the card refused).
      sql("DELETE FROM kv WHERE key LIKE 'cardTicket:%' AND json_extract(value, '$.at') < ?", old),
      // One NOT EXISTS a table: D1 refuses a UNION of this many.
      sql(`DELETE FROM passes WHERE created < ? ${PASS_TABLES.map((t) => `AND NOT EXISTS (SELECT 1 FROM ${t} WHERE ${t}.pass = passes.id)`).join(' ')}`, old)]);
  }
  // Sats on their way whose artist never came back to see them land: the mint's numbers go, long after they ran out (ms01a).
  await run('DELETE FROM moving WHERE at < ?', at - KEEP_LONG * DAY);
  await closeReplay(at);
  // The recordings: each one 7 days after it was made. One that's still recording is left alone.
  try {
    for (const v of await recordings()) {
      if (v.status?.state === 'live-inprogress') continue;
      if (Date.parse(v.created) < at - KEEP_DAYS * DAY) { await deleteRecording(v.uid); done.push(`video ${v.uid.slice(0, 6)}`); }
    }
  } catch (e) {
    console.log(`closing: recordings ${String(e.message || e).slice(0, 120)}`);
  }
  if (done.length) console.log(`closing: deleted ${done.join(', ')}`);
  return { ended, deleted: done };
}
