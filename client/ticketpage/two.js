// Two tickets on one phone (ticketpage.js, session fx03): the question when somebody's ticket link is opened on a phone
// that has a ticket, and the way back to the one that waits (client/two-tickets.js).
import { linkOf, takeLink, showOther, othersHere, forgetOther, isTicket } from '../two-tickets.js';
import { $, PREVIEW, KEEP, ask, asked, pass } from './base.js';

export const TWO_WORDS = {
  title: 'You already have a ticket',
  line: 'This link is for a different one. Your own ticket stays here.',
  keep: 'Keep showing mine',
  open: 'Show the other one',
  back: 'Show my other ticket',
};
const again = () => { history.replaceState(null, '', location.pathname + location.search); location.reload(); }; // the page draws the ticket that's here now
export function twoStart() {
  if (PREVIEW) return;
  for (const [id, w] of [['two-h', 'title'], ['two-line', 'line'], ['two-keep', 'keep'], ['two-open', 'open'], ['two-back', 'back']]) $(id).textContent = TWO_WORDS[w];
  $('two-keep').onclick = () => { history.replaceState(null, '', location.pathname + location.search); $('tp-two').hidden = true; };
  $('two-open').onclick = () => { takeLink(asked, KEEP, true); again(); };
  $('two-back').onclick = () => { if (showOther(KEEP)) again(); };
  $('tp-two').hidden = !asked;
  addEventListener('hashchange', () => { if (linkOf(location.hash)) location.reload(); }); // a link opened in the tab this page is in: only the # changes, so it's read again
  if (!asked) others().catch(() => {});
}
// Only while the one waiting is still a ticket: a night that's over takes it away.
async function others() {
  for (const o of othersHere(KEEP)) {
    if (o.pass !== pass && await isTicket(o.pass, ask, null)) { $('two-back-row').hidden = false; return; }
    forgetOther(o.pass, KEEP);
  }
}
