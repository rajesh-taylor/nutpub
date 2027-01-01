// Add sats (session as01b; drawn in as01): on the player itself on a laptop or a tablet, two halves, how much and the NutPub's QR, and
// the show goes on behind it. A phone's picture is too small for that: two buttons on it, and the whole card in the Wallet tab. The page
// gives it everything (watch.js), so a real browser can try it over the tests' mint (scripts/two-tabs.js). The sums and which invoice
// is on show: client/topping.js. Looks: public/watch.css.
import { qrArt } from '../qr-art.js';
import { invoices, stepOf } from '../topping.js';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null)); return e; };
const n = (x) => Math.round(x).toLocaleString('en-GB');
const ICONS = {
  copy: '<rect x="8.5" y="8.5" width="12" height="12" rx="3"/><path d="M15.5 5.2A2.7 2.7 0 0 0 12.8 3.5H6.2A2.7 2.7 0 0 0 3.5 6.2v6.6a2.7 2.7 0 0 0 1.7 2.5"/>',
  paste: '<path d="M12 3.5v11"/><path d="m7.5 10.2 4.5 4.5 4.5-4.5"/><path d="M3.5 14.5v3.3a2.7 2.7 0 0 0 2.7 2.7h11.6a2.7 2.7 0 0 0 2.7-2.7v-3.3"/>',
  done: '<path d="m5 12.8 4.6 4.7L19 7.5"/>',
  qr: '<rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><path d="M14.5 14.5h2v2h-2zM19 14.5v2M14.5 19.5h2.500M20.5 19v1.5"/>',
};
const icon = (i) => { const s = el('span', { className: 'way-i' }); s.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[i]}</svg>`; return s; };
// Why pasted sats didn't land: what happened, or what to do.
export const PASTE = { none: 'No sats in that. Copy them again.', mint: 'Those are another mint’s sats. They can’t be used here.', locked: 'Those sats are locked to somebody else.', spent: 'Those sats have been used already.', signal: 'No signal. Paste them again.', bad: 'That didn’t work. Paste them again.' };
export const NO_SIGNAL = 'No signal. Trying again…';
export const TOO_MUCH = 'Too much at once. Try less.';
const offWhy = (e) => (e && !/fetch|network|load failed|timed? ?out|abort|connection|mint said 5/i.test(`${e.name} ${e.message}`) ? TOO_MUCH : NO_SIGNAL); // the mint's own no, or nobody there

// The NutPub's QR on the ticket's paper, on the player and on the ticket page (ticketpage/bitcoin.js): it stands still, and only turns
// when there's another invoice to show. turn(): another amount was pressed, so the one on show, or turning in, is never uncovered or opened
// under it. put(null): no signal.
export function paperOf({ eye, onclick = () => {} }) {
  const code = el('span', { className: 'ad-code' });
  const paper = el('a', { className: 'ad-paper', ariaLabel: 'Open my wallet', onclick }, code,
    el('span', { className: 'ad-under' }, el('span', {}, 'Scan with ', el('span', { className: 'wide', textContent: 'your ' }), 'Bitcoin wallet'), el('span', { className: 'ad-sign' }, 'THE NUTPU', el('i', { textContent: '₿' }))));
  let on = ''; let t = 0;
  const turn = () => { clearTimeout(t); paper.removeAttribute('href'); paper.classList.add('turning'); };
  return { paper, turn, put(request) {
    if (!request) { on = ''; turn(); return; }
    const draw = () => { code.innerHTML = qrArt(`LIGHTNING:${request.toUpperCase()}`, { eye, peanut: true, level: 'M', quiet: 2 }); paper.classList.remove('turning'); };
    turn(); paper.href = `lightning:${request}`;
    if (on && on !== request) t = setTimeout(draw, 380); else draw();
    on = request;
  } };
}

// player, under: where it opens. wallet: topup, topupDone, paste. minutes: watching is paid for by the minute (else only tips are).
// rate(): "150 sats a minute". cost(): a minute, the mint's charge in it. fees(): is there one. toEnd(): minutes. cash(sats): "£0.58",
// or ''. minutes(): watching is paid for by the minute, just now. most(): never more than this for minutes (what's left to the whole
// show's price, ww01). left(): minutes in the wallet while it's low, or null. test: the test mint pays its own invoices, so its sats go in on a press
// and the invoice on show is only that. phone(): this screen is a phone's. inTab(): the Wallet tab, out of full screen.
// landed(sats, held): they're in the wallet. moved(): it opened, or shut.
export function adder({ player, under, eye, wallet, minutes: byMinute, most = () => Infinity, rate, cost, fees, toEnd, cash, left, test, mint, phone, inTab, landed, moved = () => {}, paste: paste_ = (text) => wallet.paste(text) }) {
  let minutes = byMinute(); let S = stepOf(minutes); let need = 0; // need: sats for one thing, the replay, whatever the night costs a minute
  const TIPS = 5000;
  let box = null; let keep = null; let done = null; let held = false; let kind = 'end'; let custom = S.first; let end = 0; let request = ''; let onShow = ''; let said = null; let adding = false;
  let handed = false; let going = 0; // the invoice on show was opened in a wallet, or copied; sats on their way in, Add sats closed or not
  const units = () => (kind === 'custom' ? custom : minutes ? end : need || TIPS);
  const worth = () => (minutes ? Math.min(units() * cost(), Math.max(1, most())) : units());
  // One figure for what's shown, its invoice and what a press puts in (fz01a): worked out on a press, and again when what a minute costs is
  // known better than when this opened (the page has heard the stream is live, the mint's charge has come).
  let sum = 0; let by = 0; let redraw = null;
  const figure = () => { by = cost(); sum = worth(); return sum; };
  const leftWords = (m) => (m < 1 ? 'Under a minute left' : `About ${m} minute${m === 1 ? '' : 's'} left`);
  const why = () => (minutes ? (left() != null ? leftWords(left()) : rate()) : 'Add sats to tip');
  // The test mint's own, asked for past the wallet: only to be looked at.
  const forShow = { topupDone: async () => false, topup: async (amount) => {
    const r = await fetch(`${mint}/v1/mint/quote/bolt11`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ amount, unit: 'sat' }), signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`mint said ${r.status}`);
    const q = await r.json(); return { id: q.quote, request: q.request, until: Date.now() + 9 * 60_000 };
  } };
  const poke = () => { if (!document.hidden) keep?.poke(); }; // back from the wallet app
  function watching(show) {
    request = '';
    keep = invoices({ wallet: test ? forShow : wallet, landed: (s) => arrive(s), show: (x, e) => { request = x ? x.request : ''; onShow = x?.id || ''; show(x, e); } });
    keep.ask(sum);
    document.addEventListener('visibilitychange', poke); addEventListener('focus', poke);
  }
  // Closed: whoever scanned it may have paid a moment ago, so the mint is asked before anybody's told they've finished (finished.js), and
  // a few times when it's known to be in their wallet. One that lands later still does, and takes the thanks away by itself.
  const during = async (job) => { going += 1; try { return await job; } finally { going -= 1; moved(); } };
  const late = async (id, times) => { for (let i = 1; !(await wallet.topupDone(id).catch(() => false)) && i < times; i += 1) await new Promise((r) => setTimeout(r, 2000)); };
  function shut(sats = 0) {
    if (!box) return;
    if (!sats && onShow && !test) during(late(onShow, handed ? 4 : 1));
    handed = false;
    keep?.close(); keep = null;
    document.removeEventListener('visibilitychange', poke); removeEventListener('focus', poke);
    const b = box; box = null; held = false; adding = false; redraw = null;
    if (!sats || !b.classList.contains('adds') || !b.classList.contains('on-film')) b.remove();
    else { b.classList.add('opening'); b.inert = true; setTimeout(() => b.remove(), 750); } // the two halves open like doors, and the film's behind them
    document.body.classList.remove('asking');
    const ok = done; done = null;
    moved();
    ok?.(sats);
  }
  function arrive(sats) {
    if (!box) return;
    const was = held;
    shut(sats);
    landed(sats, was);
  }
  const shutKey = (cls, textContent) => el('button', { type: 'button', className: cls, textContent, ariaLabel: 'Close', onclick: () => shut() });
  // On the test mint: one press, and they're in. Pressed again after No signal: the same invoice, which may be paid already, never a second (fz01a).
  async function testSats(b) {
    if (adding) return;
    adding = true;
    const sats = sum; const mine = box; const was = [...b.childNodes];
    b.disabled = true; b.replaceChildren(el('b', { textContent: 'Adding…' }));
    let ok = false;
    await during((async () => { const { id } = await wallet.topup(sats, { again: true }); for (let i = 0; i < 40 && !ok; i += 1) { ok = await wallet.topupDone(id); if (!ok) await new Promise((r) => setTimeout(r, 750)); } })().catch(() => {}));
    if (box !== mine) return; // shut meanwhile: the wallet has them all the same
    adding = false; b.disabled = false;
    if (ok) return arrive(sats);
    b.replaceChildren(el('b', { textContent: 'No signal. Press again.' })); setTimeout(() => b.isConnected && !adding && b.replaceChildren(...was), 4000);
  }

  // What's bought: the number, its minus and plus when it's Custom, and the two keys.
  function amountPart(changed) {
    const less = el('button', { type: 'button', textContent: '−', ariaLabel: 'Less' }); const more = el('button', { type: 'button', textContent: '+', ariaLabel: 'More' });
    const num = el('b'); const sub = el('span', { className: 'ad-worth' });
    const read = el('div', { className: 'ad-read', role: 'status' }, el('span', { className: 'ad-num' }, el('i', { textContent: 'Add' }), num, el('i', { textContent: minutes ? 'minutes' : 'sats' })), el('span', { className: 'ad-line' }, sub, el('span', { className: 'ad-step' }, less, more)));
    const key = (k, textContent) => { const b = el('button', { type: 'button', textContent, onclick: () => { kind = k; draw(); changed(); } }); b.dataset.k = k; return b; };
    const keys = el('div', { className: 'ad-keys', role: 'group', ariaLabel: 'How much' }, key('end', minutes ? 'To the end' : `${n(need || TIPS)} sats`), key('custom', 'Custom'));
    function draw() {
      const money = cash(figure());
      num.textContent = n(units());
      sub.replaceChildren(...(minutes ? [el('span', { textContent: `${n(sum)} sats` }), ...(fees() ? [' ', el('span', { textContent: 'with fees' })] : []), ...(money ? [el('span', { className: 'ad-cash', textContent: ` · ${money}` })] : [])] : [money]));
      read.classList.toggle('custom', kind === 'custom');
      for (const b of keys.children) b.setAttribute('aria-pressed', String(b.dataset.k === kind));
      less.disabled = custom <= S.least; more.disabled = custom >= S.most;
    }
    const step = (by) => { custom = Math.min(S.most, Math.max(S.least, custom + by)); draw(); changed(); };
    less.onclick = () => step(-S.step); more.onclick = () => step(S.step);
    draw();
    redraw = () => { draw(); changed(); };
    return { read, keys };
  }
  // Copy, and Paste sats: one press each. Paste reads what was copied; if the browser won't, or there are no sats in it, a place to paste opens there.
  function waysPart(onQr) {
    const ways = el('div', { className: 'ad-ways' });
    let t = 0;
    const words = (b, s) => el('span', {}, el('b', { textContent: b }), el('small', { textContent: s }));
    const way = (i, b, s, onclick) => el('button', { type: 'button', onclick }, icon(i), words(b, s));
    const did = (b, s) => el('p', { className: 'did', role: 'status' }, icon('done'), words(b, s));
    const show = () => { clearTimeout(t); ways.replaceChildren(way('copy', 'Copy', 'Any wallet', copy), way('paste', 'Paste sats', 'Cashu wallet', paste), ...(onQr ? [way('qr', 'QR', 'Another phone', onQr)] : [])); };
    async function copy() {
      if (!request) return;
      try { await navigator.clipboard.writeText(request); handed = true; } catch { return ways.firstElementChild.replaceWith(el('p', { className: 'did not', role: 'status' }, icon('copy'), words('Can’t copy here', 'Scan it instead'))); }
      ways.firstElementChild.replaceWith(did('Copied', 'Paste in your wallet'));
      clearTimeout(t); t = setTimeout(() => ways.querySelector('.did') && show(), 5000);
    }
    async function paste() {
      let text = '';
      try { text = await navigator.clipboard.readText(); } catch {}
      if (/cashu[AB][\w+/=-]{20}/.test(text)) land(text); else field();
    }
    async function land(text) {
      const mine = box;
      clearTimeout(t); ways.replaceChildren(el('p', { role: 'status' }, icon('paste'), words('Adding…', 'One moment')));
      const { sats, no } = await during(paste_(text).catch(() => ({ no: 'signal' })));
      if (box !== mine) return; // shut meanwhile: in the wallet, if they were good
      if (!sats) return field(PASTE[no] || PASTE.bad);
      ways.replaceChildren(did(`${n(sats)} sats`, 'Yours to spend here'));
      setTimeout(() => box === mine && arrive(sats), 1100);
    }
    function field(no = '') {
      const id = `ad-no-${Date.now()}`;
      const input = el('input', { type: 'text', placeholder: 'Paste your sats here', ariaLabel: 'Paste your sats here', autocomplete: 'off', spellcheck: false });
      input.setAttribute('aria-describedby', id);
      let wait = 0;
      input.oninput = () => { clearTimeout(wait); if (input.value.trim()) wait = setTimeout(() => land(input.value), 250); };
      ways.replaceChildren(el('div', { className: 'ad-field' }, icon('paste'), el('span', {}, input, el('small', { id, role: 'status', textContent: no })), el('button', { type: 'button', textContent: '✕', ariaLabel: 'Don’t paste', onclick: show })));
      input.focus({ preventScroll: true });
    }
    show();
    return ways;
  }

  function onFilm(words) {
    const { paper, turn, put } = paperOf({ eye, onclick: test ? (e) => { e.preventDefault(); testSats(go); } : () => { handed = true; } });
    const { read, keys } = amountPart(() => { turn(); keep.ask(sum); });
    const go = test ? el('button', { type: 'button', className: 'btn primary', onclick: () => testSats(go) }, el('b', { textContent: 'Add test sats' })) : null;
    said = el('h3', { className: 'of-why', textContent: words });
    const no = el('p', { className: 'ad-off', role: 'status' });
    box = el('section', { className: 'on-film adds', ariaLabel: 'Add sats' },
      el('div', { className: 'of-left' }, el('div', { className: 'of-words' }, said, read, keys, go), waysPart(), shutKey('of-shut', '✕')), el('div', { className: 'ad-half' }, paper, no));
    player.append(box);
    watching((x, e) => { put(x?.request); no.textContent = x ? '' : offWhy(e); });
    (go || keys.querySelector('[aria-pressed="true"]')).focus({ preventScroll: true });
  }
  // A phone's Wallet tab: Open my wallet first, and the QR behind a press, for a wallet on another phone.
  function inCard() {
    inTab();
    const { paper, turn, put } = paperOf({ eye, onclick: () => { handed = true; } });
    const { read, keys } = amountPart(() => { turn(); go.removeAttribute?.('href'); keep.ask(sum); });
    const go = test ? el('button', { type: 'button', className: 'btn primary', onclick: () => testSats(go) }, el('b', { textContent: 'Add test sats' }))
      : el('a', { className: 'btn primary', onclick: () => opening(go) }, el('b', { textContent: 'Open my wallet' }));
    said = null;
    const card = el('section', { className: 'cardbox adds', ariaLabel: 'Add sats' }, el('div', { className: 'ad-top' }, read, shutKey('linkish', 'Cancel')), keys, go, waysPart(() => card.classList.toggle('qr')), paper);
    box = card;
    under.append(card);
    watching((x, e) => { put(x?.request); if (test) return; if (x) go.href = `lightning:${x.request}`; else go.removeAttribute('href'); go.firstElementChild.textContent = x ? 'Open my wallet' : offWhy(e); });
  }
  const opening = (a) => { const b = a.querySelector('b'); const was = b.textContent; if (!a.hasAttribute('href')) return; handed = true; b.textContent = 'Opening your wallet…'; setTimeout(() => { if (b.isConnected) b.textContent = was; }, 4000); };
  // On a picture too small for the QR: why, and one press.
  function onPicture(words) {
    kind = 'end';
    const sub = el('small');
    const draw = () => { const money = cash(figure()); sub.textContent = minutes ? `${n(sum)} sats${money ? ` · ${money}` : ''}` : money; };
    draw(); redraw = () => { draw(); go.removeAttribute?.('href'); keep.ask(sum); };
    const label = el('b', { textContent: minutes ? 'To the end' : `${n(need || TIPS)} sats` });
    const go = test ? el('button', { type: 'button', className: 'btn primary', onclick: () => testSats(go) }, label, sub) : el('a', { className: 'btn primary', onclick: () => opening(go) }, label, sub);
    said = el('h3', { className: 'of-why', textContent: words });
    const other = () => { const was = held; const ok = done; done = null; shut(); done = ok; held = was; kind = 'custom'; inCard(); document.body.classList.toggle('asking', !phone()); moved(); };
    box = el('section', { className: 'on-film small', ariaLabel: 'Add sats' }, said, el('div', { className: 'os-keys' }, go, el('button', { type: 'button', className: 'btn', onclick: other }, el('b', { textContent: 'Custom' }))), shutKey('of-shut', '✕'));
    player.append(box);
    watching((x) => { if (test) return; if (x) go.href = `lightning:${x.request}`; else go.removeAttribute('href'); });
    go.focus({ preventScroll: true });
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && box) { e.stopImmediatePropagation(); e.preventDefault(); shut(); } }, true); // the card first, full screen after

  return {
    get on() { return !!box; },
    get out() { return going > 0; }, // a payment that hasn't landed yet
    // words: why it's asked, or it says so itself. hold: Play was pressed, so the film goes on when they land. The sats added, or 0: shut.
    // need: offered first, in place of the usual amount.
    open(words = '', { hold = false, need: wants = 0 } = {}) {
      if (box && !words) { shut(); return Promise.resolve(0); } // pressed again
      if (box) { held ||= hold; if (said) said.textContent = words; return new Promise((ok) => { const was = done; done = (s) => { was?.(s); ok(s); }; }); }
      need = wants; minutes = byMinute() && !need; S = stepOf(minutes);
      held = hold; kind = 'end'; custom = S.first; end = minutes ? toEnd() : 0;
      const p = new Promise((ok) => { done = ok; });
      if (!phone()) { onFilm(words || why()); document.body.classList.add('asking'); } else if (words) { onPicture(words); document.body.classList.add('asking'); } else inCard();
      moved();
      return p;
    },
    shut: () => shut(),
    // What's left has changed while it's open.
    draw() {
      if (said && box && /left$/.test(said.textContent)) said.textContent = why();
      if (box && redraw && minutes && !adding && cost() !== by) { end = toEnd(); redraw(); }
    },
  };
}
