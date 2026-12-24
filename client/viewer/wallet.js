// The wallet in this browser (viewer.js): opened in the background, its balance, the test sats, and paying a 402 from it.
import { openWallet, walletStep } from '../wallet.js';
import { health, show, pass, modH } from '../viewer.js';
import { $, T, KEEP, TOP_UP, say } from './base.js';
import { inFiat, fiat } from './money.js';

// ---- The wallet (Coco, in this browser).
// Opened in the background: a browser with a long history can take seconds, and the page needn't wait for it.
// Everything that uses the wallet waits for it instead; the balance shows "…" until then.
let realWallet = null;
let walletReady = null; // set in walletStart()
const wallet = {
  balance: () => walletReady.then((w) => w.balance()),
  pay: (creq) => walletReady.then((w) => w.pay(creq)),
  topup: (n) => walletReady.then((w) => w.topup(n)),
  topupDone: (id) => walletReady.then((w) => w.topupDone(id)),
  on: (event, fn) => { walletReady.then((w) => w.on(event, fn)); },
  get lastFee() { return realWallet?.lastFee || 0; },
  get lastProofs() { return realWallet?.lastProofs || []; },
  forgettable: () => walletReady.then((w) => w.forgettable()),
  forget: () => walletReady.then((w) => w.forget()),
};
const balance = async () => {
  const have = await wallet.balance();
  const n = have.toLocaleString('en-GB');
  $('balance').classList.remove('opening');
  $('balance').textContent = inFiat() ? fiat(have) : n;
  const d = document.getElementById('door-balance'); // on the door's ticket box too: you see what you have before you pay
  if (d) d.textContent = n;
  $('tab-balance').textContent = $('strip-balance').textContent = inFiat() ? fiat(have) : n; // the Wallet tab, the full-screen strip
};
// If it never opens, say so: every wallet button waits for it, and a button that does nothing looks broken.
const walletTrouble = (text) => { $('balance').classList.add('opening'); $('balance').textContent = text; };
let walletFailed = false;
// On the test mint every wallet fills itself to 150,000 test sats when the page opens: nobody fiddles before the show.
async function fill() {
  const have = await wallet.balance();
  if (!health.mint.test || have >= TOP_UP / 2) return;
  const { id } = await wallet.topup(TOP_UP - have);
  for (let i = 0; i < 30 && !(await wallet.topupDone(id)); i += 1) await new Promise((r) => setTimeout(r, 1000));
  await balance();
}
// ---- NUT-24: ask; on a 402, pay the creqA from this wallet and ask again with the cashuB.
// Safe retry (if on): a lost reply is asked for again with the same token, which the server answers without
// charging twice.
async function paidFetch(url, extra = {}) {
  const headers = { 'X-Pass': pass, ...modH(), ...extra };
  const res = await fetch(url, { headers });
  if (res.status !== 402) return res;
  const token = await wallet.pay(res.headers.get('X-Cashu'));
  const tries = show.retry.on ? 10 : 1;
  for (let i = 0; i < tries; i += 1) {
    try {
      const paid = await fetch(url, { headers: { ...headers, 'X-Cashu': token } });
      if (i > 0) say(T.retried);
      paid.paidWith = token;
      return paid;
    } catch (e) {
      if (i === tries - 1) throw e;
      say(T.retrying);
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}
const refusal = async (res) => {
  const body = await res.json().catch(() => ({}));
  if (body.error === 'not_ready') return `${T.notReady} ${body.detail || ''}`.trim();
  return T.refused[body.error] || body.detail || body.error || `Refused (${res.status})`;
};
export function walletStart() {
  walletReady = openWallet(health.mint.url, `nutpub${KEEP}`).then((w) => (realWallet = w));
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
  walletReady.catch((e) => { // Safari with Block All Cookies, for one, refuses a site its storage
    walletFailed = true;
    // The error can come wrapped (Coco's own Error with "SecurityError ..." in its message), so read both.
    const blocked = /SecurityError|security context|insecure/i.test(`${e.name} ${e.message}`);
    walletTrouble(blocked ? (/iPhone|iPad/.test(navigator.userAgent)
      ? 'This browser blocks the wallet. In Settings → Apps → Safari → Advanced, turn off Block All Cookies, then reload. Or use another browser.'
      : 'This browser blocks the wallet: it may be set to block all cookies. Allow them for this site and reload, or use another browser.')
      : `Your wallet didn't open: ${e.message}`);
  });
  setTimeout(() => { if (!realWallet && !walletFailed) walletTrouble(`Wallet stuck: ${walletStep.now}. Try reloading.`); }, 20_000);
  balance().catch(() => {});
  wallet.on('proofs:saved', balance);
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

export { wallet, balance, fill, paidFetch, refusal };
