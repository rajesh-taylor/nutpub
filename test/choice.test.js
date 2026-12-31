// tp07: the choice In the room or Watch online, the chips under the photo, Add to calendar, and the 18+ setting.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blank, clean } from '../server/shows.js';
import { bothKinds, chipsOf, icsOf } from '../client/ticketview.js';

test('the choice shows only when the room and a Watch online ticket are both sold', () => {
  assert.equal(bothKinds({ ticket: { on: true }, stream: { mode: 'ticket' } }), true);
  assert.equal(bothKinds({ ticket: { on: true }, stream: { mode: 'pay' } }), false, 'by the minute: paid on the gig page');
  assert.equal(bothKinds({ ticket: { on: true }, stream: { mode: 'off' } }), false, 'Room only');
  assert.equal(bothKinds({ ticket: { on: false }, stream: { mode: 'ticket' } }), false, 'Online only');
});

test('chips: Room, Online, 18+, Replay 7 days, each only when true; two tickets say In the room and Watch online themselves (Rajesh, 31 Dec)', () => {
  assert.deepEqual(chipsOf({ ticket: { on: true }, stream: { mode: 'ticket' }, age: 18, replay: { mode: 'on' } }), ['18+', 'Replay 7 days']);
  assert.deepEqual(chipsOf({ ticket: { on: true }, stream: { mode: 'pay' } }), ['Room', 'Online']);
  assert.deepEqual(chipsOf({ ticket: { on: true }, stream: { mode: 'off' }, age: null, replay: { mode: 'off' } }), ['Room']);
  assert.deepEqual(chipsOf({ ticket: { on: false }, stream: { mode: 'free' } }), ['Online']);
});

test('18+ is saved as 18 from Plan gig\'s tick, and anything else is all ages', () => {
  const save = (age) => {
    const out = clean({ ...blank(), age });
    return (out.show ?? out).age;
  };
  assert.equal(save(true), 18);
  assert.equal(save(18), 18);
  assert.equal(save(false), null);
  assert.equal(save(16), null);
  assert.equal(save('yes'), null);
  assert.equal(blank().age, null);
});

test('Add to calendar: UK times, the venue for the room, the page for Watch online', () => {
  const show = { artist: 'Longy', venue: 'The Fickle Pickle, 7 West Road', town: 'Westcliff-on-Sea', postcode: 'SS0 7AA', date: '2027-12-10', doors: '19:30', streams: '20:00', lastOrders: '23:00' };
  const url = 'https://longy.thenutpub.com/ticket';
  const room = icsOf({ show, kind: 'room', url, stamp: new Date('2027-12-01T10:00:00Z') });
  assert.match(room, /^BEGIN:VCALENDAR\r\n/);
  assert.match(room, /\r\nDTSTART;TZID=Europe\/London:20271210T193000\r\n/);
  assert.match(room, /\r\nDTEND;TZID=Europe\/London:20271210T230000\r\n/);
  assert.match(room, /\r\nSUMMARY:Longy at The Fickle Pickle\r\n/);
  assert.match(room, /\r\nLOCATION:The Fickle Pickle\\, 7 West Road\\, Westcliff-on-Sea SS0 7AA\r\n/);
  assert.match(room, /\r\nDTSTAMP:20271201T100000Z\r\n/);
  const home = icsOf({ show, kind: 'home', url });
  assert.match(home, /\r\nSUMMARY:Longy · Watch online\r\n/);
  assert.match(home, /\r\nLOCATION:https:\/\/longy.thenutpub.com\/ticket\r\n/);
  assert.equal(icsOf({ show: { ...show, date: '' } }), '', 'no date, no file');
  assert.match(icsOf({ show: { ...show, doors: '', streams: '' }, url }), /DTSTART;VALUE=DATE:20271210/);
});
