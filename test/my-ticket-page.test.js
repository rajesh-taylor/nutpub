// Your ticket's page (or01b), the parts with no page in them: which question comes next, and a date as people type one.
// Typed by hand in both engines: scripts/my-ticket.js. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const { blank } = await import('../server/shows.js');
const { nextOf, saidOf, stateOf, paidFor, doorsLate, daysTo, today, FIELDS, OK, orderOf } = await import('../client/myticket/steps.js');
const { dayFrom, dayWords } = await import('../client/myticket/when.js');

const far = (() => { const d = new Date(Date.parse(`${today()}T12:00Z`) + 60 * 86_400_000); return d.toISOString().slice(0, 10); })();
const night = (over = {}, info = {}) => ({ show: { ...blank(), artist: 'Pudding Lane Bakers', date: far, streams: '19:00', venue: 'The Burnt Crust', capacity: 40, ...over, ticket: { ...blank().ticket, on: true, free: true, ...over.ticket }, stream: { ...blank().stream, mode: 'off', ...over.stream } }, updated: 'x', making: { said: [...ROOM] }, pictures: {}, ...info });
const ROOM = orderOf({ kind: 'room' }), BOTH = orderOf({ kind: 'both' });

test('the page opens where it was left: the start, the first question not answered, or the ticket', () => {
  assert.equal(nextOf(stateOf({ show: { ...blank(), artist: 'Kat' }, updated: null, making: null })), 'start', 'the invite’s name alone is no answer');
  for (let i = 1; i < ROOM.length; i += 1) assert.equal(nextOf(stateOf(night({}, { making: { said: ROOM.slice(0, i) } }))), ROOM[i]);
  assert.equal(nextOf(stateOf(night())), 'made');
  assert.equal(nextOf(stateOf(night({ date: '2020-01-01' }))), 'when', 'a date that’s gone is asked again');
  assert.equal(nextOf(stateOf(night({ venue: '' }))), 'when');
  assert.equal(nextOf(stateOf(night({ artist: ' ' }))), 'name');
  assert.equal(nextOf(stateOf(night({ ticket: { free: false } }))), 'price', 'a price not typed yet');
  const both = { stream: { mode: 'ticket' }, ticket: { free: false, fiat: 50, price: 100 }, online: { fiat: 10, price: 20 }, lastOrders: '22:00' };
  for (let i = 1; i < BOTH.length; i += 1) assert.equal(nextOf(stateOf(night(both, { making: { said: BOTH.slice(0, i) } }))), BOTH[i], 'the room first, then people at home');
  assert.equal(nextOf(stateOf(night(both, { making: { said: BOTH } }))), 'made');
  assert.equal(nextOf(stateOf(night({ ...both, lastOrders: '' }, { making: { said: BOTH } }))), 'when', 'streamed: it asks when it ends');
  assert.equal(nextOf(stateOf(night({ ...both, online: {} }, { making: { said: BOTH } }))), 'home');
});

test('a free night begun on Plan gig: its boxes are its answers', () => {
  assert.deepEqual(saidOf(night({}, { making: null })), ['who', 'name', 'when', 'price']);
  assert.deepEqual(saidOf(night({ venue: '' }, { making: null, pictures: { logo: {} } })), ['who', 'name', 'price', 'pic']);
  assert.deepEqual(saidOf(night({}, { making: { open: true } })), ROOM);
});

test('what’s written is pounds and never a ticket’s sats; back to the room, it’s free again if it was', () => {
  const s = stateOf(night());
  assert.equal(paidFor(s), false);
  s.kind = 'both';
  assert.equal(paidFor(s), true); assert.equal(OK.price(s), false, 'a free room beside a stream waits for fr02');
  assert.deepEqual(FIELDS.kind(s), { kind: 'both' });
  s.room = '50'; assert.equal(OK.price(s), true); assert.deepEqual(FIELDS.room(s), { free: false, pounds: '50' });
  s.kind = 'room';
  assert.deepEqual(FIELDS.kind(s), { kind: 'room', free: true });
  s.free = null;
  assert.deepEqual(FIELDS.kind(s), { kind: 'room' }); assert.equal(OK.price(s), false, 'not answered yet');
  for (const f of Object.values(FIELDS)) for (const k of ['price', 'ticket', 'online', 'stream', 'replay', 'sats', 'fiat']) assert.ok(!(k in f(s)), k);
});

