// The viewer's own Coco wallet, in this browser (IndexedDB), at this web address. Shared by the viewer pages.
// Where it lives, said plainly: closing the tab loses nothing; clearing site data, a private window, another
// browser or phone, or Safari's 7 days without a visit do. Hence Take it home.
import { Manager, normalizeMintUrl } from '@cashu/coco-core';
import { IndexedDbRepositories } from '@cashu/coco-indexeddb';
import { Wallet, getEncodedToken, getTokenMetadata, decodePaymentRequest } from '@cashu/cashu-ts';
import { badCoins } from './coin-check.js';
import { kept, KEPT, NOTHING, oneAtATime } from './paying.js';
import { chargeOf, lifeOf } from './topping.js';

const MAX_COINS = 500; // in one swap to the mint
const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
const unhex = (s) => Uint8Array.from(s.match(/../g), (h) => parseInt(h, 16));

// The wallet's seed, kept in this browser only. The artist's takings wallet (TAKINGS) makes 12 words first and the seed
// from them (words.js, session 42), so the words bring its key back on another browser; its words are kept beside the
// seed so Takings can show them. A stage made before 20 Nov keeps its 64 random bytes and has no words. The other
// wallets (a fan's, the bar's) stay random: loaded without the word list, so a fan's page stays small.
// Made once per page (`making`), and never over one another call has just written: a seed without its own words
// would leave the words on show unable to bring the key back.
export const TAKINGS = 'nutpub-takings';
const making = {};
async function seed(name) {
  const read = () => { try { return localStorage.getItem(`${name}-seed`); } catch { return null; } };
  const s = read() || await (making[name] ||= (async () => {
    let words = null;
    let made;
    if (name === TAKINGS) {
      const { newWords, seedOf } = await import('./words.js');
      words = newWords();
      made = hex(seedOf(words));
    } else made = hex(crypto.getRandomValues(new Uint8Array(64)));
    const now = read();
    if (now) return now;
    try {
      // Words kept for an added key (the 12 words' sheet, session 54: named in -words-key) are never written over:
      // they're the artist's next backup. This seed's own words then aren't kept (nothing shows them).
      let named = null;
      try { named = localStorage.getItem(`${name}-words-key`); } catch {}
      if (words && !named) localStorage.setItem(`${name}-words`, words);
      localStorage.setItem(`${name}-seed`, made);
    } catch {}
    return made;
  })());
  return unhex(s);
}
// The wallet's seed made now, if it isn't yet (Coco asks for it only when it first needs it).
export const ensureSeed = (name) => seed(name);
// The takings seed as kept here (hex), for its passkey copy (takings-seal.js, session 76); null if none yet.
export const seedHex = (name = TAKINGS) => { try { return localStorage.getItem(`${name}-seed`); } catch { return null; } };
// A seed brought back by the passkey: kept only where this browser has none, never over one (its own coins come from it).
// 'put' | 'same' | 'other' (this browser has a different seed).
export function putSeed(hexSeed, name = TAKINGS) {
  const now = seedHex(name);
  if (now) return now === hexSeed ? 'same' : 'other';
  try { localStorage.setItem(`${name}-seed`, hexSeed); } catch { return 'other'; }
  return 'put';
}
export const wordsHere = (name = TAKINGS) => { try { return localStorage.getItem(`${name}-words`); } catch { return null; } };
// Which key the words kept here make (session 54). Words this browser's seed came from make keys of its own (Coco's
// derivation index); words given by the 12 words' sheet (client/recover.js) make an added key, named here.
// wordsFor: the words, if they back this key; else null. Once checked, the words are forgotten (forgetWords): the
// paper is then the only copy, so a stolen browser can't open the gig with them.
const WORDS_KEY = `${TAKINGS}-words-key`;
export function keepWords(words, pubkey) {
  try { localStorage.setItem(`${TAKINGS}-words`, words); localStorage.setItem(WORDS_KEY, pubkey); localStorage.removeItem(`${TAKINGS}-checked`); } catch {}
}
export function wordsFor(pair, pubkey) {
  const words = wordsHere();
  if (!words || !pair) return null;
  let named = null;
  try { named = localStorage.getItem(WORDS_KEY); } catch {}
  return (named ? named === pubkey : pair.derivationIndex != null) ? words : null;
}
export function forgetWords() { try { localStorage.removeItem(`${TAKINGS}-words`); localStorage.removeItem(WORDS_KEY); } catch {} }

