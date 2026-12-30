// Payment received (session 82): every payment's words, short enough to read at a glance (15 words at most, the
// heading included); the refund line fans see before paying; a gig's two card tip amounts. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { W, HEAD, whose, pounds } from '../client/viewer/received.js';
import { KEPT } from '../client/paying.js';
import { refundLine, refundLines, cleanRefunds } from '../server/refund-line.js';
import { clean } from '../server/shows.js';

const count = (...parts) => parts.join(' ').split(/\s+/).filter((w) => /[\p{L}\p{N}£]/u.test(w)).length;

test('each payment says what, how much and to whom, in 15 words or fewer', () => {
  const lines = {
    tip: W.tip('2,100 sats', 'Frankie Peroni'),
    tipWords: W.tip('£5', 'Frankie Peroni', true),
    nutzap: W.nutzap('210 sats', '⚡'),
    plainZap: W.plainZap('210 sats'),
    zapRefused: W.zapRefused('2,100 sats'),
    venue: W.venue('£30'),
    venueDrink: W.venue('35,000 sats', true, 'Frankie Peroni'),
    venueDrinkCard: W.venue('£35', true, 'Longy'),
    laterDrink: W.laterTicket('£35', 'room', true),
    refundDrink: W.refund('£35', true),
    drink: W.drink('5,000 sats'),
    online: W.online('£20'),
    replay: W.replay('2,000 sats', 'Thu 10 Dec'),
    laterTicket: W.laterTicket('£20', 'home'),
    laterTip: W.laterTip('£5', 'Frankie Peroni'),
    refund: W.refund('£20'),
  };
  for (const [k, line] of Object.entries(lines)) {
    const head = k.startsWith('refund') ? HEAD.back : HEAD.paid;
    assert.ok(count(head, line) <= 15, `${k}: ${count(head, line)} words: ${line}`);
  }
  // No signal, in the same place (25 Dec): said in full, never a promise that it goes through.
  for (const [head, line] of [[HEAD.cut, W.safe], [HEAD.cut, W.none], [HEAD.unpaid, W.tooSoon]]) assert.ok(count(head, line) <= 15, `${head}: ${line}`);
  assert.equal(KEPT, 'No signal. Your payment is safe, and gets checked when you’re back.');
  assert.equal(lines.tip, '2,100 sats sent. Thanks for supporting Frankie Peroni’s gig.'); // Rajesh's 3 Dec line
  assert.equal(lines.tipWords, '£5 sent with your words. Thanks for supporting Frankie Peroni’s gig.');
  assert.equal(lines.laterTicket, 'Your £20 Watch online ticket came through after you left.');
  assert.equal(W.laterTicket('£30', 'room'), 'Your £30 venue ticket came through after you left.');
  assert.equal(lines.venueDrinkCard, 'Venue ticket, £35, with a drink on Longy. Both are below.'); // session 83: one price
  assert.equal(lines.refundDrink, '£35 is going back to your card. This ticket and drink no longer work.');
  assert.equal(W.fee(1), 'Mint transaction fee: 1 sat'); assert.equal(W.fee(2), 'Mint transaction fee: 2 sats'); // Rajesh, 29 Dec: "took" sounded like it stole
  assert.equal(whose('The Pickles'), 'The Pickles’');
  assert.equal(pounds(500), '£5');
  assert.equal(pounds(250), '£2.50');
});

test('the refund line: no refunds by default; "until" for venue tickets only, while that day is to come', () => {
  const plain = 'No refunds, unless the gig is cancelled or moved.';
  assert.equal(refundLine(cleanRefunds(null), { kind: 'room', date: '2026-12-11' }), plain);
  const until = cleanRefunds({ mode: 'until', days: 3 });
  assert.deepEqual(until, { mode: 'until', days: 3 });
  assert.equal(refundLine(until, { kind: 'room', date: '2026-12-11', today: '2026-12-04' }), 'Refunds until Tue 8 Dec, or if the gig is cancelled or moved.');
  assert.equal(refundLine(until, { kind: 'room', date: '2026-12-11', today: '2026-12-08' }).startsWith('Refunds until Tue 8 Dec'), true); // the last day still counts
  assert.equal(refundLine(until, { kind: 'room', date: '2026-12-11', today: '2026-12-09' }), plain); // past it
  assert.equal(refundLine(until, { kind: 'home', date: '2026-12-11', today: '2026-12-04' }), plain); // Watch online: plain
  assert.equal(refundLine(until, { kind: 'room', date: '' }), plain); // no date yet
  // Two tickets on one page (Rajesh, 30 Dec: too much writing): a short line each, one when it's the same for both.
  const two = (today) => refundLines(until, { date: '2026-12-11', today });
  assert.deepEqual(two('2026-12-08'), ['Room tickets: refunds until Tue 8 Dec.', 'Gig cancelled or moved: refunds on both.']);
  assert.deepEqual(two('2026-12-09'), [plain]); assert.deepEqual(refundLines(cleanRefunds(null), { date: '2026-12-11' }), [plain]);
  for (const bad of [{ mode: 'until', days: 5 }, { mode: 'until' }, { mode: 'always' }, 'x', 7]) assert.deepEqual(cleanRefunds(bad), { mode: 'none' });
  assert.deepEqual(cleanRefunds({ mode: 'until', days: '7' }), { mode: 'until', days: 7 });
});

test("a gig's card tip buttons: whole pounds, £2 to £100; anything else left empty (£5 and £10 on the page)", () => {
  assert.deepEqual(clean({}).show.cardTip, [null, null]);
  assert.deepEqual(clean({ cardTip: [3, 7] }).show.cardTip, [3, 7]);
  assert.deepEqual(clean({ cardTip: ['20', 100] }).show.cardTip, [20, 100]);
  assert.deepEqual(clean({ cardTip: [1, 101] }).show.cardTip, [null, null]);
  assert.deepEqual(clean({ cardTip: [2.5, null] }).show.cardTip, [null, null]);
  assert.deepEqual(clean({ cardTip: 'five' }).show.cardTip, [null, null]);
});
