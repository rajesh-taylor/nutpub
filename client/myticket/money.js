// Your ticket's prices (or01c): pounds as they're typed, and the words round them. No page in here, so the tests can read it, and the
// server reads a typed price with the same function (server/myticket.js).
import { pounds } from '../ticketview.js';

// "12", "12.50", "12,50" in pence; anything else, or nothing, is null. Never a guess: "1e3" and "£5" are no price.
export function penceOf(v) {
  const t = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim().replace(',', '.') : '';
  if (!/^\d{1,6}(\.\d{0,2})?$|^\.\d{1,2}$/.test(t)) return null;
  const p = Math.round(Number(t) * 100);
  return p >= 1 ? p : null;
}
// What a ticket may cost: as a card takes it (server/cardticket.js okPence), so no price loses its Pay by Card without a word.
export const LEAST = 100, MOST = 50_000;
export const mayCost = (v) => { const p = penceOf(v); return p !== null && p >= LEAST && p <= MOST; };
export const LIMITS = `A price is ${pounds(LEAST)} to ${pounds(MOST)}.`;
// A saved price, in its box: 50, 12.50.
export const asTyped = (fiat) => (fiat ? (Number.isInteger(fiat) ? String(fiat) : fiat.toFixed(2)) : '');

// What comes off, said once under a price (Rajesh, 2 Jan: no sums). fee: the server's own percent. card: this one can be paid by card.
export const feeLines = ({ fee, card }) => [`The NutPub: ${fee}%`, card ? 'Stripe, by card: from 1.5% + 20p' : '', 'During the alpha tests, no NutPub fee on Bitcoin payments.'].filter(Boolean);

// The three lines under the ways to watch (Rajesh, 2 Jan). What the minutes come to, from ways.js sumWords: he'd asked whether anybody
// knew they stop there, so it says so.
export const minutesSay = (words) => words.replace(/^After (.+), and pay no more\.$/, 'With pay by minute, after $1 and pay no more.');
export const keptPrice = (n) => (n > 1 ? `The ${n} tickets sold keep the price they paid.` : n ? 'The ticket sold keeps its price.' : '');
// Which ticks can't come off, and why. home, room: how many are sold. whole, again, minutes: that one stays (server/whole.js waysOut).
export function whatStays({ home = 0, room = 0, whole = false, again = false, minutes = false }) {
  if (!whole && !again) return minutes ? 'Somebody has paid by the minute, so that stays on.' : '';
  const both = whole && again, what = [whole && 'the whole show', again && 'Watch again'].filter(Boolean).join(' and '), on = both ? 'those two stay on.' : 'it stays on.';
  const too = minutes ? ' By the minute stays too: somebody has paid that way.' : '';
  if (home) return `${home > 1 ? 'They include' : 'It includes'} ${what}, so ${on}${too}`;
  if (room && !whole) return `Tickets for the room include ${what}, so ${on}${too}`;
  return minutes && !whole ? 'Somebody has paid by the minute, so that and Watch again stay on.' : `Somebody’s paying now, so what’s in the ticket stays on.${too}`;
}
