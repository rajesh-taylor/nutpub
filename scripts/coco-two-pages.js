// One Coco wallet open in two pages: a send that worked is kept as "rolled_back" (session as01b, for cashubtc/coco).
// Coco as it ships, no NutPub code but the tests' mint: two initializeCoco() calls on one storage, as two tabs have. The first
// page is sending when the second opens, and the second's recovery takes that send for one cut off.
//   npm ci && node scripts/coco-two-pages.js
import { initializeCoco, MemoryRepositories } from '@cashu/coco-core';
import { mint, MINT } from '../test/mint-kit.js';

globalThis.WebSocket = undefined; // the mint is asked, not listened to
const nap = (ms) => new Promise((ok) => setTimeout(ok, ms));
const seed = new Uint8Array(64).fill(7); // a test wallet's

async function once(secondPage) {
  const m = mint({ named: true }); globalThis.fetch = (url, options) => m.fetch(url, options);
  const repo = new MemoryRepositories();
  const page = async () => { const coco = await initializeCoco({ repo, seedGetter: async () => seed }); await coco.mint.addMint(MINT, { trusted: true }); return coco; };
  const balance = async () => (await repo.proofRepository.getAllReadyProofs()).reduce((n, p) => n + Number(p.amount), 0);

  const one = await page();
  const quote = await one.quotes.mint.create({ mintUrl: MINT, amount: 1000, method: 'bolt11' });
  await one.ops.mint.prepare({ quote, amount: 1000 }); m.scan(quote.request); // paid
  for (let i = 0; i < 100 && (await balance()) < 1000; i += 1) await nap(50);

  const send = await one.ops.send.prepare({ mintUrl: MINT, amount: 100 });
  m.slow = 800; // the mint takes this long to answer
  const sending = one.ops.send.execute(send.id);
  await nap(50); if (secondPage) await page();
  const { token } = await sending; m.slow = 0; await nap(200);
  console.log(`${secondPage ? 'a second page opens mid-send' : 'one page                    '} · token handed over: ${!!token} · balance ${await balance()} · the send is kept as "${(await one.ops.send.get(send.id)).state}"`);
}
await once(false);
await once(true);
process.exit(0);
