// Pay in Bitcoin (ticketpage.js): this browser's own wallet, filled by an invoice for the price, then the ticket's 402.
import { satsText, waysOf, feeLine, btcRefusal, btcLine } from '../ticketview.js';
import { W } from '../viewer/received.js';
import { blindFor } from '../ticket.js';
import { $, wait, healthP, show, kind, KEEP, sats, cardOk, payable, pass, ensurePass, myDoor, door, setDoor } from './base.js';
import { landed, ticketWords } from './bought.js';
import { view, setView, render } from '../ticketpage.js';

// ---- Pay in Bitcoin: this browser's wallet is filled by an invoice for the price (any Lightning wallet, or a Cashu
// wallet paying it), then pays the ticket at once. The mint's own fee (a sat or two) is added to the invoice.
let wallet = null;
let paying = 0; // this Pay in Bitcoin's number: going back or paying by card stops the wait
async function reserve() {
  try {
    const { keysets = [] } = await fetch(`${(await healthP).mint.url}/v1/keysets`, { signal: AbortSignal.timeout(4000) }).then((r) => r.json());
    const ppk = Math.max(0, ...keysets.filter((k) => k.active && k.unit === 'sat').map((k) => Number(k.input_fee_ppk) || 0));
    return Math.ceil((ppk * 32) / 1000); // up to 32 coins a payment
  } catch { return 4; }
}
async function paidFetch(url, extra = {}) {
  const headers = { 'X-Pass': pass, ...extra };
  const res = await fetch(url, { headers });
  if (res.status !== 402) return res;
  const token = await wallet.pay(res.headers.get('X-Cashu'));
  for (let i = 0; ; i += 1) { // the same token again if the answer is lost: charged once (the server keeps it)
    try { return await fetch(url, { headers: { ...headers, 'X-Cashu': token } }); } catch (e) { if (i >= 9) throw e; await wait(1500); }
  }
}
const refusal = async (res) => { const b = await res.json().catch(() => ({})); return b.detail || b.error || `Refused (${res.status})`; };
// The server's no, with its code kept (sold out, not ready), so the page can say it in a fan's words.
const refused = async (res) => { const b = await res.json().catch(() => ({})); return Object.assign(new Error(b.detail || b.error || `Refused (${res.status})`), { code: b.error }); };
const ticketUrl = () => (kind === 'home' ? '/api/door/ticket?as=home' : '/api/door/ticket');
const blindHeader = async () => (kind === 'room' ? { 'X-Blind': await blindFor(pass, KEEP) } : {});
async function payFromWallet() {
  $('btc-wait-text').textContent = 'Paid. Making your ticket…';
  $('btc-wait').classList.add('done');
  let fee = 0;
  let res = await paidFetch(ticketUrl(), await blindHeader());
  fee += wallet.lastFee || 0;
  if (!res.ok) throw await refused(res);
  await landed(ticketWords(satsText(sats)), fee ? W.fee(fee) : '');
}
// The Bitcoin screen keeps its place for the QR, Open my wallet and Copy while the payment is made, so nothing below
// jumps (session 85b); a no hides them and says so plainly, with Try again.
const btcMaking = (on) => $('tp-btc').classList.toggle('making', on);
function btcError(e) {
  btcMaking(false);
  $('btc-open').hidden = $('btc-scan').hidden = $('btc-qr-box').hidden = $('btc-copy').hidden = $('btc-wait').hidden = true;
  $('btc-error-text').textContent = btcRefusal(e, { kept: !!wallet });
  $('btc-error').hidden = false;
}
export function bitcoinStart() {
  $('pay-btc').onclick = async () => {
    const mine = ++paying;
    setView('btc');
    $('btc-back').hidden = !waysOf({ show, kind, cardOk, payable, door }).card;
    $('btc-line').textContent = btcLine(sats);
    $('btc-fee').textContent = '';
    $('btc-error').hidden = true;
    $('btc-open').hidden = $('btc-scan').hidden = $('btc-qr-box').hidden = $('btc-copy').hidden = $('btc-wait').hidden = false;
    $('btc-open').removeAttribute('href');
    btcMaking(true);
    $('btc-wait').classList.remove('done');
    $('btc-wait-text').textContent = 'Making your payment…';
    try {
      await ensurePass();
      // Asked before any money moves (session 85b): sold out, or a ticket that can't be sold yet, is said now, not after
      // the fan has paid into this browser. A ticket already held comes straight back.
      const probe = await fetch(ticketUrl(), { headers: { 'X-Pass': pass, ...(await blindHeader()) } });
      if (mine !== paying) return;
      if (probe.ok) { setDoor(await myDoor()); return render(); }
      if (probe.status !== 402) {
        const e = await refused(probe);
        if (e.code === 'sold_out') { door.soldOut = true; render(); return; }
        throw e;
      }
      if (!wallet) { const { openWallet } = await import('../wallet.js'); wallet = await openWallet((await healthP).mint.url, `nutpub${KEEP}`); }
      const need = sats + (await reserve());
      const have = await wallet.balance();
      if (have < need) {
        const { id, request } = await wallet.topup(need - have);
        if (mine !== paying) return;
        // One amount, said whole (Rajesh, session 85b): the price, and the few sats the mint may take on top.
        const extra = need - have - sats;
        $('btc-line').textContent = btcLine(need - have);
        $('btc-fee').textContent = feeLine(sats, extra);
        $('btc-open').href = `lightning:${request}`;
        const { qrSvg } = await import('../qr.js');
        $('btc-qr').src = `data:image/svg+xml,${encodeURIComponent(await qrSvg(request.toUpperCase()))}`;
        $('btc-copy').onclick = async () => { try { await navigator.clipboard.writeText(request); $('btc-copy').textContent = 'Copied ✓'; } catch {} };
        $('btc-copy').textContent = 'Copy';
        btcMaking(false);
        $('btc-wait-text').textContent = 'Waiting for your payment…';
        // Paid from the fan's own wallet: asked every 2 seconds while this screen is open (the mint keeps the invoice,
        // and this browser's wallet mints it even after a reload).
        while (mine === paying && view === 'btc' && !(await wallet.topupDone(id))) await wait(2000);
        if (mine !== paying || view !== 'btc') return;
      }
      await payFromWallet();
    } catch (e) {
      if (mine !== paying) return;
      btcError(e);
    }
  };
  $('btc-again').onclick = () => $('pay-btc').onclick();
  $('btc-back').onclick = () => { paying += 1; $('pay-card').onclick(); };
  $('btc-open').onclick = (e) => { if (!$('btc-open').getAttribute('href')) e.preventDefault(); };
}
