// Page 3, Takings (/takings), design C (13 Nov): what came in, by bitcoin and by card, and one Move button. The card
// opens the artist's wallet in this browser ('nutpub-takings'), so Collect signs with the key that lives here. The
// server only lists the locked payments and marks one collected when the mint says it's spent. A Bar collab (85c) is
// counted only: the drinks poured against the room tickets sold, settled with the venue before the night.
import { openWallet } from './wallet.js';
import { money } from '../server/money.js';
import { isFree } from './ticketview.js';
import { artistKeyHere, settleWords, drawLock, keyAway, keysStart } from './night/keys.js';
import { kept, lastMoved, MOVED, moveStart, tellMoves } from './night/move.js';
import { n, sats, gbp, shortDay, freeTile } from './night/slip.js';
import { day, drawCard, drawWrap, pastGigs, pastList, printSlip, liveLine, receiptStart1, receiptStart2 } from './night/receipt.js';


const $ = (id) => document.getElementById(id);

let key = null;
try { key = localStorage.getItem('nutpub-admin'); } catch {}
async function api(method, path, body) {
  const r = await fetch(path, {
    method,
    headers: { 'X-Admin': key || '', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.detail || data.error || r.statusText), { status: r.status, detail: data.detail });
  return data;
}

try { await api('GET', '/api/admin/door-link'); } catch (e) {
  // An artist's stage, signed out (session 54): its front page has both ways in, Back to your gigs and the 12 words.
  if (e.status === 403 && /^(?![\d.]+$)[a-z0-9-]+\.(?:localhost|[^.]+\.[^.]+)$/.test(location.hostname)) location.replace('/');
  else $('locked').hidden = false;
  throw new Error('signed out');
}
$('page').hidden = false;
const health = await fetch('/api/health').then((r) => r.json());
let info = await fetch('/api/show').then((r) => r.json());
const setlistReply = await api('GET', '/api/admin/setlist').catch(() => null);
// A show producer (session 55, Rajesh 22 Nov): the takings are the artist's alone, totals included. Show Time instead.
if (setlistReply?.role === 'producer') { location.replace('/show'); await new Promise(() => {}); }
const onSetlist = setlistReply?.setlist || false;
// A practice stage closes 7 days after it's made (stages.js), test sats not moved with it: Takings says when.
if (setlistReply?.closes) {
  const day = new Date(setlistReply.closes).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/London' });
  $('keep-line').textContent = `Practice stages close 7 days after they’re made: this one on ${day}. Move your sats before then.`;
} // a stage's example gigs (setlist.js); .only: a judge's one-gig stage
// The three gig cards, on thenutpub.com (a stage's address without its first part).
const judgePage = `${location.protocol}//${location.host.split('.').slice(1).join('.')}/demo`;
const artist = await openWallet(health.mint.url, 'nutpub-takings');
// ---- The artist's key and the 12 words (night/keys.js)
keysStart();

// ---- Money on the page: sats first, or £ / $ / € at today's rate (the same switch and memory as the gig page's).
const SYMBOL = { gbp: '£', usd: '$', eur: '€' };
let unit = 'btc';
try { unit = localStorage.getItem('nutpub-unit') || 'btc'; } catch {}
let rate = null;
const fiatOn = () => !!rate?.[unit] && !!SYMBOL[unit];
const fig = (v) => (fiatOn() ? money(v, rate[unit], SYMBOL[unit]) : n(v));
// Card money is pounds (session 62b): as sats at today's rate when the page shows £, $ or €; beside the sats in ₿.
const cardSats = (p) => (p && rate?.gbp > 0 ? Math.round((p / 100 / rate.gbp) * 1e8) : 0);
const byCard = (g) => (g.card?.pence ? ` + ${gbp(g.card.pence)} by card` : '');
function drawUnit() {
  for (const b of $('unit').querySelectorAll('button')) {
    b.disabled = b.dataset.unit !== 'btc' && !rate?.[b.dataset.unit];
    b.setAttribute('aria-pressed', String(b.dataset.unit === (fiatOn() ? unit : 'btc')));
  }
  $('stale').hidden = !(fiatOn() && rate?.stale);
  $('stale').textContent = 'Rough: today’s rate couldn’t be fetched.';
}
$('unit').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  unit = b.dataset.unit;
  try { localStorage.setItem('nutpub-unit', unit); } catch {}
  drawUnit();
  paint();
};
fetch('/api/rate').then((r) => r.json()).then((r) => { rate = r; drawUnit(); paint(); }).catch(() => drawUnit());

