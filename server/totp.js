// The door QR's 10-second step: the phone signs its venue ticket again each step (BIP-340, server/blind.js) and the
// door takes this step or the one either side, so a QR, or a screenshot of it, lasts 10 to 20 seconds (tp04, Rajesh
// 9 Dec; 15-second steps from session 75, 30-second before). The old time code (RFC 6238) went in session 57; only the step is left.
export const STEP = 10;
export const stepAt = (ms) => Math.floor(ms / 1000 / STEP);
// When the fan's page first shows the door QR (session 75): the start time the day before, or 00:00 the day before with
// no start time, as London's wall clock ("2026-12-04T20:00"), compared with the page's ukNow().
export function qrFrom(date, hhmm) {
  const t = new Date(`${date}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() - 1);
  return `${t.toISOString().slice(0, 10)}T${hhmm || '00:00'}`;
}
