// The refund line fans see before paying (session 82), shared by the server and the fan's page (no imports: the page
// bundles it). The policy itself and why: server/refunds.js.
export const REFUND_DAYS = [1, 2, 3, 7];
export const cleanRefunds = (x) => (x?.mode === 'until' && REFUND_DAYS.includes(Number(x.days)) ? { mode: 'until', days: Number(x.days) } : { mode: 'none' });
const PLAIN = 'No refunds, unless the gig is cancelled or moved.'; // Rajesh, session 85
// The last day a venue ticket can go back ("Tue 8 Dec"), while it's still to come; '' otherwise. date: the gig's
// YYYY-MM-DD; today: UK date now.
function lastDay(policy, { date, today }) {
  if (policy?.mode !== 'until' || !/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return '';
  const until = new Date(`${date}T12:00:00Z`);
  until.setUTCDate(until.getUTCDate() - policy.days);
  if (today && today > until.toISOString().slice(0, 10)) return '';
  return until.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}
// The fan's line. kind: 'room' (a venue ticket) or 'home' (Watch online, always the plain line).
export function refundLine(policy, { kind, date, today }) {
  const day = kind === 'room' && lastDay(policy, { date, today });
  return day ? `Refunds until ${day}, or if the gig is cancelled or moved.` : PLAIN;
}
// Two tickets on one page (Rajesh, 30 Dec: too much writing): a short line each, or one when it's the same for both.
export function refundLines(policy, { date, today }) {
  const day = lastDay(policy, { date, today });
  return day ? [`Room tickets: refunds until ${day}.`, 'Gig cancelled or moved: refunds on both.'] : [PLAIN];
}
