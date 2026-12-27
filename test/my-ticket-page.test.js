// Your ticket's page (or01b), the parts with no page in them: which question comes next, and a date as people type one.
// Typed by hand in both engines: scripts/my-ticket.js. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
const { blank } = await import('../server/shows.js');
const { nextOf, saidOf, stateOf, priced, doorsLate, daysTo, today, FIELDS, OK, ORDER } = await import('../client/myticket/steps.js');
const { dayFrom, dayWords } = await import('../client/myticket/when.js');

const far = (() => { const d = new Date(Date.parse(`${today()}T12:00Z`) + 60 * 86_400_000); return d.toISOString().slice(0, 10); })();
const night = (over = {}, info = {}) => ({ show: { ...blank(), artist: 'Pudding Lane Bakers', date: far, streams: '19:00', venue: 'The Burnt Crust', capacity: 40, ...over, ticket: { ...blank().ticket, on: true, free: true, ...over.ticket }, stream: { ...blank().stream, mode: 'off', ...over.stream } }, updated: 'x', making: { said: [...ORDER] }, pictures: {}, ...info });

test('the page opens where it was left: the start, the first question not answered, or the ticket', () => {
  assert.equal(nextOf(stateOf({ show: { ...blank(), artist: 'Kat' }, updated: null, making: null })), 'start', 'the invite’s name alone is no answer');
  for (let i = 1; i < ORDER.length; i += 1) assert.equal(nextOf(stateOf(night({}, { making: { said: ORDER.slice(0, i) } }))), ORDER[i]);
  assert.equal(nextOf(stateOf(night())), 'made');
  assert.equal(nextOf(stateOf(night({ date: '2020-01-01' }))), 'when', 'a date that’s gone is asked again');
  assert.equal(nextOf(stateOf(night({ venue: '' }))), 'when');
  assert.equal(nextOf(stateOf(night({ artist: ' ' }))), 'name');
  assert.equal(nextOf(stateOf(night({ ticket: { free: false } }))), 'price', 'a price goes on, on Plan gig');
  assert.equal(nextOf(stateOf(night({ stream: { mode: 'ticket' }, ticket: { free: false } }))), 'price');
});

test('a free night begun on Plan gig: its boxes are its answers', () => {
  assert.deepEqual(saidOf(night({}, { making: null })), ['who', 'name', 'when', 'price']);
  assert.deepEqual(saidOf(night({ venue: '' }, { making: null, pictures: { logo: {} } })), ['who', 'name', 'price', 'pic']);
  assert.deepEqual(saidOf(night({}, { making: { open: true } })), ORDER);
});

test('a price, or people at home, is never written here; back to the room, it’s free again if it was', () => {
  const s = stateOf(night());
  assert.equal(priced(s), false);
  s.kind = 'both';
  assert.equal(priced(s), true); assert.equal(OK.price(s), false);
  assert.deepEqual(FIELDS.kind(s), { kind: 'both' });
  s.kind = 'room';
  assert.deepEqual(FIELDS.kind(s), { kind: 'room', free: true });
  s.free = null;
  assert.deepEqual(FIELDS.kind(s), { kind: 'room' }); assert.equal(OK.price(s), false, 'not answered yet');
  assert.deepEqual(Object.keys(FIELDS), ['kind', 'free', 'name', 'what', 'expect', 'over18', 'date', 'time', 'doors', 'ends', 'place', 'town', 'post', 'cap']);
  for (const f of Object.values(FIELDS)) assert.ok(!('price' in f(s)) && !('ticket' in f(s)));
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
