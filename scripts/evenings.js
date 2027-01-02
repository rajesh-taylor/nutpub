// Random evenings in real browsers (session fz01a): one fan, one to three tabs on the same wallet, the site's real pages and a mint of our own.
// Presses in any order on a real night: Add sats, Play and Stop, a tip, the whole show, Move to my own wallet, the wallet page, the replay;
// tabs closed and reloaded, the signal gone before or after an answer, the mint slow or away, the night ended and opened again. Every few
// presses it's all added up: the sats in the wallet, on their way, in the note moved out and the artist's, and the mint's charge, come to what
// went in. The words on the screen are read too. The same evenings by the hundred, without a browser: test/night-evenings.test.js.
//   SITE=http://localhost:8791 EVENINGS=12 ENGINES=webkit npm run two-tabs      SEED=<n> EVENINGS=1 runs one again. The site as two-tabs.js says.
import { getDecodedToken, Wallet } from '@cashu/cashu-ts';
import { dice } from '../test/page-kit.js';

const RAW = /failed to fetch|load failed|networkerror|localhost:\d|undefined|\bNaN\b|\[object|proofs|sufficient|after fees|\bError\b/i;
const KEEP = '-home'; const NOTE = `nutpub-note${KEEP}`;
const PARTS = { add: { open: 9, sum: 6, go: 9, shut: 4, oldqr: 5 }, minutes: { play: 9, stop: 6, go: 4 }, whole: { whole: 8, play: 5 }, tips: { tip: 12, open: 3, go: 3 }, out: { move: 10, theirs: 5, page: 5, pagego: 5 }, replay: { end: 5, replay: 10, go: 5 } };
const ALWAYS = { open: 3, go: 5, play: 4, stop: 2, tip: 2, tab: 2, close: 2, reload: 3, cutnext: 3, lostnext: 3, off: 2, slow: 2, away: 2, end: 1, again: 4, move: 1, wait: 3 };

export function evenings({ m, bothOf, nap, num, mintUrl, count, seed }) {
  const all = {}; const names = Object.keys(PARTS);
  for (let i = 0; i < count; i += 1) { const s = seed + i; const part = names[s % names.length]; all[`evening ${s}, ${part}`] = (fan) => evening(fan, s, part); }
  return all;

  async function evening(fan, seed_, part) {
    const d = dice(seed_); const of = (list) => list[Math.floor(d() * list.length)]; const real = d() < 0.4; const size = of([1280, 1000, 412]);
    const price = { whole: part === 'replay' ? 90_000 : of([300, 3000, 90_000]), perMinute: of([60, 600]), replay: of([500, 20_000]) };
    const a = await fan(`artist${seed_}`, 1280); const st = await bothOf(a, { ...price, more: { lastOrders: '02:02', replay: { mode: 'on', price: price.replay, fiat: null, locked: true } } });
    m.set.ppk = of([0, 100, 1000]); m.slow = 0; m.away = false;
    const f = await fan(`fan${seed_}`, size, { real }); const log = [`${size}, ${real ? 'a QR' : 'test sats'}, ${JSON.stringify(price)}, charge ${m.set.ppk}:`]; const home = st.at(`${st.path}?new&as=home`);
    await f.ctx.route('https://wallet.cashu.me/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'Cashu.me' })); // nothing leaves the laptop
    const from = { taken: m.taken, asked: new Set(m.invoices.keys()) }; let given = 0; let stage = 'on'; let ends = 0; let pressedTips = 0; const seen = new Set();
    // The signal: gone altogether, or for one answer, before it's asked or after it's done.
    const sig = { off: false, next: '' };
    const wire = async (r) => {
      const q = r.request(); if (q.method() === 'OPTIONS') return r.fallback();
      if (sig.off) return r.abort('connectionfailed').catch(() => {});
      const pays = /\/v1\/(swap|mint)/.test(q.url()) || q.headers()['x-cashu']; if (!sig.next || !pays) return r.fallback();
      const how = sig.next; sig.next = ''; if (how === 'after') await r.fetch({ headers: { ...q.headers(), 'x-check': f.tag } }).catch(() => {});
      return r.abort('connectionfailed').catch(() => {});
    };
    await f.ctx.route((u) => /\/v1\/|\/api\//.test(u.pathname), wire);
    const shows = () => f.ctx.pages().filter((p) => !p.isClosed() && p.url().startsWith(st.at('/')) && !/wallet\.html|\/ticket/.test(p.url()));
    const pages = () => f.ctx.pages().filter((p) => !p.isClosed() && p.url().startsWith(st.at('/')));
    const tap = async (p, sel, hasText) => { const b = p.locator(sel, hasText ? { hasText } : {}).locator('visible=true').first(); try { await (f.phone ? b.tap({ timeout: 700 }) : b.click({ timeout: 700 })); return true; } catch { return false; } };
    // A page opened with the signal cut says so in the browser's own words; a reload opens it.
    const open = async (url) => { const p = await f.ctx.newPage(); p.on('pageerror', (e) => { if (!/Importing a module script failed|dynamically imported module/.test(e.message)) f.oops.push(e.message); }); await p.goto(url, { waitUntil: 'domcontentloaded' }).catch(() => {}); return p; };
    const token = async () => { for (const p of pages()) { const n = await p.evaluate((k) => localStorage.getItem(k), NOTE).catch(() => null); if (n) return JSON.parse(n); } return null; };
    const tab = (p, name) => (f.phone ? tap(p, `#tabs [data-tab="${name}"]`) : true);
    const act = {
      play: (p) => tap(p, '#big-play'), stop: (p) => tap(p, '#play'), wait: () => nap(3000),
      open: async (p) => { await tab(p, 'wallet'); return tap(p, '.w-btns .btn', 'Add sats'); },
      sum: async (p) => { await tap(p, '.adds .ad-keys [data-k="custom"]'); const y = await tap(p, '.adds .ad-read button', of(['+', '−'])); if (d() < 0.3) await tap(p, '.adds .ad-keys [data-k="end"]'); return y; },
      // Paid: the test mint's own button, or the QR on the screen, paid from another phone.
      go: async (p) => { if (!real) return tap(p, '.adds .btn.primary, .on-film.small .btn.primary'); const h = await p.locator('a.ad-paper[href], .adds a.btn.primary[href], .on-film.small a.btn.primary[href]').first().getAttribute('href', { timeout: 500 }).catch(() => null); if (!h) return false; seen.add(h.slice(10)); m.scan(h.slice(10)); return true; },
      oldqr: async (p) => { const h = await p.locator('a.ad-paper[href]').first().getAttribute('href', { timeout: 300 }).catch(() => null); if (real && h) seen.add(h.slice(10)); const r = of([...seen, '']); if (r) m.scan(r); return !!r; }, // one shown before its amount was changed
      shut: (p) => tap(p, '.adds .of-shut, .adds .linkish, .on-film.small .of-shut'),
      tip: async (p) => { await tab(p, 'chat'); const y = await tap(p, '.taps button', of(['21', '210'])); if (y) pressedTips += 1; if (y && d() < 0.3) await tap(p, '.taps button'); return y; },
      whole: async () => { const p = await open(st.at('/ticket?new&as=home')); await nap(1200); const y = await tap(p, '#tp-cards [data-kind="home"] .tp-pay', 'Bitcoin'); if (real) { await nap(900); const h = await p.evaluate(() => [...document.querySelectorAll('a[href^="lightning:"]')].map((e) => e.getAttribute('href'))[0]).catch(() => null); if (h) m.scan(h.slice(10)); } if (d() < 0.3) await tap(p, '#tp-cards [data-kind="home"] .tp-pay', 'Bitcoin'); await nap(d() * 2500); if (d() < 0.6) await p.close(); return y; },
      move: async (p) => { await tab(p, 'wallet'); const y = await tap(p, '.w-btns .btn', 'Move to my own wallet'); if (d() < 0.3) await tap(p, '.w-btns .btn', 'Move to my own wallet'); return y; },
      theirs: async () => { const n = await token(); if (!n || sig.off || m.away) return false; try { const w = new Wallet(mintUrl, { unit: 'sat' }); await w.loadMint(); const got = await w.receive(n.token); given += got.reduce((t, x) => t + Number(x.amount), 0); return true; } catch { return false; } },
      page: async () => { await open(st.at('/wallet.html?as=home')); return true; },
      pagego: async () => { const p = pages().find((x) => /wallet\.html/.test(x.url())); return !!p && tap(p, of(['#home', '#cashu-me', '#copy'])); },
      replay: (p) => tap(p, '.ty-re .btn'),
      end: async () => { if (stage !== 'on') return false; await st.to('closed'); stage = 'closed'; ends += 1; return true; },
      again: async () => { if (stage === 'on' || ends > 3) return false; await st.to('on'); stage = 'on'; return true; },
      tab: async () => { if (pages().length > 3) return false; await open(home); return true; }, close: async (p) => { await p.close(); if (!shows().length) await open(home); return true; },
      reload: async (p) => { await p.reload({ waitUntil: 'domcontentloaded' }).catch(() => {}); return true; },
      cutnext: () => { sig.next = 'before'; return true; }, lostnext: () => { sig.next = 'after'; return true; },
      off: async () => { sig.off = true; await nap(2500); sig.off = false; return true; },
      slow: () => { m.slow = m.slow ? 0 : of([400, 1500]); return true; }, away: async () => { m.away = true; await nap(2500); m.away = false; return true; },
    };
    // Where every sat is. Coins count while the mint still takes them; a payment is the artist's once the NutPub has written it down.
    const books = async () => {
      const t = await st.api('GET', '/api/admin/takings'); const artists = Object.values(t.locked || {}).reduce((n, k) => n + (k?.waiting || 0) + (k?.collected || 0), 0);
      const p = pages()[0]; const have = await p.evaluate(async ([db, note]) => {
        const coins = await new Promise((ok, no) => { const r = indexedDB.open(db); r.onerror = () => no(r.error); r.onupgradeneeded = () => { r.transaction.abort(); ok([]); }; r.onsuccess = () => { const q = r.result.transaction('coco_cashu_proofs').objectStore('coco_cashu_proofs').getAll(); q.onsuccess = () => { r.result.close(); ok(q.result.map((x) => [x.secret, Number(x.amount), x.state])); }; q.onerror = () => no(q.error); }; });
        const asks = await new Promise((ok) => { const r = indexedDB.open(db); r.onerror = () => ok([]); r.onsuccess = () => { const q = r.result.transaction('coco_cashu_mint_operations').objectStore('coco_cashu_mint_operations').getAll(); q.onsuccess = () => { r.result.close(); ok(q.result.map((x) => x.quoteId)); }; }; });
        return { asks, coins, note: JSON.parse(localStorage.getItem(note) || 'null'), kept: Object.keys(localStorage).filter((k) => k.includes('-home-paying:')) };
      }, [`nutpub${KEEP}`, NOTE]);
      const note = have.note ? getDecodedToken(have.note.token, [m.keyset.id]).proofs.filter((x) => !m.isSpent(x.secret)) : []; const moved = new Set(note.map((x) => x.secret)); // a note's coins stay in the wallet's own record until they're taken
      const here = have.coins.filter(([s]) => !s.startsWith('[') && !m.isSpent(s) && !moved.has(s)).reduce((n, [, x]) => n + x, 0); const out = note.reduce((n, x) => n + Number(x.amount), 0);
      // What went in: the invoices the wallet has had its coins for. One paid and not had yet is due; on the test mint some are only shown, never the wallet's.
      const tonight = [...m.invoices].filter(([id]) => !from.asked.has(id)); const sum = (list) => list.reduce((n, [, q]) => n + q.amount, 0);
      const into = sum(tonight.filter(([, q]) => q.state === 'ISSUED')); const due = sum(tonight.filter(([id, q]) => q.state === 'PAID' && (real || have.asks.includes(id)))); const fees = m.taken - from.taken; return { here, out, artists, given, fees, in: into, due, gap: into - here - out - artists - given - fees, kept: have.kept.length, kinds: Object.entries(t.locked || {}).filter(([, k]) => k?.count).map(([k, v]) => `${k} ${v.count}`).join(', '), tips: t.locked?.tip?.count || 0, watched: ['piece', 'ticket'].reduce((n, k) => n + (t.locked[k]?.waiting || 0), 0) };
    };
    // A ticket's tab shut just after its invoice was made: that one is the wallet's once any page of ours is opened again, and not before. So
    // where only that is left, one is opened, as a fan coming back would, and it has as long again to come in.
    const settled = async (when, ms) => { let b; let back = false; for (let until = Date.now() + ms; Date.now() < until; await nap(600)) { b = await books().catch((e) => ({ no: e.message })); if (b.gap === 0 && !b.kept && !b.due) return b; if (!back && b.due && !b.kept && b.gap === 0 && until - Date.now() < ms - 12_000) { back = true; until = Date.now() + ms; log.push('(back)'); await open(home); } } throw new Error(`SEED=${seed_}: ${when}: ${JSON.stringify(b)}\n      ${log.join(' · ')}`); };
    const words = async (what) => { for (const p of pages()) { const t = (await p.evaluate(() => document.body?.innerText || '').catch(() => '')).replaceAll(st.host, ''); const x = RAW.exec(t); if (x) throw new Error(`SEED=${seed_}: after ${what} the screen says “${t.slice(Math.max(0, x.index - 50), x.index + 60).replace(/\s+/g, ' ')}”\n      ${log.join(' · ')}`); } };
    const right = (b, when) => { if (b.watched > price.whole) throw new Error(`SEED=${seed_}: ${when}: ${b.watched} paid to watch, the whole show is ${price.whole}\n      ${log.join(' · ')}`); if (b.tips > pressedTips * 2) throw new Error(`SEED=${seed_}: ${when}: ${b.tips} tips, from ${pressedTips} presses\n      ${log.join(' · ')}`); };
    const weights = { ...ALWAYS }; for (const [k, v] of Object.entries(PARTS[part])) weights[k] = (weights[k] || 0) + v; const bag = Object.entries(weights).flatMap(([k, v]) => Array(v).fill(k));
    await open(home); await shows()[0].locator('body.ready.watch').waitFor(); let n = 0;
    const first = { whole: ['whole'], replay: ['wait', 'end', 'wait', 'replay', 'go'], tips: ['tip'], out: ['stop', 'move'] }[part] || []; for (const what of ['play', 'go', ...first, ...Array.from({ length: 26 }, () => of(bag))]) {
      const p = of(shows()); const did = await Promise.race([Promise.resolve(act[what](p)).catch((e) => `! ${e.message.split('\n')[0].slice(0, 60)}`), nap(12_000).then(() => 'slow')]);
      log.push(`${what}${did === true || did === undefined ? '' : did ? ` ${did}` : ' –'}`); n += did === false ? 0 : 1; await nap(of([0, 200, 900, 2200])); await words(what);
      if (d() < 0.2) { sig.next = ''; m.slow = 0; right(await settled(`after ${what}`, 45_000), what); log.push('✓'); }
    }
    // The end: the signal back, every tab but a fresh one shut, and it all adds up; the number on the screen is what's in the wallet.
    sig.next = ''; sig.off = false; m.slow = 0; m.away = false; const last = await open(home); for (const p of f.ctx.pages()) if (p !== last) await p.close(); const b = await settled('at the end', 60_000); right(b, 'the end');
    if (b.here && !(await last.evaluate(() => !!document.querySelector('.w-purse .w-big')?.offsetWidth)) && f.phone) await tab(last, 'wallet');
    const shown = async () => num(await last.locator('.w-big').textContent()); let on = await shown().catch(() => null); for (let i = 0; i < 20 && on !== b.here; i += 1) { await nap(500); on = await shown().catch(() => null); }
    if (on !== b.here && process.env.DEEP) console.log(JSON.stringify(await last.evaluate(async () => ({ card: document.querySelector('.w-purse')?.innerText, hidden: document.querySelector('.w-purse')?.hidden, cls: document.body.className, url: location.href, locks: await navigator.locks.query() }))), JSON.stringify(await books()));
    if (on !== b.here && !(on === null && !b.here)) throw new Error(`SEED=${seed_}: the screen says ${on}, the wallet has ${b.here}\n      ${log.join(' · ')}`);
    f.oops.splice(0, f.oops.length, ...f.oops.filter((x) => !/fetch|network|load failed|abort|connection/i.test(x))); await f.end(); await a.end(); evenings.presses = (evenings.presses || 0) + n;
    if (process.env.TALLY) console.log(`  ${log.join(' · ')}`);
    return `${n} presses, ${b.in} sats in, ${b.artists} the artist’s (${b.kinds || 'nothing paid'}), ${b.given + b.out} moved out, ${b.here} left`;
  }
}