// ---- The numbers. Everything locked to the artist since the gig began, by kind; Move takes all that's waiting.
let state = { waiting: [], lastOrdersAt: null, pubkey: null };
let settled = false;
let sums = null; // what paint() draws
const afterLastOrders = () => state.lastOrdersAt && Date.now() / 1000 > state.lastOrdersAt + 5;
// Old gigs' drinks (before 85c) nobody poured, under the bar's key once last orders has gone: the artist's to collect.
const lateWaiting = () => (afterLastOrders() ? state.waiting.filter((p) => p.kind === 'drink' && p.pubkey !== state.pubkey).reduce((t, p) => t + p.sats, 0) : 0);
async function refresh() {
  await tellMoves(); // a move the NutPub hasn't heard of yet (no signal then): first, so the receipt has it
  const [takings, locked] = await Promise.all([api('GET', '/api/admin/takings'), api('GET', '/api/admin/locked')]);
  info = await fetch('/api/show').then((r) => r.json());
  const pubkey = await artistKeyHere(locked.pubkey);
  state = { waiting: locked.waiting, lastOrdersAt: locked.lastOrdersAt, pubkey };
  if (!settled) { settled = true; await settleWords().catch(() => {}); } // once a visit: the words on record, forgotten once checked
  await drawLock();
  const { show } = info;
  const all = (k) => (takings.locked[k]?.waiting || 0) + (takings.locked[k]?.collected || 0);
  const count = (k) => takings.locked[k]?.count || 0;
  const name = show.artist || 'The artist';
  $('gig-line').textContent = [name, shortDay(show.date), (show.venue || '').split(',')[0].trim()].filter(Boolean).join(' · ');

  const zaps = takings.nutzaps?.count || 0;
  const came = all('ticket') + all('tip') + all('piece') + all('replay') + all('own');
  sums = {
    tickets: all('ticket'), ticketsN: count('ticket'), tips: all('tip'), tipsN: count('tip'), zaps, own: all('own'), // own: the artist's tips for the chat, taken or back (as01c)
    home: all('piece'), replay: all('replay'), replayN: count('replay'), replayOn: takings.replay,
    line: takings.line, // the receipt (kp01)
    test: !!takings.testMoney,
    bar: takings.bar || null, came, // a Bar collab: { poured, sold }
    late: lateWaiting(), // an old gig's unpoured drinks, still locked to the bar's key: Move takes them by the refund path
    feePercent: takings.feePercent ?? 10,
    waiting: locked.totals.here.sats, held: await artist.balance(), stream: show.stream?.mode,
    // Anything still to move, wherever it's locked (another browser too); drinks locked to the bar are the bar's.
    left: locked.waiting.filter((p) => p.kind !== 'drink' || p.pubkey === pubkey).reduce((t, p) => t + p.sats, 0),
    upfront: takings.upfront?.sats || 0, // a free stream, paid before the gig from the artist's own wallet (session 35)
    free: isFree(show), // wn15
    over: !!takings.over, homeN: count('piece'), sold: takings.sold || {},
    card: takings.card?.count || takings.card?.tickets ? takings.card : null, // card tips tonight, in pence (session 62b): in the top figure, not the Bitcoin card
    lightning: takings.lightning || '', // the artist's Lightning address, on real sats only (session 72): Send to my Lightning wallet
  };
  paint();
  drawCard(takings.card);

  import('./artist-nostr.js').then(({ nutzapsOn }) => nutzapsOn(api, pubkey)).catch(() => {}); // Nutzaps always on
}

