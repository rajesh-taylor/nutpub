// The wallet in this browser (viewer.js): opened in the background, its balance, the test sats, and paying a 402 from it.
import { openWallet, walletStep } from '../wallet.js';
import { payments } from '../paying.js';
import { TRY, door, health, show, pass, modH, opened, nightOver, replay, setReplay, setDoor, render, words, meter, tipped } from '../viewer.js';
import { WATCH, $, T, KEEP, AS, TOP_UP, say, sats } from './base.js';
import { walletIs, chargeIs, walletShut } from './watch.js';
import { DEMO_WALLET } from '../demo.js';
import { received, close, W, HEAD } from './received.js';
import { myDoor } from './ticket.js';
import { inFiat, fiat } from './money.js';

// ---- The wallet (Coco, in this browser).
// Opened in the background: a browser with a long history can take seconds, and the page needn't wait for it.
// Everything that uses the wallet waits for it instead; the balance shows "…" until then.
let realWallet = null;
let walletReady = null; // set in walletStart()
const wallet = {
  balance: () => walletReady.then((w) => w.balance()),
  topup: (n, how) => walletReady.then((w) => w.topup(n, how)),
  paste: (text) => walletReady.then((w) => w.paste(text)),
  charge: () => walletReady.then((w) => w.charge()),
  most: () => walletReady.then((w) => w.most()),
  topupDone: (id) => walletReady.then((w) => w.topupDone(id)),
  on: (event, fn) => { walletReady.then((w) => w.on(event, fn)); },
  get lastFee() { return realWallet?.lastFee || 0; },
  get lastProofs() { return realWallet?.lastProofs || []; },
  takeHome: () => walletReady.then((w) => w.takeHome()),
  receive: (token) => walletReady.then((w) => w.receive(token)),
  stray: () => walletReady.then((w) => w.stray()),
  landed: (token) => walletReady.then((w) => w.landed(token)),
  forgettable: () => walletReady.then((w) => w.forgettable()),
  forget: () => walletReady.then((w) => w.forget()),
};
const balance = async () => {
  const have = await wallet.balance();
  if (WATCH) return walletIs(have, false, await wallet.most());
  const n = have.toLocaleString('en-GB');
  $('balance').classList.remove('opening');
  $('balance').textContent = inFiat() ? fiat(have) : n;
  const d = document.getElementById('door-balance'); // on the door's ticket box too: you see what you have before you pay
  if (d) d.textContent = n;
  $('tab-balance').textContent = $('strip-balance').textContent = inFiat() ? fiat(have) : n; // the Wallet tab, the full-screen strip
};
// If it never opens, say so: every wallet button waits for it, and a button that does nothing looks broken.
const walletTrouble = (text, short = text) => { if (WATCH) walletShut(short); $('balance').classList.add('opening'); $('balance').textContent = text; };
const SHUT = 'Your wallet didn’t open. Reload the page.';
let walletFailed = false;
// On the test mint every wallet fills itself to 150,000 test sats when the page opens: nobody fiddles before the show.
// A demo's holds something only for a visitor who paid in Bitcoin: whoever paid by card starts with nothing in it (dg01e3).
// The new page on any other gig (sp01): empty, as a fan's is. Add sats puts test sats in.
async function fill() {
  const have = await wallet.balance();
  const full = TRY ? (door.ticketSats ? DEMO_WALLET : 0) : WATCH ? 0 : TOP_UP;
  if (!health.mint.test || !full || have >= full / 2) return;
  const { id } = await wallet.topup(full - have);
  for (let i = 0; i < 30 && !(await wallet.topupDone(id)); i += 1) await new Promise((r) => setTimeout(r, 1000));
  await balance();
}
// ---- NUT-24: ask; on a 402, pay the creqA from this wallet and ask again with the cashuB. Every payment is written down on
// this phone first and sent until its answer comes, on the next visit too (paying.js). want.most: the price on the page.
// Safe retry (if on): a lost reply is asked for again with the same token, which the server answers without charging twice.
let pays = null;
const kept = () => (pays ??= payments({ name: `nutpub${KEEP}`, wallet: () => walletReady, pass: () => pass, headers: modH,
  live: () => opened && !nightOver, tries: () => (show.retry.on ? 10 : 1), trying: (done, e) => (e.what === 'piece' || e.what === 'minute' ? say(done ? T.retried : T.retrying) : done ? close() : cut(W.safe)), later: cameLater, late: cameLate, unpaid: () => { cut(W.tooSoon, HEAD.unpaid); balance().catch(() => {}); } }));
// No signal, said where Payment received is, in sight of any button, until the payment is settled or Done.
const cut = (line, head = HEAD.cut) => received({ line, head, stay: true });
// Why a press didn't pay, for every button that pays but Play (its line is the video's, under the picture).
const trouble = (e) => (e.code === 'waiting' ? cut(W.safe) : e.code === 'nothing' ? cut(W.none)
  : say(/insufficient|not enough|balance/i.test(e.message) ? T.empty : e.message));
