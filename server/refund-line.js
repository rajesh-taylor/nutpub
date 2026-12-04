// The refund line fans see before paying (session 82), shared by the server and the fan's page (no imports: the page
// bundles it). The policy itself and why: server/refunds.js.
export const REFUND_DAYS = [1, 2, 3, 7];
export const cleanRefunds = (x) => (x?.mode === 'until' && REFUND_DAYS.includes(Number(x.days)) ? { mode: 'until', days: Number(x.days) } : { mode: 'none' });
// The fan's line. kind: 'room' (a venue ticket) or 'home' (Watch online, always the plain line). date: the gig's
// YYYY-MM-DD; today: UK date now. "Refunds until" only while that day is still to come.
export function refundLine(policy, { kind, date, today }) {
  const plain = 'No refunds, unless the gig is cancelled or moved.'; // Rajesh, session 85
  if (kind !== 'room' || policy?.mode !== 'until' || !/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return plain;
  const until = new Date(`${date}T12:00:00Z`);
  until.setUTCDate(until.getUTCDate() - policy.days);
  const last = until.toISOString().slice(0, 10);
  if (today && today > last) return plain;
  const day = until.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  return `Refunds until ${day}. After that, only if the gig is cancelled or moved.`;
}
