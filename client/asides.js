// Setting tips aside for the chat (session as01c): the artist's own wallet in this browser (`nutpub-artist`, as upfront.js; never mixed
// with their takings or a fan's sats). One invoice pays for them all; then each tip is a payment of its own of 210 sats, one after
// another, locked to the artist like any tip, the mint's charge on top of it. Whatever happens half way, nothing is lost: how many are
// still to do is written down here (`nutpub-asides`), their sats are in this browser, and the next visit goes on from there.
import { openWallet } from './wallet.js';
import { payments, oneAtATime } from './paying.js';
import { invoices } from './topping.js';
import { paperOf, PASTE, NO_SIGNAL } from './viewer/adding.js';
import { artistKeyHere } from './artist-key.js';
import { GIFT } from './gift-words.js';

const NAME = 'nutpub-artist';
const PAY = '/api/admin/gifts/pay';
const PLAN = 'nutpub-asides'; // { left, of, asked: { an invoice's id: how many it's for } }
const LATE = 24 * 3600e3; // an invoice paid after its card was shut is looked for this long
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null)); return e; };
const n = (x) => Math.round(x).toLocaleString('en-GB');
const nap = (ms) => new Promise((ok) => setTimeout(ok, ms));

const read = () => { try { return { left: 0, of: 0, asked: {}, ...JSON.parse(localStorage.getItem(PLAN) || '{}') }; } catch { return { left: 0, of: 0, asked: {} }; } };
const write = (p) => { try { if (p.left || Object.keys(p.asked).length) localStorage.setItem(PLAN, JSON.stringify(p)); else localStorage.removeItem(PLAN); } catch {} };
export const waiting = () => { const p = read(); return !!(p.left || Object.keys(p.asked).length); };