test('doors: before the start, or in the evening for one past midnight, as the server has it', () => {
  assert.equal(doorsLate({ doors: '21:00', time: '20:00' }), true);
  assert.equal(doorsLate({ doors: '19:00', time: '20:00' }), false);
  assert.equal(doorsLate({ doors: '23:00', time: '00:30' }), false);
  assert.equal(doorsLate({ doors: '', time: '20:00' }), false);
  assert.equal(daysTo('2027-03-29', '2027-03-27'), 2, 'the clocks going forward lose no day');
});

test('a date as people type it: words, numbers, a year or none; nonsense is nothing', () => {
  const now = '2026-12-27';
  for (const [typed, want] of Object.entries({
    '11 March': '2027-03-11', '11 mar': '2027-03-11', 'March 11': '2027-03-11', '11th march 2027': '2027-03-11', 'Thu 11 Mar 2027': '2027-03-11', 'thursday 11 march': '2027-03-11', '11march': '2027-03-11',
    '11/3': '2027-03-11', '11.3.27': '2027-03-11', '11/03/2027': '2027-03-11', '11-3-2028': '2028-03-11', 1103: '2027-03-11', 110327: '2027-03-11', 11032028: '2028-03-11',
    '28 dec': '2026-12-28', '27/12': '2026-12-27', '1 jan': '2027-01-01', '31 dec 2026': '2026-12-31', '29 feb 2028': '2028-02-29', today: '2026-12-27', tomorrow: '2026-12-28', 'Wed 2 Sept': '2027-09-02', '3 may': '2027-05-03',
    '11 march 20': '2027-03-11', '': '', hello: '', '11 smarch': '', '32 march': '', '30 feb 2027': '', '11/13': '', 'march': '', '１１ march': '',
  })) assert.equal(dayFrom(typed, now), want, JSON.stringify(typed));
  assert.equal(dayWords('2027-03-11'), 'Thu 11 Mar 2027');
  for (let d = Date.parse('2026-12-27T12:00Z'); d < Date.parse('2028-03-05T12:00Z'); d += 86_400_000) { const iso = new Date(d).toISOString().slice(0, 10); assert.equal(dayFrom(dayWords(iso), now), iso, 'what the box says reads back as itself'); }
});

