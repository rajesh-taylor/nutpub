// The organiser's own ticket in Your ticket's phone (up01b; drawn in up01): this page itself in a frame on /my-ticket, filled in
// with what's typed there. What comes is shown here, never kept and never sent on, so a reload shows only what's saved. Nothing
// here can be pressed as a guest: a press on a part only tells Your ticket which part, and Your ticket asks about it. Loaded in
// that frame alone (base.js LOOK). Its looks: public/look.css.
import { fromHere, tell } from '../ticket-frame.js';
import { styled } from '../styled.js';
import { standIn } from '../ticket.js';

// Each part of the page and what Your ticket calls it.
const BEFORE = { pic: '.tp-hero, .lk-pic', name: '.tp-name, .tp-expect', when: '.tp-phone-day, .tp-phone-when, .tp-phone-where', price: '.tc[data-kind="room"], .tp-price-top, #tp-buy', home: '.tc[data-kind="home"]', who: '.tp-chips' };
const AFTER = { pic: '.tk-photo', name: '.tk-artist', when: '.tk-when, #tk-times, .tk-place, .tk-address, #tk-address', who: '.tk-kind' };
const SAYS = { who: 'who it’s for', name: 'the name', when: 'when and where', price: 'the price', home: 'the watch online price', pic: 'the picture' };
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const make = (tag, className, textContent = '') => Object.assign(document.createElement(tag), { className, textContent });

// A ticket to look at, with a code of its own: signed with a Demo ticket's mark (blind.js demoMessage), so every door says no,
// with a signal or without one, and nobody's counted.
export const lookTicket = async () => ({ ...(await standIn()), demo: true });
export const lookDoor = async (g) => (g.v === 'before' ? { soldOut: !!g.full } : { ticket: true, ticketKind: 'room', passkey: true, code: 'demo', inside: [], mine: await lookTicket(), night: {} }); // full: what the link opens says so

// The night as it's typed, in place of the saved one: these and nothing else.
export function putOn(info, g) {
  info.show = { ...info.show, ...g.show };
  for (const k of ['pictures', 'colours', 'bare', 'called', 'testMoney', 'refunds']) if (k in g) info[k] = g[k];
  info.draft = false; info.anyNumber = true;
}

// No press gets as far as the page's own buttons, by finger, mouse or key. A part says which it is.
let parts = false;
function guard() {
  const at = (e) => e.target.closest?.('[data-go]')?.dataset.go;
  const over = (go) => { for (const x of document.querySelectorAll('[data-go]')) x.classList.toggle('lk-over', parts && x.dataset.go === go); };
  const stop = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
  const press = (e) => { stop(e); const go = parts && at(e); if (go) tell(parent, { says: 'press', part: go }); };
  addEventListener('click', press, true);
  addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') press(e); }, true);
  for (const what of ['auxclick', 'dblclick', 'submit', 'contextmenu', 'dragstart']) addEventListener(what, stop, true);
  addEventListener('mouseover', (e) => over(at(e)));
  addEventListener('focusin', (e) => over(at(e)));
  document.documentElement.addEventListener('mouseleave', () => over(''));
}

// First: what's been typed. Your ticket is asked for it, and the page waits: it draws itself once.
export async function hear(info) {
  document.documentElement.classList.add('lk');
  guard();
  const night = await new Promise((ok) => {
    const ready = () => tell(parent, { says: 'ready' });
    addEventListener('message', (e) => { if (!fromHere(e, parent)) return; if (e.data.night) ok(e.data.night); else if (e.data.again) ready(); }); // again: said before Your ticket was listening
    ready();
  });
  putOn(info, night);
  return night;
}