const paidFetch = (want) => kept().pay(want).catch((e) => { if (e.code === 'dearer') dearer(want.what, e.asks); throw e; });
// The artist put a price up since this page was drawn: nothing is paid, the page shows the new one, and the fan presses again.
function dearer(what, asks) {
  if (what === 'tip') show.tip.price = asks;
  else if (what === 'replay') setReplay({ ...replay, price: asks, pence: null });
  else if (what === 'minute') show.stream.perMinute = asks;
  else if (what === 'piece') show.stream.perMinute = asks * 6;
  else if (what === 'ticket') (AS === 'home' ? show.online : show.ticket).price = asks;
  words(); meter(); render();
}
// Payments cut off by the signal that came through by themselves, said once. here: the page stayed open, so nobody left.
const here = (e) => e.at >= performance.timeOrigin;
async function cameLater(e, res) {
  const amount = sats(e.sats);
  if (e.what === 'ticket') { setDoor(await myDoor()); render(); received({ stay: true, line: !here(e) ? W.laterTicket(amount, AS) : AS === 'home' ? W.online(amount) : W.venue(amount, false, show.artist) }); }
  else if (e.what === 'replay') { setReplay({ ...replay, bought: true }); render(); received({ stay: true, line: here(e) ? W.replay(amount, '') : W.laterReplay(amount) }); }
  else if (e.what === 'tip') { tipped(res); received({ line: here(e) ? W.tip(amount, show.artist) : W.laterTip(amount, show.artist) }); }
  balance().catch(() => {});
}
const cameLate = (e) => received({ line: e.what === 'tip' ? W.laterTip(sats(e.sats), show.artist) : W.late(sats(e.sats), show.artist) });
const refusal = async (res) => {
  const body = await res.json().catch(() => ({}));
  if (body.error === 'not_ready') return `${T.notReady} ${body.detail || ''}`.trim();
  return T.refused[body.error] || body.detail || body.error || `Refused (${res.status})`;
};
export function walletStart() {
  walletReady = openWallet(health.mint.url, `nutpub${KEEP}`).then((w) => (realWallet = w), (e) => { throw Object.assign(new Error(SHUT), { cause: e }); }); // whatever is pressed says so, never the library's own words (fz01a)
  // Every coin here checked against the mint's public keys, offline (session 78): a bad one is said once, in the console
  // and on the page; nothing is stopped, the fan can still move them.
  walletReady.then((w) => w.checkCoins()).then(({ checked, bad }) => {
    if (!bad) return void (checked && console.info(`[wallet] ${checked} coins checked here against the mint's public keys: all signed`));
    console.warn(`[wallet] ${bad} of ${checked} coins failed the mint's signature check (NUT-12)`);
    say('Some coins here don’t match the mint’s public keys. Move your sats to your own wallet.');
  }).catch(() => {});
  // Until the wallet answers, say so: an empty balance would look like lost sats.
  $('balance').classList.add('opening');
  $('balance').textContent = '';
  walletReady.catch(({ cause: e }) => { // Safari with Block All Cookies, for one, refuses a site its storage
    walletFailed = true;
    // The error can come wrapped (Coco's own Error with "SecurityError ..." in its message), so read both.
    const blocked = /SecurityError|security context|insecure/i.test(`${e.name} ${e.message}`);
    walletTrouble(blocked ? (/iPhone|iPad/.test(navigator.userAgent)
      ? 'This browser blocks the wallet. In Settings → Apps → Safari → Advanced, turn off Block All Cookies, then reload. Or use another browser.'
      : 'This browser blocks the wallet: it may be set to block all cookies. Allow them for this site and reload, or use another browser.')
      : `Your wallet didn't open: ${e.message}`, blocked ? undefined : SHUT);
  });
  setTimeout(() => { if (!realWallet && !walletFailed) walletTrouble(`Wallet stuck: ${walletStep.now}. Try reloading.`, SHUT); }, 20_000);
  balance().catch(() => {});
  wallet.on('proofs:saved', balance);
  if (WATCH) wallet.charge().then(chargeIs).catch(() => {});
  // (Called once the stage is known, below: after the night, an emptied wallet stays empty. Rajesh 18 Nov: it refilled
  // to 150,000 when the fan came back from Cashu.me.)
  if (!show.wallet.on) { $('wallet-link').removeAttribute('href'); $('wallet-page').hidden = true; } // balance only
  $('topup').hidden = !health.mint.test;
  $('wallet-page').parentElement.classList.toggle('solo', !health.mint.test);
  $('play').disabled = $('big-play').disabled = false;
  $('tip').disabled = $('ov-tip').disabled = !show.tip.price;

  $('door-topup').onclick = () => $('topup').onclick();
  $('topup').onclick = async () => {
    $('topup').disabled = true;
    if (!realWallet) say('Your wallet is still opening. One moment…');
    try {
      const { id } = await wallet.topup(TOP_UP);
      for (let i = 0; i < 30 && !(await wallet.topupDone(id)); i += 1) await new Promise((r) => setTimeout(r, 1000));
      await balance();
      say(`+${TOP_UP.toLocaleString('en-GB')} test sats.`, true);
    } catch (e) { say(e.message); }
    $('topup').disabled = false;
  };
}

const holdNutzap = (want, ms) => kept().hold(want, ms);
// Run once the page is drawn: whatever was cut off before is sent again, now and until its answer comes.
export const resumePaying = () => kept().watch();
export { wallet, balance, fill, paidFetch, holdNutzap, refusal, trouble };
