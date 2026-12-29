// The till receipt's lines and Takings' figures in words, from a gig's line (server/closing.js gigLine) and nothing else, so
// the receipt reads the same while the gig is on and for good after (kp01). No page here: test/kept.test.js reads it too.
export const n = (v) => Number(v || 0).toLocaleString('en-GB');
export const sats = (v) => `${n(v)} sats`;
// Card money is pounds (session 62b), in pence. Session 83: −£1.30, never £-1.30 (Stripe keeps its fee on a refund).
export const gbp = (p) => `${p < 0 ? '−' : ''}£${(Math.abs(p) / 100).toFixed(2)}`;
export const shortDay = (d) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/London' }) : '');

const RULE = { rule: true };
const p = (text, cls = '') => ({ p: text, cls });
// Each line: [what, how much, class, muted], or { p, cls } for words alone, or { rule }. Always in sats. test: the test mint's.
export function slipLines(g, { folded = false, test = true } = {}) {
  const out = [p('THE NUTPUB', 'mark')];
  if (g.artist) out.push(p(folded ? [g.artist, shortDay(g.date)].filter(Boolean).join(' · ') : g.artist));
  if (!folded) out.push(p([shortDay(g.date), g.venue || g.page].filter(Boolean).join(' · ')));
  out.push(RULE);
  const t = g.tickets || {};
  // A free gig (wn15): who took a ticket and who came, and no money lines where there was no money.
  if (t.free && !g.sats && !g.card) return [...out, [`${n(t.room)} × free ticket`, ''], ['Came in', `${n(t.inside || 0)} of ${n(t.room)}`, '', true], RULE, p('Thank you for sharing the night with us.')];
  if (!folded) {
    // The door counts everybody, so the room is all of them; tickets by card (session 80) go on the card lines, not beside the
    // sats. A gig kept before kp01 doesn't say which were by card.
    const room = t.room || 0, home = t.home || 0, roomSats = room - (t.roomCard || 0), homeSats = home - (t.homeCard || 0);
    if (roomSats) out.push([`${n(roomSats)} × venue ticket`, t.roomSats == null ? (home ? '' : n(t.sats)) : n(t.roomSats)]);
    if (room) out.push(['Let in at the door', `${n(t.inside || 0)} of ${n(room)}`, '', true]);
    if (homeSats) out.push([`${n(homeSats)} × online ticket`, t.roomSats == null ? (room ? '' : n(t.sats)) : n((t.sats || 0) - t.roomSats)]);
    if (!room && !home && t.sats) out.push(['Tickets', n(t.sats)]);
    if (g.home) out.push(['Watching online', n(g.home)]);
    if (g.replay) out.push(['Replays', n(g.replay)]);
    if (g.tips) out.push([g.tipsN ? `${n(g.tipsN)} × tip` : 'Tips', n(g.tips)]);
    if (g.own) out.push(['Your own tips, back again', n(g.own)]); // the artist's tips for the chat (as01c)
    if (g.drinksAll || g.poured) out.push(['Free first drink', g.drinksAll ? `${n(g.poured || 0)} of ${n(g.drinksAll)} poured` : `${n(g.poured)} poured`, '', true]);
    if (g.drinks) out.push([g.drinksN ? `${n(g.drinksN)} × unpoured drink` : 'Unpoured drinks', n(g.drinks)]);
    out.push(RULE);
  }
  out.push(['YOURS', sats(g.sats), 'tot']);
  // The NutPub's fee on every receipt, folded too (Rajesh 15 Nov: after Finish gig it was missing).
  const pct = g.feePercent ?? 10;
  out.push([`The NutPub's ${pct}%`, `(${n(Math.round((((g.sats || 0) - (g.own || 0)) * pct) / 100))})`], ...(g.demo ? [] : [p('not taken on the test mint', 'small')]));
  // Card tips (session 62b): pounds, through the artist's own Stripe; the fee there is Stripe's application fee.
  const c = g.card;
  if (c?.count || c?.tickets) {
    out.push(RULE);
    if (folded) out.push(['By card', gbp(c.pence)]);
    else {
      if (c.count) out.push([`${n(c.count)} × card tip`, gbp(c.tipPence ?? c.pence)]);
      if (c.tickets) out.push([`${n(c.tickets)} × ticket by card`, gbp(c.ticketPence)]); // session 80
      if (c.refunds) out.push([`${n(c.refunds)} × refunded in Stripe`, `(${gbp(c.refundPence)})`]); // session 81
      if (c.stripeFee != null) out.push(['Stripe’s fee', `(${gbp(c.stripeFee)})`]);
      out.push([`The NutPub's ${pct}%`, `(${gbp(c.nutpub || 0)})`]);
      if (c.net != null) out.push(['Stripe pays you', gbp(c.net)]);
      // Card drinks poured (session 83): in the tickets' pounds; the artist settles them with the venue.
      if (c.poured) out.push([`${n(c.poured)} card drink${c.poured === 1 ? '' : 's'} poured: pay the bar`, gbp(c.barPence)]);
    }
    if (!g.demo) out.push(p('through your own Stripe, test mode', 'small'));
  }
  // A free stream's cost, paid up front (session 35): the artist's own money, so not in YOURS or the fee.
  if (g.upfront) {
    out.push(['Free stream, paid before the gig', `(${n(g.upfront)})`]);
    if (!folded) out.push(p('from your own wallet, to the NutPub', 'small'));
  }
  // Tips for the chat: the artist's own money out, as it's in YOURS coming back, so the two come to nothing but the mint's charge.
  if (g.own) out.push(['Set aside for the chat, by you', `(${n(g.own)})`], ...(g.ownFee ? [['Mint transaction fee', `(${n(g.ownFee)})`]] : []));
  out.push(RULE);
  const m = g.moved;
  if (m?.amount) {
    out.push(['Moved to your own wallet', n(m.amount)]);
    if (!folded && m.fee) out.push(['Mint fees', n(m.fee)]);
  } else if (m) out.push(['Moved to your own wallet', '✓']);
  out.push(RULE);
  if (g.demo) out.push(p('*** DEMO ***', 'test')); // fr01: an invited stage's paid gig, before its first real one
  else if (folded) out.push(p('Thank you for sharing the night with us.'));
  else if (test) out.push(p('*** TEST SATS. NO REAL MONEY. ***', 'test'));
  return out;
}

// A free gig's one tile (wn15): the tickets out and who came, never a nought (kp01).
export function freeTile(room) {
  const { count = 0, inside = 0 } = room || {};
  if (!count) return { figure: 'None yet', words: '' };
  return { figure: n(count), words: `free ticket${count === 1 ? '' : 's'}${inside ? ` · ${n(inside)} came in` : ''}` };
}
// Your recordings: not on a gig with no stream (kp01), unless one from the gig before is still there to save.
export const showRecordings = ({ stream, list }) => stream !== 'off' || list.length > 0;
