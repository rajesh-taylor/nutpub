// The mod's tools on the new show page (session sp01, drawn in design/sp01): one row over the comments, and two presses on a comment
// that's pressed, each with an Undo in its place. The artist's own mods only; the main one also pins (server/mods.js, chat.js).
// While the two presses are open the chat waits, so nothing slides under the mod's finger. Looks: public/watch.css (.mr, .acts).
import { HOUSE, MOD, modH, pass, show, opened, stage } from '../viewer.js';
import { $, AS, NOSTR_MOD } from './base.js';
import { el } from './nostr-sign-in.js';
import { comments } from './watch.js';
import { pin, pinNow, modBar, feed } from './chat.js';
import { note } from './tiprow.js';
import { WHISTLE } from './pints.js';
import { signOut } from '../nostr.js';

const OPEN_FOR = 20_000; // then the chat goes on without a press
const btn = (textContent, onclick, className = 'btn') => el('button', { type: 'button', className, textContent, onclick });
// The NutPub has the same two presses on a comment (np01), at addresses of its own, and house.js hears of each.
const at = () => (HOUSE ? '/api/landlord' : '/api/mod'); // asked at each press: this file is read before the page knows who's looking
let heard = () => {}; let tell = note; // the NutPub has no comment box to read a note under
export const onPress = (fn, say) => { heard = fn; tell = say; };
// Asked of the server: its answer, or null, and why is said under the comment box.
export async function ask(method, path, data) {
  try {
    const r = await fetch(path, { method, headers: { ...modH(), 'Content-Type': 'application/json' }, ...(data ? { body: JSON.stringify(data) } : {}) });
    const out = await r.json().catch(() => ({}));
    if (r.ok) { if (out.unwritten) tell('Done, but it wasn’t written down.'); heard(path); return out; }
    tell(out.detail || 'That didn’t work. Press again.');
  } catch { tell('No signal. Press again.'); }
  return null;
}

// ---- The row.
const part = {};
function build() {
  document.body.classList.add('modding');
  const words = show.comments !== false; // no comments tonight: nothing to slow or to pin
  part.slow = btn('Slow mode', async () => { const out = await ask('POST', '/api/mod/slow', { on: part.slow.getAttribute('aria-pressed') !== 'true' }); if (out) modBar(out.slow, out.busy); }, '');
  part.row = el('div', { className: 'mr', role: 'group', ariaLabel: 'Your mod tools' }, ...(words ? [part.slow] : []), ...(words && MOD.main ? [btn('Pin', pinBox, '')] : []),
    el('a', { href: '/mod', textContent: 'Mod page' }), ...(MOD.via === 'link' ? [] : [btn('Sign out', out, 'out')])); // a link stays the mod's own
  $('pin').after(part.row);
  const me = el('p', { className: 'mw', title: MOD.name });
  me.innerHTML = WHISTLE;
  me.append(el('span', { textContent: MOD.name }));
  document.querySelector('.chat-top').append(me);
  part.early = el('p', { className: 'rb', textContent: 'Fans see the countdown', hidden: true });
  $('player').append(part.early);
}
export function modRow(slow) {
  if (!part.row) build();
  part.slow.textContent = slow ? 'Slow mode on' : 'Slow mode';
  part.slow.setAttribute('aria-pressed', String(!!slow));
  part.early.hidden = AS !== 'home' || opened || stage === 'closed' || show.stream.mode === 'off'; // a mod sees the stream before anybody
}
async function out() {
  if (MOD.via === 'nostr') { await signOut(pass).catch(() => {}); try { localStorage.removeItem(NOSTR_MOD); } catch {} } else {
    await fetch('/api/mod/me', { method: 'DELETE', headers: modH() }).catch(() => {});
    try { localStorage.removeItem('nutpub-mod'); } catch {}
  }
  location.reload();
}

