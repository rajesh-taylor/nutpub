// Takings: the till receipt (on screen, Save receipt, a past gig's Receipt) and Past gigs.
import { ask, tell, whyNot } from '../ask.js';
import { sums, info, shortDay, n, sats, gbp, health, $, finishedLine, onSetlist, judgePage, finishedNext, api, byCard, refresh } from '../night.js';
import { lastMoved, showKept } from './move.js';

// ---- The till receipt (Ending 2): one slip for the screen, Save receipt and a past gig's Receipt. Always in sats.
const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls || '', textContent: text ?? '' });
const ln = (what, v, cls = '', muted = false) => {
  const d = el('div', `ln ${cls}`);
  d.append(el('span', '', what), el('span', muted ? 'm' : '', v));
  return d;
};
// The gig as Takings sees it now, in the shape of a past gig's line (closing.js, keepGigLine).
function liveLine() {
  const s = sums;
  const { show } = info;
  return { artist: show.artist, date: show.date, venue: (show.venue || '').split(',')[0].trim(),
    // Tickets by card (session 80) go on the card lines, so these count the sats ones.
    tickets: { room: (s.sold.room?.count || 0) - (s.sold.room?.card || 0), home: (s.sold.home?.count || 0) - (s.sold.home?.card || 0), inside: s.sold.room?.inside || 0, sats: s.tickets, roomSats: s.sold.room?.sats ?? null, ...(s.free ? { free: true } : {}) },
    tips: s.tips, tipsN: s.tipsN, home: s.home, replay: s.replay, drinks: s.drinks, drinksN: s.drinksN, poured: s.poured, drinksAll: s.drinksAll,
    sats: s.came, feePercent: s.feePercent, upfront: s.upfront, moved: lastMoved() || true, ...(s.card ? { card: s.card } : {}) };
}
function slip(g, { folded = false } = {}) {
  const out = [el('p', 'mark', 'THE NUTPUB')];
  if (g.artist) out.push(el('p', '', folded ? [g.artist, shortDay(g.date)].filter(Boolean).join(' · ') : g.artist));
  if (!folded) out.push(el('p', '', [shortDay(g.date), g.venue || g.page].filter(Boolean).join(' · ')));
  out.push(el('div', 'rule'));
  const t = g.tickets || {};
  // A free gig (wn15): who took a ticket and who came, and no money lines where there was no money.
  if (t.free && !g.sats && !g.card) {
    out.push(ln(`${n(t.room)} × free ticket`, ''), ln('Came in', `${n(t.inside || 0)} of ${n(t.room)}`, '', true), el('div', 'rule'), el('p', '', 'Thank you for sharing the night with us.'));
    return out;
  }
  if (!folded) {
    const room = t.room || 0, home = t.home || 0;
    if (room) out.push(ln(`${n(room)} × venue ticket`, t.roomSats == null ? (home ? '' : n(t.sats)) : n(t.roomSats)));
    if (room) out.push(ln('Let in at the door', `${n(t.inside || 0)} of ${n(room)}`, '', true));
    if (home) out.push(ln(`${n(home)} × online ticket`, t.roomSats == null ? (room ? '' : n(t.sats)) : n((t.sats || 0) - t.roomSats)));
    if (!room && !home && t.sats) out.push(ln('Tickets', n(t.sats)));
    if (g.home) out.push(ln('Watching online', n(g.home)));
    if (g.replay) out.push(ln('Replays', n(g.replay)));
    if (g.tips) out.push(ln(g.tipsN ? `${n(g.tipsN)} × tip` : 'Tips', n(g.tips)));
    if (g.drinksAll || g.poured) out.push(ln('Free first drink', g.drinksAll ? `${n(g.poured || 0)} of ${n(g.drinksAll)} poured` : `${n(g.poured)} poured`, '', true));
    if (g.drinks) out.push(ln(g.drinksN ? `${n(g.drinksN)} × unpoured drink` : 'Unpoured drinks', n(g.drinks)));
    out.push(el('div', 'rule'));
  }
  out.push(ln('YOURS', sats(g.sats), 'tot'));
  // The NutPub's fee on every receipt, folded too (Rajesh 15 Nov: after Finish gig it was missing).
  const pct = g.feePercent ?? 10;
  out.push(ln(`The NutPub's ${pct}%`, `(${n(Math.round(((g.sats || 0) * pct) / 100))})`));
  out.push(el('p', 'small', 'not taken on the test mint'));
  // Card tips (session 62b): pounds, through the artist's own Stripe; the fee there is Stripe's application fee.
  const c = g.card;
  if (c?.count || c?.tickets) {
    out.push(el('div', 'rule'));
    if (folded) out.push(ln('By card', gbp(c.pence)));
    else {
      if (c.count) out.push(ln(`${n(c.count)} × card tip`, gbp(c.tipPence ?? c.pence)));
      if (c.tickets) out.push(ln(`${n(c.tickets)} × ticket by card`, gbp(c.ticketPence))); // session 80
      if (c.refunds) out.push(ln(`${n(c.refunds)} × refunded in Stripe`, `(${gbp(c.refundPence)})`)); // session 81
    }
    if (!folded) {
      if (c.stripeFee != null) out.push(ln('Stripe’s fee', `(${gbp(c.stripeFee)})`));
      out.push(ln(`The NutPub's ${pct}%`, `(${gbp(c.nutpub || 0)})`));
      if (c.net != null) out.push(ln('Stripe pays you', gbp(c.net)));
      // Card drinks poured (session 83): in the tickets' pounds; the artist settles them with the venue.
      if (c.poured) out.push(ln(`${n(c.poured)} card drink${c.poured === 1 ? '' : 's'} poured: pay the bar`, gbp(c.barPence)));
    }
    out.push(el('p', 'small', 'through your own Stripe, test mode'));
  }
  // A free stream's cost, paid up front (session 35): the artist's own money, so not in YOURS or the fee.
  if (g.upfront) {
    out.push(ln('Free stream, paid before the gig', `(${n(g.upfront)})`));
    if (!folded) out.push(el('p', 'small', 'from your own wallet, to the NutPub'));
  }
  out.push(el('div', 'rule'));
  const m = g.moved;
  if (m?.amount) {
    out.push(ln('Moved to your own wallet', n(m.amount)));
    if (!folded && m.fee) out.push(ln('Mint fees', n(m.fee)));
  } else if (m) out.push(ln('Moved to your own wallet', '✓'));
  out.push(el('div', 'rule'));
  if (folded) out.push(el('p', '', 'Thank you for sharing the night with us.'));
  else if (health.mint?.test !== false) out.push(el('p', 'test', '*** TEST SATS. NO REAL MONEY. ***'));
  return out;
}
function printSlip(g) {
  $('r-slip').replaceChildren(...slip(g));
  print();
}
// Gig 3's thank-you (Rajesh 20 Nov), its cockney glossed for judges abroad; then the Pub Board (21 Nov).
function thanks() {
  const p = el('p', 'wrap-thanks', 'That’s all three gigs. Cheers, me old ');
  const china = Object.assign(document.createElement('abbr'), { textContent: 'china', tabIndex: 0 });
  china.dataset.means = 'Mate: Cockney rhyming slang, china plate';
  p.append(china,
    '! 🍻 Before you go, read the Pub Board: AI agents buy tickets here too.');
  return p;
}
function drawWrap(view, s) {
  const fin = view === 'finished';
  $('wrap-tag').textContent = fin ? 'Finished' : 'In your wallet';
  $('slip').replaceChildren(...slip(fin ? finishedLine : liveLine(), { folded: fin }));
  $('stamp').hidden = !fin || !!(finishedLine.tickets?.free && !finishedLine.sats && !finishedLine.card); // a free gig: nothing to pay out
  $('slip').classList.toggle('folded', fin);
  $('wrap-acts').hidden = fin;
  $('wrap-after').hidden = !fin;
  $('wrap-finish').hidden = !s.over;
  $('wrap-finish-note').textContent = s.over ? (onSetlist?.only ? 'Done with this gig? The receipt stays under Past gigs.' : onSetlist ? 'Done with this gig? It ticks off your setlist. The receipt stays under Past gigs.' : 'Done with this gig? Plan gig opens for the next one. The receipt stays under Past gigs.') : 'Finish gig comes once the night’s over: End night on Show Time.';
  if (fin) {
    // Judges get one way on (Rajesh 15 Nov): back to the three gig cards.
    // Gig 3 is the last (Rajesh 20 Nov): a thank-you, and the Pub Menu for more.
    const last = onSetlist?.at === 'pickle';
    $('wrap-after').replaceChildren(...(onSetlist?.only
      ? (last ? [thanks(), Object.assign(el('a', 'btn primary judges-on', 'Read the board →'), { href: judgePage.replace(/\/demo$/, '/board') })]
        : [Object.assign(el('a', 'btn primary judges-on', 'Judges: on to the next gig →'), { href: judgePage })])
      : [Object.assign(el('p', 'wrap-next'), {})]));
    if (!onSetlist?.only) $('wrap-after').firstChild.append(...(finishedNext || []));
  }
}
// ---- Past gigs: one line each, with Receipt (printed: the phone's own Save as PDF) and Delete (asks first).
const gigWhen = (g) => [shortDay(g.date), g.venue || g.page].filter(Boolean).join(' · ');
const gigSum = (g) => (g.tickets?.free && !g.sats && !g.card ? `${n(g.tickets.room)} free ticket${g.tickets.room === 1 ? '' : 's'} · ${n(g.tickets.inside || 0)} came in` : sats(g.sats) + byCard(g)); // wn15
let pastList = [];
// ---- Your recordings: Stream's copy of each broadcast. Download asks Stream for an MP4 (made once, a few minutes for
// a long set: the button counts the percent), then opens the signed link; Delete asks first.
const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/London' });
async function recordings() {
  const list = await api('GET', '/api/admin/recordings').catch(() => null);
  if (!Array.isArray(list)) { $('recs').hidden = true; return; } // Stream not set up here
  $('recs-list').replaceChildren(...(list.length ? list.map((v) => {
    const row = el('div', 'past-row');
    const p = el('p');
    p.append(`${day(v.created)} · ${v.minutes} min`, document.createElement('br'),
      el('span', '', v.recording ? 'Recording now' : `Recorded live · gone ${day(v.gone)}`));
    const acts = el('span', 'acts');
    const get = Object.assign(el('button', 'btn quiet', 'Download'), { type: 'button', disabled: v.recording });
    const del = Object.assign(el('button', 'btn quiet del', 'Delete'), { type: 'button', disabled: v.recording });
    get.onclick = () => fetchMp4(v, get);
    del.onclick = async () => {
      if (!(await ask({ title: `Delete the recording from ${day(v.created)}?`, text: 'It can’t be brought back.', yes: 'Delete it', no: 'Keep it' }))) return;
      del.disabled = get.disabled = true;
      await api('POST', `/api/admin/recordings/${v.uid}/delete`).catch((e) => tell('Not deleted', e.message));
      recordings();
    };
    acts.append(get, del);
    row.append(p, acts);
    return row;
  }) : [el('p', 'none', 'None yet: go live from your streaming app and the set is recorded here.')]));
}
async function fetchMp4(v, btn) {
  btn.disabled = true;
  for (let i = 0; i < 200; i += 1) { // up to about 10 minutes
    let r;
    try { r = await api('POST', `/api/admin/recordings/${v.uid}/download`); } catch (e) { btn.textContent = 'Download'; btn.disabled = false; tell('Not downloaded', e.message); return; }
    if (r.status === 'ready' && r.url) { btn.textContent = 'Download'; btn.disabled = false; location.href = r.url; return; }
    btn.textContent = `Preparing ${r.percent || 0}%`;
    await new Promise((ok) => setTimeout(ok, 3000));
  }
  btn.textContent = 'Download';
  btn.disabled = false;
}
async function pastGigs() {
  const gigs = await api('GET', '/api/admin/gigs');
  pastList = gigs;
  $('past').hidden = !gigs.length;
  $('past-list').replaceChildren(...gigs.map((g) => {
    const row = document.createElement('div');
    row.className = 'past-row';
    const p = document.createElement('p');
    p.append(gigWhen(g), document.createElement('br'), Object.assign(document.createElement('span'), { textContent: gigSum(g) }));
    const acts = document.createElement('span');
    acts.className = 'acts';
    const rec = Object.assign(document.createElement('button'), { type: 'button', className: 'btn quiet', textContent: 'Receipt' });
    rec.onclick = () => receipt(g);
    const del = Object.assign(document.createElement('button'), { type: 'button', className: 'btn quiet del', textContent: 'Delete' });
    del.onclick = () => askDelete(g);
    acts.append(rec, del);
    row.append(p, acts);
    return row;
  }));
}
const receipt = (g) => printSlip(g);
let deleting = null;
function askDelete(g) {
  deleting = g;
  $('del-h').textContent = `Delete ${shortDay(g.date) || 'this gig'}?`;
  $('del-what').textContent = [g.venue || g.page, gigSum(g)].filter(Boolean).join(' · ');
  $('del-sheet').showModal();
}
// Card money (session 62): only once the artist has connected Stripe in Cellar; otherwise the box stays "Card · soon".
// Stripe's own figures: what fans tipped, Stripe's fee, the NutPub's fee and what Stripe pays the artist.
function drawCard(card) {
  if (!card) return;
  const box = document.querySelector('.card-box');
  const make = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls || '', textContent: text ?? '' });
  box.classList.add('on');
  $('card-h').textContent = 'Card money';
  const body = [];
  if (!card.count && !card.tickets) body.push(make('p', 'note card-none', 'No card tips yet tonight. Fans see By card next to the sats tips.'));
  else {
    const dl = make('dl', 'card-sums');
    const line = (k, v, cls) => dl.append(make('dt', cls, k), make('dd', cls, v));
    // Session 63 (Rajesh 26 Nov): two lines, as the Bitcoin card; Stripe's fee and the NutPub's fee are on the receipt.
    // Session 80: tickets by card on a line of their own.
    if (card.count) line(`${card.count} card tip${card.count === 1 ? '' : 's'}`, gbp(card.tipPence ?? card.pence));
    if (card.tickets) line(`${card.tickets} ticket${card.tickets === 1 ? '' : 's'} by card${card.drinks === card.tickets ? `, a drink in ${card.tickets === 1 ? 'it' : 'each'}` : ''}`, gbp(card.ticketPence));
    // Session 81: refunds the artist gave in Stripe, taken off (Stripe's fee stays Stripe's; the NutPub's fee comes back).
    if (card.refunds) line(`${card.refunds} refund${card.refunds === 1 ? '' : 's'}`, `−${gbp(card.refundPence)}`);
    line('Stripe pays you', card.net == null ? 'Stripe is still working it out' : gbp(card.net), 'total');
    // Session 83: card drinks poured are the bar's; the artist pays the venue under their own deal.
    if (card.poured) line(`${card.poured} card drink${card.poured === 1 ? '' : 's'} poured: pay the bar`, gbp(card.barPence), 'total');
    body.push(dl);
  }
  // The demo account (judges' gigs) is the NutPub's, not the judge's: no Open my Stripe, a plain tag instead.
  const open = card.demo ? make('span', 'small', 'Demo Stripe account · test mode') : make('a', 'btn quiet', 'Open my Stripe ↗');
  if (!card.demo) Object.assign(open, { href: 'https://dashboard.stripe.com/test/dashboard', target: '_blank', rel: 'noopener' });
  // Rajesh 25 Nov: Open my Stripe takes the badge's place, top right, so the box is shorter.
  const badge = box.querySelector('.box-head img');
  if (badge) badge.replaceWith(open); else box.querySelector('.box-head a.btn')?.replaceWith(open);
  body.push(make('p', 'note card-note', 'Stripe pays it into your bank on its own schedule. The NutPub never holds it.'));
  box.querySelectorAll('.card-body, .stripe-room, .card-box > p.note').forEach((x) => x.remove());
  const wrap = make('div', 'card-body');
  wrap.append(...body);
  box.append(wrap);
}

// Run by the main file where this code was, so everything happens in the same order as before.
export async function receiptStart1() {
  recordings();
  $('del-keep').onclick = () => $('del-sheet').close();
  $('del-receipt').onclick = () => deleting && receipt(deleting);
  $('del-go').onclick = async () => {
    if (!deleting) return;
    const { id } = deleting;
    const no = await api('POST', '/api/admin/gigs/delete', { id }).then(() => null, (e) => (e.status === 404 ? null : e)); // 404: gone already, from another tab
    $('del-sheet').close();
    deleting = null;
    if (no) tell('Not deleted', whyNot(no));
    else pastGigs().catch(() => {});
  };
  showKept();
  await pastGigs().catch(() => {});
}

// Run by the main file where this code was, so everything happens in the same order as before.
export async function receiptStart2() {
  await refresh();
  setInterval(() => { if (!document.hidden) refresh().catch(() => {}); }, 60_000); // each refresh is 4 requests
}

export { day, drawCard, drawWrap, pastGigs, pastList, printSlip, liveLine };
