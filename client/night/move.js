// Takings: Move to my own wallet, Pour at the bar, and the code kept in this browser until another wallet takes it.
import { unlockAudio, trombone, clink } from '../sound.js';
import { state, artist, api, afterLastOrders, $, lateWaiting, refresh, bar, sats, sums, n, health } from '../night.js';
import { ask } from '../ask.js';

// ---- Move to my own wallet: collect everything locked to the artist's key here (and, after last orders, drinks
// nobody poured), then the whole of this browser's wallet as one code to paste into any Cashu wallet.
async function collectAllHere(say) {
  const mine = [];
  for (const p of state.waiting) if (await artist.coco.keyring.getKeyPair(p.pubkey)) mine.push(p);
  // Marked on the server as each swap lands (ten per request, three requests at a time), so nothing is collected twice.
  const collected = [];
  const notYet = [];
  const mark = async (ids) => {
    const chunks = [];
    for (let i = 0; i < ids.length; i += 10) chunks.push(ids.slice(i, i + 10));
    for (let i = 0; i < chunks.length; i += 3) {
      for (const part of await Promise.all(chunks.slice(i, i + 3).map((c) => api('POST', '/api/admin/locked/collected', { ids: c, by: 'artist' })))) {
        collected.push(...part.collected);
        notYet.push(...part.notYet);
      }
    }
  };
  if (mine.length) await artist.collectAll(mine, { saved: mark, progress: (done, of) => say(`Collecting… ${done} of ${of}`) });
  if (afterLastOrders()) {
    const late = [];
    for (const p of state.waiting.filter((x) => x.kind === 'drink' && x.pubkey !== state.pubkey)) {
      try { await artist.collect(p.token, p.pubkey, state.pubkey); late.push(p.id); } catch {}
    }
    if (late.length) await mark(late);
  }
  return notYet.length;
}
// ---- Pour: the bar collects the drink with its key. A second pour finds it spent at the mint.
async function pour(id) {
  unlockAudio();
  $('bar-status').textContent = 'Pouring…';
  try {
    const d = await api('GET', `/api/admin/drinks/${id}`);
    if (d.card) return await pourCard(id); // session 83: no coin, poured on the NutPub's record
    if (!(await bar.coco.keyring.getKeyPair(d.pubkey))) throw new Error('This drink is locked to a bar key held on another browser.');
    let spent = d.poured;
    if (!spent) {
      try { await bar.collect(d.token, d.pubkey); } catch (e) { if (!/spent/i.test(e.message)) throw e; spent = true; }
      await api('POST', '/api/admin/locked/collected', { ids: [d.locked], by: 'bar' });
    }
    if (spent) {
      trombone();
      $('poured-line').textContent = 'Already poured, mate';
      $('poured-note').textContent = `Drink ${id} again. The mint says it's spent (NUT-07): one drink per ticket.`;
      $('bar-status').textContent = '';
    } else {
      clink();
      $('bar-status').textContent = `Drink ${id} poured: ${sats(d.sats)} to the bar.`;
    }
  } catch (e) { $('bar-status').textContent = e.message; }
  refresh().catch(() => {});
}
// A card drink (session 83): in a ticket paid by card, so no coin; Pour marks it once on the NutPub's record.
async function pourCard(id) {
  const out = await api('POST', `/api/admin/drinks/${id}/pour`);
  if (out.result === 'poured') { clink(); $('bar-status').textContent = `Drink ${id} poured: in a ticket paid by card. You settle with the bar.`; }
  else {
    trombone();
    $('poured-line').textContent = out.result === 'refunded' ? 'Refunded. Don’t pour.' : 'Already poured, mate';
    $('poured-note').textContent = out.result === 'refunded' ? `Drink ${id}: its ticket was refunded.` : `Drink ${id} again: one drink per ticket.`;
    $('bar-status').textContent = '';
  }
  refresh().catch(() => {});
}
// ---- The code: kept in this browser (it's the money once it has left the wallet) until the mint says another wallet
// took it. The page asks every few seconds while it's open, then says so and lets it go: nothing to press.
const KEPT = 'nutpub-sent-artist-token';
const MOVED = 'nutpub-moved-artist'; // the last code that landed: "Moved 121,937 sats · the mint kept 43"
function lastMoved() { try { return JSON.parse(localStorage.getItem(MOVED) || 'null'); } catch { return null; } }
function keepToken(token, amount, fee) {
  try { localStorage.setItem(KEPT, JSON.stringify({ token, amount, fee })); } catch {}
  showKept();
}
function kept() {
  let v = null;
  try { v = localStorage.getItem(KEPT); } catch {}
  if (!v) return null;
  try { const o = JSON.parse(v); return o?.token ? o : null; } catch { return v.startsWith('cashu') ? { token: v, amount: null, fee: null } : null; } // a code kept before 13 Nov
}
let watching = null;
let onReturn = null;
function showKept() {
  const k = kept();
  $('moved').hidden = !k;
  $('btc').hidden = !!k || !sums || !$('wrap').hidden; // drawn once the numbers are in (no empty board while loading)
  clearInterval(watching);
  if (!k) return;
  $('moved-amount').replaceChildren(k.amount == null ? 'Your code' : n(k.amount), ...(k.amount == null ? [] : [' ', Object.assign(document.createElement('small'), { textContent: 'sats' })]));
  $('moved-fee').textContent = k.fee ? `Mint’s fee · ${n(k.fee)} sats` : '';
  $('moved-fee').hidden = !k.fee;
  $('artist-token').textContent = k.token;
  $('open-wallet').href = `cashu:${k.token}`;
  $('cashu-me').href = `https://wallet.cashu.me/#token=${k.token}`;
  $('moved-wait').lastElementChild.textContent = 'Waiting for your wallet.';
  const check = async () => {
    if (document.hidden) return;
    try {
      if (!(await artist.landed(k.token))) return;
      clearInterval(watching);
      try { localStorage.removeItem(KEPT); localStorage.setItem(MOVED, JSON.stringify({ amount: k.amount, fee: k.fee })); } catch {}
      $('moved-wait').lastElementChild.textContent = 'In your wallet.';
      setTimeout(() => { showKept(); refresh().catch(() => {}); }, 300);
    } catch {}
  };
  // Every second, and at once when this tab comes back from Cashu.me (Rajesh 15 Nov: the receipt took 3 to 8 seconds:
  // a 5-second check that skipped while the tab was hidden, then a 2.5-second pause).
  watching = setInterval(check, 1000); // one small ask of the mint a second, only while waiting
  onReturn = check;
  check();
}

