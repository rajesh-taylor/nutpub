// If plans change (mo36a, Rajesh 21 Dec; server/plans.js): Postpone and Cancel this gig, at the top of Plan gig once it has
// a date (tp09); how it stands and what's next there too. A free gig only, the artist only, their passkey pressed again.
import { ask, tell } from '/js/ask.js';
import { newsText, dayShort, atClock } from '/js/ticketview.js';
import { $, show, api, saved, site, status, form } from './main.js';
import { ticketsOut, fixAfterSale } from './prices.js';

let called = null;
let path = '';
let passkeys = [];
let keyed = null; // the passkey's code, loaded and warmed ahead, so its sheet opens straight from the press (Safari)
export const calledNow = () => called;
const off = () => ['postponed', 'cancelled'].includes(called?.state);
const dayLong = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const btn = (text, kind, go) => { const b = Object.assign(document.createElement('button'), { type: 'button', className: `btn ${kind}`, textContent: text }); b.onclick = go; return b; };

const it = () => (show.meetup ? 'meetup' : 'gig');
// "12 tickets are out. If plans change:" (main.js redraws it as the tickets are counted, or Gig | Meetup is pressed).
export function plansSay() {
  const n = ticketsOut();
  $('plans-say').textContent = `${n ? `${n} ticket${n === 1 ? ' is' : 's are'} out. ` : ''}If plans change:`;
  $('cancel-gig').textContent = `Cancel this ${it()}`;
}
let was = null;
export function drawPlans(res) {
  if ('called' in res) called = res.called;
  if (res.path) path = res.path;
  const state = off() ? called.state : '';
  const stub = `${show.date} ${state} ${show.streams} ${!!show.meetup}`; // the stub under the tabs (gig-stub.js): Today at a meetup
  if (was !== null && was !== stub) dispatchEvent(new Event('gig-moved'));
  was = stub;
  document.body.dataset.called = state;
  const free = show.ticket?.on && show.ticket.free && show.stream?.mode === 'off';
  $('ready-box').hidden = !!state;
  form.querySelector('[data-path="date"]').disabled = state === 'cancelled';
  $('plans-card').hidden = !free || !!state || !show.date;
  $('plans-moved').hidden = called?.state !== 'moved';
  if (called?.state === 'moved') $('plans-moved').firstElementChild.textContent = `Was ${dayShort(called.was)}. The ticket page says so.`;
  const top = $('plans-top');
  top.hidden = !state;
  if (!state) return;
  const [head, line, row] = [top.querySelector('h2'), top.querySelector('p'), top.querySelector('.plans-row')];
  row.replaceChildren();
  if (state === 'postponed') {
    head.textContent = called.warn ? 'No new date yet' : 'Postponed';
    line.textContent = called.warn ? `${called.days} day${called.days === 1 ? '' : 's'} left. Then the ${it()} cancels itself and the ticket page says so.` : `Set a new date by ${dayLong(called.by)}, or the ${it()} cancels itself.`;
    const date = btn('Set a new date', called.warn ? 'primary' : 'quiet', () => { const d = form.querySelector('[data-path="date"]'); d.scrollIntoView({ block: 'center' }); d.focus(); });
    const share = btn('Share the news', called.warn ? 'quiet' : 'primary', news);
    row.append(...(called.warn ? [date] : [share, date]), ...(called.undo ? [btn(`Undo · back to ${dayShort(called.was)}`, 'quiet', () => change('undo-postpone', {}))] : []), btn(`Cancel this ${it()}`, 'quiet', cancelIt));
  } else {
    head.textContent = 'Cancelled';
    line.textContent = called.undo ? `Undo until ${dayShort(new Date(called.undo).toLocaleDateString('en-CA', { timeZone: 'Europe/London' }))}, ${atClock(called.undo)}.` : called.auto ? 'It went 90 days with no new date. The ticket page says it’s cancelled.' : 'The ticket page says so.';
    row.append(btn('Share the news', 'primary', news));
    if (called.undo) row.append(btn('Undo', 'quiet', undoIt));
    row.append(btn(`Plan the next ${it()}`, 'quiet', nextIt));
  }
}

async function news() {
  const text = newsText(show, called, `${site}${path}`);
  if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ text }); } catch {} return; }
  await ask({ title: 'Share the news', text: text.split('\n').join('\n\n'), yes: 'Copy', no: 'Close' }).then(async (yes) => { if (yes) { try { await navigator.clipboard.writeText(text); status('Copied.', 'ok'); } catch { await tell('Copy it from here', text); } } });
}

// One press of the artist's passkey, then the change. A practice stage has no passkey: nothing is asked.
async function change(what, data) {
  try {
    const press = passkeys.length ? await keyed.signedPress(passkeys) : null;
    if (passkeys.length && !press) return;
    const res = await api('POST', `/api/admin/${what}`, { ...data, press });
    saved({ ...(await api('GET', '/api/show')), called: res.called });
    requestAnimationFrame(() => scrollTo(0, 0)); // at once: Safari drops a smooth one as the page changes under it
  } catch (e) { await tell('That didn’t work', e.detail || e.message); }
  keyed?.warm();
}
const withKey = (words) => (passkeys.length ? `${words} with your passkey` : words);
// Counted at the press: a ticket may have gone out since Plan gig was opened.
const out = async (then) => { await countAgain().catch(() => {}); const n = ticketsOut(); return n ? `${n} ticket${n === 1 ? ' is' : 's are'} out. ${n === 1 ? 'It’ll' : 'They’ll'} ${then}` : 'No tickets are out yet.'; };
const countAgain = async () => { const sold = await api('GET', '/api/admin/sold'); fixAfterSale((sold.room || 0) + (sold.home || 0)); };
const LINE = { label: 'A line from you', placeholder: 'A line from you, for the ticket page', maxLength: 140 };
async function postponeIt() {
  const line = await ask({ title: `Postpone this ${it()}?`, text: await out('work on the new date.'), field: LINE, yes: withKey('Postpone'), no: 'Not now' });
  if (line !== null) await change('postpone', { line });
}
async function cancelIt() {
  const line = await ask({ title: `Cancel this ${it()}?`, text: `${await out('stop working.')} You can undo this for 24 hours.`, field: LINE, yes: passkeys.length ? 'Cancel with your passkey' : `Cancel this ${it()}`, no: `Keep the ${it()}` });
  if (line !== null) await change('cancel', { line });
}
const undoIt = () => change('undo-cancel', {});
async function nextIt() {
  if (!(await ask({ title: `Plan the next ${it()}?`, text: `The page becomes your next ${it()}’s. The cancelled one’s tickets go, and you can’t undo that.`, yes: `Plan the next ${it()}`, no: 'Not now' }))) return;
  try { await api('POST', '/api/admin/next-gig', {}); location.reload(); } catch (e) { await tell('That didn’t work', e.message); }
}

export async function plansStart() {
  $('postpone').onclick = postponeIt;
  $('cancel-gig').onclick = cancelIt;
  $('plans-news').onclick = news;
  if (document.body.dataset.room !== 'night') return;
  const mine = await api('GET', '/api/admin/plans').catch(() => null); // the artist's alone: a producer gets a no
  passkeys = mine?.passkeys || [];
  if (passkeys.length) { keyed = await import('/js/artist-key.js').then((a) => a.sealing()); keyed.warm(); }
}
