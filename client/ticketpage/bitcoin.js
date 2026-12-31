// Pay in Bitcoin (ticketpage.js): this browser's own wallet, filled by an invoice for the price, then the ticket's 402.
import { satsText, feeLine, btcRefusal, btcLine } from '../ticketview.js';
import { W } from '../viewer/received.js';
import { payments, NOTHING } from '../paying.js';
import { blindFor } from '../ticket.js';
import { DEMO_PAY } from '../demo.js';
import { $, say, healthP, info, show, DEMO, kind, KEEP, sats, pass, ensurePass, myDoor, door, setDoor, setOver, pickKind, waysHere } from './base.js';
import { passHere } from '../two-tickets.js';
import { qrArtSrc } from '../qr-art.js';
import { invoices } from '../topping.js';
import { COLOURS } from './gig.js';
import { landed, ticketWords } from './bought.js';
import { view, setView, render } from '../ticketpage.js';

// ---- Pay in Bitcoin: this browser's wallet is filled by an invoice for the price (any Lightning wallet, or a Cashu
// wallet paying it), then pays the ticket at once. The mint's own fee (a sat or two) is added to the invoice.
// The room's and Watch online's (a gig that sells both has them on one page, dg01e2): each its own wallet and its own kept
// payments in this browser, under the names they've always had. '' is the room's, '-home' Watch online's.
const wallets = {};
const dearer = {}; // the artist's new price once it has been said (never paid without a press)
let price = 0; // what this press asks
let paying = 0; // this Pay in Bitcoin's number: going back or paying by card stops the wait
async function reserve() {
  try {
    const { keysets = [] } = await fetch(`${(await healthP).mint.url}/v1/keysets`, { signal: AbortSignal.timeout(4000) }).then((r) => r.json());
    const ppk = Math.max(0, ...keysets.filter((k) => k.active && k.unit === 'sat').map((k) => Number(k.input_fee_ppk) || 0));
    return Math.ceil((ppk * 32) / 1000); // up to 32 coins a payment
  } catch { return 4; }
}
const open = async (keep = KEEP) => (wallets[keep] ??= await import('../wallet.js').then(async ({ openWallet }) => openWallet((await healthP).mint.url, `nutpub${keep}`)));
// Every payment is written down on this phone before it's made, and sent until its answer comes, on the next visit too (paying.js).
const boxes = {};
const box = (keep) => payments({ name: `nutpub${keep}`, wallet: () => open(keep), pass: () => (keep === KEEP ? pass : passHere(keep)), only: ['ticket'],
  later: async (e) => { if (view !== 'bought') { paying += 1; await pickKind(keep ? 'home' : 'room'); await landed(ticketWords(satsText(e.sats), true)); } },
  unpaid: () => { if (view === 'btc' && !$('btc-error').hidden) $('btc-error-text').textContent = W.unpaid; else if (view === 'buy') say(W.unpaid); } });
