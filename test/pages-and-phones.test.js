// What a page and a phone keep to (session fx03): the artist's words as typed; the pages only in the NutPub's own; a ticket's
// passkey said to be kept only when it is; the mint's address with the gig, so no page waits for the mint; two tickets on one
// phone, neither lost. In a real browser: scripts/links.js. Run: npm test
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { kit, people, gig, day, PEOPLE as P, STAGE, blindOf } from './stage-kit.js';
import { one, kv } from '../server/db.js';
import { b64u } from '../server/passkey.js';
import { linkOf, passHere, othersHere, takeLink, showOther, forgetOther, isTicket } from '../client/two-tickets.js';

let k; const log = console.log;
beforeEach(() => { k = kit(); console.log = () => {}; });
afterEach(() => { console.log = log; });

test('What to expect, the name and the venue: a $ is only a $, on the ticket page as typed', async () => {
  for (const words of ["Bring $' and $`", 'Costs $$ and $& more', '$1 $<x> £5']) {
    await k.on(() => people(gig({ date: day(3), description: words, artist: `A ${words}`.slice(0, 40), venue: words })));
    const html = await (await k.raw('GET', '/ticket')).text();
    const m = /<script type="application\/json" id="tp-first">(.*?)<\/script>/s.exec(html);
    assert.ok(m, 'the page’s first answers');
    assert.equal(JSON.parse(m[1]).info.show.description, words);
    assert.equal(html.split('</head>').length, 2);
  }
});
test('every page may be shown only inside the NutPub’s own', async () => {
  await k.on(() => people(gig({ stream: { mode: 'free' } })));
  const pages = [...readdirSync('public').filter((f) => f.endsWith('.html')).map((f) => `/${f}`), '/', '/my-ticket', '/setup', '/cellar', '/keys', '/show', '/takings', '/mod', '/ticket', '/longy', '/longy?live', '/longy/poster', '/longy/screen', '/privacy'];
  for (const where of ['stage', 'front']) for (const path of pages) {
    const r = await k.raw('GET', path, {}, undefined, where);
    if (!(r.headers.get('content-type') || '').startsWith('text/html')) continue;
    assert.equal(r.headers.get('content-security-policy'), "frame-ancestors 'self'", `${where} ${path}`);
    assert.equal(r.headers.get('x-frame-options'), 'SAMEORIGIN', `${where} ${path}`);
  }
});
test('the gig says which mint it uses, without asking the mint', async () => {
  await k.on(() => people());
  assert.deepEqual((await k.call('GET', '/api/show', P.fan)).mint, { url: 'https://mint.test', test: true }); // fetch is off here: nothing was asked
  assert.doesNotMatch(readFileSync('client/viewer.js', 'utf8'), /api\/health/);
});

// ---- A ticket's passkey.
const cat = (...p) => Uint8Array.from(p.flatMap((x) => [...x])); const u8 = new TextEncoder();
const HOST = `${STAGE}.thenutpub.com`;
const keyPair = () => crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
async function add(h, id, keys, sealed) {
  const { challenge } = await k.call('POST', '/api/passkey/challenge');
  return k.call('POST', '/api/passkey', h, { challenge, id: b64u.enc(id), alg: -7, publicKey: b64u.enc(await crypto.subtle.exportKey('spki', keys.publicKey)),
    clientDataJSON: b64u.enc(u8.encode(JSON.stringify({ type: 'webauthn.create', challenge, origin: `https://${HOST}`, crossOrigin: false }))),
    authenticatorData: b64u.enc(cat(new Uint8Array(await crypto.subtle.digest('SHA-256', u8.encode(HOST))), [0x5d], new Uint8Array(4), new Uint8Array(16), [0, id.length], id, [0xa0])), ...(sealed ? { sealed } : {}) });
}
test('a passkey already keeping one ticket never says it kept another, and the first one’s sealed copy stays its own', async () => {
  await k.on(() => people(gig({ date: day(5) })));
  const [a, b] = await Promise.all([1, 2].map(async (n) => { const h = { 'X-Pass': (await k.call('POST', '/api/pass')).pass }; await k.call('POST', '/api/door/free', h, { blind: await blindOf(n) }); return h; }));
  const id = new Uint8Array(20).fill(7), keys = await keyPair(), seal = (n) => b64u.enc(new Uint8Array(61).fill(n));
  const first = await add(a, id, keys, seal(1)); assert.equal(first.ok, true, first.text);
  const second = await add(b, id, await keyPair(), seal(2));
  assert.equal(second.status, 409); assert.equal(second.ok, undefined);
  assert.deepEqual(await k.on(() => one('SELECT COUNT(*) AS n, MIN(pass) AS pass FROM passkeys')), { n: 1, pass: a['X-Pass'] });
  assert.equal(await k.on(() => kv.get(`seal:${b64u.enc(id)}`)), seal(1));
  assert.equal((await add(a, id, keys, seal(1))).ok, true); // its own ticket's, sent again: kept, and it says so
  assert.equal((await add(a, id, await keyPair())).status, 409); // the same id with another key: not that one
});