// ---- Once it's out (up01b): the words, and which button is amber
const { nightOf, ticketsOf } = await import('../client/myticket/night.js');
const on = (n) => new Date(Date.parse(`${today()}T12:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const gigOn = (n, over = {}) => ({ ...stateOf(night({ date: on(n) })), what: 'gig', cap: '15', doors: '', time: '19:00', ...over });
const nobody = { any: false }, sam = { any: true };

test('the amber button in each state: the link until the day before or sold out, then a door phone unless somebody has it, then the doors', () => {
  const amber = (over) => { const n = nightOf({ S: gigOn(9), taken: 0, door: nobody, ...over }); return [n.amber, n.second]; };
  assert.deepEqual(amber({}), ['copy', 'poster']);
  assert.deepEqual(amber({ taken: 14 }), ['copy', 'poster']);
  assert.deepEqual(amber({ taken: 15 }), ['door', 'copy'], 'sold out: the door is what’s left');
  assert.deepEqual(amber({ taken: 15, door: sam }), ['copy', 'poster']);
  assert.deepEqual(amber({ S: gigOn(9, { cap: '' }), taken: 500 }), ['copy', 'poster'], 'no number of places: never sold out');
  assert.deepEqual(amber({ S: gigOn(2) }), ['copy', 'poster']);
  assert.deepEqual(amber({ S: gigOn(1), taken: 4 }), ['door', 'copy']);
  assert.deepEqual(amber({ S: gigOn(1), taken: 4, door: sam }), ['copy', 'poster']);
  assert.deepEqual(amber({ S: gigOn(0), taken: 4 }), ['open', 'copy']);
  assert.deepEqual(amber({ S: gigOn(0), taken: 15, door: sam }), ['open', 'copy'], 'the doors come before anything else');
  for (const doors of ['open', 'shut']) assert.deepEqual(amber({ S: gigOn(0), taken: 4, doors }), ['show', 'copy']);
  assert.deepEqual(amber({ S: gigOn(0), taken: 4, doors: 'open', here: true }), ['scan', 'copy']);
  assert.deepEqual(amber({ S: gigOn(-1), taken: 4, over: true }), ['next', '']);
});

test('a number always says of what: tickets taken, never 4 of 15 alone', () => {
  assert.equal(ticketsOf(4, 15), '4 of 15 tickets taken');
  assert.equal(ticketsOf(4, 0), '4 tickets taken');
  assert.equal(ticketsOf(1, 0), '1 ticket taken');
  const says = (over) => { const n = nightOf({ S: gigOn(9), taken: 0, door: nobody, ...over }); return [n.top, n.head, n.say]; };
  assert.deepEqual(says({}), ['9 days to go', 'Send your link', 'Nobody has a ticket yet.']);
  assert.deepEqual(says({ fresh: true }), ['', 'Send your link', 'Nobody has a ticket yet.']);
  assert.deepEqual(says({ taken: 4 }), ['9 days to go', '4 of 15 tickets taken', '']);
  assert.deepEqual(says({ taken: 15 }), ['9 days to go', 'Sold out', 'All 15 tickets taken.']);
  assert.deepEqual(says({ S: gigOn(9, { cap: '1' }), taken: 1 }), ['9 days to go', 'Sold out', '1 ticket taken.']);
  assert.deepEqual(says({ S: gigOn(1), taken: 4 }), ['Tomorrow', '4 of 15 tickets taken', '']);
  assert.deepEqual(says({ S: gigOn(1) }), ['Tomorrow', 'Nobody has a ticket yet', ''], 'the link isn’t the next press, so it isn’t what the page asks for');
  assert.deepEqual(says({ S: gigOn(0), taken: 4 }), ['Tonight, 7pm', '4 of 15 tickets taken', '']);
  assert.deepEqual(says({ S: gigOn(0, { doors: '18:30' }), taken: 4 }), ['Tonight, doors 6:30pm', '4 of 15 tickets taken', '']);
  assert.deepEqual(says({ S: gigOn(-1), over: true, taken: 33, came: 31 }).slice(1), ['That’s your night', '31 came, of 33 tickets.']);
  assert.deepEqual(says({ S: gigOn(-1), over: true, taken: 33 }).slice(1), ['That’s your night', '33 tickets taken.']);
  assert.deepEqual(says({ S: gigOn(-1), over: true }).slice(1), ['That’s your night', '']);
  assert.deepEqual(says({ S: gigOn(-1), over: true, taken: 1, came: 1 }).slice(1), ['That’s your night', '1 came, of 1 ticket.']);
});

test('a meetup never says artist, stage, gig, tonight, night or stream, and nobody’s told the doors are open till they’re pressed', () => {
  const all = [];
  for (const n of [9, 1, 0, -1]) for (const taken of [0, 4, 15]) for (const door of [nobody, sam]) for (const doors of ['', 'open']) for (const what of ['event', 'gig']) {
    const got = nightOf({ S: gigOn(n, { what, time: '00:01' }), taken, door, doors, came: n < 0 ? taken : 0, over: n < 0 });
    all.push(got);
    const words = Object.entries(got).filter(([k]) => !['amber', 'second'].includes(k)).map(([, v]) => v).join(' ');
    if (what === 'event') assert.doesNotMatch(words, /artist|stage|gig|night|stream/i, words);
    assert.doesNotMatch(words, /doors open/i, words);
  }
  assert.equal(all.length, 96);
  assert.equal(nightOf({ S: gigOn(9, { what: 'event' }), taken: 0, door: nobody }).lab, 'Before the day');
  assert.equal(nightOf({ S: gigOn(9), taken: 0, door: nobody }).lab, 'Before the night');
  assert.equal(nightOf({ S: gigOn(0, { what: 'event', time: '14:00' }), taken: 0, door: nobody }).top, 'Today, 2pm');
  assert.equal(nightOf({ S: gigOn(-1, { what: 'event' }), taken: 0, door: nobody, over: true }).head, 'That’s your event');
});

test('the five words (up01, his yes 28 Dec), on the pages that say them', () => {
  const page = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  assert.match(page('client/myticket.js'), /btn\(paidFor\(S\) \? 'Put it on sale' : 'Get my link', 'next', openNow, \{ id: 'open' \}\)/);
  assert.match(page('public/join.html'), /✓ Yours\. Or type another\./);
  assert.match(page('public/crew.html'), /<title>You’re helping · The NutPub<\/title>/, 'what a helper’s link says before it’s pressed');
  assert.match(page('public/ticket.html'), /id="wallet-note">Keep a reminder\.</);
  for (const f of ['client/myticket.js', 'public/my-ticket.html', 'client/myticket/door.js', 'client/myticket/plans.js']) assert.doesNotMatch(page(f), /Open for tickets/, f);
});

// Settled with Rajesh 2 Jan: three lines that go together.
test('at home, once tickets are sold: what the minutes come to, the price they paid, and what stays on', async () => {
  const { keptPrice, whatStays, minutesSay } = await import('../client/myticket/money.js');
  assert.equal(minutesSay('After 1 h 29 min they’ve paid for the whole show, and pay no more.'), 'With pay by minute, after 1 h 29 min they’ve paid for the whole show and pay no more.');
  assert.equal(minutesSay('3 hours: 45,000 sats.'), '3 hours: 45,000 sats.');
  assert.equal(keptPrice(3), 'The 3 tickets sold keep the price they paid.'); assert.equal(keptPrice(1), 'The ticket sold keeps its price.'); assert.equal(keptPrice(0), '');
  const both = { whole: true, again: true };
  assert.equal(whatStays({ home: 3, ...both }), 'They include the whole show and Watch again, so those two stay on.');
  assert.equal(whatStays({ home: 1, ...both }), 'It includes the whole show and Watch again, so those two stay on.');
  assert.equal(whatStays({ home: 3, whole: true }), 'They include the whole show, so it stays on.');
  assert.equal(whatStays({ room: 34, again: true }), 'Tickets for the room include Watch again, so it stays on.');
  assert.equal(whatStays({ minutes: true, again: true }), 'Somebody has paid by the minute, so that and Watch again stay on.');
  assert.equal(whatStays({ home: 3, ...both, minutes: true }), 'They include the whole show and Watch again, so those two stay on. By the minute stays too: somebody has paid that way.');
  assert.equal(whatStays({ ...both }), 'Somebody’s paying now, so what’s in the ticket stays on.'); assert.equal(whatStays({}), '');
});

test('tickets are sold on a night with a price, and taken on a free one', () => {
  const paid = { ...gigOn(9), free: false };
  assert.equal(nightOf({ S: paid, taken: 4, door: nobody }).head, '4 of 15 tickets sold'); assert.equal(nightOf({ S: paid, taken: 15, door: nobody }).say, 'All 15 tickets sold.');
  assert.equal(nightOf({ S: gigOn(9), taken: 4, door: nobody }).head, '4 of 15 tickets taken');
});

test('watching online is called that all over Your ticket, as on the ticket itself: they may be on a train, not at home', () => {
  const files = ['../client/myticket.js', ...['guest', 'money', 'night', 'plans', 'steps', 'when'].map((f) => `../client/myticket/${f}.js`), '../client/ticketpage/look.js'];
  const words = files.map((f) => readFileSync(new URL(f, import.meta.url), 'utf8').split('\n').map((l) => l.replace(/(^|\s)\/\/.*$/, '')).join('\n'));
  for (const [i, text] of words.entries()) assert.doesNotMatch(text, /\bat home\b/i, files[i]);
  for (const said of ['Set room price', 'Set watch online price', 'The room, and people online', 'People online', 'Watch online price']) assert.ok(words[0].includes(`'${said}'`), said);
  const both = { ...gigOn(9), kind: 'both', free: false, room: '50', pay: 'paid', whole: true, home: '10' };
  assert.equal(nightOf({ S: both, taken: 4, atHome: 3, door: nobody }).say, '3 more will watch online.');
  assert.match(nightOf({ S: both, taken: 4, atHome: 3, came: 4, door: nobody, over: true }).say, /3 had a ticket to watch online\.$/);
});