const pays = () => (boxes[KEEP] ??= box(KEEP));
// Paid, then the signal went or the tab closed before the page heard: finished by itself.
export const resumeBitcoin = () => pays().watch();
// The server's no, with its code kept (sold out, not ready), so the page can say it in a fan's words.
const refused = async (res) => { const b = await res.json().catch(() => ({})); return Object.assign(new Error(b.detail || b.error || `Refused (${res.status})`), { code: b.error }); };
const ticketUrl = () => (kind === 'home' ? '/api/door/ticket?as=home' : '/api/door/ticket');
const blindHeader = async () => (kind === 'room' ? { 'X-Blind': await blindFor(pass, KEEP) } : {});
async function payFromWallet() {
  $('btc-wait-text').textContent = 'Paid. Making your ticket…';
  $('btc-wait').classList.add('done');
  const res = await pays().pay({ what: 'ticket', url: ticketUrl(), most: price, keep: await blindHeader() });
  const fee = wallets[KEEP]?.lastFee || 0;
  if (!res.ok) throw await refused(res);
  await landed(ticketWords(satsText(price)), fee ? W.fee(fee) : '');
}
// The Bitcoin screen keeps its place for the QR, Open my wallet and Copy while the payment is made, so nothing below
// jumps (session 85b); a no hides them and says so plainly, with Try again.
const btcMaking = (on) => $('tp-btc').classList.toggle('making', on);
function btcError(e) {
  if (e.code === 'dearer') price = dearer[KEEP] = e.asks;
  if (e.code === 'over') { setOver(true); setView('buy'); return render(); } // the page says so, as a free one does
  if (!e.code && /fetch|sync|network|load failed|connection|timed? ?out|abort/i.test(`${e.name} ${e.message}`)) e = { message: NOTHING }; // the browser's or the wallet's own words for no signal
  btcMaking(false);
  $('btc-open').hidden = $('btc-scan').hidden = $('btc-qr-box').hidden = $('btc-copy').hidden = $('btc-wait').hidden = true;
  $('btc-error-text').textContent = btcRefusal(e, { kept: !!wallets[KEEP] });
  $('btc-error').hidden = false;
}
export function bitcoinStart() {
  $('pay-btc').onclick = async () => {
    const mine = ++paying;
    price = dearer[KEEP] || sats;
    setView('btc');
    $('btc-back').hidden = !waysHere().card;
    $('btc-line').textContent = DEMO || info.asDemo ? DEMO_PAY.sats : btcLine(price); // a demo's: nothing to open, copy or scan (ticket.css .tp-try)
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
      const asks = (await probe.json().catch(() => ({}))).amount;
      if (asks > price) throw Object.assign(new Error(W.dearer(satsText(asks))), { code: 'dearer', asks });
      if (asks < price) { price = asks; if (!DEMO && !info.asDemo) $('btc-line').textContent = btcLine(price); } // a minute paid for meanwhile comes off (ww01)
      const wallet = await open();
      // One kept from before is the ticket: nothing more to pay in. A top-up paid while the page was away is counted first.
      const waits = pays().list().some((e) => e.what === 'ticket' && !e.gone);
      const need = price + (await reserve());
      const have = waits ? need : await wallet.landTopups().then(() => wallet.balance());
      if (have < need) {
        // One amount, said whole (Rajesh, session 85b): the price, and the few sats the mint may take on top.
        const extra = need - have - price;
        if (!DEMO && !info.asDemo) $('btc-line').textContent = btcLine(need - have);
        $('btc-fee').textContent = feeLine(price, extra);
        // Paid from the fan's own wallet, and asked about while this screen is open (this browser's wallet lands it even after a
        // reload). Another comes a minute before this one runs out, without a word (topping.js): whichever is paid is the ticket.
        if (!(await new Promise((ok, no) => {
          let seen = false;
          const put = ({ request }) => {
            seen = true;
            $('btc-open').href = `lightning:${request}`;
            $('btc-qr').src = qrArtSrc(`LIGHTNING:${request.toUpperCase()}`, { eye: COLOURS.eye, peanut: true, quiet: 2 });
            $('btc-copy').onclick = async () => { try { await navigator.clipboard.writeText(request); $('btc-copy').textContent = 'Copied ✓'; } catch {} };
            $('btc-copy').textContent = 'Copy';
            btcMaking(false);
            $('btc-wait-text').textContent = DEMO ? DEMO_PAY.paying : 'Waiting for your payment…';
          };
          const end = (paid) => { keep.close(); clearInterval(left); document.removeEventListener('visibilitychange', keep.poke); ok(paid); };
          const keep = invoices({ wallet, away: () => false, landed: () => end(true), show: (x, e) => {
            if (mine !== paying || view !== 'btc') return;
            if (x) put(x);
            else if (!seen) { end(false); no(e || new Error('timed out')); } // the first never came: said, with Try again
            else { $('btc-open').removeAttribute('href'); btcMaking(true); $('btc-wait-text').textContent = 'No signal. Trying again…'; }
          } });
          const left = setInterval(() => { if (mine !== paying || view !== 'btc') end(false); }, 500);
          document.addEventListener('visibilitychange', keep.poke); // back from the wallet's own app: asked at once
          keep.ask(need - have);
        }))) return;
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
