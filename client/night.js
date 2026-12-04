// Page 3, Takings (/takings), design C (13 Nov): what came in, by bitcoin and by card, and one Move button. Each card
// opens its own wallet in this browser ('nutpub-takings' for the artist, 'nutpub-bar' for the bar), the same wallets
// as the artist's and the bar's own pages, so Collect and Pour sign with the key that lives here. The server only
// lists the locked payments and marks one collected when the mint says it's spent.
import { openWallet } from './wallet.js';
import { money } from '../server/money.js';
import { artistKeyHere, settleWords, drawLock, keyLine, keyAway, keysStart } from './night/keys.js';
import { kept, lastMoved, pour, MOVED, moveStart } from './night/move.js';
import { day, drawCard, drawWrap, pastGigs, pastList, printSlip, liveLine, receiptStart1, receiptStart2 } from './night/receipt.js';


const $ = (id) => document.getElementById(id);
const n = (v) => Number(v || 0).toLocaleString('en-GB');
const sats = (v) => `${n(v)} sats`;

let key = null;
try { key = localStorage.getItem('nutpub-admin'); } catch {}
async function api(method, path, body) {
  const r = await fetch(path, {
    method,
    headers: { 'X-Admin': key || '', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.detail || data.error || r.statusText), { status: r.status });
  return data;
}

try { await api('GET', '/api/admin/drinks'); } catch (e) {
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
const bar = await openWallet(health.mint.url, 'nutpub-bar');
// ---- The artist's key, the 12 words, the bar's key (night/keys.js)
keysStart();

// ---- Money on the page: sats first, or £ / $ / € at today's rate (the same switch and memory as the gig page's).
const SYMBOL = { gbp: '£', usd: '$', eur: '€' };
let unit = 'btc';
try { unit = localStorage.getItem('nutpub-unit') || 'btc'; } catch {}
let rate = null;
const fiatOn = () => !!rate?.[unit] && !!SYMBOL[unit];
const fig = (v) => (fiatOn() ? money(v, rate[unit], SYMBOL[unit]) : n(v));
// Card money is pounds (session 62b): as sats at today's rate when the page shows £, $ or €; beside the sats in ₿.
const gbp = (p) => `${p < 0 ? "−" : ""}£${(Math.abs(p) / 100).toFixed(2)}`; // session 83: −£1.30, never £-1.30 (Stripe keeps its fee on a refund)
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
let state = { waiting: [], drinks: [], lastOrdersAt: null, pubkey: null };
let settled = false;
let sums = null; // what paint() draws
const afterLastOrders = () => state.lastOrdersAt && Date.now() / 1000 > state.lastOrdersAt + 5;
// Drinks nobody poured, waiting under the bar's key once last orders has gone: the artist's to collect (session 40).
const lateWaiting = () => (afterLastOrders() ? state.waiting.filter((p) => p.kind === 'drink' && p.pubkey !== state.pubkey).reduce((t, p) => t + p.sats, 0) : 0);
const shortDay = (d) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/London' }) : '');
async function refresh() {
  const [takings, locked, drinks] = await Promise.all([
    api('GET', '/api/admin/takings'), api('GET', '/api/admin/locked'), api('GET', '/api/admin/drinks'),
  ]);
  info = await fetch('/api/show').then((r) => r.json());
  const pubkey = await artistKeyHere(locked.pubkey);
  state = { waiting: locked.waiting, drinks, lastOrdersAt: locked.lastOrdersAt, pubkey };
  if (!settled) { settled = true; await settleWords().catch(() => {}); } // once a visit: the words on record, forgotten once checked
  await drawLock();
  const { show } = info;
  const all = (k) => (takings.locked[k]?.waiting || 0) + (takings.locked[k]?.collected || 0);
  const count = (k) => takings.locked[k]?.count || 0;
  const name = show.artist || 'The artist';
  $('gig-line').textContent = [name, shortDay(show.date), (show.venue || '').split(',')[0].trim()].filter(Boolean).join(' · ');

  // Drinks: poured (the bar's), or after last orders the artist's (collected, or still waiting).
  // Card drinks (session 83) have no sats: the money is in the card ticket; those poured are on the Card money box.
  const satsDrinks = drinks.filter((d) => !d.card);
  const toArtist = satsDrinks.filter((d) => d.collected_by === 'artist');
  const unpouredLate = afterLastOrders() ? satsDrinks.filter((d) => !d.poured) : [];
  const poured = drinks.filter((d) => d.poured && d.collected_by !== 'artist');
  const drinkSum = [...toArtist, ...unpouredLate].reduce((s, d) => s + d.sats, 0);
  const drinkOn = show.drink?.mode === 'artist' || drinks.length > 0;
  const zaps = takings.nutzaps?.count || 0;
  const came = all('ticket') + all('tip') + all('piece') + all('replay') + drinkSum;
  sums = {
    tickets: all('ticket'), ticketsN: count('ticket'), tips: all('tip'), tipsN: count('tip'), zaps, home: all('piece'), replay: all('replay'), replayN: count('replay'), replayOn: takings.replay,
    drinks: drinkSum, drinksN: toArtist.length + unpouredLate.length, drinkOn, came,
    late: lateWaiting(), // unpoured after last orders, still locked to the bar's key: Move takes them by the refund path
    feePercent: takings.feePercent ?? 5,
    waiting: locked.totals.here.sats, held: await artist.balance(), stream: show.stream?.mode,
    // Anything still to move, wherever it's locked (another browser too); drinks locked to the bar are the bar's.
    left: locked.waiting.filter((p) => p.kind !== 'drink' || p.pubkey === pubkey).reduce((t, p) => t + p.sats, 0),
    upfront: takings.upfront?.sats || 0, // a free stream, paid before the gig from the artist's own wallet (session 35)
    over: !!takings.over, homeN: count('piece'), sold: takings.sold || {}, poured: poured.length, drinksAll: drinks.length,
    card: takings.card?.count || takings.card?.tickets ? takings.card : null, // card tips tonight, in pence (session 62b): in the top figure, not the Bitcoin card
    lightning: takings.lightning || '', // the artist's Lightning address, on real sats only (session 72): Send to my Lightning wallet
  };
  paint();
  drawCard(takings.card);

  // The bar's card (hidden): its drinks, Pour and its key, as before.
  $('drinks').replaceChildren(...drinks.map((d) => {
    const row = document.createElement('div');
    row.className = 'line';
    const what = document.createElement('span');
    what.textContent = `Drink ${d.id}`;
    const right = document.createElement('span');
    if (d.collected_by === 'artist') { right.className = 'muted'; right.textContent = `Not poured · went to ${name}`; }
    else if (d.poured) {
      right.append(d.card ? 'Poured · by card ' : `Poured · ${n(d.sats)} `);
      right.append(pourButton(d, 'Pour again'));
    } else if (d.refunded) { right.className = 'muted'; right.textContent = 'Refunded · don’t pour'; }
    else right.append(pourButton(d, 'Pour'));
    row.append(what, right);
    return row;
  }));
  if (!drinks.length) $('drinks').replaceChildren(Object.assign(document.createElement('p'), { className: 'note', textContent: 'No drinks yet: each ticket with the free drink adds one here.' }));
  $('v-bar-total').textContent = sats(poured.reduce((s, d) => s + (d.sats || 0), 0));
  const ticket = show.ticket.price || 0;
  const drink = show.drink.mode === 'artist' ? show.drink.price || 0 : 0;
  $('w-ticket').textContent = `A ticket · ${n(ticket + drink)}`;
  $('w-ticket-text').textContent = drink
    ? `${n(ticket)} locked to ${name}'s key, ${n(drink)} locked to the bar's key for the first drink.`
    : `${n(ticket)} locked to ${name}'s key. The free drink is off.`;
  $('bar-held').textContent = `Collected into this browser: ${sats(await bar.balance())}`;
  import('./artist-nostr.js').then(({ nutzapsOn }) => nutzapsOn(api, pubkey)).catch(() => {}); // Nutzaps always on
  await keyLine('bar-key', bar, info.barKey, 'The bar', '/api/admin/bar-key');
}

// The figures, in sats or the chosen money. The big number is what's the artist's: the 5% isn't taken yet (it needs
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
  $('v-tips').textContent = fig(s.tips);
  $('s-tips').textContent = `${n(s.tipsN)} tip${s.tipsN === 1 ? '' : 's'}${s.zaps ? ` · ${n(s.zaps)} Nutzap${s.zaps === 1 ? '' : 's'}` : ''}`;
  $('v-home').textContent = fig(s.home);
  $('s-home').textContent = s.stream === 'ticket' ? 'Watch online' : s.stream === 'free' ? 'Free to watch' : 'Pay as you watch';
  // Replays (session 34): their own tile, once the gig has a replay or replay sats came in.
  $('t-replay').hidden = !s.replay && !s.replayOn;
  $('v-replay').textContent = fig(s.replay);
  const fans = s.replayN ? `${n(s.replayN)} fan${s.replayN === 1 ? '' : 's'} · ` : ''; // one payment each (session 35)
  $('s-replay').textContent = fans + (s.replayOn?.state === 'on' ? `${n(s.replayOn.days)} day${s.replayOn.days === 1 ? '' : 's'} left`
    : s.replayOn?.state === 'deleted' ? 'Recording deleted' : 'Replay over');
  $('t-drinks').classList.toggle('later', !s.drinkOn);
  $('v-drinks').textContent = s.drinkOn ? fig(s.drinks) : '—';
  $('s-drinks').textContent = s.drinkOn ? `${n(s.drinksN)} not poured by last orders` : 'With the first drink';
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
  if (!view) { $('big').hidden = false; $('unit').hidden = false; }
  if (view) drawWrap(view, s);
  $('in-wallet').hidden = !allMoved || !!view;
  if (done) $('key-warn').hidden = true; // nothing left behind in another browser: no warning
  $('btc-done').hidden = !done;
  $('btc-done-word').textContent = allMoved ? 'In your wallet' : 'Nothing came in';
  $('tiles').hidden = done;
  $('move-row').hidden = done;
  $('done-counts').hidden = !allMoved;
  $('done-counts').textContent = [s.ticketsN && `${n(s.ticketsN)} ticket${s.ticketsN === 1 ? '' : 's'}`, s.tipsN && `${n(s.tipsN)} tip${s.tipsN === 1 ? '' : 's'}`,
    s.home && 'watching from home', s.replay && 'replays', s.drinksN && `${n(s.drinksN)} unpoured drink${s.drinksN === 1 ? '' : 's'}`].filter(Boolean).join(' · ');
  const last = lastMoved();
  $('done-moved').hidden = !allMoved;
  $('done-moved').textContent = last?.amount ? `${last.to ? 'Sent' : 'Moved'} ${n(last.amount)} sats${last.to ? ` to ${last.to}` : ''}${last.fee ? ` · ${last.to ? 'Lightning’s fee' : 'the mint kept'} ${n(last.fee)}` : ''}` : 'Moved to your own wallet.';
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

function pourButton(d, label) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'btn quiet pour-btn';
  b.textContent = label;
  b.onclick = () => pour(d.id);
  return b;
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
    const out = await api('POST', '/api/admin/next-gig', { moved: lastMoved() });
    try { localStorage.removeItem(MOVED); } catch {}
    const wrapped = !$('wrap').hidden;
    await pastGigs();
    if (wrapped) finishedLine = pastList[0] || null;
    await refresh();
    // On a stage the gig ticks off the setlist, and the next one is ready there.
    // Rajesh 14 Nov: "Done. Open 1 · Plan your gig: Frankie Peroni's gig is waiting."
    const link = (href, textContent) => Object.assign(document.createElement('a'), { href, textContent });
    const list = out?.setlist;
    const next = list && !list.done.includes(list.at) && { longy: 'Longy\u2019s gig', frankie: 'Frankie Peroni\u2019s gig', pickle: 'Longy at The Fickle Pickle', yours: 'the venue night' }[list.at];
    finishedNext = list?.only ? null
      : next ? ['Done. Open ', link('/setup', '1 · Plan your gig'), `: ${next[0].toUpperCase()}${next.slice(1)} is waiting.`]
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

export { artist, api, $, refresh, state, key, health, sats, afterLastOrders, lateWaiting, bar, sums, n, info, shortDay, gbp, finishedLine, onSetlist, judgePage, finishedNext, byCard };
