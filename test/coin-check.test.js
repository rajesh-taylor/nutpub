// The fan's coins checked offline (session 78, client/coin-check.js): NUT-12's own test vector (tests/12-tests.md in
// cashubtc/nuts: a Proof with a valid DLEQ under the key A = G), then the same coin changed one way at a time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { badCoins } from '../client/coin-check.js';

const A = '0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798';
const PROOF = {
  amount: 1,
  id: '00882760bfa2eb41',
  secret: 'daf4dd00a2b68a0858a80450f52c8a7d2ccf87d375e43e216e0c571f089f63e9',
  C: '024369d2d22a80ecf78f3937da9d5f30c1b9f74f0c32684d583cca0fa6a61cdcfc',
  dleq: {
    e: 'b31e58ac6527f34975ffab13e70a48b6d2b0d35abc4b03f0151f09ee1a9763d4',
    s: '8fbae004c59e754d71df67e392b6ae4e29293113ddc2ec86592a0431d16306d8',
    r: 'a6d13fcd7a18442e6076f5e1e7c887ad5de40a019824bdfa9fe740d302e8d861',
  },
};
const KEYSET = { id: PROOF.id, keys: { 1: A } };
const mine = async () => KEYSET;
const flip = (h) => h.slice(0, -1) + (h.at(-1) === '0' ? '1' : '0');

test('a coin the mint signed with its published key passes, offline', async () => {
  assert.equal(await badCoins([PROOF, PROOF], mine), 0);
  assert.equal(await badCoins([], mine), 0);
});

test('a coin with no proof, a changed proof, or another key is bad', async () => {
  const { dleq, ...bare } = PROOF;
  assert.equal(await badCoins([bare], mine), 1, 'no proof');
  for (const k of ['e', 's', 'r']) assert.equal(await badCoins([{ ...PROOF, dleq: { ...PROOF.dleq, [k]: flip(PROOF.dleq[k]) } }], mine), 1, k);
  assert.equal(await badCoins([{ ...PROOF, C: flip(PROOF.C) }], mine), 1, 'C');
  // A key kept for one fan: the coin checks out against that key, not the one the mint published.
  const other = '02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5'; // 2G
  assert.equal(await badCoins([PROOF], async () => ({ id: PROOF.id, keys: { 1: other } })), 1, 'another key');
  assert.equal(await badCoins([PROOF], async () => null), 1, 'an unknown keyset');
  assert.equal(await badCoins([{ ...PROOF, amount: 2 }], mine), 1, 'an amount the keyset has no key for');
  assert.equal(await badCoins([PROOF, bare, PROOF], mine), 1, 'counts only the bad one');
});