// ---- Send to my Lightning wallet (session 72; real sats only): collect everything here, then pay an invoice from the
// artist's own Lightning address (the server fetches it and checks its amount) out of this browser's wallet, at the
// stage's mint (NUT-05). The mint holds back a fee reserve for Lightning's routing; what isn't used comes back here.
// The amount: the wallet less the reserve, put right once the mint has quoted (at most three invoices).
async function sendToLightning(say) {
  say('Collecting…');
  await collectAllHere(say);
  const have = await artist.balance();
  if (have < 3) { say('Nothing waiting to send.'); return; }
  let amount = have - Math.max(2, Math.ceil(have / 100)); // a first guess at the fee reserve
  for (let tries = 0; tries < 3 && amount > 0; tries += 1) {
    say('Asking your Lightning wallet for an invoice…');
    const { invoice, address } = await api('POST', '/api/admin/lightning/invoice', { sats: amount });
    const q = await artist.lnQuote(invoice);
    if (q.amount !== amount) throw new Error('The mint read the invoice as another amount: nothing was sent.');
    if (amount + q.reserve > have) { amount = have - q.reserve - 1; continue; }
    let op;
    try { op = await artist.lnPrepare(q.quote); } catch (e) {
      if (/insufficient|not enough|balance|funds/i.test(e.message)) { amount -= 2; continue; } // the mint's own fee for the coins
      throw e;
    }
    say('');
    const fee = op.reserve + op.swapFee;
    const yes = await ask({ title: `Send ${n(amount)} sats?`, text: `To ${address}.

Lightning’s fee: up to ${n(fee)} sat${fee === 1 ? '' : 's'}. What it doesn’t use stays here.`, yes: 'Send', no: 'Not now' });
    if (!yes) { await artist.lnCancel(op.id); return; }
    say('Sending…');
    let now = await artist.lnPay(op.id);
    for (let i = 0; now === 'pending' && i < 20; i += 1) { await new Promise((ok) => setTimeout(ok, 3000)); now = await artist.lnCheck(op.id).catch(() => now); }
    if (now !== 'finalized') { say(`On its way: ${n(amount)} sats to ${address}. Lightning is still finding a route; open Takings again later to see it land.`); return; }
    const spent = have - (await artist.balance());
    try { localStorage.setItem(MOVED, JSON.stringify({ amount, fee: Math.max(0, spent - amount), to: address })); } catch {}
    say(`Sent ${n(amount)} sats to ${address}.`);
    return;
  }
  throw new Error('The Lightning fee didn’t fit: try again in a minute.');
}

