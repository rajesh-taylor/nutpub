// The Kitchen and the Pub Board (session 43, as The Regulars): what they may and may not say. Every card on the Kitchen has exactly one
// tick chip of the three; neither page names another project, a Refueler product, a fee, or an MCP endpoint here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The page as people read it: without its style block (CSS has its own % signs).
const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8').replace(/<style>[\s\S]*?<\/style>/g, '');
const kitchen = read('kitchen.html');
const regulars = read('agents.html');

test('built cards carry a line and their specs; ideas not built yet are tiles: a chip, a name and specs', () => {
  const cards = kitchen.split('<li class="kcard">').slice(1).map((c) => c.split('</li>')[0]);
  const tiles = kitchen.split('<li class="soon-tile">').slice(1).map((c) => c.split('</li>')[0]);
  assert.ok(cards.length >= 20, `only ${cards.length} cards`);
  assert.ok(tiles.length >= 8, `only ${tiles.length} tiles`);
  for (const c of cards) {
    assert.match(c, /class="chip built"/, c.slice(0, 120));
    assert.match(c, /class="specs"/, c.slice(0, 120));
  }
  // Rajesh 21 Nov: never the how for what isn't built: no sentence, only a name and its specs.
  for (const t of tiles) {
    assert.equal([...t.matchAll(/class="chip (after|proposed)"/g)].length, 1, t.slice(0, 120));
    assert.match(t, /class="specs"/, t.slice(0, 120));
    assert.ok(!/<p\b/.test(t), t.slice(0, 120));
  }
});

test('no other projects, no Refueler products, no fees, no MCP endpoint on thenutpub.com', () => {
  for (const [name, page] of [['kitchen', kitchen], ['agents', regulars]]) {
    for (const word of ['Fountain', 'zap.stream', 'ShoSho', 'Refueler Pass', 'Ref Stream', 'Refueler Stream', '%']) {
      assert.ok(!page.includes(word), `${name} says ${word}`);
    }
    assert.ok(!/thenutpub\.com\/(mcp|sse)/.test(page), `${name} names an MCP endpoint here`);
  }
  assert.match(regulars, /refueler\.io/);
  // Session 47 (Rajesh 21 Nov): the Pub Board names what's next by name only, with no MCP plan; since session 61 only
  // in its lede (the bottom line repeated it).
  assert.ok(!/MCP/.test(regulars), 'the Pub Board talks about MCP');
  assert.match(regulars, /Gig search coming soon/);
});

// Session 74 (Rajesh 29 Nov): the demo gigs' words name no other app either: gig 2's link is Frankie's album on
// podcasting 2.0 (its address may still be the app's; the words never are).
test('the demo page, the Judges line and the demo gigs name no other app', () => {
  const src = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  for (const [name, text] of [['/demo', read('judge.html')], ['the Judges line', src('public/judge-line.js')], ['the demo gigs', src('server/setlist.js')]]) {
    for (const word of ['Fountain', 'zap.stream', 'ShoSho']) assert.ok(!text.includes(word), `${name} says ${word}`);
  }
  assert.match(src('public/judge-line.js'), /Paste Frankie’s album’s link on podcasting 2\.0/);
});
