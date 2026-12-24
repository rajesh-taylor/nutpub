// The gig's stub (session 70b): on the gig's own pages (Plan gig, Show Time, Takings), under the tabs, like a ticket's
// stub: the date (Tonight on the day, Today at a meetup), the venue and when the stream starts, so it's clear which gig these pages are
// for. Cellar and Keys have none (they're kept for every gig), nor does a gig with no date yet.
import { clock, todayWord } from '/js/ticketview.js';

const head = document.querySelector('.board-head');
async function draw() {
  const r = await fetch('/api/show', { cache: 'no-store' }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
  const s = r?.show;
  const off = { postponed: 'Postponed', cancelled: 'Cancelled' }[r?.called?.state]; // mo36a: said here too, on every page of the gig's
  document.body.dataset.called = off || ''; dispatchEvent(new Event('gig-called')); // Show Time: nothing to start (showtime.js)
  document.querySelector('.gig-stub')?.remove();
  if (!off && !/^\d{4}-\d{2}-\d{2}$/.test(s?.date || '')) return;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' }) === s.date;
  const day = off || (today ? todayWord(s) : new Date(`${s.date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }));
  const stub = Object.assign(document.createElement('p'), { className: 'gig-stub' });
  const where = Object.assign(document.createElement('span'), { textContent: s.venue || 'Online' });
  if (s.streams && !off) where.append(Object.assign(document.createElement('small'), { textContent: `Starts ${clock(s.streams)}` }));
  stub.append(Object.assign(document.createElement('b'), { textContent: day }), where);
  head.after(stub);
}
if (head && !['cellar', 'keys'].includes(document.body.dataset.room)) {
  await draw();
  addEventListener('gig-moved', draw); // Plan gig: a new date, Postpone, Cancel, Undo (setup/plans.js)
}
