// Your ticket (/my-ticket, or01b; drawn in ap01): where an invite opens. Five questions make the ticket (six with people at home, or01c), one press opens it,
// and pressing any part of it changes that part. What's typed is saved as it's typed until it's open; after that, a change
// waits for Done, as people are looking at it. server/myticket.js keeps it and holds the tickets back until the press.
// Once it's out: how many are taken, the link, who's on the door (myticket/door.js), plans changed (myticket/plans.js), and
// after the night, the next one: the same ticket with no date.
import { el } from './paper.js';
import { clock, dayBefore, dayShort, pounds, EXPECT_MAX } from './ticketview.js';
import { ORDER, OK, FIELDS, stateOf, nextOf, orderOf, paidFor, isNothing, doorsLate, daysTo, today, kindOf } from './myticket/steps.js';
import { feeLines, mayCost, penceOf, LIMITS, minutesSay, keptPrice, whatStays } from './myticket/money.js';
import { sumWords } from './ways.js';
import { satsFrom } from '../server/money.js';
import { tidy } from './viewer/words-box.js';
import { nightOf, isEvent } from './myticket/night.js';
import { guestOf, capOf } from './myticket/guest.js';
import { glass } from './myticket/glass.js';
import { dateField, timeField, typed } from './myticket/when.js';
import { putPicture, mainPhoto, TYPES, FACE } from './myticket/picture.js';
import { doorScreens, doorSays } from './myticket/door.js';
import { plansScreens, offNow } from './myticket/plans.js';
import { newId } from './newid.js';
import { styled } from './styled.js';

const $ = (id) => document.getElementById(id);
const PHONE = matchMedia('(max-width: 760px)');
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
let key = '';
try { key = localStorage.getItem('nutpub-admin') || ''; } catch {}
const first = window.first || {}; // asked for in the page's head already: each answer's used once
const ask = async (method, path, data, more = {}) => {
  const got = method === 'GET' && first[path]; delete first[path];
  const r = got ? await got : await fetch(path, { method, headers: { 'X-Admin': key, ...(data ? { 'Content-Type': 'application/json' } : {}) }, body: data ? JSON.stringify(data) : undefined, signal: more.keepalive ? undefined : AbortSignal.timeout(12_000), ...more });
  const out = got ? r.data : await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error([out.detail, out.error].find((t) => / /.test(t || '')) || 'That didn’t work. Try again.'), { status: r.status, ...out });
  return out;
};

// ---- The ticket: the guest's own page, in a phone (myticket/glass.js). Made first, so its page is on the way with the rest.
const onTicket = glass($('tkt'), (go) => { const q = go === 'price' && S.kind === 'home' ? 'home' : go; if (['made', 'sale'].includes(view) && Q[q]) ask1(q, true); }, $('tkt').querySelector('iframe'));

const BEBAS = '400 40px "Bebas Neue"'; const styles = styled(), letters = styles.then(() => document.fonts.load(BEBAS)).catch(() => {});

// ---- What's here already. Only the artist.
let tipping;
const tip = (text, stay = false) => { clearTimeout(tipping); $('tip').textContent = text; $('tip').hidden = !text; if (text && !stay) tipping = setTimeout(() => { $('tip').hidden = true; }, 2400); };
const leave = async (to) => { location.replace(to); await new Promise(() => {}); };
// Signing in: the page's head has traded the code already. It didn't work: the stage's own page says so, or lets them in as before.
const signing = window.signing && await window.signing;
if (window.signing && !signing) await leave(`/#h=${window.tried}`);
if (signing) key = signing.key;
// A phone signed in by the code on the laptop (Who's on the door?): the code is spent, and never stays in the address.
const code = new URLSearchParams(location.hash.slice(1)).get('h');
if (code) {
  history.replaceState(null, '', location.pathname);
  const got = await fetch('/api/handoff', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) }).then((r) => r.json()).catch(() => null);
  if (got?.key) { key = got.key; try { localStorage.setItem('nutpub-admin', key); } catch {} } else if (!key) {
    $('desk').className = 'desk solo';
    $('ask').replaceChildren(el('h1', { textContent: 'That code has run out' }), el('p', { className: 'say', textContent: 'Press Me again on your laptop, and point this phone at the new one.' }));
    await new Promise(() => {});
  }
}
let info; let sold;
for (let tries = 0; ; tries++) {
  if (!key) await leave('/');
  try { [info, sold] = await Promise.all([ask('GET', '/api/show'), ask('GET', '/api/admin/sold')]); break; } catch (e) {
    if (e.status === 403) await leave('/');
    tip('No signal. Trying again.', true);
    await wait(Math.min(8000, 1500 * (tries + 1)));
  }
}
tip('');
if (info.role !== 'artist' || info.judge) await leave(info.role ? '/setup' : '/');
// The key every payment is locked to (artist-key.js): made here the first time, once the page is up, and never waited for except
// by a night that isn't free. In the browser they plan in, not on the door phone.
let keying;
const keyMade = () => (info.artistKey || code ? null : (keying ??= import('./artist-key.js').then((m) => m.artistKeyHere(key)).then((k) => { if (k) info.artistKey = k; }).catch(() => {}).finally(() => { keying = null; })));
await styles; if (!document.fonts.check(BEBAS)) await Promise.race([letters, wait(1500)]);