// ---- The pinned message, written where the comment box is.
function pinBox() {
  if (part.pin) return;
  const say = document.querySelector('.w-say');
  const text = el('textarea', { maxLength: 140, value: pinNow || '', ariaLabel: 'Pinned message' });
  const shut = () => { part.pin.remove(); part.pin = null; say.hidden = false; };
  const put = (words) => async (e) => { e.target.disabled = true; const out = await ask('POST', '/api/mod/pin', { text: words() }); e.target.disabled = false; if (out) { pin(out.pin); shut(); } };
  const go = btn('Pin it', put(() => text.value), 'btn primary');
  const ready = () => { go.disabled = !text.value.trim() || text.value.trim() === pinNow; };
  text.oninput = ready;
  text.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (!go.disabled) go.click(); } };
  part.pin = el('section', { className: 'cardbox pinbox', ariaLabel: 'Pinned message' },
    el('div', { className: 'cb-top' }, el('h3', { textContent: 'Pinned message' }), btn('Cancel', shut, 'linkish')), text, el('p', { className: 'pin-stays', textContent: 'A link stays up after the show.' }),
    el('div', { className: 'two' }, ...(pinNow ? [btn('Take it down', put(() => ''))] : []), go));
  part.pin.onkeydown = (e) => { if (e.key === 'Escape') { e.stopPropagation(); shut(); } };
  ready();
  say.hidden = true; say.after(part.pin);
  text.focus({ preventScroll: true }); text.select();
}

// ---- A comment, pressed.
let acts = null; let leaving = 0;
function close() {
  clearTimeout(leaving);
  if (!acts) return;
  acts.remove(); acts = null;
  comments.wait(false);
}
function open(li, m) {
  const again = acts?.parentElement?.parentElement === li;
  close();
  if (again || !li.dataset.id) return;
  acts = el('span', { className: 'acts' },
    btn('Take down', () => took(li, 'Taken down.', async () => !!(await ask('DELETE', `${at()}/messages/${m.id}`)) && (() => ask('POST', `${at()}/messages/${m.id}/back`))), ''),
    ...(m.mod || m.cue ? [] : [btn('Quiet tonight', () => took(li, `${m.who} is quiet tonight.`, async () => { const r = await ask('POST', `${at()}/quiet`, { message: m.id }); return r && (() => ask('DELETE', `${at()}/quiet/${r.hushed}`)); }), '')]));
  li.lastElementChild.append(acts);
  comments.wait(true);
  li.scrollIntoView({ block: 'nearest' });
  leaving = setTimeout(close, OPEN_FOR);
}
// Done, with Undo in the comment's place. Its number goes first, so the next tick, which says it's gone, doesn't take the Undo too.
async function took(li, text, job) {
  const { id } = li.dataset;
  close();
  delete li.dataset.id; li.dataset.was = id;
  const undo = await job();
  if (!undo) { delete li.dataset.was; li.dataset.id = id; return; }
  const [look, kept] = [li.className, [...li.childNodes]];
  const press = btn('Undo', async () => {
    press.disabled = true;
    if (!(await undo())) { press.disabled = false; return; }
    if (li.dataset.was) { delete li.dataset.was; li.dataset.id = id; li.className = look; li.replaceChildren(...kept); }
  }, 'linkish');
  li.className = 'fx gone';
  li.replaceChildren(el('b'), el('span', {}, text, ' ', press));
  press.focus({ preventScroll: true });
}
// Every comment a mod can press (chat.js draws it). By keyboard too.
export function modLine(li, m) {
  li.tabIndex = 0;
  li.onclick = (e) => { if (!e.target.closest('a, button')) open(li, m); };
  li.onkeydown = (e) => { if (e.target === li && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(li, m); acts?.firstElementChild.focus({ preventScroll: true }); } if (e.key === 'Escape' && acts) { e.stopPropagation(); close(); li.focus({ preventScroll: true }); } };
}
// It has come back another way (Show Time, the Mod page): the line itself, not the Undo.
export const undone = (id) => feed.querySelector(`[data-was="${id}"]`)?.remove();