// Last, once the page has drawn itself: faint words where nothing's been answered, the torn stub, the parts; then Your ticket
// is told it's ready to be seen, and where everything is.
export async function dress(g) {
  const $ = (id) => document.getElementById(id);
  const after = g.v !== 'before'; const no = (q) => g.blank.includes(q);
  const faint = (el, text) => { if (!el) return; if (text !== undefined) el.textContent = text; el.classList.add('lk-no'); };
  document.documentElement.classList.toggle('lk-card', g.v === 'torn');
  if (no('name')) { $('tp-artist').classList.remove('long'); for (const id of ['tp-artist', 'tk-artist']) faint($(id), g.show.meetup ? 'Your event' : 'Your night'); }
  if (no('date')) { faint($('tp-phone-day'), 'The date'); faint($('tp-phone-when')); }
  if (no('place')) faint($('tp-phone-where'), 'The place');
  if (no('who')) faint($('tp-chips'));
  const cards = !$('tp-cards').hidden;
  if (cards) for (const [q, k] of [['price', 'room'], ['home', 'home']]) { // two tickets: each says £ until it's answered
    const card = no(q) && document.querySelector(`.tc[data-kind="${k}"]`);
    if (!card) continue;
    faint(card);
    for (const b of card.querySelectorAll('.tc-price b')) b.textContent = '£';
    for (const s of card.querySelectorAll('.tc-price span, .tc-pays small')) s.textContent = '';
  }
  if (!cards && (no('price') || no('home'))) {
    faint($('tp-price-top'), '£'); faint($('tp-buy')); $('tp-pounds').textContent = '£'; $('tp-sats').textContent = $('tp-sats-top').textContent = '';
  }
  if (g.hole) document.querySelector('.tp-main').before(make('div', 'lk-pic', 'Your picture'));
  if (g.v === 'torn') torn(g);
  for (const el of document.querySelectorAll('a, button, input, [tabindex]')) el.tabIndex = -1;
  // The letters and the picture in, so nothing moves once it's on show. A picture that's slow isn't waited on for ever.
  await Promise.race([Promise.all([styled().then(() => document.fonts.ready), ...[...document.images].filter((i) => i.src && i.offsetParent).map((i) => i.decode().catch(() => {})), after && g.v !== 'torn' ? drawn($('tk-qr-img')) : null]), wait(2500)]);
  whole();
  const map = after ? AFTER : g.show.ticket.on ? BEFORE : { ...BEFORE, price: `${BEFORE.price}, .tp-state` }; const where = {}; // only at home, free or by the minute: nothing to buy, and a line says how it's watched
  for (const [go, sel] of Object.entries(map)) {
    const all = [...document.querySelectorAll(sel)].filter((e) => e.offsetParent && !e.classList.contains('lk-cut'));
    if (!all.length) continue;
    const r = all[0].getBoundingClientRect(); where[go] = { top: r.top, height: r.height, end: go === 'when' ? Math.max(...all.map((e) => e.getBoundingClientRect().bottom)) : r.bottom };
    if (!g.live) continue;
    for (const e of all) e.dataset.go = go;
    Object.assign(all[0], { tabIndex: 0 }).setAttribute('role', 'button');
    all[0].setAttribute('aria-label', `Change ${SAYS[go]}`);
  }
  parts = !!g.live;
  const bottom = (sel) => Math.max(0, ...[...document.querySelectorAll(sel)].filter((e) => e.offsetParent && !e.classList.contains('lk-cut')).map((e) => e.getBoundingClientRect().bottom));
  // What a phone's window may not cut in half: every line of words, as tall as its letters and their tails, and every box round them.
  const seen = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent && !e.classList.contains('lk-cut')); const two = seen('.tc');
  const words = seen('h1, h2, p, b, small, span, a, button, div').filter((e) => [...e.childNodes].some((x) => x.nodeType === 3 && x.data.trim())).flatMap((e) => {
    const r = document.createRange(); r.selectNodeContents(e); const half = parseFloat(getComputedStyle(e).fontSize) * .53;
    return [...r.getClientRects()].filter((q) => q.width > 1).map((q) => [(q.top + q.bottom) / 2 - half, (q.top + q.bottom) / 2 + half]);
  });
  const lines = [...[...(two.length ? two : seen('#tp-buy')), ...seen('.tp-chips > *')].map((e) => e.getBoundingClientRect()).map((r) => [r.top, r.bottom]), ...words];
  tell(parent, { says: 'drawn', n: g.n, lines, end: Math.ceil(bottom('.lk-pic, .tp-row, .tp-ticket, .tp-keep > *, .tp-expect, .tp-home') + 18), card: Math.ceil(bottom('.tp-ticket') + 16), where });
}
const drawn = (img) => new Promise((ok) => { if (img.naturalWidth || !img.offsetParent) ok(); else img.addEventListener('load', ok, { once: true }); });

// The glass ends where it ends: a line it would cut in half isn't shown at all, and a long What to expect stops at a whole line.
function whole() {
  const end = innerHeight - 10; const cut = (e) => e.getBoundingClientRect().bottom > end;
  const words = document.getElementById('expect-words');
  if (words.offsetParent && cut(words)) {
    const lines = Math.floor((end - words.getBoundingClientRect().top) / parseFloat(getComputedStyle(words).lineHeight));
    if (lines > 0) { words.classList.add('lk-lines'); words.style.webkitLineClamp = lines; } else document.getElementById('tp-expect').classList.add('lk-cut');
  }
  for (const e of document.querySelectorAll('.tp-small, .tp-home, .tp-state, .tp-saved, .tp-keep .tp-wallet')) if (e.offsetParent && cut(e)) e.classList.add('lk-cut');
}

// After the night: the same ticket, torn across where it tears, and how many came where the code was.
function torn({ came = 0, taken = 0 }) {
  const rag = (up) => {
    const pts = Array.from({ length: 47 }, (_, i) => [(i / 46) * 100, 2 + (Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1) * 7]).map(([x, y]) => `${x.toFixed(1)}% ${up ? `${y.toFixed(1)}px` : `calc(100% - ${y.toFixed(1)}px)`}`);
    return up ? `polygon(${pts.join(',')},100% 100%,0 100%)` : `polygon(0 0,100% 0,${pts.reverse().join(',')})`;
  };
  document.querySelector('.tk-top').style.clipPath = rag(false); document.querySelector('.tk-bottom').style.clipPath = rag(true);
  const s = make('div', 'lk-stub'); const n = (k) => `${k} ticket${k === 1 ? '' : 's'}`;
  s.append(make('b', '', came || taken), make('span', '', came ? 'came' : `ticket${taken === 1 ? '' : 's'} taken`)); if (came && taken) s.append(make('small', '', `of ${n(taken)}`));
  document.querySelector('.qf-code').replaceChildren(s);
}
