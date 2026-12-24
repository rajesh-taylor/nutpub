// The gig page's tips: one tap, Nutzaps, your own amount, and the thank-you.
import { satsFrom } from '../../server/money.js';
import { signer, sign, publish } from '../nostr.js';
import { ask } from '../ask.js';
import { tipped, show, zapTo, pass, health, modH } from '../viewer.js';
import { paidFetch, refusal, balance, wallet } from './wallet.js';
import { cardBox } from './card.js';
import { T, say, $, sats } from './base.js';
import { inFiat, rate, unit } from './money.js';
import { unlockAudio } from './player.js';
import { said, sent } from './chat.js';
import { nostrMe, el } from './nostr-sign-in.js';
import { received, W } from './received.js';
import { plain } from './words-box.js';

// ---- The tip: one tap pays (the price is on the button). Off while paying, so a double tap pays once.
async function tip(button) {
  unlockAudio();
  if (button.disabled) return;
  button.disabled = true;
  try {
    const words = said();
    const res = await paidFetch('/api/tip', words);
    if (res.ok) { sent(); tipped(res); paidTip(show.tip.price, !!words['X-Message']); } else say(await refusal(res));
  } catch (e) {
    say(/insufficient|not enough|balance/i.test(e.message) ? T.empty : e.message);
  }
  button.disabled = false;
  balance();
}
// ---- A Nutzap (NIP-61, server/nutzap.js): a tip with your Nostr name, in public. Only for a fan signed in with Nostr,
// once the artist has turned Nutzaps on. The wallet locks the sats to the artist (the same 402 as a tip), the fan's
// extension or signer app signs a public note carrying those coins, and the NutPub checks both. If the note isn't
// signed (the app said no, or never answered), the sats are already the artist's: they go as a plain tip instead.
// Under the comment box (Rajesh 12 Nov): up to three one-tap amounts, the artist's from Plan gig (⚡ 21 · ⚡ 210 · ⚡ 2,100
// by default), each with its emoji; the comment box's
// words go with it. Only signed in with Nostr, once the artist has turned Nutzaps on.
const NUTZAPS = () => (show.nutzaps || [{ sats: 21, emoji: '⚡' }, { sats: 210, emoji: '⚡' }, { sats: 2100, emoji: '⚡' }]).filter((z) => z.sats >= 21).slice(0, 3);
function nutzapButton() {
  const row = $('nutzaps');
  row.hidden = !(nostrMe && zapTo && NUTZAPS().length); // mods signed in with Nostr too (session 55b)
  if (row.hidden) return;
  $('nutzap-btns').replaceChildren(...NUTZAPS().map(({ sats: n, emoji }) => Object.assign(document.createElement('button'), {
    type: 'button', className: 'btn nutzap', textContent: `${emoji} ${n.toLocaleString('en-GB')}`,
    title: `Nutzap ${sats(n)}: a tip with your Nostr name on it, in public`, onclick: (e) => nutzap(e.currentTarget, n) })));
}
async function nutzap(b, n) {
  if (b.disabled) return;
  unlockAudio();
  for (const x of $('nutzap-btns').children) x.disabled = true;
  const url = `/api/nutzap/${n}`;
  const text = $('say-text').value.trim();
  const words = said(); // read once: what's checked before paying is what's sent, whatever's typed while the fan signs
  // Once paid, the sats are locked to the artist: with no note, or a note refused, they go as a plain tip (never lost).
  const plainTip = async (token, why) => {
    const res = await fetch(`/api/tip/${n}`, { headers: { 'X-Pass': pass, 'X-Cashu': token, ...words, ...modH() } });
    if (res.ok) { sent(); tipped(res); received({ line: why(sats(n)), small: fees() }); } else say(await refusal(res));
  };
  try {
    const s = await signer();
    if (!s) throw new Error('Sign in with Nostr again first.');
    const ask = await fetch(url, { method: 'POST', headers: { 'X-Pass': pass, ...words, ...modH() } });
    if (ask.status !== 402) { say(await refusal(ask)); return; }
    const token = await wallet.pay(ask.headers.get('X-Cashu'));
    const proofs = wallet.lastProofs.map(({ amount, id, secret, C, dleq }) => ({ amount: Number(amount), id, secret, C, ...(dleq ? { dleq } : {}) }));
    let event = null;
    say('Sign the Nutzap in your Nostr app…', true);
    try {
      event = await sign(s, { kind: 9321, created_at: Math.floor(Date.now() / 1000), content: text,
        tags: [...proofs.map((p) => ['proof', JSON.stringify(p)]), ['u', health.mint.url], ['p', zapTo.pubkey], ['alt', `A Nutzap for ${show.artist || 'the artist'} at The NutPub`]] });
    } catch {}
    if (!event) { await plainTip(token, W.plainZap); return; } // not signed
    const res = await fetch(url, { method: 'POST', headers: { 'X-Pass': pass, 'X-Cashu': token, 'Content-Type': 'application/json', ...modH() }, body: JSON.stringify({ event }) });
    if (res.ok) {
      sent(); tipped(res);
      publish(event, zapTo.relays).catch(() => {}); // in public, where any Nostr app can see it
      received({ line: W.nutzap(sats(n), NUTZAPS().find((z) => z.sats === n)?.emoji), small: fees() });
    } else if (res.status === 400) await plainTip(token, W.zapRefused); // the note didn't pass (signed too late, say)
    else say(await refusal(res));
  } catch (e) {
    say(/insufficient|not enough|balance/i.test(e.message) ? T.empty : e.message);
  } finally { for (const x of $('nutzap-btns').children) x.disabled = false; balance(); }
}
// ---- Tip sats, your amount. Off full screen it's the comment box's sats field (words and tip go together); in full
// screen, where the chat isn't on the picture, ₿ Tip in the bottom bar opens a box of its own on the picture.
const MIN_TIP = 21; // the server's minimum too (server/set.js)
// A box's amount in sats: it takes pounds, dollars or euros when the page reads in them.
const satsIn = (box) => { const v = plain(box.value); const n = inFiat() ? satsFrom(v, rate[unit]) : Number(v); return Number.isInteger(n) && n >= MIN_TIP && n <= 1_000_000 ? n : 0; };
const ownSats = () => satsIn($('own-sats'));
const ownForm = (open) => {
  $('own-form').hidden = !open;
  if (open) { $('own-sats').value = ''; $('own-sats').oninput(); $('own-sats').focus(); }
};
// The thank-you is the tipper's alone: small, by the comment box, for a few seconds (Rajesh 14 Nov: no pop-up on the
// picture; the tip itself shows in the chat). Full screen: the amount box says it. No comment box on screen (before
// the show, Rajesh 28 Nov: a sats tip said nothing he could see): a Thank you under the tip buttons, as a card tip's.
let thanksTimer = 0;
function thankByTips(text) {
  const row = $('tip-btns');
  if (!row.offsetParent) return say(text, true, 8000);
  const at = row.closest('.tip-split') || row;
  at.parentElement.querySelector('.sats-thanks')?.remove();
  const done = el('button', { type: 'button', className: 'btn quiet', textContent: 'Done' });
  const box = el('div', { className: 'card-thanks sats-thanks', role: 'status' }, el('b', { textContent: T.thanks }),
    el('span', { textContent: text.replace(/\s*Thank you!/, '') }), el('span', { className: 'card-thanks-btns' }, done));
  done.onclick = () => box.remove();
  at.after(box);
  intoView(box);
}
// Session 51: the mint's own fee for the swap, when it took one, said under the thank-you (it leaves the wallet too).
const fees = () => (wallet.lastFee > 0 ? W.fee(wallet.lastFee) : '');
// A sats tip paid (session 82): Payment received, in sats whatever the page reads in (what was paid stays in sats).
const paidTip = (n, words = false) => received({ line: W.tip(sats(n), show.artist, words), small: fees() });
// Session 61: scroll this page only. In Show Time's phone frame, scrollIntoView also scrolled the Show Time page
// around it, so the comment box moved away from the judge's mouse after a tip.
function intoView(el) {
  const r = el.getBoundingClientRect();
  const by = r.bottom > innerHeight ? r.bottom - innerHeight + 12 : r.top < 0 ? r.top - 12 : 0;
  if (by) scrollBy({ top: by, behavior: 'smooth' });
}
function thank(text) {
  if (document.body.classList.contains('full')) return say(text, true, 8000); // the strip has no room under the box
  if (!$('say').offsetParent) return thankByTips(text);
  clearTimeout(thanksTimer);
  $('say-thanks').textContent = text;
  $('say-thanks').hidden = false;
  intoView($('say-thanks')); // session 58: in Show Time's phone frame it sat below the fold
  thanksTimer = setTimeout(() => { $('say-thanks').hidden = true; }, 6000);
}

// Run by the main file where this code was, so everything happens in the same order as before.
export function tipsStart1() {
  $('tip').onclick = () => { cardBox?.close(); tip($('tip')); };
}

// Run by the main file where this code was, so everything happens in the same order as before.
export function tipsStart2() {
  $('ov-tip').onclick = () => tip($('ov-tip'));
  $('own-cancel').onclick = () => ownForm(false);
  $('own-sats').oninput = () => {
    const n = ownSats();
    $('own-pay').disabled = !n;
    $('own-pay').textContent = n ? T.ownPay(n) : T.ownTip;
  };
  $('own-form').onsubmit = async (e) => {
    e.preventDefault();
    const n = ownSats();
    if (!n) return;
    $('own-pay').disabled = true;
    try {
      const res = await paidFetch(`/api/tip/${n}`, said());
      if (res.ok) {
        sent(); tipped(res); paidTip(n);
        ownForm(false);
      } else say(await refusal(res));
    } catch (err) {
      say(/insufficient|not enough|balance/i.test(err.message) ? T.empty : err.message);
    }
    $('own-pay').disabled = !ownSats();
    balance();
  };
}

export { intoView, nutzapButton, tip, MIN_TIP, ownForm, thank, satsIn, paidTip };
