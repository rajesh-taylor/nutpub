import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// The goodbye (bt01, Rajesh 9 Dec): sats home, thanks, the artist's name as a signature.
// No "forget", no 7-day line about the night, no "All done".
test('the fan’s goodbye: thanks and a signature, nothing to forget', () => {
  const page = read('public/index.html');
  const js = ['client/viewer.js', ...readdirSync(new URL('../client/viewer', import.meta.url)).map((f) => `client/viewer/${f}`)].map(read).join('\n'); // and its parts (se27)
  assert.match(page, /<p class="thanks">Thanks for coming tonight\.<\/p>/);
  assert.match(page, /<p class="sign" id="sign"><\/p>/);
  // Rajesh 9 Dec (later): no Clear link and no Cashu.me line: less is more while the sats are moving.
  assert.doesNotMatch(page + js, /Clear tonight|Cleared from|judge-close|forget-night/);
  assert.match(js, /className: 'amt', textContent: sats\(left\)/); // the amount big, in Bebas
  assert.match(js, /'✓ Your sats are now in your own wallet\.'/);
  assert.match(js, /\$\('sign'\)\.textContent = show\.artist/);
  const closing = page.slice(page.indexOf('id="closing"'), page.indexOf('id="door-screen"'));
  assert.doesNotMatch(closing + js, /Forget this night|Clear this night|deleted after 7 days|All done[:.] (your sats|Close)/);
  assert.doesNotMatch(read('public/app.css'), /\.sign \{[^}]*amber/); // amber only on the next press
});
