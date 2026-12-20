// The gig's stub (session 70b): on the gig's own pages (Plan gig, Show Time, Takings), under the tabs, like a ticket's
// stub: the date (Tonight on the day), the venue and when the stream starts, so it's clear which gig these pages are
// for. Cellar and Keys have none (they're kept for every gig), nor does a gig with no date yet.
import { clock } from '/js/ticketview.js';

const head = document.querySelector('.board-head');
if (head && !['cellar', 'keys'].includes(document.body.dataset.room)) {
  const r = await fetch('/api/show', { cache: 'no-store' }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
  const s = r?.show;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s?.date || '')) {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' }) === s.date;
    const day = today ? 'Tonight' : new Date(`${s.date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
    const stub = Object.assign(document.createElement('p'), { className: 'gig-stub' });
    const where = Object.assign(document.createElement('span'), { textContent: s.venue || 'Online' });
    if (s.streams) where.append(Object.assign(document.createElement('small'), { textContent: `Starts ${clock(s.streams)}` }));
    stub.append(Object.assign(document.createElement('b'), { textContent: day }), where);
    head.after(stub);
  }
}