let S = stateOf(info);
let gbp = 0; // what a bitcoin costs, for the sats beside a price as it's typed: the server works out its own
fetch('/api/rate').then((r) => r.json()).then((r) => { gbp = Number(r.gbp) || 0; typing(); }).catch(() => {});
// A night from Plan gig is out already, called off or its date gone too (server/myticket.js).
const held = () => info.draft || !info.updated || (!info.making && !offNow(info) && info.problems.some((q) => q !== 'date.past'));
let draft = held();
const after = () => !draft && !offNow(info) && !!sold.over;
let view = 'start'; let part = ''; let editing = false; let open = ''; let busy = ''; let wrong = ''; let taken = sold.room || 0; let justOpened = false;
const atHome = () => sold.home || 0;
// What people were told stays (server/shows.js): any, room, whole, minutes. A Demo's tickets hold nothing.
const holds = (k = 'any') => !!sold.holds?.[k];
const fixed = () => holds();
const streamed = () => S.kind === 'both' || S.kind === 'home', roomSells = () => S.kind === 'both' || (S.kind === 'room' && S.free === false), tonight = () => !!S.date && daysTo(S.date) <= 0;
const allFree = () => S.kind === 'room' && S.free === true; // anything else pays somebody, or may be tipped: the artist's key first

// ---- Saving. Being made: 700 ms after the last letter, at every Next, and as the page closes. Open: at Done only.
let pending = {}; let timer; let line = Promise.resolve();
let told = {}; // what the server's told about the old date with a new one: { newDate } after Postpone, { happened } once it's asked
const took = (out) => { info = { ...info, ...out, making: out.making }; draft = out.draft; };
const fresh = () => { S = { ...stateOf({ ...info, making: null }), said: [...ORDER] }; }; // out: as the server has it, all five answered
const count = async () => { sold = await ask('GET', '/api/admin/sold'); taken = sold.room || 0; };
async function again() { // called off, undone, or the next one: all of it read again
  [info] = await Promise.all([ask('GET', '/api/show'), count()]);
  draft = held(); pending = {}; told = {}; justOpened = false;
  if (draft) S = stateOf(info); else fresh();
}
function change(k, v) {
  S[k] = v;
  Object.assign(pending, FIELDS[k](S));
  if (draft) { clearTimeout(timer); timer = setTimeout(() => save().catch(() => {}), 700); }
}
const save = (more = {}) => { clearTimeout(timer); return (line = line.catch(() => {}).then(() => sendNow(more))); }; // one at a time, in order
async function sendNow(more) {
  const fields = { ...pending, ...more, ...(draft ? { said: S.said } : {}) };
  pending = {};
  try {
    const out = await ask('PUT', '/api/admin/ticket', fields);
    if ($('tip').dataset.off) { delete $('tip').dataset.off; tip(''); }
    took(out);
    return out;
  } catch (e) {
    const { said, ...typedOnes } = fields;
    pending = { ...typedOnes, ...pending };
    if (e.happened) throw e; // asked on the page (plans.js), not said
    if (e.status) { tip(e.message); throw e; }
    $('tip').dataset.off = '1';
    tip('Not saved: no signal. Trying again.', true);
    if (draft) { clearTimeout(timer); timer = setTimeout(() => save().catch(() => {}), 3000); }
    throw e;
  }
}
addEventListener('pagehide', () => { if (draft && Object.keys(pending).length) ask('PUT', '/api/admin/ticket', { ...pending, said: S.said }, { keepalive: true }).catch(() => {}); });

// ---- Small parts
const h1 = (text) => el('h1', { textContent: text, tabIndex: -1 });
const p = (cls, text) => el('p', { className: cls, textContent: text });
const btn = (text, cls, onclick, more = {}) => el('button', { type: 'button', className: cls, textContent: text, onclick, ...more });
const link = (text, cls, href, more = {}) => el('a', { className: cls, textContent: text, href, ...more });
const nav = (...kids) => el('div', { className: 'nav' }, ...kids);
const choice = (cls) => (k, v, text, { small = '', off = false, press } = {}) => {
  const b = el('button', { type: 'button', className: cls, disabled: off, ariaPressed: String(S[k] === v) }, text, small ? el('small', { textContent: small }) : null);
  b.dataset.pick = `${k}:${v}`;
  b.onclick = () => { if (press) return press(); change(k, v); draw(`[data-pick="${k}:${v}"]`); };
  return b;
};
const opt = choice('opt'); const chip = choice('chip');
const pick = (text, small, onclick) => el('button', { type: 'button', className: 'opt', onclick }, text, small ? el('small', { textContent: small }) : null); // one of two ways on
const box = (k, label, more = {}) => {
  const i = el('input', { type: 'text', autocomplete: 'off', value: S[k], ...more });
  i.dataset.k = k;
  i.addEventListener('input', () => { if (k === 'cap' || k === 'each') { const d = i.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 6); if (d !== i.value) i.value = d; } change(k, i.value); typing(); });
  return el('label', { className: 'f' }, label, i);
};
const fold = (id, label, now, ...kids) => {
  const d = el('details', { open: open === id }, el('summary', {}, label, el('small', { textContent: now() })), el('div', { className: 'in' }, ...kids));
  d.addEventListener('toggle', () => { if (d.open) { open = id; for (const x of $('ask').querySelectorAll('details[open]')) if (x !== d) x.open = false; } else if (open === id) open = ''; });
  d.now = () => { d.querySelector('summary small').textContent = now(); };
  return d;
};
const folds = (...list) => el('div', { className: 'more' }, ...list.filter(Boolean));
const moment = (k, label, after) => timeField({ label, k, value: S[k], after, set: (v) => { change(k, v); typing(); }, wrong: () => tip('A time looks like 7:30pm.') });

