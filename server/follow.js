// The sats follow the pounds (or01c, Rajesh 1 Jan). A price typed on Your ticket is in pounds, and its sats are worked out from Bitcoin's
// price: again each time that moves, until the show is on. From then on they stay, as no price goes up that night. The settings say which
// do: follows, on ticket, online and replay (shows.js clean); a price from Plan gig doesn't, and is left as it is. Somebody halfway
// through paying keeps the price they were told (places.js). replay.follows: Watch again costs what the show does.
import { run } from './db.js';
import { now } from './http.js';
import { getRate } from './rate.js';
import { satsFrom } from './money.js';
import { current, currentShow, stageNow, showMinutes, notOpen } from './shows.js';
import { sellsWhole } from '../client/ways.js';

const MOVED = 0.01; // less than this, and no page is given a new price for it
const DAY = 86_400_000;
// What a bitcoin costs in pounds, or null: never the made-up figure (rate.js FALLBACK), nor one from days ago.
const gbpNow = async () => { const r = await getRate(); return r.at && r.source !== 'fixed' && Date.now() - r.at < DAY ? r.gbp : null; };

// Watch again's price: the whole show's where that's sold, or all its minutes.
const again = (show) => (sellsWhole(show) ? { price: show.online.price, fiat: show.online.fiat } : { price: show.stream.perMinute * showMinutes(show) || null, fiat: null });

// A new price on a night that's on sale, and no price for Bitcoin to work out its sats: nothing is saved, or it would come off sale.
export const noSats = async (input, show) => [input.ticket, input.online].some((p) => p.follows && p.fiat && !p.price) && (await stageNow(show)) === 'doors' && !(await gbpNow());
export const NO_RATE = 'Bitcoin’s price isn’t coming in just now. Try again in a minute.';

// As the gig is saved (shows.js saveShow). before: as it was; on the night, as it was before anybody typed. live: on sale, and the show's on.
// The same pounds keep their sats. On the night a new price comes down by as much as its pounds do, whatever Bitcoin has done since.
export async function followSave(show, before, { live }) {
  for (const k of ['ticket', 'online']) {
    const p = show[k], was = before[k];
    if (!p.follows) continue;
    if (was.price && was.fiat === p.fiat && (was.follows || live)) p.price = was.price;
    else if (live && was.price && was.fiat) p.price = Math.max(1, Math.round((was.price * p.fiat) / was.fiat));
    else p.price = satsFrom(p.fiat, await gbpNow());
  }
  if (!show.replay.follows) return;
  const to = again(show), was = before.replay;
  Object.assign(show.replay, live && was.mode === 'on' && was.price && was.price < to.price ? { price: was.price, fiat: was.fiat } : to);
}

// The gig as it is now, its sats brought up to date if Bitcoin has moved. Asked before anybody is told a price.
export async function reprice(settled) {
  const { show } = settled;
  if (!show.ticket.follows && !show.online.follows) return settled;
  const held = notOpen(settled);
  if (!held && (await stageNow(show)) !== 'doors') return settled;
  const gbp = await gbpNow();
  if (!gbp) return settled;
  const next = structuredClone(show);
  for (const k of ['ticket', 'online']) {
    const p = next[k], to = p.follows ? satsFrom(p.fiat, gbp) : p.price;
    if (!p.price || Math.abs(to - p.price) >= p.price * MOVED) p.price = to;
  }
  if (next.replay.follows) Object.assign(next.replay, again(next));
  if (JSON.stringify(next) === JSON.stringify(show)) return settled;
  // Only the gig that was read, and only if the show hasn't been started meanwhile.
  await run(`UPDATE shows SET settings = ?, updated = ? WHERE id = 'current' AND updated = ? AND (? OR COALESCE((SELECT value FROM kv WHERE key = 'stage'), '"doors"') = '"doors"')`, JSON.stringify(next), now(), settled.updated, held ? 1 : 0);
  return currentShow();
}
// A route's first step: whoever reads the gig after it in this request reads today's prices.
export const pricesNow = async (c) => { const settled = await reprice(await current(c)); c.current = Promise.resolve(settled); return null; };
