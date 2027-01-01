// Add sats (session as01b): the sums, and which invoice is on show. No page in here, only the rules: test/topping.test.js runs them.
// The player's card (viewer/adding.js) and Pay in Bitcoin on the ticket page (ticketpage/bitcoin.js) both use them.

// ---- What a minute costs whoever watches: the gig's price, which is the artist's, and the mint's charge on top, always (Rajesh,
// 28 Dec). The mint takes its charge on every payment, one each ten seconds, or one a minute for live video. It's the mint's own,
// asked of the mint (client/wallet.js charge), never a fixed one: some take nothing.
export const chargeOf = (ppk) => Math.ceil(((Number(ppk) || 0) * 10) / 1000); // up to ten coins a payment
export const costOf = (perMinute, charge = 0, live = false) => (live ? perMinute + charge : 6 * (Math.ceil(perMinute / 6) + charge));
// Where it stops by itself until the fan says otherwise.
export const limitOf = (perMinute, charge = 0) => Math.max(500, 6 * costOf(perMinute || 0, charge));

// When the gig ends, in ms, from Plan gig's own times (Ends can be past midnight), or null. opensAt: its start, in seconds. demo: its
// night is weeks away, so it's as if it had just begun.
export function endsAt({ starts, ends, opensAt, now, demo = false }) {
  const [a, b] = [starts, ends].map((t) => (/^\d\d:\d\d$/.test(t || '') ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : null));
  if (a === null || b === null || (!demo && !opensAt)) return null;
  return (demo ? now : opensAt * 1000) + ((b - a + 1440) % 1440) * 60_000;
}
const LEAST = 10; // minutes: fewer isn't worth a trip to the wallet
// Whole minutes to that end, less the ones already in the wallet (left), never short; no end set, an hour.
export const toTheEnd = ({ now, ends, left = 0 }) => Math.max(LEAST, (ends ? Math.ceil((ends - now) / 60_000) : 60) - left);
// Both ways on sale (ww01): the sats from here to the whole show's price, the mint's charge on each payment in them. Past it nothing is
// paid. left: what's still to pay. price: of one payment, a minute's or ten seconds'.
export const restOf = (left, price, charge = 0) => (left > 0 && price ? left + Math.ceil(left / price) * charge : 0);
export const minutesLeft = (have, cost) => (cost ? Math.floor(have / cost) : 0);
export const lowAt = (have, cost) => minutesLeft(have, cost) <= 2;
// Custom: minutes where watching is paid for, sats where only tips are.
export const stepOf = (minutes) => (minutes ? { step: 10, least: LEAST, first: 30, most: 600 } : { step: 1000, least: 1000, first: 2000, most: 100_000 });

// ---- How long an invoice lasts, in ms: the mint's own end for it (expiry, in seconds) or the invoice's, whichever is sooner. Counted
// from when the invoice says it was made, by the mint's clock too: a phone's can be minutes out. null: not one we can read.
const LETTERS = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
export function lifeOf(request, expiry) {
  const text = String(request || '').toLowerCase().replace(/^lightning:/, '');
  const d = [...text.slice(text.lastIndexOf('1') + 1)].map((c) => LETTERS.indexOf(c));
  if (!text.startsWith('ln') || d.length < 7 + 110 || d.includes(-1)) return null;
  const num = (from, n) => d.slice(from, from + n).reduce((t, v) => t * 32 + v, 0);
  let own = 3600;
  for (let i = 7; i + 3 <= d.length - 110; i += 3 + num(i + 1, 2)) if (LETTERS[d[i]] === 'x') own = num(i + 3, num(i + 1, 2));
  return Math.max(0, Math.min(own, expiry ? expiry - num(0, 7) : Infinity)) * 1000;
}

// ---- The invoice on show, for as long as the card is open. ask(sats): the one wanted now. Another comes a minute before it runs out,
// without a word, and every one shown before is still asked about: whichever is paid lands, once. close(): the card has gone; one
// paid after that is landed by the wallet itself. poke(): the page is back in sight, so ask now.
// show(invoice, or null and why not), landed(sats, id), away(): nobody's looking.
const EVERY = 2500; const REST = 600; const AGAIN = 4000; const SLOW = 15_000;
const LATE = 10 * 60_000; // paid at the last moment: asked about this long after it ran out
export function invoices({ wallet, show, landed, away = () => document.hidden, now = Date.now, wait = (ms) => new Promise((ok) => setTimeout(ok, ms)) }) {
  const all = new Map(); // by id: every one asked for while the card has been open
  let want = 0; let pressed = 0; let on = null; let open = true; let awake = []; let going = false;
  const nap = (ms) => { let up; return Promise.race([wait(ms), new Promise((ok) => { up = ok; awake.push(ok); })]).then(() => { awake = awake.filter((x) => x !== up); }); };
  const poke = () => { for (const ok of awake.splice(0)) ok(); };
  const ending = (x) => x.until - now() <= Math.min(60_000, x.life / 4);
  async function next() {
    const sats = want;
    let x = [...all.values()].find((i) => i.sats === sats && !ending(i)); let why = null;
    if (!x) {
      const asked = wallet.topup(sats, { again: true }).then((i) => { const it = { ...i, sats, life: i.until - now() }; all.set(i.id, it); return it; }); // slow to come: still asked about
      x = await Promise.race([asked, wait(SLOW).then(() => null)]).catch((e) => { why = e; return null; });
      asked.catch(() => {});
    }
    if (!open || want !== sats) return;
    if (x) { on = x; show(x); return; }
    if (!on || on.sats !== sats || on.until <= now()) { on = null; show(null, why); }
    await nap(AGAIN);
  }
  async function asking() {
    while (open) {
      while (open && on && now() - pressed < REST) await wait(REST - (now() - pressed)); // + pressed again and again: only the last
      if (open && want && (!on || on.sats !== want || ending(on))) await next(); else await nap(EVERY);
    }
  }
  async function looking() {
    for (let i = 0; open; i += 1) {
      await nap(EVERY);
      if (!open || away()) continue;
      await Promise.all([...all.values()].map(async (x) => {
        if (x !== on && i % 4 && now() < x.until) return; // the one on show each time, the others now and then
        if (await wallet.topupDone(x.id).catch(() => false)) { if (open && all.delete(x.id)) landed(x.sats, x.id); } else if (now() > x.until + LATE) all.delete(x.id);
      }));
    }
  }
  return {
    // Pressed back to what's on show: shown again at once, as the press took it away.
    ask(sats) { if (on && on.sats === sats && !ending(on)) { want = sats; show(on); return; } if (sats === want) return; want = sats; pressed = now(); if (!going) { going = true; asking(); looking(); } poke(); },
    poke, close() { open = false; poke(); },
  };
}
