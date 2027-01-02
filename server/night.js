// The night itself: Show Time's stage buttons (doors, open, on, closed), and the gig page's one regular question (the tick):
// the stage, the live light, the replay, the chat and what this phone holds.
import { startReplay, pauseReplay, replayNow, replayFor as replayOf } from './replay.js';
import { one, all, run, kv } from './db.js';
import { current, showOf, calledOff, publicShow, opensAt, stageNow, pollEvery, gigOver, freeStatus, ukDate, ticketsOut } from './shows.js';
import { liveNow, freeUntil, isStopped } from './live.js';
import { houseOf } from './house.js';
import { json, body, now } from './http.js';
import { modOf, modSeen, pinned, pinStays } from './mods.js';
import { chatSince, topTippers } from './messages.js';
import { heldBy } from './tickets.js';
import { counts } from './door-list.js';
import { doorsNow } from './door-open.js';
import { stopCardPayments } from './cardticket.js';
import { chatIsHushed, endsTooSoon, midnightAfter } from './rules.js';
import { dayShort } from '../client/ticketview.js';
import { pricesNow } from './follow.js';
import { waysOut } from './whole.js';

// The replay as the gig page needs it: and whether this pass watches it free (a ticket at End night) or has bought it.
const replayFor = async (show, c) => replayOf(await replayNow(show), c.req.headers.get('X-Pass'));

