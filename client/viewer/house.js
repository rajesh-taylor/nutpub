// The NutPub on a gig's own page (np01, server/landlord.js; opened from thenutpub.com/landlord): the page as a fan has it, less the
// comment box and everything to pay with, and three tools. Stop, under the picture; Take down and Quiet on a comment that's
// pressed (modtools.js). What it has done tonight is one press away, each with its way back, after a reload too. Looks: watch.css (.hs, .hl).
import { HOUSE, modH, show, stage, opened } from '../viewer.js';
import { $, STAGE_ID, FRONT } from './base.js';
import { el } from './nostr-sign-in.js';
import { ask, onPress } from './modtools.js';

const btn = (textContent, onclick, className = '') => el('button', { type: 'button', className, textContent, onclick });
const streamed = show.stream.mode !== 'off';
const part = {};
let sure = 0;

function row() {
  part.done = btn('', () => { part.list.hidden = !part.list.hidden; part.done.setAttribute('aria-expanded', String(!part.list.hidden)); });
  part.none = el('span', { textContent: 'Press a comment to act on it.' });
  part.row = el('div', { className: 'mr', role: 'group', ariaLabel: 'The NutPub’s tools' }, ...(show.comments === false ? [] : [part.none]), part.done, el('a', { className: 'out', href: STAGE_ID ? `${FRONT}/landlord` : '/landlord', textContent: 'Every gig' }));
  part.list = el('ul', { className: 'hl', hidden: true, ariaLabel: 'What you’ve done here' });
  part.said = el('p', { className: 'hd', role: 'status', hidden: true });
  $('pin').after(part.row, part.said, part.list);
  document.querySelector('.chat-top').append(el('p', { className: 'mw' }, el('span', { textContent: 'The NutPub' })));
}
// What it may put back, as the server has it.
function draw() {
  const { down, quiet } = HOUSE;
  const n = down.length + quiet.length;
  part.none.hidden = !!n; part.done.hidden = !n;
  part.done.textContent = [down.length && `${down.length} taken down`, quiet.length && `${quiet.length} quiet`].filter(Boolean).join(' · ');
  if (!n) { part.list.hidden = true; part.done.setAttribute('aria-expanded', 'false'); }
  const line = (who, text, press, method, path) => { const b = btn(press, async () => { b.disabled = true; if (!(await ask(method, path))) b.disabled = false; }, 'linkish'); return el('li', {}, el('span', {}, el('b', { textContent: who }), ` ${text}`), b); };
  part.list.replaceChildren(...down.map((m) => line(m.who, m.text, 'Put back', 'POST', `/api/landlord/messages/${m.id}/back`)), ...quiet.map((q) => line(q.who, 'is quiet tonight', 'Let back in', 'DELETE', `/api/landlord/quiet/${q.id}`)));
}
// Stop asks first (Rajesh, 31 Dec), under the picture and never on it. Keep it on is where the first press was, and has the keyboard, so a
// double press or a second Enter changes nothing. Left alone, the question goes. Putting the stream back takes one press.
const whose = (name) => `${name}${/s$/i.test(name) ? '’' : '’s'}`;
const press = (button, on) => async () => {
  clearTimeout(sure); button.disabled = true;
  const out = await ask('POST', '/api/landlord/stop', { on });
  button.disabled = false; sure = 0;
  if (out) HOUSE.stopped = out.stopped;
  label(); (HOUSE.stopped ? part.back : part.stop).focus({ preventScroll: true });
};
function picture() {
  const no = () => { clearTimeout(sure); sure = 0; label(); part.stop.focus({ preventScroll: true }); };
  part.stop = btn('Stop stream to fans', () => { part.no.style.minWidth = `${part.stop.offsetWidth}px`; sure = setTimeout(() => { sure = 0; label(); }, 8000); label(); part.no.focus({ preventScroll: true }); }, 'hs');
  part.back = btn('Put stream back', null, 'hs'); part.back.onclick = press(part.back, false);
  part.yes = btn('Yes, stop it', null, 'hs sure'); part.yes.onclick = press(part.yes, true);
  part.no = btn('Keep it on', no, 'hs');
  part.asks = el('div', { className: 'hq', role: 'group', hidden: true, ariaLabel: 'Stop the stream?' }, el('p', { textContent: `Stop ${show.artist ? whose(show.artist) : 'the'} stream for every fan?` }), part.yes, part.no);
  document.querySelector('.w-who').append(part.stop, part.back, part.asks);
  part.early = el('p', { className: 'rb', textContent: 'Fans see the countdown', hidden: true });
  $('player').append(part.early);
}
function label() {
  if (!part.stop) return;
  if (HOUSE.stopped) { clearTimeout(sure); sure = 0; }
  part.stop.hidden = !!HOUSE.stopped || !!sure; part.back.hidden = !HOUSE.stopped; part.asks.hidden = !sure;
  document.querySelector('.w-who').classList.toggle('asks', !!sure);
  part.early.hidden = !!HOUSE.stopped || opened || stage === 'closed'; // the NutPub sees it before anybody, as a mod does
}
async function refresh() {
  const r = await fetch('/api/landlord/gig', { headers: modH() }).catch(() => null);
  if (r?.ok) { Object.assign(HOUSE, await r.json()); draw(); label(); }
}
// Each tick: stopped or put back on another of the NutPub's screens.
export function sees(stopped) { if (!part.row) return; if (!!stopped !== !!HOUSE.stopped && streamed) HOUSE.stopped = !!stopped; label(); }
export function start() {
  document.body.classList.add('modding', 'housing');
  row();
  if (streamed) picture();
  let quietAt = 0;
  onPress((path) => { if (!path.endsWith('/stop')) refresh(); }, (text) => { part.said.textContent = text; part.said.hidden = false; clearTimeout(quietAt); quietAt = setTimeout(() => { part.said.hidden = true; }, 6000); });
  draw(); label();
}
