// Cellar with fewer words (ar28, Rajesh 23 Dec): one line a card, the rest behind a fold or gone. What's said about money,
// refunds and what a helper can't see stays; the Door card is as it was at tp09; what a free meetup needs comes first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const html = read('public/setup.html');
const shelf = read('public/setup/shelf.js');
const card = (id) => { const i = html.indexOf(`<section class="panel wide${id === 'preroll-card' ? ' preroll' : ''}" id="${id}"`); assert.ok(i > 0, id); return html.slice(i, html.indexOf('</section>', i) + 10); };
const said = (h) => h.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

test('every line about money, refunds and what a helper can’t see is still there', () => {
  assert.match(said(card('stripe-card')), /The money goes straight to your own Stripe account; Stripe takes its fee and the NutPub’s 10%, then pays you\. The NutPub never holds it\./);
  assert.match(said(card('refunds-card')), /Fans see this before they pay, at every gig\./);
  assert.match(said(card('refunds-card')), /No refunds, unless the gig is cancelled or moved/);
  assert.match(said(card('refunds-card')), /Venue tickets: refunds until/);
  assert.match(said(card('crew-card')), /Never your 12 words, your takings, splits or invites\./);
  assert.match(said(card('mods-card')), /Never your pages, your takings or your stream key\./);
  assert.match(said(card('mods-card')), /see your stream before it opens/);
  assert.match(said(card('stream-card')), /Keep the key and the code private: anyone with them can stream as you\./);
});

test('the Door card is as it was at tp09, to the letter, but for its name: Door phones', () => { // rh01b, Rajesh 24 Dec
  assert.match(card('door-card'), /<h2>Door phones<\/h2>/);
  assert.equal(createHash('sha256').update(card('door-card').replace('<h2>Door phones</h2>', '<h2>Door</h2>')).digest('hex'), '1832ed563fed957387b999b0414c799036d8a253dd434e09f6ea2fca2910b3c7');
});

test('one line a card: under 30 words before its first box, button or fold', () => {
  for (const id of ['stripe-card', 'stream-card', 'artists-card', 'crew-card', 'door-card', 'mods-card']) {
    const c = card(id);
    const line = said(c.slice(c.indexOf('</h2>'), c.search(/<(?:button|input|select|textarea|details|div)\b/)));
    const n = line.split(' ').filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
    assert.ok(n > 0 && n < 30, `${id}: ${n} words: ${line}`);
  }
});

test('Pre-roll is its name, with nothing to press', () => {
  assert.equal(said(card('preroll-card')), 'Pre-roll');
  assert.doesNotMatch(card('preroll-card'), /<(?:input|button|label|a)\b/);
  assert.match(shelf, /'preroll-card': \(\) => 'Later'/);
  assert.match(shelf, /plain \? 'div' : 'button'/); // no + and no press for a card with nothing inside
  assert.doesNotMatch(html + shelf, /Not wired yet/);
});

test('Live stream is Optional until a gig is streamed, so it never opens by itself for a room only night', () => {
  const line = shelf.split('\n').find((l) => l.includes("'stream-card'"));
  const state = new Function('val', 'KEPT', 'form', `return ({ ${line} })['stream-card']();`);
  const form = (mode) => ({ querySelector: (sel) => (sel === '[data-path="stream.mode"]:checked' && mode ? { value: mode } : null) });
  assert.equal(state(() => '', '✓ Kept', form('off')), 'Optional');
  assert.equal(state(() => '', '✓ Kept', form(null)), 'Optional');
  assert.equal(state(() => '', '✓ Kept', form('ticket')), 'Not yet');
  assert.equal(state(() => 'x', '✓ Kept', form('off')), '✓ Kept');
  assert.ok(shelf.indexOf('c.state.textContent = t') < shelf.indexOf('if (crew()) {'), 'a producer’s says how it stands too');
});

test('the order: what every organiser needs, then If you sell tickets, then If you stream', () => {
  const order = ['id="you-card"', 'id="keys-card"', 'id="door-card"', 'id="crew-card"', '>If you sell tickets<', 'id="stripe-card"', 'id="refunds-card"', '>If you stream<', 'id="stream-card"', 'id="mods-card"', 'id="preroll-card"', 'id="artists-card"'].map((s) => { assert.equal(html.split(s).length, 2, s); return html.indexOf(s); });
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  for (const g of html.match(/<p class="shelf-group"[^>]*>/g)) assert.match(g, /data-room="cellar" data-artist/); // not a producer's
});

test('the private line shows whenever there’s a stream key, the phone’s fold with it', () => {
  assert.match(html, /<p class="switch-note" id="key-private" hidden>/);
  assert.match(read('public/setup/media.js'), /\$\('larix'\)\.hidden = \$\('key-private'\)\.hidden = !k;/);
});

test('every part of the cards the scripts fill is still on the page, once', () => {
  for (const id of ['make-stream', 'larix', 'larix-qr', 'larix-link', 'live-server', 'live-key', 'show-key', 'copy-server', 'copy-key', 'artist-rows', 'artist-name', 'artist-hold', 'artist-real', 'artist-real-row', 'artist-real-mint', 'artist-make', 'artist-full', 'crew-rows', 'crew-name', 'crew-make', 'crew-full', 'mod-rows', 'mod-icon', 'mod-name', 'mod-make', 'mod-full', 'chat-words', 'chat-words-save', 'chat-words-say', 'mute-off', 'mute-on', 'mute-npub', 'mute-use', 'mute-what', 'mute-refresh', 'mute-stop', 'mute-say', 'stripe-line', 'refund-days', 'refunds-note']) assert.equal(html.split(`id="${id}"`).length, 2, id);
  for (const p of ['live.server', 'live.key', 'live.playback']) assert.equal(html.split(`data-path="${p}"`).length, 2, p);
});