export function mountNight(route, crew) {
  // ---- The stage (see stageNow): doors, open, on, closed. Show Time's three buttons move it on.
  const STAGES = ['doors', 'open', 'on', 'closed'];
  // The stage, whether the artist's stream is coming in (the live light), when it opens by itself, and the server's
  // clock, so every countdown ends at the same moment whatever the phone's own clock says.
  route('GET', '/api/stage', async (c) => {
    await pricesNow(c); // an open ticket page asks this every half minute, and hears that there's a new price
    const { show, updated } = await current(c); // updated: an open ticket page asks for the news when it changes
    const [stage, live, times, reached, stopped] = await Promise.all([stageNow(show), liveNow(show.page), kv.get('stageTimes', {}), kv.get('reachedAt'), isStopped()]);
    const replay = await replayFor(show, c);
    // When the artist's stream first reached us this gig (Stream records, and bills, from then): Show Time's clock.
    const reachedAt = reached ?? (live ? await kv.set('reachedAt', now()) : null);
    return json({ stage, live, replay, opensAt: opensAt(show), freeUntil: await freeUntil(show, stage, live), now: Date.now(), times, reachedAt, updated, ...(stopped ? { stopped } : {}) }); // stopped: by the NutPub (np01). Said to everybody, never by whom
  });
  route('POST', '/api/admin/stage', crew, async (c) => {
    const stage = (await body(c))?.stage;
    if (!STAGES.includes(stage)) return json({ error: 'bad_stage' }, 400);
    if (['open', 'on'].includes(stage) && calledOff(await current(c))) return json({ error: 'called', detail: `This gig is ${calledOff(await current(c))}. See Plan gig.` }, 409);
    // A free stream opens only once the artist has paid for it up front (upfront.js, session 35).
    if (['open', 'on'].includes(stage) && !(await freeStatus(await showOf(c))).covered) {
      return json({ error: 'unpaid_stream', detail: 'Pay for the free stream on 1 · Plan gig first.' }, 409);
    }
    if (stage !== 'doors') { // never while people hold tickets for a night still to come (rules.js)
      const { show, called } = await current(c);
      const off = calledOff({ called });
      const date = show.date || (off ? called.was : '');
      if (endsTooSoon({ tickets: await ticketsOut(show), postponed: off === 'postponed', date, today: ukDate() })) {
        return json({ error: 'too_soon', detail: off === 'postponed' ? 'This gig is postponed. See Plan gig.' : date ? `People have tickets for ${dayShort(date)}. ${{ open: 'Start stream', on: 'Start show', closed: 'End night' }[stage]} works from that day.` : 'People have tickets, and this gig has no date. Set it on Plan gig.' }, 409);
      }
    }
    if (stage !== 'doors') await pricesNow(c); // from here the prices stay
    await kv.set('stageAt', now()); // pages ask every 2 s for the next half hour: a rehearsal feels live
    // Show Time's step line: when each step began ("The show is on, since 19:05"). Going back drops the later ones.
    const times = await kv.get('stageTimes', {});
    for (const later of STAGES.slice(STAGES.indexOf(stage))) delete times[later];
    if (stage !== 'doors') times[stage] = now();
    await kv.set('stageTimes', times);
    // End night starts the 7 days the night's records are kept (closing.js); opening it again stops the clock.
    // Pressed after the gig's day: they count from the midnight after its date, as the clean-up does.
    if (stage === 'closed') { const { date } = (await current(c)).show; if (!(await kv.get('endedAt'))) await kv.set('endedAt', date && date < ukDate() ? midnightAfter(date) : now()); }
    else await run("DELETE FROM kv WHERE key = 'endedAt'");
    const out = await kv.set('stage', stage);
    // End night starts the replay (if the gig has one, replay.js); opening the night again stops it, and a new gig's ends the last one's.
    if (stage === 'closed') { await startReplay(); await stopCardPayments(); } else await pauseReplay();
    return json({ stage: out });
  });

  // Tickets sold since the last New night: New night cancels them, and the artist should see that before pressing it.
  route('GET', '/api/admin/sold', crew, async (c) => json({ ...Object.fromEntries(
    (await all('SELECT kind, COUNT(*) AS n FROM tickets GROUP BY kind')).map((r) => [r.kind, r.n])), over: await gigOver(await current(c)), came: (await counts()).came, closed: (await kv.get('stage')) === 'closed', doors: await doorsNow(), holds: await waysOut((await current(c)).show) })); // came: people let in; doors: opened or closed, and by whom (Your ticket)
}
export function mountTick(route, crew) {
  // The gig page's one request (every 2 s or once a minute: `every`, see pollEvery): the stage, the live light, the chat since `after`, the show if it has
  // changed since `shown`, and with `door=1` this phone's drink. One request, to keep the free plan's daily limit.
  // After End night (pr01, session 75) the night's chat, pin, tips total, goals' progress and top tippers (with the
  // artist's Lightning address) go to the artist and their producer only (the setup key: Cellar's goal bar), never to a
  // stranger, for the 7 days the night is kept. Show Time reads the chat from /api/admin/chat. Sp01: a fan with a ticket, or who bought
  // the replay, reads the chat and the goal beside it; never the top tippers. The pinned line stays for everybody when it has a link in
  // it (ty01b): one without was about the night, and goes with it (mods.js pinStays).
  const HUSHED = { messages: [], deleted: [], tipped: 0, goals: [], thanks: '', pin: '', slow: false };
  route('GET', '/api/tick', async (c) => {
    const q = c.url.searchParams;
    const { show, updated } = await current(c);
    const stage = await stageNow(show);
    const closed = stage === 'closed';
    const [ours, replay] = await Promise.all([closed && crew(c).then((no) => no === null), replayFor(show, c)]);
    const hush = chatIsHushed({ stage, crew: ours, replay });
    const [stageAt, live, chat, door, top, mod, stopped, house] = await Promise.all([
      kv.get('stageAt'), liveNow(show.page), hush ? HUSHED : chatSince(c, Number(q.get('after')) || 0),
      q.get('door') ? heldBy(c.req.headers.get('X-Pass') || '', c) : null,
      q.get('top') && (!closed || ours) ? topTippers() : null,
      q.get('mod') ? modOf(c) : undefined, isStopped(), q.get('house') ? houseOf(c) : undefined, // a mod's page asks: still a mod? (Remove signs them out at once, session 55b)
    ]);
    if (mod) await modSeen(); // a mod is on: on a free stream, free comments open (session 55c)
    return json({ stage, live, replay, opensAt: opensAt(show), freeUntil: await freeUntil(show, stage, live), now: Date.now(), every: pollEvery({ live, date: show.date, stageAt }), ...chat, ...(closed && !ours ? { pin: pinStays({ words: show.comments !== false, pin: await pinned() }) } : {}), updated, ...(q.get('shown') === updated ? {} : { show: publicShow(show) }), ...(door ? { door } : {}), ...(top ? { top, lightning: show.lightning || '' } : {}), ...(mod === undefined ? {} : { mod: !!mod }), ...(house === undefined ? {} : { house: !!house }), ...(stopped ? { stopped } : {}) }); // the TV page: the artist's own Lightning address under its QR (session 45)
  });
}
