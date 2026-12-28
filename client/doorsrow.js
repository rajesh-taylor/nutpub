// Show Time's own line for the doors (dr01): Open the doors, amber while nobody has; then who opened or closed them, and when,
// with Close door entry or Open it again. The same doors as the door phone's and Your ticket's (server/door-open.js), so
// whoever presses, they open once. And if they're open with no phone on the door, a code for one: a Door pass for tonight,
// which opens the door and nothing else (server/crew.js). An artist's own; a producer hears who to ask.
import { ask, whyNot } from './ask.js';
import { atClock, clock, isNight } from './ticketview.js';
import { SAY, sayFor, DOOR_PHONE } from './door-words.js';
import { newId } from './newid.js';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
const Who = (who) => (who === DOOR_PHONE ? who[0].toUpperCase() + who.slice(1) : who);

// What the line says and offers, from /api/admin/door. '' when there's nothing to press: another day, a demo, the night over.
export function doorsLine(d, show, { practice = false, at = Date.now() } = {}) {
  if (practice || !show.ticket?.on || !show.door?.on || !isNight(show.date, at) || !['before', 'doors', 'live'].includes(d.state)) return null;
  const { is, at: when, who } = d.doors || {};
  if (is === 'shut') return { is, title: who ? `${Who(who)} closed the door at ${atClock(when)}` : `Door closed at ${atClock(when)}`, press: SAY.openAgain, to: 'open' };
  if (is === 'open') return { is, title: who ? `${Who(who)} opened the doors at ${atClock(when)}` : `Doors opened at ${atClock(when)}`, press: SAY.closeDoor, to: 'shut' };
  if (d.state === 'live') return { is: '', title: 'The door is letting people in', press: SAY.closeDoor, to: 'shut' }; // nobody pressed Open the doors, and the show's on: tickets scan all the same
  return { is: '', title: show.doors ? `Doors ${clock(show.doors)}` : `Starts ${clock(show.streams)}`, press: SAY.openDoors, to: 'open', next: true };
}

export function mountDoors({ api, row, code, again }) {
  let drawn = ''; let why = '';
  async function press(line, show, b) {
    if (line.to === 'shut' && !(await ask({ title: `${SAY.closeDoor}?`, text: sayFor(false, !!show.meetup).closeSay, yes: SAY.closeDoor, no: SAY.notYet }))) return;
    b.disabled = true;
    why = '';
    try { await api('POST', '/api/door/doors', { to: line.to, id: newId() }); } catch (e) { why = whyNot(e.status ? { status: e.status, detail: e.message } : e); }
    drawn = '';
    await again().catch(() => { b.disabled = false; });
  }
  // The code: made once a page, and again when its 10 minutes are up. One left by a page since closed is taken away first.
  let pass = null; let making = false;
  async function makePass() {
    const { crew } = await api('GET', '/api/admin/crew');
    for (const r of crew.filter((r) => r.name === DOOR_PHONE && r.tonight && !r.joined)) await api('DELETE', `/api/admin/crew/${r.id}`);
    const got = await api('POST', '/api/admin/crew/pass', { name: DOOR_PHONE });
    const { qrSvg } = await import('./qr.js');
    pass = { until: got.until, src: `data:image/svg+xml,${encodeURIComponent(await qrSvg(`${location.origin}/door.html#p=${got.code}`))}` };
  }
  async function drawCode(d, line) {
    const on = line?.is === 'open' && d.phone === false;
    if (!on) { if (!code.hidden) { code.hidden = true; code.replaceChildren(); } if (d.phone) pass = null; return; }
    const producer = document.body.dataset.crew === 'producer';
    if (!producer && (!pass || Date.now() > pass.until - 20_000) && !making) {
      making = true;
      try { await makePass(); } catch { pass = null; }
      making = false;
    }
    const say = pass ? 'Point a phone’s camera at this. It scans tickets tonight, and opens nothing else of yours.'.replace('tonight', document.body.dataset.meetup ? 'today' : 'tonight') : producer ? 'Ask the artist for a door pass.' : 'Set one up on Your ticket.';
    const is = `${say}${pass?.src || ''}`;
    if (!code.hidden && code.dataset.is === is) return;
    code.dataset.is = is;
    code.replaceChildren(...[pass && !producer ? el('img', { src: pass.src, alt: 'A code for the door’s phone' }) : null, el('div', {}, el('b', { textContent: 'No phone on the door yet' }), el('p', { textContent: say }))].filter(Boolean));
    code.hidden = false;
  }
  return (d, show, practice) => {
    const line = doorsLine(d, show, { practice });
    document.body.classList.toggle('doors-next', !!line?.next);
    if (show.meetup) document.body.dataset.meetup = '1';
    const is = JSON.stringify([line, why]);
    if (is !== drawn) {
      drawn = is;
      row.hidden = !line;
      if (line) {
        const b = el('button', { type: 'button', className: line.next ? 'btn primary' : 'btn quiet', textContent: line.press });
        b.onclick = () => press(line, show, b);
        row.dataset.is = line.is;
        row.replaceChildren(el('b', { textContent: line.title }), ...(why ? [el('span', { className: 'why', textContent: why })] : []), b);
      }
    }
    drawCode(d, line).catch(() => {});
  };
}
