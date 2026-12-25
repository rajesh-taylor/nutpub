// A demo's last steps (dg01a), on a demo's stage only: after Get my ticket, one press checks it in at the door, and the door's
// phone shows what it said; then the one ask, an invite, in the visitor's own email or with a code. It stands where a real
// ticket has Save my ticket and the wallets. A real gig's page never loads this file. Words: client/demo.js.
import { DEMO_WORDS as W, inviteMail } from '../demo.js';
import { answersFor, answerOf } from '../door-words.js';
import { proofAt } from '../ticket.js';
import { stepAt } from '../../server/totp.js';
import { $, show, skew, post, myDoor, door, setDoor, dropPass } from './base.js';
import { render } from '../ticketpage.js';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const site = () => `${location.protocol}//${location.host.split('.').slice(1).join('.') || location.host}`; // thenutpub.com, whose stage this is

const go = el('button', { type: 'button', className: 'tp-go', textContent: W.door });
const said = el('p', { className: 'tp-small', textContent: W.asIf(show.date) });
said.setAttribute('role', 'status');
const before = el('div', { className: 'try-before' }, go, said);

// The door's phone, as it looks to whoever's on the door: the door's own colour, mark and words (client/door-words.js).
const mark = el('b', { className: 'try-mark' });
const word = el('span', { className: 'bb try-word' });
const phone = el('div', { className: 'try-phone' }, el('small', { textContent: W.phone }), mark, word);
phone.setAttribute('role', 'status');
const mail = el('a', { className: 'tp-go', href: inviteMail(show.artist), textContent: W.ask });
const again = el('button', { type: 'button', className: 'tp-link', textContent: W.again });
const ask = el('div', { className: 'try-ask' }, el('h2', { className: 'bb', textContent: W.want }), el('p', { textContent: W.invite }), mail,
  el('p', { className: 'tp-small', textContent: W.opens }),
  el('p', { className: 'tp-small try-links' }, el('a', { className: 'tp-link', href: `${site()}/join`, textContent: W.code }), again));
const box = el('section', { className: 'try', id: 'try' }, before, phone, ask);
$('tp-keep').append(box);

function answer(key) {
  const a = answersFor(true, !!show.meetup)[key];
  phone.dataset.colour = a.colour;
  mark.textContent = a.mark;
  word.textContent = a.word;
}
export function drawTry() {
  const inside = !!door.night?.inAt;
  before.hidden = inside;
  phone.hidden = ask.hidden = !inside;
  if (inside) answer('in');
}
go.onclick = async () => {
  go.disabled = true;
  try {
    const out = await post('/api/door/try', { proof: proofAt(door.mine, stepAt(Date.now() + skew)) });
    if (!out.ok) throw new Error('down');
    if (answerOf(out.result) !== 'in' && out.result !== 'already') { said.textContent = answersFor(true, !!show.meetup)[answerOf(out.result)].line || W.noSignal; return; }
    setDoor(await myDoor());
    render();
    drawTry();
    // The door's phone and the ask land below the ticket on a phone and in a narrow window: brought into sight, or a
    // stranger stops at Welcome in.
    box.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  } catch { said.textContent = W.noSignal; } finally { go.disabled = false; }
};
// From the start: this browser lets go of its ticket. The same made-up night, a new ticket.
again.onclick = () => { dropPass(); location.reload(); };