// ---- Two tickets on one phone.
const A = 'a'.repeat(32), B = 'b'.repeat(32), C = 'c'.repeat(32), SEED = 'S'.repeat(43);
const phone = (start = {}) => { const m = new Map(Object.entries(start)); globalThis.localStorage = { getItem: (x) => m.get(x) ?? null, setItem: (x, v) => m.set(x, String(v)), removeItem: (x) => m.delete(x) }; return m; };
const ticket = (pass) => JSON.stringify({ pass, seed: SEED, C: `sig-${pass[0]}` });
test('a ticket link is read only when it is one', () => {
  assert.deepEqual(linkOf(`#ticket=${B}&seed=${SEED}`), { pass: B, seed: SEED });
  assert.deepEqual(linkOf(`#ticket=${B}&seed=short`), { pass: B, seed: null });
  for (const no of ['', '#get', '#ticket=', '#ticket=<b>', `#ticket=${'x'.repeat(200)}`, '#mod=abc']) assert.equal(linkOf(no), null, no);
});
test('a phone with no ticket takes the link’s at once, and keeps nothing else', () => {
  for (const start of [{}, { 'nutpub-pass': A }]) {
    const m = phone(start);
    takeLink({ pass: B, seed: SEED }, '', false);
    assert.deepEqual(Object.fromEntries(m), { 'nutpub-pass': B, 'nutpub-ticket': JSON.stringify({ pass: B, seed: SEED }) });
  }
});
test('my own ticket’s link again changes nothing on my phone', () => {
  const m = phone({ 'nutpub-pass': A, 'nutpub-ticket': ticket(A) }); const was = JSON.stringify([...m]);
  takeLink({ pass: A, seed: null }, '', true);
  assert.equal(JSON.stringify([...m]), was);
});
test('three tickets, shown in turn, whole, none ever lost; a watch online one kept apart', () => {
  const m = phone({ 'nutpub-pass': A, 'nutpub-ticket': ticket(A), 'nutpub-ticket-me': 'me-a', 'nutpub-pass-home': C });
  takeLink({ pass: B, seed: SEED }, '', true);
  assert.equal(passHere(''), B); assert.equal(m.has('nutpub-ticket-me'), false);
  takeLink({ pass: C, seed: null }, '', true);
  const seen = [];
  for (let i = 0; i < 4; i += 1) { seen.push([passHere('')[0], m.get('nutpub-ticket') ? JSON.parse(m.get('nutpub-ticket')).pass[0] : null, m.get('nutpub-ticket-me') ?? null]); assert.equal(othersHere('').length, 2); showOther(''); }
  assert.deepEqual(seen, [['c', null, null], ['a', 'a', 'me-a'], ['b', 'b', null], ['c', null, null]]);
  assert.equal(m.get('nutpub-pass-home'), C); assert.deepEqual(othersHere('-home'), []);
  takeLink({ pass: B, seed: SEED }, '', true); // a link to one that's here already: never twice
  assert.deepEqual([passHere(''), ...othersHere('').map((o) => o.pass)].map((p) => p[0]).sort(), ['a', 'b', 'c']);
  forgetOther(C, ''); forgetOther(A, '');
  assert.deepEqual(othersHere(''), []); assert.equal(m.has('nutpub-others'), false); assert.equal(showOther(''), false);
});
test('what waits is read back as if a stranger wrote it', () => {
  for (const odd of ['{', 'null', '{"pass":"x"}', '[null,1,{"pass":"<b>"},{"pass":5}]', `[{"pass":"${A}","ticket":{}}]`]) { phone({ 'nutpub-others': odd }); assert.deepEqual(othersHere(''), [], odd); }
});
test('whether this phone has a ticket: the site’s word, else the copy kept for no signal', async () => {
  const say = (status, body = {}) => async () => new Response(JSON.stringify(body), { status });
  assert.equal(await isTicket(A, say(200, { ticket: true }), null), true);
  assert.equal(await isTicket(A, say(200, { ticket: false }), null), false);
  assert.equal(await isTicket(A, say(403), null), false);
  globalThis.fetch = say(403); assert.equal(await isTicket(A, null, { ticket: true }), false); // a night that's over
  globalThis.fetch = async () => { throw new TypeError('no signal'); }; assert.equal(await isTicket(A, null, { ticket: true }), true);
});