// ---- Prices. One is a big box of pounds. Coming to it picks all of it, so 60 typed over 50 is 60, and never 5060.
const cash = (k, label, cls = '') => {
  const i = el('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off', value: S[k], maxLength: 9, placeholder: '0' });
  i.dataset.k = k; i.ariaLabel = label;
  let fresh = false; // come to, and nothing typed yet: a press on it still picks all of it, if the page put the cursor there first
  const all = (e) => { if (e.target === i && document.activeElement === i && !fresh) return; e.preventDefault(); i.focus(); i.select(); };
  i.addEventListener('focus', () => { fresh = true; i.select(); }); i.addEventListener('keydown', () => { fresh = false; });
  i.addEventListener('input', () => { const d = tidy(i.value, true); if (d !== i.value) i.value = d; change(k, i.value); typing(); });
  const w = el('div', { className: `gbp ${cls}` }, el('span', { textContent: '£', ariaHidden: 'true' }), i);
  w.addEventListener('mousedown', all);
  return w;
};
const live = (id, cls, text) => { const x = p(cls, text()); x.id = id; x.now = () => { const t = text(); if (x.textContent !== t) x.textContent = t; }; return x; }; // words that follow what's typed
const LIVE = ['odd', 'sum', 'least'];
// A price nobody could pay by card, or £0 where it can't be free: said once it's typed, never while the box is empty.
const odd = (k) => { const v = S[k].trim(); if (!v || v === S.was[k] || mayCost(v)) return ''; if (isNothing(v) && S.kind === 'room') return '£0 is free.'; return /^0?\.?$/.test(v) ? '' : LIMITS; };
const fees = (card) => el('div', { className: 'fees' }, ...feeLines({ fee: info.fee, card }).map((t) => p('hint', t)));
// A new price is for the next ticket. Once the show's on, none goes up (server/shows.js neverDearer).
const keeps = (n) => [keptPrice(n), tonight() ? 'Once the show’s on, it can only come down.' : ''].filter(Boolean).join(' ');
function setPrice(k, v, at) { change(k, v); draw(); const i = $('ask').querySelector(`[data-k="${at}"]`); i?.focus({ preventScroll: true }); i?.select(); } // pressed: the box is there, ready to type in
const sats = (n) => `${Number(n).toLocaleString('en-GB')} sats`;
const said$ = (k) => { const v = S[k], pence = penceOf(v); return pence ? pounds(pence) : S[`${k}Sats`] ? sats(S[`${k}Sats`]) : ''; }; // £50, or a Plan gig price in sats alone
const lasts = () => { const m = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)); return S.time && S.ends ? (m(S.ends) - m(S.time) + 1440) % 1440 : 0; };
// What the minutes come to, or when they've paid for the whole show (ways.js).
const sum = () => {
  if (!S.minutes) return '';
  const whole = S.whole ? satsFrom((penceOf(S.home) || 0) / 100, gbp) || S.homeSats || 0 : 0;
  if (S.whole && !whole) return '';
  const words = minutesSay(sumWords({ perMinute: Number(S.each), whole, minutes: lasts() }));
  return S.whole || !gbp || !words ? words : words.replace(/\.$/, `, about £${Math.round((Number(S.each) * lasts() * gbp) / 1e8)}.`);
};
// Watch again costs what the show does, and never under the lowest for its length. One Plan gig gave a price of its own keeps it.
const againPrice = () => {
  const r = info.show.replay, its = info.replay;
  if (r.mode === 'on' && !r.follows && its?.sats) return its.pence ? pounds(its.pence) : sats(its.sats);
  const least = info.least || 0;
  if (S.whole) { const pence = penceOf(S.home); return pence ? pounds(Math.max(pence, least)) : S.homeSats ? sats(S.homeSats) : ''; }
  const all = Number(S.each) * lasts(); return all ? sats(Math.max(all, satsFrom(least / 100, gbp) || 0)) : '';
};
const againSays = () => { const price = S.again ? againPrice() : ''; return !price ? 'For 7 days' : S.kind === 'home' && !S.whole ? `For 7 days, ${price}.` : `For 7 days. Free with a ticket, ${price} without.`; };
// One of the ways to watch: a tick, and its price beside it. One of the first two always stays on, and what somebody already has stays too.
const stays = (k) => { const w = stateOf(info); return w.pay === 'paid' && w[k] && (k === 'again' ? holds() || holds('minutes') : holds(k)); };
const tick = (k, text, priceBox, note = null) => {
  const other = { whole: 'minutes', minutes: 'whole' }[k];
  const c = el('input', { type: 'checkbox', checked: S[k], disabled: (!!other && S[k] && !S[other]) || stays(k) });
  c.ariaLabel = text; c.dataset.pick = `tick:${k}`;
  c.onchange = () => { if (k === 'minutes' && c.checked && !S.each) S.each = '300'; change(k, c.checked); draw(`[data-pick="tick:${k}"]`); };
  return el('div', { className: 'way' }, el('label', { className: stays(k) ? 'kept' : '' }, c, el('span', {}, text, note)), S[k] ? priceBox : null);
};
const each = () => { const i = box('each', '', { inputMode: 'numeric' }).querySelector('input'); i.ariaLabel = 'Sats a minute'; return el('label', { className: 'each' }, i, ' sats'); };
// Refunds, from the hardest to the kindest: once the room's tickets are out, never harder than it is.
const REFUNDS = ['none', '7', '3', '2', '1'];
const harsher = (d) => holds('room') && REFUNDS.indexOf(d) < REFUNDS.indexOf(stateOf(info).refunds);
const refundsSay = (d) => (d === 'none' ? 'Only if it’s off' : `${d} day${d === '1' ? '' : 's'} before`);

const dateOf = () => dateField({ label: 'Date', value: S.date, min: today(), set: (v) => { change('date', v); typing(); }, wrong: () => tip('A date looks like 11 March.') });

