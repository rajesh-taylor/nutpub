// A fan's room ticket with no signal (session wn14e): what the site last said about it (/api/door/me), kept in this browser
// beside the ticket itself, so the ticket page opens to the door QR. Of the door's list of who's in, only this ticket's own
// line. Read back as if a stranger had written it: anything odd, and the page asks the site as it always did.
const KEY = 'nutpub-ticket-me';
const HEX = /^[0-9a-f]{64,66}$/;
const is = (like, v) => typeof v === 'string' && like.test(v);
export function readMe(text, pass) {
  let k = null;
  try { k = JSON.parse(text); } catch { return null; }
  const d = k?.d;
  if (!pass || k?.pass !== pass || !d || d.ticket !== true || d.ticketKind !== 'room') return null;
  const s = d.sig;
  const sig = s && typeof s === 'object' && is(HEX, s.C_) ? s : null;
  return { ticket: true, ticketKind: 'room', ticketSats: Number.isSafeInteger(d.ticketSats) ? d.ticketSats : 0, ticketAt: null, passkey: d.passkey === true, passkeyIds: [], soldOut: d.soldOut === true,
    blind: is(HEX, d.blind) ? d.blind : null, sig, code: is(/^[0-9a-f]{24}$/, d.code) ? d.code : null,
    inside: Array.isArray(d.inside) ? d.inside.filter((r) => Array.isArray(r) && typeof r[0] === 'string' && typeof r[1] === 'string' && Number.isFinite(Date.parse(r[1]))).slice(0, 1) : [] };
}
export const keptMe = (pass) => { try { return readMe(localStorage.getItem(KEY), pass); } catch { return null; } };
// The site's clock less this phone's, when it last answered: a page opened from its kept copy carries the clock of the
// moment it was kept, so its door QR would be minutes old (Rajesh's iPhone, 20 Dec).
export const keptSkew = () => { try { const s = JSON.parse(localStorage.getItem(KEY))?.skew; return Number.isFinite(s) && Math.abs(s) < 86_400_000 ? s : 0; } catch { return 0; } };
export function keepMe(pass, d, short, skew = 0) {
  const { ticket, ticketKind, ticketSats, passkey, soldOut, blind, sig, code = null } = d;
  try { localStorage.setItem(KEY, JSON.stringify({ pass, skew, d: { ticket, ticketKind, ticketSats, passkey, soldOut, blind, sig, code, inside: (d.inside || []).filter(([y]) => y === short) } })); } catch {}
}
export const dropMe = () => { try { localStorage.removeItem(KEY); } catch {} };
