// Is this a Bitcoin address? (session ms01a, test 1): every published good and bad one, and one letter changed anywhere in a
// real one. The lists: test/published/bitcoin-addresses.json, from BIP-173, BIP-350 and Bitcoin's own tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bech32, bech32m } from '@scure/base';
import { decodeAddress, readAddress, SAY } from '../client/move/address.js';

const { bip173, bip350, core } = JSON.parse(readFileSync('test/published/bitcoin-addresses.json', 'utf8'));
const LETTERS = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l', OLD = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const Q = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4', P = 'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0';
const ONE = '1FsSia9rv4NeEwvJ2GvXrX7LyxYspbN2mo', THREE = '36j4NfKv6Akva9amjWrLG6MuSQym1GuEmm';

test('the two checksums: the published strings, good and bad', () => {
  assert.deepEqual([bip173.strings.length, bip173.badStrings.length, bip350.strings.length, bip350.badStrings.length], [7, 12, 7, 14]);
  for (const s of bip173.strings) { assert.ok(bech32.decodeUnsafe(s, 90), s); assert.ok(!bech32m.decodeUnsafe(s, 90), s); }
  for (const s of bip350.strings) { assert.ok(bech32m.decodeUnsafe(s, 90), s); assert.ok(!bech32.decodeUnsafe(s, 90), s); }
  for (const [s, why] of bip173.badStrings) assert.ok(!bech32.decodeUnsafe(s, 90), `${s}: ${why}`);
  for (const [s, why] of bip350.badStrings) assert.ok(!bech32m.decodeUnsafe(s, 90), `${s}: ${why}`);
});

test('every published good address reads as what Bitcoin itself reads', async () => {
  let n = 0;
  for (const [a, script] of [...bip350.good, ...core.good]) { const d = await decodeAddress(a); assert.equal(d?.script, script, a); n += 1; }
  assert.equal(n, 62);
  for (const [a, script, chain] of core.good) assert.equal((await decodeAddress(a)).net, chain === 'main' ? 'main' : 'test', `${a} ${script}`);
  for (const [a, , , flip] of core.good) if (flip) assert.ok(await decodeAddress(a === a.toLowerCase() ? a.toUpperCase() : a.toLowerCase()), `the other capitals: ${a}`);
  // BIP-173's own list was written before BIP-350: from version 1 up its checksum is now the wrong one.
  for (const [a, script] of bip173.good) assert.equal((await decodeAddress(a))?.script, script.startsWith('00') ? script : undefined, a);
});

test('every published bad address is refused, on the real mint and the test one', async () => {
  const bad = [...bip173.bad, ...bip350.bad, ...core.bad.map((a) => [a, 'Bitcoin’s own list'])];
  assert.equal(bad.length, 95);
  for (const [a, why] of bad) for (const on of [true, false]) {
    assert.equal(await decodeAddress(a), null, `${a}: ${why}`);
    const r = await readAddress(a, { test: on });
    assert.equal(r.ok, false, `${a}: ${why}`); assert.ok(r.say, a);
  }
});

test('one letter changed, anywhere in a real one: refused', async () => {
  let n = 0;
  for (const [a, set, from] of [[Q, LETTERS, 3], [P, LETTERS, 3], [ONE, OLD, 0], [THREE, OLD, 0]]) for (let i = from; i < a.length; i += 1) for (const c of set) {
    if (c === a[i]) continue;
    n += 1;
    assert.equal((await readAddress(a.slice(0, i) + c + a.slice(i + 1), { test: true })).ok, false, `${a} at ${i}: ${c}`);
  }
  assert.ok(n > 6900, `${n}`);
  // And two letters swapped round, one left out, one typed twice.
  for (const a of [Q, P, ONE, THREE]) for (let i = 1; i < a.length - 1; i += 1) {
    if (a[i] !== a[i + 1]) assert.equal((await readAddress(a.slice(0, i) + a[i + 1] + a[i] + a.slice(i + 2))).ok, false, `${a} swapped at ${i}`);
    assert.equal((await readAddress(a.slice(0, i) + a.slice(i + 1))).ok, false, `${a} without ${i}`);
    assert.equal((await readAddress(a.slice(0, i) + a[i] + a.slice(i))).ok, false, `${a} with ${i} twice`);
  }
});

test('as people paste them: capitals, spaces, in fours, a bitcoin: link', async () => {
  for (const [a, kind] of [[Q, 'p2wpkh'], [P, 'p2tr'], [ONE, 'p2pkh'], [THREE, 'p2sh']]) {
    for (const t of [a, ` ${a}\n`, a.match(/.{1,4}/g).join(' '), `bitcoin:${a}`, `BITCOIN:${a}`, `bitcoin:${a}?amount=0.1&label=Longy`, `bitcoin:${a}?lightning=lnbc1abc`]) assert.deepEqual(await readAddress(t), { ok: true, address: a, kind }, t);
  }
  assert.deepEqual(await readAddress(Q.toUpperCase()), { ok: true, address: Q, kind: 'p2wpkh' });
  assert.deepEqual(await readAddress(`BITCOIN:${P.toUpperCase()}`), { ok: true, address: P, kind: 'p2tr' });
});

test('each kind of no has its own words', async () => {
  const say = async (t, why, on) => assert.deepEqual(await readAddress(t, { test: on }), { ok: false, why, say: SAY[why] }, t);
  for (const t of ['', '   ', null, undefined]) await say(t, 'empty');
  for (const t of ['longy@fountain.fm', 'lnbc1500n1pj', 'LNBC1500N1PJ', 'lightning:lnbc1', 'lnurl1dp68', 'lno1qcp4256', 'bitcoin:?lightning=lnbc1abc']) await say(t, 'lightning');
  await say('bc1Qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4', 'capitals');
  await say(Q.replace('w508', 'w5o8'), 'mistake'); // o isn't one of its letters
  await say('1FsSia9rv4NeEwvJ2GvXrX7LyxYspbN2mp', 'mistake');
  for (const t of ['0x52908400098527886E0F7030069857D2E4169EE7', 'ltc1qw508d6qejxtdg4y5r3zarvary0c5xw7kgmn4n9', 'LVg2kJoFNg45Nbpy53h7Fe1wKyeXVRhMH9', 'DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L', 'bitcoincash:qpm2qsznhks23z7629mms6s4cwef74vcwvy22gdx6a']) await say(t, 'coin');
  for (const [t] of core.keys) await say(t, 'secret');
  await say(`nsec1${'q'.repeat(58)}`, 'secret');
  for (const t of ['hello', 'https://thenutpub.com', '12', `bitcoin:${Q}?req-somethingnew=1`, 'xpub661MyMwAqRbcFtXgS5sYJABqqG9YLmC4Q1Rdap9gSE8NqtwybGhePY2gZ29ESFjqJoCu1Rupje8YtGqsefD265TMg7usUDFdp6W1EGMcet8']) await say(t, 'not');
  // A right checksum, but a kind nobody can own yet: whoever sees it first can take it.
  for (const [a] of bip350.good.filter(([, s]) => !/^(0014|0020|5120)/.test(s))) await say(a, 'unused');
});

test('a test address passes only on the test mint', async () => {
  let n = 0;
  for (const [a, , chain] of core.good) {
    if (chain === 'main' || (await decodeAddress(a)).kind === 'unused') continue;
    n += 1;
    assert.equal((await readAddress(a)).why, 'test', a);
    assert.equal((await readAddress(a, { test: true })).ok, true, a);
  }
  assert.ok(n > 20, `${n}`);
});