// ---- The questions. Each: its heading, what's asked, and the folds shown when its part of the ticket is pressed.
const Q = {
  who: {
    h: () => 'Who’s it for?',
    // Tickets are out: what they're for stays. The other side may be added (to a free room, once fr02's built).
    ask: () => {
      const was = fixed() ? kindOf(info.show) : '', may = (k) => !was || k === was || (k === 'both' && !(was === 'room' && info.show.ticket.free)), adds = !!was && was !== 'both' && may('both');
      return [el('div', { className: 'opts' },
        opt('kind', 'room', 'People in the room', { off: !may('room') }),
        opt('kind', 'both', 'The room, and people online', { small: adds ? (was === 'room' ? 'Add people online.' : 'Add the room.') : editing ? '' : 'The night is streamed live too.', off: !may('both') }),
        opt('kind', 'home', 'People online', { small: editing ? '' : 'No venue needed.', off: !may('home') })),
      was ? p('hint', adds ? 'Tickets are out. You can add to this, never take away.' : 'Tickets are out, so this stays.') : null];
    },
    folds: () => folds(fold('age', '18 and over', () => (S.over18 ? 'Yes' : 'No'), el('div', { className: 'chips' }, chip('over18', false, 'No'), chip('over18', true, 'Yes')))),
  },
  name: {
    h: () => 'What’s it called?',
    ask: () => [...(fixed() ? [p('say', S.name), p('hint', 'Tickets are out with this name on, so it stays.')] : [box('name', 'Your name, your band or your night', { maxLength: Math.max(40, S.name.length), placeholder: 'e.g. Longy' })]),
      Object.assign(el('div', { className: 'chips' }, chip('what', 'gig', 'A gig'), chip('what', 'event', 'An event')), { role: 'group', ariaLabel: 'It’s a' })],
    folds: () => folds(fold('expect', 'What to expect', () => (S.expect.trim() ? 'Written' : 'Nothing yet'), box('expect', `A few words, ${EXPECT_MAX} letters at most`, { maxLength: EXPECT_MAX }))),
  },
  when: {
    h: () => (S.kind === 'home' ? 'When is it?' : 'When and where?'),
    ask: () => [...(streamed() ? [el('div', { className: 'row' }, dateOf()), el('div', { className: 'row' }, moment('time', 'Starts', () => S.doors), moment('ends', 'Ends', () => S.time))] : [el('div', { className: 'row date' }, dateOf(), moment('time', 'Starts', () => S.doors))]), // streamed: Watch again's price and the minutes go by its end
      S.kind === 'home' ? null : el('div', { className: 'row place' }, box('place', 'Venue', { maxLength: 60, placeholder: 'e.g. The Fickle Pickle' }), box('cap', 'Places', { inputMode: 'numeric', placeholder: 'No limit' })),
      Object.assign(p('wrong', ''), { id: 'gone', role: 'alert', hidden: true }),
      fixed() && told.happened !== 'yes' ? p('hint', 'A new date keeps every ticket good. The page says it moved.') : null],
    folds: () => (S.kind === 'home' ? null : folds(fold('times', streamed() ? 'Doors' : 'Doors, and when it ends', () => [S.doors, !streamed() && S.ends].filter(Boolean).map(clock).join(', ') || 'Not yet', el('div', { className: `row${streamed() ? ' half' : ''}` }, moment('doors', 'Doors', () => ''), streamed() ? null : moment('ends', 'Ends', () => S.time))),
      fold('addr', 'Town and postcode', () => S.town.trim() || S.post.trim() || 'Not yet', el('div', { className: 'row' }, box('town', 'Town', { maxLength: 60 }), box('post', 'Postcode', { maxLength: 12 }))))),
  },
  // The room's: free is one press. A price is one box, and what comes off it. Beside a stream there's no free room until fr02, so nothing to pick.
  price: {
    h: () => (S.kind === 'both' ? 'Set room price' : 'How much is a ticket?'),
    ask: () => [S.kind === 'both' || (fixed() && roomSells()) ? null : el('div', { className: 'opts two' }, opt('free', true, 'Free'), opt('free', false, 'I’ll set a price', { off: fixed(), press: () => setPrice('free', false, 'room') })),
      el('div', { className: 'under' }, ...(roomSells() ? [cash('room', S.kind === 'both' ? 'A ticket in the room, in pounds' : 'A ticket, in pounds'), live('odd', 'hint', () => odd('room')), fees(true), fixed() && keeps(taken) ? p('hint', keeps(taken)) : null].filter(Boolean)
        : S.free ? [p('hint', fixed() ? 'Tickets are out, so it stays free.' : 'Free tickets cost you nothing.')] : []))],
    folds: () => (!roomSells() ? null : folds(fold('refunds', 'Refunds', () => refundsSay(S.refunds), p('', 'Until when can fans get their money back?'), el('div', { className: 'chips' }, ...REFUNDS.filter((d) => !harsher(d)).map((d) => chip('refunds', d, refundsSay(d)))), holds('room') ? p('', 'Tickets are out, so it can only get kinder.') : null))),
  },
  // At home: free is one press. Or the whole show, by the minute, or both (ww01), and Watch again with either.
  home: {
    h: () => 'Set watch online price',
    ask: () => [['whole', 'minutes', 'again'].some(stays) ? null : el('div', { className: 'opts two' }, opt('pay', 'free', 'Free'), opt('pay', 'paid', 'I’ll set a price', { press: () => setPrice('pay', 'paid', 'home') })),
      el('div', { className: 'under' }, ...(S.pay === 'free' ? [p('hint', 'Anybody with the link can watch. They can still tip.')] : S.pay !== 'paid' ? []
        : [el('div', { className: 'ways' }, tick('whole', 'The whole show', cash('home', 'The whole show, in pounds', 'small')), tick('minutes', 'By the minute', each()), tick('again', 'Watch again', null, live('least', 'hint', againSays))),
          live('odd', 'hint', () => (S.whole ? odd('home') : '')), live('sum', 'hint', sum), S.kind === 'home' ? fees(S.whole) : null, // with a room, they're on the room's price
          fixed() && keeps(atHome()) ? p('hint', keeps(atHome())) : null, whatStays({ home: atHome(), room: taken, whole: stays('whole'), again: stays('again'), minutes: stays('minutes') })].map((x) => (typeof x === 'string' ? x && p('hint', x) : x)).filter(Boolean)))],
  },
  pic: {
    h: () => 'Got a picture?',
    ask: () => [el('div', { className: 'opts' }, ...['photo', 'logo'].map((what) => opt('pic', what, what === 'photo' ? 'A photo' : 'A logo', { small: busy === what ? sending : S.pic && S.pic !== what ? `Takes the ${S.pic}’s place.` : S.pic ? 'Press to change it.' : '', press: () => choose(what) }))),
      wrong ? Object.assign(p('wrong', wrong), { role: 'alert' }) : null],
    folds: () => {
      const main = mainPhoto(info.pictures);
      if (!main) return null;
      const other = main === 'phone' ? 'laptop' : 'phone';
      const both = !!(info.pictures.phone && info.pictures.laptop);
      return folds(fold('face', 'Keep the face in sight', () => 'Tap it', face(main)),
        fold('wide', 'Another one for laptops', () => (both ? '✓ Added' : 'Same picture'), p('', both ? 'Phones show one, laptops the other.' : 'One is enough.'), btn(busy === 'also' ? sending : both ? 'Change it' : `Add a ${other === 'laptop' ? 'wide' : 'tall'} one`, 'second small', () => choose('also'))));
    },
  },
};
// The face, tapped on the whole photo: each page keeps that point in sight.
function face(name) {
  const [kx, ky] = FACE[name];
  const b = el('button', { type: 'button', className: 'face' }, el('img', { src: info.pictures[name].small, alt: '' }), el('i'));
  b.ariaLabel = 'The face: tap it, or move it with the arrow keys';
  const at = () => ({ x: info.show.poster?.[kx] ?? 50, y: info.show.poster?.[ky] ?? 24 });
  const put = (x, y) => {
    const c = (v) => Math.round(Math.min(100, Math.max(0, v)) * 10) / 10;
    info.show = { ...info.show, poster: { ...info.show.poster, [kx]: c(x), [ky]: c(y) } };
    pending.poster = { ...pending.poster, [kx]: c(x), [ky]: c(y) };
    ringAt(); drawTicket(160);
    if (draft) { clearTimeout(timer); timer = setTimeout(() => save().catch(() => {}), 700); }
  };
  const ringAt = () => Object.assign(b.querySelector('i').style, { left: `${at().x}%`, top: `${at().y}%` });
  b.onclick = (e) => { if (!e.detail) return; const r = b.getBoundingClientRect(); put(((e.clientX - r.left) / r.width) * 100, ((e.clientY - r.top) / r.height) * 100); };
  b.onkeydown = (e) => { const d = { ArrowLeft: [-4, 0], ArrowRight: [4, 0], ArrowUp: [0, -4], ArrowDown: [0, 4] }[e.key]; if (d) { e.preventDefault(); put(at().x + d[0], at().y + d[1]); } };
  ringAt();
  return b;
}
// A picture: the press opens this device's own chooser.
let sending = '';
const file = el('input', { type: 'file', accept: TYPES, hidden: true });
let choosing = '';
document.body.append(file);
function choose(what) { if (busy) return; choosing = what; file.value = ''; file.click(); }
file.onchange = async () => {
  const f = file.files[0];
  if (!f || busy) return;
  const what = choosing;
  busy = what; wrong = ''; sending = 'Sending…';
  if (view === 'q' && part === 'pic') draw();
  try {
    const got = await putPicture({ key, what: what === 'logo' ? 'logo' : 'photo', also: what === 'also', file: f, pictures: info.pictures, say: (t) => { sending = t; const s = $('ask').querySelector(what === 'also' ? '.second.small' : `[data-pick="pic:${what}"] small`); if (s) s.textContent = t; } });
    info = { ...info, pictures: got.pictures, colours: got.colours };
    if (what !== 'also') S.pic = what;
    if (FACE[got.name]) { const [x, y] = FACE[got.name]; info.show = { ...info.show, poster: { ...info.show.poster, [x]: 50, [y]: 24 } }; pending.poster = { ...pending.poster, [x]: 50, [y]: 24 }; await save().catch(() => {}); }
  } catch (e) { wrong = e.message; }
  busy = ''; sending = '';
  if (view === 'q' && part === 'pic') draw('.next'); else drawTicket();
};