const loadPledges = () => { try { return JSON.parse(localStorage.getItem('nutpub-pledges') || '[]'); } catch { return []; } };
const savePledges = (list) => { try { localStorage.setItem('nutpub-pledges', JSON.stringify(list)); } catch {} };

export const num = (a) => (a == null ? 0 : typeof a === 'object' ? Number(a.toString()) : Number(a));
const same = (a, b) => a.replace(/\/+$/, '') === b.replace(/\/+$/, '');

// `name`: the viewer's wallet is 'nutpub'; the takings page keeps its own ('nutpub-takings'), so a Mac that opens
// both never mixes the artist's takings with a viewer's change.
// A payment locked to someone else's key (every NutPub payment) can never come back to this wallet, but Coco keeps
// it "pending" until it sees the coins spent, and at every start it asks the mint about each pending one in turn,
// behind its own limit of 20 requests and then one every 3 s. A long test history made opening take 10–30 s.
// So: mark such a send done as soon as it's made (local only; Coco itself refuses to roll one back).
// (Session fx04: only once its answer has come, or it's written down: paying.js.)
const settle = (coco, id) => coco.ops.send.finalize(id).catch(() => {});
// The mint may still be working on a payment whose answer was lost: "it never made it" counts only this long after.
const SURE_MS = 20_000;
const OLD_MS = 2 * 60_000; // prepared and never sent, by a tab long closed
const waiting = () => Object.assign(new Error(KEPT), { code: 'waiting' });
const text = (h) => new TextDecoder().decode(unhex(h));

async function signedByMint(mintUrl, send) {
  const outputs = send.map(({ blindedMessage: b }) => ({ amount: num(b.amount), id: b.id, B_: b.B_ }));
  const res = await fetch(`${mintUrl}/v1/restore`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ outputs }), signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`mint said ${res.status}`);
  return (await res.json()).signatures.length > 0;
}

// ---- One wallet, many tabs (session as01b). Coco keeps its order within a page only. Opening it in a second tab puts right
// whatever looks cut off, and so let go of the sats the first was paying with; and two tabs could number their new coins
// alike, which a mint refuses. So whatever takes, makes or lets go of a coin is done by one tab at a time (`alone`).
// Landing a top-up needn't be: its coins were numbered when the invoice was asked for, so two tabs land the same ones.
const OPEN_MS = 8000; // a tab that never lets go (frozen, or its mint is) doesn't keep the wallet shut elsewhere
const DAY = 86400e3;
// fn, once no other tab is at it, or null after ms: then it isn't done.
function soon(name, alone, fn, ms) {
  if (!globalThis.navigator?.locks?.request) return alone(fn);
  let mine = false;
  return navigator.locks.request(`${name}-wallet`, { signal: AbortSignal.timeout(ms) }, () => { mine = true; return fn(); }).catch((e) => { if (mine) throw e; return null; });
}
// Coco's own start (initializeCoco, 2.0.0), step by step, but for what it puts right: that's tidy(), behind the lock.
async function start(repo, name) {
  const coco = new Manager(repo, () => seed(name));
  await coco.initPlugins();
  await coco.reconcileLegacyMintQuotes();
  await coco.enableMintOperationWatcher({ watchExistingPendingQuotesOnStart: false }); // each has its operation, watched already
  await coco.enableProofStateWatcher();
  await coco.enableMeltQuoteWatcher();
  await coco.enableMintOperationProcessor();
  await coco.enableMeltSettlementProcessor();
  return coco;
}