// The figures, in sats or the chosen money. The big number is what's the artist's: the NutPub's fee isn't taken yet (it needs
// each payment split as it's paid), so it's on the receipt and not taken off (Rajesh 25 Nov: no line on the card).
function paint() {
  if (!sums) return;
  const s = sums;
  // The top figure: everything that came in tonight, bitcoin and card (session 62b). In £, $ or €: one figure, as the
  // fan's page; in ₿: the sats, then + the card pounds.
  const card = s.card?.pence || 0;
  if (fiatOn() && (!card || cardSats(card))) $('big').replaceChildren(fig(s.came + cardSats(card)));
  else $('big').replaceChildren(n(s.came), ' ', Object.assign(document.createElement('small'), { textContent: 'sats' }), ...(card ? [' + ', gbp(card)] : []));
  $('v-tickets').textContent = fig(s.tickets);
  // Tickets by card (session 80): counted here too; their pounds are in the top figure and Card money.
  // Session 81: a card ticket refunded in full no longer counts (it stopped working).
  const byCardN = (s.card?.tickets || 0) - (s.card?.ticketsBack || 0);
  $('s-tickets').textContent = `${n(s.ticketsN + byCardN)} sold${byCardN ? ` · ${n(byCardN)} by card` : ''}${s.card?.ticketsBack ? ` · ${n(s.card.ticketsBack)} refunded` : ''}`;
  // A free gig (wn15): the tickets out and who came, no £0 and no sats, unless some money did come in.
  const freeNight = s.free && !s.came && !card;
  if (s.free) { const { figure, words } = freeTile(s.sold.room); $('v-tickets').textContent = figure; $('s-tickets').textContent = words; }
  $('v-tips').textContent = fig(s.tips);
  $('s-tips').textContent = `${n(s.tipsN)} tip${s.tipsN === 1 ? '' : 's'}${s.zaps ? ` · ${n(s.zaps)} Nutzap${s.zaps === 1 ? '' : 's'}` : ''}`;
  $('v-home').textContent = fig(s.home);
  $('s-home').textContent = s.stream === 'ticket' ? 'Watch online' : s.stream === 'free' ? 'Free to watch' : 'Pay as you watch';
  // Tips for the chat, paid for by the artist: money they had already, so never in Tips (as01c).
  $('t-own').hidden = !s.own;
  $('v-own').textContent = fig(s.own);
  // Replays (session 34): their own tile, once the gig has a replay or replay sats came in.
  $('t-replay').hidden = !s.replay && !s.replayOn;
  $('v-replay').textContent = fig(s.replay);
  const fans = s.replayN ? `${n(s.replayN)} fan${s.replayN === 1 ? '' : 's'} · ` : ''; // one payment each (session 35)
  $('s-replay').textContent = fans + (s.replayOn?.state === 'on' ? `${n(s.replayOn.days)} day${s.replayOn.days === 1 ? '' : 's'} left`
    : s.replayOn?.state === 'deleted' ? 'Recording deleted' : 'Replay over');
  // A Bar collab (85c): counted, not paid here. The artist settled with the venue before the night.
  $('t-drinks').hidden = !s.bar;
  $('v-drinks').textContent = n(s.bar?.poured);
  $('s-drinks').textContent = s.bar ? `poured · ${n(s.bar.sold)} ticket${s.bar.sold === 1 ? '' : 's'}. Paid to the venue before the night, as agreed.` : '';
  // Step 2: everything moved (or nothing came in and the night is over): the same page says so in place.
  const k = kept();
  const allMoved = !k && s.came > 0 && !s.left && !s.held;
  const done = allMoved || (!k && !s.came && !s.left && !s.held && s.over);
  // The ending: the till receipt once everything's moved; after Finish gig, folded and stamped (until something new comes in).
  if (finishedLine && (s.came || k)) finishedLine = null;
  const view = finishedLine ? 'finished' : allMoved ? 'wrap' : null;
  document.body.classList.toggle('wrapped', !!view);
  $('wrap').hidden = !view;
  $('btc').hidden = !!view || !!k;
  for (const id of ['big', 'unit', 'in-wallet']) if (view) $(id).hidden = true;
  $('page').classList.toggle('test-money', s.test && !view); // Demo, by the total; the receipt has its own line
  if (!view) { $('big').hidden = false; $('unit').hidden = false; }
  if (view) drawWrap(view, s);
  document.body.classList.toggle('free-night', freeNight && !view); // night-takings.html hides the money parts
  $('in-wallet').hidden = !allMoved || !!view;
  if (done) $('key-warn').hidden = true; // nothing left behind in another browser: no warning
  $('btc-done').hidden = !done;
  $('btc-done-word').textContent = allMoved ? 'In your wallet' : 'Nothing came in';
  $('tiles').hidden = done && !freeNight;
  $('btc-h').hidden = freeNight; // its one tile says Tickets
  $('move-row').hidden = done;
  $('done-counts').hidden = !allMoved;
  $('done-counts').textContent = [s.ticketsN && `${n(s.ticketsN)} ticket${s.ticketsN === 1 ? '' : 's'}`, s.tipsN && `${n(s.tipsN)} tip${s.tipsN === 1 ? '' : 's'}`,
    s.home && 'watching from home', s.replay && 'replays', s.own && 'your own tips'].filter(Boolean).join(' · ');
  const last = lastMoved();
  $('done-moved').hidden = !allMoved;
  $('done-moved').textContent = last?.amount ? `${last.to ? 'Sent' : 'Moved'} ${n(last.amount)} sats${last.to ? ` to ${last.to}` : ''}${last.fee ? ` · ${last.to ? 'Lightning’s fee' : 'mint transaction fee'} ${n(last.fee)}` : ''}` : 'Moved to your own wallet.';
  $('finish').hidden = !done;
  $('finish-go').hidden = !s.over;
  $('finish-note').textContent = s.over ? (onSetlist?.only ? (onSetlist.at === 'pickle' ? 'Then read the Pub Board.' : 'Then back to the three gigs.') : onSetlist ? 'It ticks off your setlist, and the next gig opens.' : 'Plan gig opens for the next one, same settings.') : 'Finish gig comes once the night’s over: End night on Show Time.';
  if (done) { if (!$('artist-status').dataset.busy) $('artist-status').textContent = ''; return; }
  const toMove = (keyAway ? 0 : s.waiting) + s.held + s.late; // locked to a key in another browser: nothing to move here
  $('move').disabled = !toMove;
  // Session 72, real sats with a Lightning address: Send to my Lightning wallet is the next press (amber), Move quiet.
  $('send-ln').hidden = !s.lightning;
  $('send-ln').disabled = !toMove;
  $('move').classList.toggle('primary', !s.lightning);
  $('move').classList.toggle('quiet', !!s.lightning);
  if (!toMove && !$('artist-status').dataset.busy) $('artist-status').textContent = s.came && !keyAway ? 'Nothing waiting to move.' : '';
  else if (!$('artist-status').dataset.busy) $('artist-status').textContent = toMove !== s.came ? `${n(toMove)} sats to move, from this gig and earlier ones.` : '';
}