// ---- The screens
const canGo = () => OK[part](S) && !busy;
const addPicture = () => (Object.values(info.pictures || {}).some(Boolean) ? null : btn('Add a picture', '', () => ask1('pic', true))); // a guest's page with none has no empty box to press
// Open already, and pressed by mistake: everything as it was, nothing saved.
const undo = () => { pending = {}; fresh(); home(); };
// What it costs, big, before it's on sale; and, once it is, a line each in the list. Each is a press to change it.
const minute = () => `${sats(S.each)} a minute`;
const homeSays = () => (S.pay === 'free' ? 'Free' : [S.whole && said$('home'), S.minutes && minute()].filter(Boolean).join(', or '));
const prices = () => {
  const one = (q, label, big, small = '') => { const b = btn('', 'cost', () => ask1(q, true)); b.append(el('span', { textContent: label }), el('b', { textContent: big }), ...(small ? [el('small', { textContent: small })] : [])); b.ariaLabel = `${label}: ${[big, small].filter(Boolean).join(', ')}. Change it`; return b; };
  return el('div', { className: 'costs' }, ...[S.kind === 'home' ? null : one('price', S.kind === 'both' ? 'In the room' : 'A ticket', roomSells() ? said$('room') : 'Free'),
    !streamed() ? null : S.pay === 'free' ? one('home', 'Watch online', 'Free') : S.whole ? one('home', 'Watch online', said$('home'), S.minutes ? `or ${minute()}` : '') : one('home', 'Watch online', Number(S.each).toLocaleString('en-GB'), 'sats a minute')].filter(Boolean));
};
const jobs = (...rows) => el('ul', { className: 'jobs' }, ...rows.filter(Boolean).map(([label, now, press, more = {}]) => el('li', {}, el('button', { type: 'button', onclick: press, id: more.id || '' }, el('span', { textContent: label }), el('small', { className: more.look || '', textContent: now })))));
const SCREENS = {
  start: () => ['start done', [h1('Make your first ticket'), el('div', { className: 'nav flat' }, btn('Start', 'next', () => { editing = false; ask1('who'); })),
    p('hint', 'Ticketing for free gigs and free meetups is live. Priced tickets, live streaming, tips in demo only.')]], // his words (tu01)
  q: () => {
    const q = Q[part];
    const order = orderOf(S), go = btn(editing ? 'Done' : 'Next', 'next', done, { disabled: !canGo() });
    go.id = 'go';
    return ['', [editing ? null : p('count', `${order.indexOf(part) + 1} of ${order.length}`), h1(q.h()), ...q.ask(), editing && q.folds ? q.folds() : null,
      nav(go, !editing ? btn('Back', 'plain', back) : !draft ? btn('Back', 'plain', undo) : null, part === 'pic' && !editing && !S.pic ? btn('Later', 'plain', done) : null)]];
  },
  made: () => ['done', [h1('That’s your ticket'), paidFor(S) ? prices() : null, el('div', { className: 'nav flat' }, btn(paidFor(S) ? 'Put it on sale' : 'Get my link', 'next', openNow, { id: 'open' })), p('hint', `Press any part of the ticket to change it.${roomSells() ? ' Refunds are under the price.' : ''}`), addPicture() ? el('div', { className: 'links' }, addPicture()) : null]],
  // What it says and which button is amber: myticket/night.js. The doors are pressed once, wherever it's pressed: the door
  // phone presses it there, a laptop here, and both are the same doors (dr01). The door on the artist's own phone, and this is
  // it: straight to scanning. Otherwise Show Time, where the night is run.
  sale: () => {
    const d = door.state(), here = d.me && !typed(), to = here ? '/door.html' : '/show', days = daysTo(S.date), night = days <= 0, moved = info.called?.state === 'moved';
    const n = nightOf({ S, taken, atHome: atHome(), door: d, doors: sold.doors?.is, here, fresh: justOpened });
    const [now, look] = doorSays(d, night ? 'Now' : days === 1 ? 'Today' : dayBefore(S.date));
    const press = { // each button, amber or not
      copy: (cls) => btn('Copy ticket link', cls, copy), poster: (cls) => link('Make a poster', cls, `${info.path}/poster`), door: (cls) => btn('Set up a door phone', cls, door.open),
      open: (cls) => btn('Open the doors', cls, (e) => openDoors(e.currentTarget, to)), scan: (cls) => link('Scan tickets', cls, to, { onclick: pressedHere }), show: (cls) => link('Show Time', cls, to),
    };
    return ['done', [n.top ? p('count', n.top) : null, h1(n.head), n.say ? p('say', n.say) : null, el('div', { className: 'nav flat stack' }, press[n.amber]('next'), press[n.second]('second')),
      moved ? p('hint', `Was ${dayShort(info.called.was)}. The ticket page says so.`) : null,
      n.amber === 'door' && allFree() ? null : el('div', {}, p('lab', n.lab), jobs(
        n.amber === 'door' || S.kind === 'home' ? null : [night && d.any ? 'Door phone' : 'Set up a door phone', now, door.open, { id: 'door-job', look }],
        streamed() ? ['Your live stream', '', () => { location.href = '/cellar#stream-card'; }] : null, // its own screen here: or01c, the second build
        allFree() || S.kind === 'home' ? null : [S.kind === 'both' ? 'Room price and refunds' : 'Price and refunds', said$('room'), () => ask1('price', true)],
        streamed() ? ['Watch online price', homeSays(), () => ask1('home', true)] : null)),
      el('div', { className: 'links' }, moved ? btn('Share the news', '', plans.news) : null, night && n.amber !== 'show' ? link('Show Time', '', '/show') : null, addPicture(), btn('Plans changed?', '', plans.open))]];
  },
  // The night's over: how many came, and the next one. End night never pressed: it may have moved, so its tickets can still go with it.
  after: () => {
    const go = btn('Plan the next one', 'next', () => planNext(go));
    const n = nightOf({ S, taken, atHome: atHome(), came: sold.came, door: door.state(), over: true }), money = n.amber === 'takings';
    return ['done after', [p('count', dayShort(info.show.date)), h1(n.head), n.say ? p('say', n.say) : null,
      el('div', { className: 'nav flat' }, money ? link('Your takings', 'next', '/takings') : go), p('hint', money ? 'Finish gig, on that page, makes the next one: the same ticket, with a new date.' : 'The same ticket, with a new date.'),
      el('div', { className: 'links' }, money ? null : link(isEvent(S) ? 'The numbers' : 'The night’s numbers', '', '/takings'), !sold.closed && taken ? btn('It moved? Keep the tickets', '', () => newDate({ happened: 'no' })) : null)]];
  },
};
// The question about the date, from Plans changed?, a postponed night or one that moved without saying: the box is empty where
// the old date is no use.
function newDate(more = {}) {
  told = more;
  if (more.newDate || more.happened) S.date = '';
  ask1('when', true);
}
async function saidSo(happened) { // did it go ahead? (server/shows.js saveShow)
  told = { ...told, happened };
  try { await save(told); told = {}; await again(); home(); } catch { ask1('when', true); }
}
async function planNext(b) {
  b.disabled = true;
  try { await ask('POST', '/api/admin/next-ticket', {}); await again(); home(); } catch (e) { b.disabled = false; tip(e.status ? e.message : 'No signal. Press again.'); }
}
const address = () => `${location.origin}${info.path}`;
const P = { ask, el, h1, p, btn, link, nav, pick, fold, folds, tip, save, address, again, count, newDate, saidSo, planNext, info: () => info, taken: () => taken, view: () => view, show: (v) => show(v), draw: (f) => draw(f), home: () => home(), undo: () => undo(), event: () => isEvent(S), allFree };
const door = doorScreens(P); const plans = plansScreens(P);
Object.assign(SCREENS, door.screens, plans.screens);

