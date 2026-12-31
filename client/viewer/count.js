// A gig paid by the minute (dg01f; drawn in dg01e, pictures 2 and 3): the sums and the words of the count on the wallet card, alone,
// so the tests can check them. watch.js draws it, player.js keeps to it. What's counted is all that has left the wallet to watch:
// the ten seconds paid for and the mint's fee on each, so the count and the balance always move together.
export const LIMIT = 500; // sats, until the fan changes it
export const MOST = 1_000_000;
const plain = (n) => Number(n).toLocaleString('en-GB');

// Small money reads in pence or cents: "£0.00 so far" would be a charge the count doesn't show. per: one bitcoin, in that money.
const COIN = { gbp: 'p', usd: '¢', eur: 'c' };
const SIGN = { gbp: '£', usd: '$', eur: '€' };
export function amount(n, unit = 'btc', per = 0) {
  if (!SIGN[unit] || !per) return plain(n);
  const v = (n / 1e8) * per;
  return v < 1 ? `${(v * 100).toFixed(1).replace(/\.0$/, '')}${COIN[unit]}` : `${SIGN[unit]}${v.toFixed(2)}`;
}
// Its words, in parts. read: how the page reads its amounts now.
// most: both ways are on sale (ww01), and that's the whole show's price: the artist's own sats never go past it. charge: the mint takes
// its own on top.
export const countWords = ({ perMinute, spent, fees, limit, most = 0, charge = 0, read = plain, sats = true }) => ({
  rate: `${read(perMinute)}${sats ? ' sats' : ''} a minute`,
  far: `${read(spent)} so far${fees ? ' with fees' : ''}`,
  stops: most ? `Never more than ${read(most)}${charge ? ' + fees' : ''}` : `Stops by itself at ${read(limit)}`,
  film: `${read(spent)}${sats ? ' sats' : ''} so far`, // on the film in full screen, the comments hidden or not
});
// The minutes have come to the whole show's price, or it was bought in another tab.
export const YOURS = { rate: 'Nothing more to pay', stops: 'The whole show is yours.' };
// What was typed as a new limit: a whole number of sats, or null.
export function limitFrom(text) {
  const n = Number(String(text ?? '').replace(/[\s,.]/g, ''));
  return Number.isInteger(n) && n > 0 && n <= MOST ? n : null;
}
