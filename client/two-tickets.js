// Somebody's ticket link on a phone that already has a ticket (session fx03): the phone's own is never replaced without
// asking, and never lost. Said yes to, the link's ticket shows, and the one before it waits here, whole (its pass, its 32
// bytes, what the site last said about it), to be shown again. A phone with no ticket takes the link's at once: that's
// moving your own from the laptop, one scan.
const PASS = (keep) => `nutpub-pass${keep}`;
const TICKET = (keep) => `nutpub-ticket${keep}`;
const ME = 'nutpub-ticket-me'; // kept-ticket.js: a room ticket with no signal
const OTHERS = (keep) => `nutpub-others${keep}`;
const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch {} };
const isPass = (p) => typeof p === 'string' && /^[\w-]{8,128}$/.test(p);

// The link's ticket: { pass, seed }, or null.
export function linkOf(hash) {
  const q = new URLSearchParams(String(hash).slice(1));
  const pass = q.get('ticket'), seed = q.get('seed');
  return isPass(pass) ? { pass, seed: /^[\w-]{43}$/.test(seed || '') ? seed : null } : null;
}
export const passHere = (keep) => { const p = get(PASS(keep)); return isPass(p) ? p : null; };
// Read back as if a stranger had written it.
export function othersHere(keep) {
  let list = null;
  try { list = JSON.parse(get(OTHERS(keep)) || '[]'); } catch {}
  return (Array.isArray(list) ? list : []).filter((o) => isPass(o?.pass) && (o.ticket == null || typeof o.ticket === 'string') && (o.me == null || typeof o.me === 'string'));
}
const keepOthers = (keep, list) => put(OTHERS(keep), list.length ? JSON.stringify(list.slice(-10)) : null);
const now = (keep) => ({ pass: passHere(keep), ticket: get(TICKET(keep)), me: keep ? null : get(ME) });
function show(keep, t) {
  put(PASS(keep), t.pass);
  put(TICKET(keep), t.ticket ?? null);
  if (!keep) put(ME, t.me ?? null);
}
// The link's ticket takes this phone's place; the one that was here (if it was a ticket) waits with the others.
export function takeLink(link, keep, had) {
  const was = now(keep);
  if (was.pass !== link.pass || link.seed) show(keep, { pass: link.pass, ticket: link.seed ? JSON.stringify({ pass: link.pass, seed: link.seed }) : was.pass === link.pass ? was.ticket : null });
  keepOthers(keep, [...othersHere(keep).filter((o) => o.pass !== link.pass && o.pass !== was.pass), ...(had && was.pass && was.pass !== link.pass ? [was] : [])]);
}
// Show my other ticket: the one that has waited longest; this one waits instead.
export function showOther(keep) {
  const [next, ...rest] = othersHere(keep);
  if (!next) return false;
  const was = now(keep);
  show(keep, next);
  keepOthers(keep, [...rest, ...(was.pass && was.pass !== next.pass ? [was] : [])]);
  return true;
}
export const forgetOther = (pass, keep) => keepOthers(keep, othersHere(keep).filter((o) => o.pass !== pass));

// Whether a pass is a ticket here. The site's word; with no answer, the copy kept for no signal. ask: a question asked
// again until it's answered.
export async function isTicket(pass, ask, kept) {
  const me = { headers: { 'X-Pass': pass } };
  const r = kept ? await fetch('/api/door/me', { ...me, signal: AbortSignal.timeout(4000) }).catch(() => null) : await ask('/api/door/me', me);
  if (r?.ok) return (await r.json().catch(() => ({}))).ticket === true;
  return r?.status === 403 ? false : !!kept;
}