// ---- The ticket, drawn. What's on it and when: myticket/guest.js.
const EDGE = 16; // the phone's own, both sides; its shape is the demos' end screens' (412 by 850)
let drawing;
function drawTicket(after = 0) { clearTimeout(drawing); drawing = setTimeout(putTicket, after); }
function putTicket() {
  const cap = capOf({ view, S });
  $('cap').textContent = cap; $('cap').hidden = !cap;
  if (!$('show').offsetParent) return; // a phone with a job of its own on it
  const night = guestOf({ S, info, view, draft, taken, came: sold.came, gbp });
  const small = PHONE.matches, peek = small && view === 'q' ? part : '', card = night.v === 'torn', edge = small || card ? 0 : EDGE;
  const room = innerHeight - $('desk').offsetTop - 32 - (cap ? 34 : 0), space = $('show').clientWidth;
  const w = small ? space : Math.max(200, Math.min(360, room * (412 / 850), space - 8));
  const k = (w - edge) / 412;
  const two = ['price', 'home'].includes(peek) && S.kind === 'both'; // two tickets: the room's question shows both, home's its own, so Next stays on the screen
  const t = $('tkt'), whole = Math.round((w * 850 / 412 - edge) / k), glassy = peek === 'pic' ? 300 : two ? Math.round(space * (peek === 'home' ? .285 : .53)) : 210;
  const sized = (wide, high) => { t.style.width = `${wide + edge}px`; t.style.height = `${high + edge}px`; };
  if (!card && (peek || !small)) { t.className = 'tkt phone'; sized(small ? space : 412 * k, peek ? glassy : whole * k); } // before the ticket's drawn, so nothing moves under a finger when it comes
  const place = (f, at) => {
    const through = (edge) => (at.lines || []).filter(([top, end]) => top + .5 < edge && end - .5 > edge);
    let scale = k; let h = small ? Math.min(850, at.end) : whole; let y = 0;
    if (card) { h = at.card; scale = small ? k : Math.min(.78, room / h, (space - 8) / 412); }
    let tall = h * scale;
    if (peek) { // on a phone, while it's asked about: a window on that part
      tall = glassy;
      const r = at.where[peek] || (peek === 'home' && at.where.price) || { top: 0, height: 0, end: 0 }, high = tall / scale;
      // From the name down if what's asked is whole in it, or from what's asked: nothing cut through the middle at the top.
      const from = two ? r.top - 11 : [at.where.name, r].map((x) => x && x.top - 14).find((top) => top != null && r.end + 8 <= top + high) ?? r.top - 14;
      if (peek !== 'pic') y = Math.max(0, Math.min(h - high, peek === 'name' ? r.top + r.height / 2 - high / 2 : from));
      if (peek !== 'pic') for (let l; (l = through(y).map(([, end]) => end)).length && Math.max(...l) <= r.top + 6;) y = Math.max(...l) + 1; // nor a line above it
    }
    // A line the window would cut in half is covered, whole: the window keeps its height, so nothing under it moves.
    const foot = y + tall / scale; let cut = foot;
    if (peek) for (let l; (l = through(cut).map(([top]) => top).filter((top) => top > y + 24)).length;) cut = Math.min(...l) - 1;
    t.style.setProperty('--foot', `${Math.max(0, foot - cut) * scale}px`);
    t.className = `tkt ${card ? 'card' : 'phone'}`;
    sized(small && !card ? space : 412 * scale, tall);
    Object.assign(f.style, { top: `${-y * scale}px`, height: `${card ? h : small ? 850 : whole}px`, transform: `scale(${scale})` }); // as tall as it was measured at: a picture's size goes by it
  };
  onTicket.show({ night, w: 412, h: small || card ? 850 : whole, title: cap ? `Your ticket: ${cap.toLowerCase()}` : 'Your ticket', place });
}
function draw(focus = '') {
  const [cls, kids] = SCREENS[view]();
  const at = $('ask').contains(document.activeElement) ? document.activeElement.textContent : ''; // drawn again under a finger: it stays where it was
  $('desk').className = `desk ${cls}`;
  $('ask').replaceChildren(...kids.filter(Boolean));
  $('set').hidden = view === 'start';
  if (view === 'sale') $('desk').dataset.seen = asSeen();
  document.body.classList.toggle('green', view === 'after');
  clearTimeout(drawing); putTicket();
  said();
  const to = focus ? $('ask').querySelector(focus) : at ? [...$('ask').querySelectorAll('a, button, summary')].find((x) => x.textContent === at) : null;
  to?.focus({ preventScroll: true });
}
// While something's typed: the ticket (once the typing stops for a moment), whether Next can be pressed, and what a fold says
// it holds. Never the box itself.
function typing() { drawTicket(160); said(); }
function said() {
  if (view !== 'q') return;
  $('go').disabled = !canGo();
  for (const id of LIVE) $(id)?.now();
  if ($('gone')) { const why = S.date && S.date < today() ? 'That date has gone.' : doorsLate(S) ? 'Doors come before the start.' : ''; $('gone').textContent = why; $('gone').hidden = !why; }
  for (const d of $('ask').querySelectorAll('details')) d.now?.();
}
// To a screen: at its top, with the place to type picked (a phone's own calendar isn't opened by itself).
function show(v, at = '') {
  view = v; part = at; open = ''; wrong = '';
  draw();
  scrollTo(0, 0);
  const first = at === 'name' || (at === 'when' && typed()) || (at === 'price' && roomSells() && typed()) ? $('ask').querySelector('input') : $('ask').querySelector('[data-first]');
  (first || $('ask').querySelector('h1')).focus({ preventScroll: true });
}
const ask1 = (q, edit = false) => { editing = edit; show('q', q); };
// Where the night is now. A question left on its own, with later ones answered (the next night's date), is asked on its own.
const home = () => {
  editing = false; told = {};
  const next = !draft ? (offNow(info) ? 'off' : after() ? 'after' : 'sale') : nextOf(S);
  if (ORDER.includes(next)) ask1(next, orderOf(S).slice(orderOf(S).indexOf(next) + 1).some((q) => S.said.includes(q))); else show(next);
};
const back = () => { const o = orderOf(S), i = o.indexOf(part); if (i > 0) ask1(o[i - 1]); else show('start'); };
async function done() {
  if (!canGo()) return;
  const was = part;
  if (!S.said.includes(was)) S.said.push(was);
  if (was === 'price' && S.kind === 'room' && S.free === false && isNothing(S.room)) Object.assign(S, { free: true, room: '' }); // £0 is free
  if (was === 'price' && S.kind === 'both') S.free = false;
  // Every answer goes with its Next, pressed or left as it was (8pm, People in the room).
  const own = { who: ['kind'], name: ['name', 'what'], when: ['date', 'time'], price: ['free', 'room'], home: ['pay'], pic: [] }[was];
  if (was === 'when' && streamed()) own.push('ends');
  if (!fixed() || !['who', 'name'].includes(was)) for (const k of own) Object.assign(pending, FIELDS[k](S));
  if (was === 'who' && S.kind === 'room' && S.free === null) S.said = S.said.filter((q) => q !== 'price');
  if (draft) {
    save().catch(() => {}); // the next question never waits for the signal
    if (!editing && was !== 'pic') return ask1(orderOf(S)[orderOf(S).indexOf(was) + 1]);
    return home();
  }
  // The other side added, once it's out: what it costs, and where or when it ends, before any of it is saved.
  if (S.kind !== kindOf(info.show)) { Object.assign(pending, FIELDS.kind(S)); const more = orderOf(S).find((q) => !OK[q](S)); if (more) return ask1(more, true); }
  $('go').disabled = true;
  try { if (!allFree()) await keyMade(); await save(told); } catch (e) { if (e.happened) return plans.asked(e.happened); if (view === 'q') $('go').disabled = false; return; }
  if (Object.keys(told).length || sold.over) await again().catch(() => {}); // a night that was over, or called off: its count too
  fresh();
  await count().catch(() => {});
  home();
}
async function openNow() {
  $('open').disabled = true;
  try {
    await save();
    if (!allFree()) await keyMade();
    took(await ask('POST', '/api/admin/open', {}));
    plans.ready();
    justOpened = true;
    show('sale');
  } catch (e) {
    if ($('open')) $('open').disabled = false;
    const part = { artist: 'name', 'ticket.price': 'price', 'online.price': 'home', 'stream.perMinute': 'home', date: 'when', 'date.past': 'when', venue: 'when', streamEnds: 'when', 'doors.late': 'when' }[e.problems?.[0]];
    if (part) { tip(e.problems.includes('date.past') ? 'That date has gone.' : e.message); ask1(part, true); } else if (e.problems) { tip('One box is still empty, on Plan gig.', true); await wait(1800); location.href = '/setup'; /* a drink's times, a goal: only asked there */ } else tip(e.status ? e.message : 'No signal. Press again.');
  }
}
const pressedHere = () => { try { sessionStorage.setItem('nutpub-open-doors', String(Date.now())); } catch {} }; // the door phone's page goes straight on (door.js)
async function openDoors(b, to) {
  b.disabled = true;
  if (to === '/door.html') { pressedHere(); location.href = to; return; }
  try { await ask('POST', '/api/door/doors', { to: 'open', id: newId() }); location.href = to; } catch (e) { b.disabled = false; tip(e.status ? e.message : 'No signal. Press again.'); }
}
async function copy() {
  try { await navigator.clipboard.writeText(address()); return tip('Ticket link copied'); } catch {}
  const at = $('ask').querySelector('.url') || p('url', address()); // only when this browser won't copy: something to copy by hand
  $('ask').querySelector('.stack').after(at);
  getSelection().selectAllChildren(at);
  tip('Copy it from here.');
}

addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing && view === 'q' && e.target.tagName === 'INPUT' && $('ask').contains(e.target)) { e.preventDefault(); e.target.blur(); if (!$('go').disabled) $('go').click(); else e.target.focus(); }
});
// A phone's own bars fold away as it's scrolled: only its width counts there.
let was = [innerWidth, innerHeight];
addEventListener('resize', () => { const now = [innerWidth, innerHeight]; if (now[0] === was[0] && (PHONE.matches || now[1] === was[1])) return; was = now; drawTicket(120); });

// ---- How many are taken, and who's on the door, while it's open and looked at. The day moves on by itself too.
const asSeen = () => JSON.stringify([taken, sold.home, sold.holds, today(), doorSays(door.state(), ''), !!sold.over, sold.doors?.is]);
setInterval(async () => {
  if (document.hidden || draft || view !== 'sale') return;
  const was = taken;
  try { await Promise.all([count(), door.load()]); } catch { return; }
  if (view !== 'sale' || asSeen() === $('desk').dataset.seen) return;
  if (taken !== was) justOpened = false;
  if (after()) home(); else draw();
}, 20_000);
$('mark').href = location.host.includes('.') && !/^[\d.:]+$/.test(location.host) ? `${location.protocol}//${location.host.split('.').slice(1).join('.')}/` : '/';
if (draft) door.load(); else { await door.load(); plans.ready(); }
if (code && !draft) { if (!door.state().me) await ask('PUT', '/api/admin/crew/me', { on: true }).then(door.load).catch(() => {}); door.ready(); } else home();
performance.mark('words');
setTimeout(keyMade, 1200);