// key: the artist's. set(gifts): the server's numbers. progress({ done, of, off } or null): the bar's words. say(text).
// wallet, ready, rest, tries: the tests' own.
export async function asides({ key, set, progress, say, wallet = (url) => openWallet(url, NAME), ready = () => artistKeyHere(key), rest = nap, tries: most = () => 10 }) {
  const health = await fetch('/api/health').then((r) => r.json());
  const w = await wallet(health.mint.url);
  const headers = { 'X-Admin': key };
  const pay = payments({ name: NAME, wallet: async () => w, headers: () => headers, tries: most });
  const plan = oneAtATime(NAME, 'asides'); // two tabs of the artist's: one at a time, so neither pays for the other's
  const change = (fn) => plan(async () => { const p = read(); fn(p); write(p); return p; });
  const charge = await w.charge();
  // The mint's charge goes by how many coins are in a payment. Change comes back in small ones, so now and then one is charged for
  // two or three (measured: 2 more for ten tips, 5 for twenty, 12 for fifty). A little over that is asked for; what isn't used stays in this
  // wallet, and the next ones cost that much less.
  const fees = (tips) => (tips + 2 + Math.ceil(tips / 4)) * charge;
  const cost = (tips) => tips * GIFT + fees(tips);
  const due = async (tips) => Math.max(0, cost(read().left + tips) - (await w.balance())); // what's here already goes first

  // One more, or a word on why not. Inside the plan's lock, so it's counted once.
  const one = () => plan(async () => {
    const p = read();
    if (!p.left) return { p };
    const res = await pay.pay({ what: 'aside', url: PAY, most: GIFT });
    const b = await res.json().catch(() => ({}));
    if (!res.ok) { write({ ...p, left: 0, of: 0 }); return { p: read(), no: b.detail || 'Not set aside.' }; } // the show is over, or that's the most: their sats stay in this browser for the next time
    p.left -= 1; write(p);
    return { p, gifts: b.sats ? b : null };
  });
  let going = null;
  const run = () => (going ||= (async () => {
    let tries = 0; let no = '';
    for (;;) {
      const p = read();
      if (!p.left) break;
      progress({ done: p.of - p.left, of: p.of, off: tries > 1 });
      try {
        const r = await one(); tries = 0;
        if (r.gifts) set(r.gifts);
        if (r.no) { no = r.no; break; }
      } catch (e) {
        if (!e.code && /not sufficient|insufficient|not enough/i.test(e.message)) { await change((x) => { x.left = 0; x.of = 0; }); no = 'Not enough sats for the last one.'; break; }
        tries += 1; await rest(Math.min(15_000, 1500 * tries));
      }
    }
    if (!read().left) await change((x) => { x.of = 0; });
    progress(null);
    set(await fetch('/api/admin/gifts', { headers }).then((r) => (r.ok ? r.json() : null)).catch(() => null));
    if (no) say(no);
  })().finally(() => { going = null; }));
  const start = async (tips, id = null) => {
    await change((p) => { if (id && !p.asked[id]) return; delete p.asked[id]; if (!p.left) p.of = 0; p.left += tips; p.of += tips; });
    return run();
  };
  // The last visit's: an invoice paid after the page went, and the ones still to do.
  async function goOn() {
    for (const [id, a] of Object.entries(read().asked)) {
      if (await w.topupDone(id).catch(() => false)) await start(a.tips, id); else if (Date.now() - a.at > LATE) await change((p) => { delete p.asked[id]; });
    }
    if (read().left) await run();
  }

  // The card. room: how many more there's room for. close(): shut, nothing set aside.
  function card({ room, eye, money, close }) {
    let tips = Math.min(20, room); let keep = null; let request = ''; let over = false; let adding = false;
    const test = health.mint.test;
    const less = el('button', { type: 'button', textContent: '−', ariaLabel: 'Fewer', onclick: () => step(-10) }); const more = el('button', { type: 'button', textContent: '+', ariaLabel: 'More', onclick: () => step(10) });
    const num = el('b'); const sub = el('span', { className: 'ad-worth' }); const no = el('p', { className: 'gv-why', role: 'status' });
    const shut = () => { over = true; keep?.close(); removeEventListener('focus', poke); document.removeEventListener('visibilitychange', poke); };
    const poke = () => { if (!document.hidden) keep?.poke(); };
    const landed = (count, id) => { if (over) return; shut(); progress({ done: 0, of: count }); start(count, id); };
    const go = el(test ? 'button' : 'a', { className: 'btn primary gv-open', textContent: test ? 'Add test sats' : 'Open my wallet' });
    if (test) { go.type = 'button'; go.classList.add('test'); go.onclick = testSats; }
    const { paper, turn, put } = paperOf({ eye, onclick: test ? (e) => { e.preventDefault(); testSats(); } : undefined });
    const ways = test ? null : el('p', { className: 'gv-ways' }, el('button', { type: 'button', className: 'linkish', textContent: 'Copy', onclick: copy }), el('button', { type: 'button', className: 'linkish', textContent: 'Paste sats', onclick: paste }));
    const box = el('section', { className: 'gv-card', ariaLabel: 'Set some aside' },
      el('div', { className: 'gv-left' }, el('h3', { textContent: 'Tips for the chat' }),
        el('div', { className: 'ad-read custom' }, el('span', { className: 'ad-num' }, el('i', { textContent: 'Set aside' }), num), el('span', { className: 'ad-line' }, sub, el('span', { className: 'ad-step' }, less, more))),
        el('p', { textContent: 'You, your producer or your main mod can leave them in the chat.' }), go, ways, no,
        el('button', { type: 'button', className: 'linkish', textContent: 'Not now', onclick: () => { shut(); close(); } })), paper);
    const draw = () => { num.textContent = tips; sub.replaceChildren(money(tips), ...(charge ? [el('small', { textContent: `Mint transaction fee: up to ${n(fees(tips))} sats` })] : [])); less.disabled = tips <= 10; more.disabled = tips + 10 > room; };
    // Asked for once the wallet has said what's here already: nothing to pay, and one press sets them aside.
    async function ask() {
      const want = tips; const sats = await due(want);
      if (over || want !== tips) return;
      box.classList.toggle('have', !sats);
      if (!sats) { put(null); go.textContent = 'Set them aside'; go.removeAttribute('href'); go.onclick = () => { shut(); progress({ done: 0, of: tips }); start(tips); }; return; }
      if (go.textContent === 'Set them aside') { go.textContent = test ? 'Add test sats' : 'Open my wallet'; go.onclick = test ? testSats : null; }
      keep.ask(sats);
    }
    const step = (by) => { tips = Math.max(10, Math.min(room, tips + by)); draw(); turn(); ask(); };
    const forWhat = new Map(); // an invoice's id → how many tips it's for
    // On the test mint the invoice on show is only to look at (it pays its own): a press adds them.
    const wallet = test ? { topupDone: async () => false, topup: async (amount) => {
      const r = await fetch(`${health.mint.url}/v1/mint/quote/bolt11`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ amount, unit: 'sat' }) });
      if (!r.ok) throw new Error(`mint said ${r.status}`);
      const q = await r.json(); return { id: q.quote, request: q.request, until: Date.now() + 9 * 60_000 };
    } } : { topupDone: (id) => w.topupDone(id), topup: async (sats, o) => { const count = tips; const x = await w.topup(sats, o); forWhat.set(x.id, count); await change((p) => { p.asked[x.id] = { tips: count, at: Date.now() }; }); return x; } };
    keep = invoices({ wallet, landed: (sats, id) => landed(forWhat.get(id) || tips, id), show: (x) => { request = x?.request || ''; put(request || null); if (!test && x) go.href = `lightning:${x.request}`; no.textContent = x ? '' : NO_SIGNAL; } });
    addEventListener('focus', poke); document.addEventListener('visibilitychange', poke);
    async function testSats() {
      if (adding) return;
      adding = true; go.disabled = less.disabled = more.disabled = true; go.textContent = 'Adding…';
      const want = tips; let ok = false;
      try { const { id } = await w.topup(await due(want)); for (let i = 0; i < 40 && !ok; i += 1) { ok = await w.topupDone(id); if (!ok) await nap(750); } } catch {}
      if (over) return;
      if (ok) return landed(want, null);
      adding = false; go.disabled = false; go.textContent = 'Add test sats'; no.textContent = 'No signal. Press again.'; draw();
    }
    async function copy(e) {
      if (!request) return;
      try { await navigator.clipboard.writeText(request); e.target.textContent = 'Copied'; setTimeout(() => { e.target.textContent = 'Copy'; }, 4000); } catch { no.textContent = 'Can’t copy here. Scan it instead.'; }
    }
    // Paste: what was copied; if the browser won't say, or it isn't sats, a box to paste into.
    async function paste() {
      let text = '';
      try { text = await navigator.clipboard.readText(); } catch {}
      if (/cashu[AB][\w+/=-]{20}/.test(text)) land(text); else field();
    }
    function field() {
      const input = el('input', { type: 'text', className: 'gv-paste', placeholder: 'Paste your sats here', ariaLabel: 'Paste your sats here', autocomplete: 'off', spellcheck: false });
      let t = 0;
      input.oninput = (e) => { e.stopPropagation(); clearTimeout(t); if (input.value.trim()) t = setTimeout(() => land(input.value), 250); };
      ways.replaceChildren(input); input.focus({ preventScroll: true });
    }
    async function land(text) {
      no.textContent = 'Adding…';
      const { sats, no: why } = await w.paste(text).catch(() => ({ no: 'signal' }));
      if (over) return;
      if (!sats) { no.textContent = PASTE[why] || PASTE.bad; return field(); }
      no.textContent = `${n(sats)} sats added.`; ask();
    }
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); shut(); close(); } });
    draw(); ask();
    return box;
  }
  await ready(); // what each is locked to, made here if this is the artist's first time
  return { card, goOn, start, due };
}