// ---- Move, Pour and the kept code (night/move.js)
moveStart();
// ---- Finish gig (was Next gig on Plan gig): keeps the gig's one-line totals, clears it, same settings. What Move took
// out goes with it, for the receipt.
let finishedLine = null; // the gig just finished: its receipt, folded and stamped
let finishedNext = null; // what comes next (the status line's words)
async function finishGig(btn) {
  btn.disabled = true;
  try {
    await tellMoves();
    const out = await api('POST', '/api/admin/next-gig', { moved: lastMoved() || (sums?.came ? true : null) }); // true: moved from another browser
    try { localStorage.removeItem(MOVED); } catch {}
    const wrapped = !$('wrap').hidden;
    await pastGigs();
    if (wrapped) finishedLine = pastList[0] || null;
    await refresh();
    // On a stage the gig ticks off the setlist, and the next one is ready there.
    // Rajesh 14 Nov: "Done. Open 1 · Plan gig: Frankie Peroni's gig is waiting."
    const link = (href, textContent) => Object.assign(document.createElement('a'), { href, textContent });
    const list = out?.setlist;
    const next = list && !list.done.includes(list.at) && { longy: 'Longy\u2019s gig', frankie: 'Frankie Peroni\u2019s gig', pickle: 'Longy at The Fickle Pickle', yours: 'the venue night' }[list.at];
    finishedNext = list?.only ? null
      : next ? ['Done. Open ', link('/setup', '1 · Plan gig'), `: ${next[0].toUpperCase()}${next.slice(1)} is waiting.`]
      : list ? ['Done. Every gig on ', link('/', 'your setlist'), ' is ticked off.']
      : ['Finished. ', link('/setup', 'Plan gig'), ' is ready for the next one.'];
    if (finishedLine) paint();
    $('artist-status').replaceChildren(...(list?.only ? (onSetlist?.at === 'pickle' ? ['Done.'] : ['Done. ', link(judgePage, 'Back to the three gigs'), '.']) : finishedNext));
    document.dispatchEvent(new Event('nutpub:finished')); // the Judges line moves on (judge-line.js)
  } catch (e) { $(btn === $('wrap-finish') ? 'wrap-status' : 'artist-status').textContent = `Not done: ${e.message}`; }
  finally { btn.disabled = false; }
}
$('finish-go').onclick = () => finishGig($('finish-go'));
$('wrap-finish').onclick = () => finishGig($('wrap-finish'));
$('wrap-save').onclick = () => printSlip(liveLine());
// ---- The till receipt and Past gigs (night/receipt.js)
await receiptStart1();
if (onSetlist?.only && onSetlist.done?.includes(onSetlist.at) && pastList[0]) finishedLine = pastList[0];
// ---- The till receipt and Past gigs (night/receipt.js)
await receiptStart2();

export { artist, api, $, refresh, state, key, health, sats, afterLastOrders, lateWaiting, sums, n, info, finishedLine, onSetlist, judgePage, finishedNext, byCard };
