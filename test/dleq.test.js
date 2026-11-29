// NUT-12 at the 402 gate (session 71): every coin must carry a DLEQ proof that the mint signed it. NUT-12's own test
// vector (tests/12-tests.md in cashubtc/nuts: a Proof with a valid DLEQ, under the key A = G), then the same coin
// changed one way at a time; and the switch: off only with the test mint.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { configure, DLEQ } from '../server/config.js';
import { unsigned } from '../server/gate.js';

const MINT = 'https://mint.test';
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
const flip = (h) => h.slice(0, -1) + (h.at(-1) === '0' ? '1' : '0'); // the last hex digit changed

const realFetch = globalThis.fetch;
before(() => {
  configure({ MINT_URL: MINT });
  globalThis.fetch = async (url) => (String(url) === `${MINT}/v1/keys/${PROOF.id}`
    ? Response.json({ keysets: [{ id: PROOF.id, unit: 'sat', keys: { 1: A } }] })
    : new Response('{}', { status: 404 }));
});
after(() => { globalThis.fetch = realFetch; });

test('NUT-12: the spec\'s Proof with a valid DLEQ passes', async () => {
  assert.equal(await unsigned([PROOF]), null);
});

test('NUT-12: one byte changed anywhere, another amount, no proof, or not a point: refused', async () => {
  for (const k of ['e', 's', 'r']) assert.equal(await unsigned([{ ...PROOF, dleq: { ...PROOF.dleq, [k]: flip(PROOF.dleq[k]) } }]), 'bad_dleq', k);
  assert.equal(await unsigned([{ ...PROOF, C: flip(PROOF.C) }]), 'bad_dleq', 'C');
  assert.equal(await unsigned([{ ...PROOF, secret: flip(PROOF.secret) }]), 'bad_dleq', 'secret');
  assert.equal(await unsigned([{ ...PROOF, amount: 2 }]), 'bad_dleq', 'an amount the keyset has no key for');
  assert.equal(await unsigned([{ ...PROOF, C: 'zz' }]), 'bad_dleq', 'C not a point');
  assert.equal(await unsigned([{ ...PROOF, dleq: { e: 'aa', s: 'bb', r: 'cc' } }]), 'bad_dleq', 'a short proof');
  const { dleq, ...bare } = PROOF;
  assert.equal(await unsigned([bare]), 'no_dleq');
  assert.equal(await unsigned([{ ...PROOF, dleq: { e: PROOF.dleq.e, s: PROOF.dleq.s } }]), 'bad_dleq', 'no r: the gate can\'t re-blind');
  assert.equal(await unsigned([PROOF, bare]), 'no_dleq', 'one bad coin among good ones');
});

test('the switch: DLEQ=0 turns the check off with the test mint only', () => {
  configure({ MINT_URL: MINT });
  assert.equal(DLEQ, true);
  configure({ MINT_URL: MINT, DLEQ: '0' });
  assert.equal(DLEQ, false);
  configure({ MINT_URL: MINT, DLEQ: '0', MINT_TEST: '0' });
  assert.equal(DLEQ, true);
  configure({ MINT_URL: MINT });
});
