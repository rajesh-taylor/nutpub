// NUT-12 at the 402 gate (session 71): every coin must carry a DLEQ proof that the mint signed it. NUT-12's own test
// vector (tests/12-tests.md in cashubtc/nuts: a Proof with a valid DLEQ, under the key A = G), then the same coin
// changed one way at a time; and the switch: off only with the test mint.
import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { configure, DLEQ } from '../server/config.js';
import { unsigned, keysetIds } from '../server/gate.js';
import { withStage } from '../server/db.js';
import { mintUrl, mintTest, dleqOn } from '../server/mint.js';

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

// Session 72: a stage on real sats has its own mint (its invite's), whatever the Worker's own is, and always checks.
test('a stage on its own mint: its mint for everything, no TEST banner, every coin checked even with DLEQ=0', async () => {
  configure({ MINT_URL: MINT, DLEQ: '0' });
  assert.equal(dleqOn(), false);
  assert.equal(mintTest(), true);
  const real = { id: 'kat', mint: 'https://real.test/Bitcoin' };
  await withStage(real, async () => {
    assert.equal(mintUrl(), 'https://real.test/Bitcoin');
    assert.equal(mintTest(), false);
    assert.equal(dleqOn(), true);
    // Its keys come from its own mint: the test mint's answer for the same id doesn't count here.
    const asked = [];
    const was = globalThis.fetch;
    globalThis.fetch = async (url) => { asked.push(String(url)); return Response.json({ keysets: [{ id: PROOF.id, unit: 'sat', keys: { 1: A } }] }); };
    try { assert.equal(await unsigned([PROOF]), null); } finally { globalThis.fetch = was; }
    assert.deepEqual(asked, [`https://real.test/Bitcoin/v1/keys/${PROOF.id}`]);
  });
  await withStage({ id: 'demo', mint: '' }, async () => { assert.equal(mintUrl(), MINT); assert.equal(dleqOn(), false); });
  configure({ MINT_URL: MINT });
});

// Session 72: the mint makes new keys. The gate's list (kept 10 minutes) asks again at once for an id it hasn't got,
// at most every 30 s, so a good coin isn't refused for up to 10 minutes.
test('new keys at the mint: asked again for an id the list hasn\'t got, at most every 30 s', async () => {
  mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const was = globalThis.fetch;
  let ids = ['00old'];
  let asks = 0;
  globalThis.fetch = async () => { asks += 1; return Response.json({ keysets: ids.map((id) => ({ id, unit: 'sat', active: true })) }); };
  try {
    await withStage({ id: 'k', mint: 'https://keys.test' }, async () => {
      assert.deepEqual(await keysetIds(), ['00old']);
      ids = ['00old', '01new'];
      assert.deepEqual(await keysetIds(true), ['00old'], 'too soon: the same list');
      mock.timers.tick(31_000);
      assert.deepEqual(await keysetIds(), ['00old'], 'not asked for: still kept');
      assert.deepEqual(await keysetIds(true), ['00old', '01new']);
      assert.equal(asks, 2);
      mock.timers.tick(601_000);
      await keysetIds();
      assert.equal(asks, 3, 'after 10 minutes, asked again anyway');
    });
  } finally { globalThis.fetch = was; mock.timers.reset(); }
});