// Run by the main file where this code was, so everything happens in the same order as before.
export function moveStart() {
  if (!health.mint.test) $('cashu-me-note').textContent = 'Cashu.me asks to add the mint: say yes.';
  $('send-ln').onclick = async () => {
    const say = (t) => { $('artist-status').textContent = t; };
    $('send-ln').disabled = $('move').disabled = true;
    $('artist-status').dataset.busy = '1';
    try { await sendToLightning(say); } catch (e) { say(e.detail || e.message); }
    finally { delete $('artist-status').dataset.busy; $('send-ln').disabled = $('move').disabled = false; refresh().catch(() => {}); }
  };
  $('move').onclick = async () => {
    const say = (t) => { $('artist-status').textContent = t; };
    $('move').disabled = true;
    $('artist-status').dataset.busy = '1';
    try {
      const before = await artist.balance();
      const expected = before + state.waiting.filter((p) => p.pubkey === state.pubkey).reduce((t, p) => t + p.sats, 0) + lateWaiting();
      say('Collecting…');
      const missed = await collectAllHere(say);
      say('Making your code…');
      const out = await artist.takeHome();
      if (!out) { say('Nothing waiting to move.'); return; }
      keepToken(out.token, out.amount, Math.max(0, expected - out.amount));
      if (missed) say(`${missed} payment${missed === 1 ? '' : 's'} didn’t go through: Move again after this one.`);
      else say('');
    } catch (e) { say(e.message); }
    finally { delete $('artist-status').dataset.busy; $('move').disabled = false; refresh().catch(() => {}); }
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden && kept()) onReturn?.(); });
  $('copy').onclick = async () => {
    const k = kept();
    if (!k) return;
    try { await navigator.clipboard.writeText(k.token); $('copy-word').textContent = 'Copied'; }
    catch { getSelection().selectAllChildren($('artist-token')); $('copy-word').textContent = 'Select and copy'; }
    setTimeout(() => { $('copy-word').textContent = 'Copy'; }, 2500);
  };
  $('bar-home').onclick = async () => {
    try {
      const out = await bar.takeHome();
      if (!out) { $('bar-status').textContent = 'Nothing collected here yet.'; return; }
      $('bar-token').value = out.token;
      $('bar-token').hidden = false;
      await navigator.clipboard?.writeText(out.token).catch(() => {});
      $('bar-status').textContent = `${sats(out.amount)} as one token: copied.`;
    } catch (e) { $('bar-status').textContent = e.message; }
  };
}

export { kept, lastMoved, pour, MOVED, showKept };
