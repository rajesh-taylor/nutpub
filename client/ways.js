// The two ways to watch online (session ww01): the whole show at one price, or by the minute, or both on one gig. What's sold, what's
// left to pay, and the words of the sum on Plan gig. No page and no database in here: the server and the pages keep to the same rules
// (test/two-ways.test.js).
//
// A gig's settings (server/shows.js clean): stream.mode 'ticket' is the whole show alone, 'pay' is by the minute, and 'pay' with
// stream.whole is both. An older gig by the minute may have a price left in online: without stream.whole it was never on sale.
export const sellsMinutes = (show) => show?.stream?.mode === 'pay';
export const sellsWhole = (show) => show?.stream?.mode === 'ticket' || (sellsMinutes(show) && show.stream.whole === true);
export const sellsBoth = (show) => sellsMinutes(show) && sellsWhole(show);

// Where both are sold the minutes count towards the whole show, and stop at its price (Rajesh, 31 Dec): nobody pays more for the minutes
// than for all of it. paid: the sats this browser has paid for minutes tonight. The mint's charge isn't in it: it went to the mint.
export const wholeLeft = (show, paid = 0) => Math.max(0, (show?.online?.price || 0) - (sellsBoth(show) ? paid : 0));
// What the next minute (or ten seconds) costs: its price, or what's left to the whole show's if that's less.
export const nextPrice = (show, price, paid = 0) => (sellsBoth(show) && show.online?.price ? Math.min(price, wholeLeft(show, paid)) : price);
// The same share of the pounds, up to the penny, for whoever pays the rest by card.
export const penceLeft = (show, pence, paid = 0) => {
  const whole = show?.online?.price;
  return !pence || !paid || !sellsBoth(show) || !whole ? pence : Math.ceil((pence * wholeLeft(show, paid)) / whole);
};

// The whole show has just become theirs, on one page: this browser's others hear it, so one counting the minutes stops at once. Kept
// for nothing else: the server says who has a ticket. keep: the pass's own ending (viewer/base.js).
export const wholeHeard = (keep) => { try { localStorage.setItem(`nutpub-ticket-all${keep}`, String(Date.now())); } catch {} };

// ---- Plan gig: what the minutes come to, or, where both are sold, when they've paid for the whole show and stop. minutes: the show's
// length. free: the first ones.
const n = (v) => Number(v).toLocaleString('en-GB');
const NB = '\u00a0';
const span = (m) => (m < 60 ? `${m}${NB}minutes` : `${Math.floor(m / 60)}${NB}h${m % 60 ? `${NB}${m % 60}${NB}min` : ''}`);
const long = (m) => (m % 60 ? span(m) : `${m / 60}${NB}${m === 60 ? 'hour' : 'hours'}`);
export function sumWords({ perMinute, whole = 0, minutes, free = 0 }) {
  if (!perMinute || !minutes || free >= minutes) return '';
  const all = perMinute * (minutes - free);
  const first = `${long(minutes)}: ${n(all)}${NB}sats.`;
  if (!whole) return first;
  if (whole === all) return `${first} The same as the whole show.`;
  return whole > all ? `${first} The whole show costs more.` : `After ${span(free + Math.floor(whole / perMinute))} they’ve paid for the whole show, and pay no more.`;
}

// ---- A button's sats in thousands (Rajesh, 31 Dec: "26,000 sats can be 26K sats"). Up to the next hundred, so it never says less than
// what's paid; under 10,000 whole. Where it's paid, the exact sats.
export const thousands = (v) => (v < 10_000 ? n(v) : `${n(Number((Math.ceil(v / 100) / 10).toFixed(1)))}K`);