// Which step of opening we're on: a phone that hangs can say where.
export const walletStep = { now: 'starting' };
// repo: where it's kept, and ms: how long to wait for another tab, for the tests (test/sats-in.test.js).
export async function openWallet(mintUrl, name = 'nutpub', { repo = new IndexedDbRepositories({ name }), ms = OPEN_MS } = {}) {
  const started = performance.now();
  walletStep.now = 'storage';
  await repo.init();
  walletStep.now = 'coco';
  const alone = oneAtATime(name, 'wallet');
  const takeIn = (token) => alone(() => coco.wallet.receive(token)); // what an artist is paid, locked to a key in here: collect, collectAll, reclaim
  const coco = await start(repo, name);
  walletStep.now = 'mint';
  await coco.mint.addMint(mintUrl, { trusted: true });
  walletStep.now = 'tidying';
  // One still on its way to the artist (paying.js) is left as it is: its coins may only be here.
  const settleOld = async () => {
    const noted = new Set(kept(name).map((e) => e.op));
    const old = (await coco.ops.send.listInFlight().catch(() => [])).filter((op) => op.method === 'p2pk' && !noted.has(op.id));
    for (const op of old) await settle(coco, op.id);
    return { noted, old: old.length };
  };
  // Coco gives up on a note whose tab closed as it was being made, and leaves its coins marked as on their way out, with nothing they're in:
  // gone from the balance for good (2.0.0, fz01a). Back in it, once the mint says nobody has had them.
  const freed = async () => {
    const at = normalizeMintUrl(mintUrl); let loose = (await repo.proofRepository.getInflightProofs([at])).filter((p) => !p.usedByOperationId && !/^\[/.test(p.secret)); // never one locked to somebody: that's the artist's
    if (!loose.length) return;
    const cut = new Set((await repo.sendOperationRepository.getByState('rolled_back')).filter((op) => op.method === 'default' && !op.needsSwap).flatMap((op) => op.inputProofSecrets || []));
    loose = loose.filter((p) => cut.has(p.secret));
    if (!loose.length) return;
    const w = new Wallet(mintUrl, { unit: 'sat' }); await w.loadMint();
    const states = await w.checkProofsStates(loose); const free = loose.filter((p, i) => states[i]?.state === 'UNSPENT').map((p) => p.secret);
    if (free.length) await repo.proofRepository.setProofState(at, free, 'ready');
  };
  const tidy = async () => {
    const { old } = await settleOld(); // first, or the mint is asked about each of them in turn
    await coco.ops.send.recovery.run();
    await coco.ops.melt.recovery.run();
    await coco.recoverPendingPaymentRequestReceiveAttempts(); // a pasted note cut off halfway, too
    await freed().catch(() => {});
    const { noted } = await settleOld();
    // Prepared, then the tab closed before the mint was asked: its coins go back to the balance.
    for (const op of await coco.ops.send.listPrepared().catch(() => [])) if (!noted.has(op.id) && Date.now() - op.updatedAt > OLD_MS) await coco.ops.send.cancel(op.id).catch(() => {});
    return old;
  };
  const stale = await soon(name, alone, tidy, ms); // null: another tab is at it, so it's left to that one
  // A top-up paid while nobody was here lands now, behind the page. One nobody paid is dropped a day after it ran out, once
  // the mint has said so again: Coco would ask about it for ever, at every opening.
  coco.recoverPendingMintOperations().catch(() => {}).then(async () => {
    for (const op of await coco.ops.mint.listPending().catch(() => [])) {
      if (!op.expiry || op.expiry * 1000 > Date.now() - DAY || await paid(op.quoteId).catch(() => true)) continue;
      const now = await coco.ops.mint.get(op.id);
      if (now?.state === 'pending') await repo.mintOperationRepository.update({ ...now, state: 'failed', updatedAt: Date.now(), error: 'nobody paid it', terminalFailure: { reason: 'nobody paid it', observedAt: Date.now() } });
    }
  }).catch(() => {});
  // Has an invoice been paid? Asked of the mint directly: Coco lets itself ask 20 things a minute, and a QR on show would use
  // them up while the show's own payments wait.
  async function paid(quote) {
    const res = await fetch(`${mintUrl.replace(/\/+$/, '')}/v1/mint/quote/bolt11/${quote}`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`mint said ${res.status}`);
    const q = await res.json();
    return q.state ? q.state !== 'UNPAID' : num(q.amount_paid) > 0;
  }
  console.info(`[wallet] ${name} opened in ${Math.round(performance.now() - started)} ms` + (stale ? `, ${stale} old payments tidied` : stale === null ? ', another tab is using it' : ''));

  // What became of it: the payment, or null: the mint never made it, so nothing was paid. Coco's own record first; one it
  // has given up on is asked of the mint again, by the coins themselves (NUT-09), and only believed once a slow mint must
  // have finished. why: the mint itself said no just now, so there's nothing to wait for.
  async function made(id, at, why = null) {
    const read = () => coco.ops.send.get(id);
    const recover = async () => { await coco.ops.send.recovery.run().catch(() => {}); return read(); };
    let op = await read();
    if (!op) return null;
    if (op.state === 'init' || op.state === 'prepared') { await coco.ops.send.cancel(id).catch(() => {}); return null; }
    if (op.state === 'executing') op = await recover();
    if (op.state === 'rolled_back') {
      if (!op.outputData?.send?.length) return null;
      if (why?.name === 'MintOperationError') return null;
      if (!(await signedByMint(mintUrl, op.outputData.send).catch(() => { throw waiting(); }))) {
        if (Date.now() - at < SURE_MS) throw waiting();
        return null;
      }
      await repo.sendOperationRepository.update({ ...op, state: 'executing', updatedAt: Date.now() }); // it did: Coco finds the coins, and the change
      op = await recover();
    }
    if (!op?.token) throw waiting();
    me.lastProofs = op.token.proofs; // with full keyset ids and DLEQ proofs: a Nutzap's note carries these (NIP-61)
    return coco.wallet.encodeToken(op.token);
  }

  const me = {
    coco,
    async balance() {
      const all = await coco.wallet.balances.byMint();
      const mine = Object.entries(all).find(([url]) => same(url, mintUrl));
      return num(mine?.[1]?.spendable);
    },
    // What the mint takes on each payment, in sats: its own number, kept here with its keys. Always added to what a minute costs
    // (topping.js costOf), so what's said is what leaves.
    charge: async () => chargeOf(Math.max(0, ...(await repo.keysetRepository.getKeysetsByMintUrl(normalizeMintUrl(mintUrl))).filter((k) => k.active && (k.unit || 'sat') === 'sat').map((k) => k.feePpk || 0))),
    // Everything here as one payment, its charge taken off: what Give the rest gives. 0 when the charge would take it all: a sat can
    // stay behind that costs a sat to move.
    async most() {
      const coins = (await repo.proofRepository.getAvailableProofs(normalizeMintUrl(mintUrl))).filter((p) => (p.unit || 'sat') === 'sat');
      const fees = Object.fromEntries((await repo.keysetRepository.getKeysetsByMintUrl(normalizeMintUrl(mintUrl))).map((k) => [k.id, k.feePpk || 0]));
      return Math.max(0, coins.reduce((t, p) => t + num(p.amount), 0) - Math.ceil(coins.reduce((t, p) => t + (fees[p.id] || 0), 0) / 1000));
    },
    // A note put back in here, by a fan: never one locked to an artist (that's takeIn). One whose answer was lost the time before is settled first (paste): its sats are here, or on their way here.
    // Thrown: 'already spent', somebody has it; or no signal. One the mint's charge would take whole is let go of: nobody could ever move it,
    // and it would keep everything after it from leaving (fz01a).
    async receive(token) {
      const { no } = await this.paste(token);
      if (no && no !== 'charge') throw new Error({ spent: 'That note was already spent.', signal: NOTHING }[no] || 'That note couldn’t be added.');
    },
    // A note made here that no page kept: the tab was closed in that very moment (fz01a). { amount, token }, or null. One that was only got
    // ready goes back to the balance. Asked behind the note's own lock (viewer/moveout.js), so never while another tab is making one.
    stray: () => alone(async () => {
      for (const op of await coco.ops.send.listPrepared()) if (op.method === 'default') await coco.ops.send.cancel(op.id).catch(() => {});
      const ppk = Object.fromEntries((await repo.keysetRepository.getKeysetsByMintUrl(normalizeMintUrl(mintUrl))).map((k) => [k.id, k.feePpk || 0]));
      for (const op of await coco.ops.send.listInFlight()) {
        if (op.method !== 'default' || op.state !== 'pending' || !op.token || op.mintUrl !== normalizeMintUrl(mintUrl)) continue;
        const token = coco.wallet.encodeToken(op.token); const fee = Math.ceil(op.token.proofs.reduce((t, p) => t + (ppk[p.id] || 0), 0) / 1000);
        if (num(op.amount) > fee && !(await me.landed(token))) return { amount: num(op.amount), token };
        await settle(coco, op.id);
      }
      return null;
    }),
    // A pasted note from any Cashu wallet: { sats }, as they arrive here, or { no }: 'none' (there's no note in it), 'mint'
    // (another mint's, or not sats), 'locked' (to somebody's key), 'spent', 'signal' (nobody can say yet: paste it again), 'charge' (the mint would take it all).
    async paste(text) {
      const token = String(text).match(/cashu[AB][\w+/=-]+/)?.[0];
      let m;
      try { m = getTokenMetadata(token); } catch { return { no: 'none' }; }
      if (!same(m.mint, mintUrl) || (m.unit || 'sat') !== 'sat') return { no: 'mint' };
      return alone(async () => {
        const { proofs } = await coco.wallet.decodeToken(token, mintUrl);
        if (proofs.some((p) => /^\["(P2PK|HTLC)"/.test(p.secret))) return { no: 'locked' };
        // Pasted before, and its answer never came: that one is settled first, or the mint would call these spent.
        const cut = (await coco.ops.receive.listInFlight()).find((op) => op.state === 'executing' && op.inputProofs.some((p) => p.secret === proofs[0].secret));
        if (cut) { const now = await coco.ops.receive.refresh(cut.id); if (now.state === 'finalized') return { sats: num(now.amount) - num(now.fee) }; if (now.state === 'executing') return { no: 'signal' }; }
        const op = await coco.ops.receive.prepare({ token });
        await coco.ops.receive.execute(op.id);
        return { sats: num(op.amount) - num(op.fee) };
      }).catch((e) => ({ no: /not sufficient after fees/i.test(e?.message) ? 'charge' : e?.code === 11001 || /already spent/i.test(e?.message) ? 'spent' : /network|fetch|timed? ?out|mint said|HTTP/i.test(`${e?.name} ${e?.message}`) ? 'signal' : 'bad' }));
    },
    // Top up over Lightning (NUT-04). Coco keeps the quote in IndexedDB and mints it once it's paid, even after
    // a reload, so the page never owns a paid invoice on its own. topupDone() asks now instead of waiting.
    // again: an invoice for the same sats still open is shown again, not a second one: the fan may have paid it already.
    // until: when it runs out, on this phone's clock: another is asked for before then, and this one still lands if it's paid.
    async topup(amount, { again = false } = {}) {
      // Counted from when it was asked for here: a phone's clock can be minutes away from the mint's.
      const ends = (op) => { const life = lifeOf(op.request, op.expiry); return life != null ? op.createdAt + life : op.expiry ? op.expiry * 1000 : Infinity; };
      const ask = (op) => ({ id: op.id, request: op.request, until: ends(op) });
      if (again) {
        const open = (await coco.ops.mint.listPending().catch(() => [])).find((op) => num(op.amount) === amount && op.request && same(op.mintUrl, mintUrl) && ends(op) > Date.now() + 3 * 60_000);
        if (open) return ask(open);
      }
      const quote = await coco.quotes.mint.create({ mintUrl, amount, method: 'bolt11' });
      return ask(await alone(() => coco.ops.mint.prepare({ quote, amount })));
    },
    async topupDone(id) {
      const op = await coco.ops.mint.get(id);
      if (op?.state === 'pending') { if (!(await paid(op.quoteId).catch(() => false))) return false; await coco.ops.mint.checkPayment(id).catch(() => {}); }
      else if (op?.state === 'executing') await coco.ops.mint.refresh(id).catch(() => {});
      return (await coco.ops.mint.get(id))?.state === 'finalized';
    },
    // Paid while the page was away: asked of the mint now, so the balance is right before anything more is asked for.
    async landTopups() {
      for (const op of await coco.ops.mint.listPending().catch(() => [])) await coco.ops.mint.checkPayment(op.id).catch(() => {});
    },
    on: (event, fn) => coco.on(event, fn),
    // Take it home: everything in this browser's wallet as one cashuB, for any Cashu wallet.
    async takeHome() {
      return alone(async () => {
        const amount = await this.balance();
        if (!amount || !(await this.most())) return null; // a sat or two the mint's charge would take whole: no wallet could take that note (fz01a)
        const prepared = await coco.ops.send.prepare({ mintUrl, amount });
        const { token } = await coco.ops.send.execute(prepared);
        return { amount, token: coco.wallet.encodeToken(token) };
      });
    },
    // Has a token we gave out been taken by another wallet? One question to the mint (NUT-07): true once every coin
    // in it is spent. Nothing is sent but the coins' public Y values.
    async landed(token) {
      const { proofs } = await coco.wallet.decodeToken(token, mintUrl);
      const w = new Wallet(mintUrl, { unit: 'sat' });
      await w.loadMint();
      const states = await w.checkProofsStates(proofs);
      return states.length > 0 && states.every((s) => s.state === 'SPENT');
    },
    // ---- A locked payment in steps, so it can be written down before the mint is asked (paying.js).
    // prepare: the sats chosen and the coins to make, nothing sent. coins: what the NutPub is told of a ticket's (places.js).
    async prepare(creq) {
      const { nut10: lock, amount } = decodePaymentRequest(creq);
      if (lock?.kind !== 'P2PK') throw new Error('not a payment to the artist');
      // A drink also carries a locktime and a refund key (the artist's): copied exactly, or the gate refuses it.
      const tag = (k) => (lock.tags || []).find(([t]) => t === k)?.slice(1);
      const locktime = tag('locktime') ? Number(tag('locktime')[0]) : undefined;
      const p = await alone(() => coco.ops.send.prepare({
        mintUrl, amount: Number(amount),
        target: { type: 'p2pk', options: { kind: 'P2PK', data: lock.data, ...(locktime ? { locktime, refundKeys: tag('refund') } : {}) } },
      })).catch((e) => { throw /not sufficient after fees/i.test(e?.message) ? new Error('Not enough sats with the mint’s charge') : e; }); // enough but for its charge: Add sats, as any wallet that's short, never Coco's own words (fz01a)
      this.lastFee = num(p.fee);
      const coins = p.outputData.send.map((o) => ({ amount: num(o.blindedMessage.amount), id: o.blindedMessage.id, secret: text(o.secret), r: String(o.blindingFactor).padStart(64, '0') }));
      return { op: p.id, sats: Number(amount), fee: num(p.fee), coins, first: coins[0].secret };
    },
    cancel: (op) => alone(() => coco.ops.send.cancel(op)).catch(() => {}),
    done: (op) => settle(coco, op),
    // make: the mint is asked. The payment; or it throws, 'waiting' when nobody can say yet whether it was made.
    async make(op, at) {
      let why;
      const token = await alone(async () => { try { await coco.ops.send.execute(op); } catch (e) { why = e; } return made(op, at, why); });
      if (!token) throw Object.assign(why || new Error('The payment didn’t go through. Try again.'), { code: 'unpaid' });
      return token;
    },
    made: (id, at) => alone(() => made(id, at)),
    // Pay a NUT-18 request in-band (NUT-24): returns the cashuB string for the X-Cashu header.
    // Coco's tokens keep their DLEQ proofs, so they pass a gate that requires them.
    // A request with a P2PK lock (every NutPub payment) is locked to exactly that key: no locktime, no refund keys,
    // so once sent it's the artist's alone.
    async pay(creq) {
      this.lastFee = 0; // this payment's, never the last one's (session 51: the fee line after a tip)
      if (decodePaymentRequest(creq).nut10?.kind === 'P2PK') {
        const { op } = await this.prepare(creq);
        const token = await this.make(op, Date.now());
        await this.done(op);
        return token;
      }
      const req = await coco.paymentRequests.parse(creq);
      const result = await alone(async () => coco.paymentRequests.execute(await coco.paymentRequests.prepare(req, { mintUrl })));
      if (result.type !== 'inband') throw new Error(`unexpected transport ${result.type}`);
      return coco.wallet.encodeToken(result.token);
    },
    // A pledge (NUT-24 with nut10): lock to the request's key and locktime, adding a fresh refund key of our own.
    // The refund secret stays in this browser so it can take the pledge back after the goal closes.
    async pledge(creq) {
      const req = decodePaymentRequest(creq);
      const lock = req.nut10;
      const locktime = Number(lock.tags.find(([k]) => k === 'locktime')[1]);
      const refund = await coco.keyring.generateKeyPair(true);
      const token = await alone(async () => {
        const prepared = await coco.ops.send.prepare({
          mintUrl, amount: Number(req.amount),
          target: { type: 'p2pk', options: { kind: 'P2PK', data: lock.data, locktime, refundKeys: [refund.publicKeyHex] } },
        });
        const done = await coco.ops.send.execute(prepared);
        await settle(coco, prepared.id);
        return done.token;
      });
      const encoded = coco.wallet.encodeToken(token);
      savePledges([...loadPledges(), { token: encoded, sk: hex(refund.secretKey), locktime, amount: Number(req.amount) }]);
      return encoded;
    },
    // The takings page: collect a payment locked to a key in this browser's keyring. Coco signs it with that key
    // itself; if it won't, cashu-ts signs with the same key (as reclaim() does) and the fresh proofs go to Coco.
    // `signer`: the key that signs when it isn't the lock's own (the artist taking an unpoured drink by its refund path).
    async collect(token, pubkey, signer = pubkey) {
      try {
        if (signer !== pubkey) throw new Error('refund path');
        return await takeIn(token);
      } catch (e) {
        const pair = await coco.keyring.getKeyPair(signer);
        if (!pair || /spent/i.test(e.message)) throw e;
        const w = new Wallet(mintUrl, { unit: 'sat' });
        await w.loadMint();
        const proofs = await w.receive(token, { privkey: hex(pair.secretKey) });
        await takeIn(getEncodedToken({ mint: mintUrl, unit: 'sat', proofs }));
      }
    },
    // Many payments locked to keys in this browser, in as few swaps as possible: the mint's fee is per coin, rounded up
    // per swap, so a swap per payment would cost at least a sat each. First one question to the mint: payments already
    // spent (collected before, on a page that was closed halfway) are left out, so a swap seldom meets a bad coin.
    // One that does is halved until the bad one stands alone. `saved(ids)` is told after each swap, so leaving the page
    // halfway loses nothing. Coco's receive is safe if the reply is lost: it can recover the coins from the seed.
    // items: [{ id, token }]. Returns { swapped: ids, spent: ids (gone already), failed: ids }.
    async collectAll(items, { progress = () => {}, saved = async () => {} } = {}) {
      const parts = [];
      for (const it of items) parts.push({ id: it.id, proofs: (await coco.wallet.decodeToken(it.token, mintUrl)).proofs });
      const w = new Wallet(mintUrl, { unit: 'sat' });
      await w.loadMint();
      const all = parts.flatMap((p) => p.proofs);
      const states = [];
      for (let i = 0; i < all.length; i += 1000) states.push(...(await w.checkProofsStates(all.slice(i, i + 1000))).map((s) => s.state));
      let at = 0;
      const spent = [], fresh = [];
      for (const p of parts) {
        const mine = states.slice(at, at += p.proofs.length);
        (mine.every((s) => s === 'UNSPENT') ? fresh : spent).push(p);
      }
      const out = { swapped: [], spent: spent.map((p) => p.id), failed: [] };
      let done = spent.length;
      progress(done, parts.length);
      if (out.spent.length) await saved(out.spent);
      const swap = async (list) => {
        try {
          await takeIn({ mint: mintUrl, unit: 'sat', proofs: list.flatMap((p) => p.proofs) });
          out.swapped.push(...list.map((p) => p.id));
          await saved(list.map((p) => p.id));
          progress(done += list.length, parts.length);
        } catch {
          if (list.length === 1) { out.failed.push(list[0].id); return progress(done += 1, parts.length); }
          await swap(list.slice(0, list.length >> 1));
          await swap(list.slice(list.length >> 1));
        }
      };
      let batch = [];
      let coins = 0;
      for (const p of fresh) {
        if (batch.length && coins + p.proofs.length > MAX_COINS) { await swap(batch); batch = []; coins = 0; }
        batch.push(p);
        coins += p.proofs.length;
      }
      if (batch.length) await swap(batch);
      return out;
    },
    // Send to my Lightning wallet (session 72, NUT-05): the mint's quote for paying the artist's own invoice (its amount
    // and the most Lightning's fee may take), then the coins reserved (prepare), then paid (execute). What the fee
    // reserve doesn't use comes back to this wallet as change. On real sats only: the test mint's Lightning is pretend.
    async lnQuote(invoice) {
      const quote = await coco.quotes.melt.create({ mintUrl, method: 'bolt11', methodData: { invoice } });
      return { quote, amount: num(quote.amount), reserve: num(quote.fee_reserve) };
    },
    async lnPrepare(quote) {
      const op = await alone(() => coco.ops.melt.prepare({ quote }));
      return { id: op.id, reserve: num(op.fee_reserve), swapFee: num(op.swap_fee) };
    },
    lnCancel: (id) => alone(() => coco.ops.melt.cancel(id)).catch(() => {}),
    // 'finalized' once paid; 'pending' while Lightning is still finding a way (ask again with lnCheck).
    lnPay: async (id) => (await alone(() => coco.ops.melt.execute(id))).state,
    lnCheck: async (id) => (await alone(() => coco.ops.melt.refresh(id))).state,
    pledges: () => loadPledges(),
    // Every coin this browser holds, checked here against the mint's public keys, without asking the mint (coin-check.js,
    // session 78). Coco checks a mint's reply only when it carries a proof. { checked, bad }.
    async checkCoins() {
      const coins = (await repo.proofRepository.getAllReadyProofs()).filter((p) => same(p.mintUrl, mintUrl));
      const keysets = {};
      const keysetOf = async (p) => {
        keysets[p.id] ??= repo.keysetRepository.getKeysetById(p.mintUrl, p.id)
          .then((ks) => ks && { id: ks.id, keys: ks.keypairs }).catch(() => null);
        return keysets[p.id];
      };
      return { checked: coins.length, bad: await badCoins(coins, keysetOf) };
    },
    // Forget this night (session 78): only when nothing here is still money. No sats, no pledge waiting to come back,
    // no note sent out that another wallet hasn't taken yet (the mint is asked), no top-up or Lightning payment halfway.
    async forgettable() {
      if (await this.balance() || loadPledges().length || kept(name).length) return false;
      const ops = [coco.ops.send, coco.ops.mint, coco.ops.melt];
      for (const o of ops) for (const op of await o.listInFlight().catch(() => [])) await o.refresh(op.id).catch(() => {});
      const busy = await Promise.all(ops.map((o) => o.listInFlight().catch(() => [null])));
      return busy.every((list) => !list.length);
    },
    // The wallet's whole record goes: its coins (all spent), its list of payments, its seed. Coco is closed first, so
    // nothing writes it back; then Dexie closes the database and deletes it.
    async forget() {
      await Promise.resolve(coco.dispose?.()).catch(() => {});
      await Promise.race([repo.db.delete().catch(() => {}), new Promise((ok) => setTimeout(ok, 3000))]); // another tab open: it goes when that closes
      try { localStorage.removeItem(`${name}-seed`); } catch {}
    },
    // After the goal closes unmet: sign each pledge's refund path with cashu-ts (Coco only tries the main lock key),
    // then hand the fresh proofs back to Coco. Call again until the mint's clock has passed the locktime.
    async reclaim() {
      const w = new Wallet(mintUrl, { unit: 'sat' });
      await w.loadMint();
      let back = 0;
      for (const p of loadPledges()) {
        try {
          const proofs = await w.receive(p.token, { privkey: p.sk });
          await takeIn(getEncodedToken({ mint: mintUrl, unit: 'sat', proofs }));
          back += p.amount;
          savePledges(loadPledges().filter((q) => q.token !== p.token));
        } catch (e) {
          if (/spent/i.test(e.message)) savePledges(loadPledges().filter((q) => q.token !== p.token)); // the artist took it
        }
      }
      return back;
    },
  };
  return me;
}
