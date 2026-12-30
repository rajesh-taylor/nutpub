// The new show page on real gigs (session sp01), in Chrome's engine and Safari's, on a running local server: every kind of night, for
// somebody in the room and somebody at home, in every main phone's real window and on laptops' windows. In each: nothing wider than the
// window, the words on the picture inside it, the ticket whole with its way back in sight, the comment box in sight on a phone, and one
// amber press at most. Then a ticket to the room from the page to the bar: the QR, the word, let in, the drink, poured, gone.
//   SITE=http://localhost:8791 node scripts/show-page.js       (ENGINES=webkit; SHOTS=<folder>; ONLY=pay|room|home). Test sats only. No sound.
import http from 'node:http';
import net from 'node:net';
import { existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

net.setDefaultAutoSelectFamilyAttemptTimeout(3000);
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SITE = new URL(process.env.SITE || 'http://localhost:8787');
if (!/^(localhost|127\.0\.0\.1)$/.test(SITE.hostname)) { console.log(`✕ localhost only, not ${SITE.host}`); process.exit(1); }
const dir = [process.env.PLAYWRIGHT, `${ROOT}node_modules/playwright`, `${ROOT}../refueler-share/node_modules/playwright`].filter(Boolean).find((d) => existsSync(`${d}/package.json`));
if (!dir) { console.log('✕ Playwright not found (see scripts/pages.js)'); process.exit(1); }
const playwright = (await import(pathToFileURL(createRequire(`${dir}/`).resolve(dir)).href)).default;
const SHOTS = process.env.SHOTS; if (SHOTS) mkdirSync(SHOTS, { recursive: true }); const ONLY = new RegExp(process.env.ONLY || '.');
const nap = (ms) => new Promise((ok) => setTimeout(ok, ms));
let good = 0; const bad = []; const ok = (what, yes, why = '') => { if (yes) good += 1; else { bad.push(what); console.log(`✕ ${what}${why ? `: ${why}` : ''}`); } };

// What's left between the browser's own bars on the phones people have (scripts/door-open.js), a small tablet upright, then laptops.
const PHONES = [[375, 553], [375, 610], [390, 664], [402, 681], [430, 739], [440, 763], [360, 632], [412, 762], [448, 829]];
const WIDE = [[744, 1026], [850, 700], [1000, 700], [1280, 700], [1440, 900]];
const LONG = 'The Wandering Minstrels of Old Leigh-on-Sea';

const ask = (host, method, path, body, key) => new Promise((yes, no) => {
  const r = http.request({ host: SITE.hostname, port: SITE.port || 80, method, path, headers: { Host: host, Origin: `http://${host}`, 'Content-Type': 'application/json', ...(key ? { 'X-Admin': key } : {}) } }, async (res) => { let t = ''; for await (const d of res) t += d; try { yes({ status: res.statusCode, ...JSON.parse(t) }); } catch { yes({ status: res.statusCode, text: t.slice(0, 90) }); } });
  r.on('error', no); r.end(body && JSON.stringify(body));
});
const ukDay = (n = 0) => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });

async function run(engine) {
  const browser = await playwright[engine].launch(engine === 'chromium' ? { args: ['--mute-audio', '--host-resolver-rules=MAP *.localhost 127.0.0.1, MAP localhost 127.0.0.1'] } : {});
  const oops = [];
  const open = async (size = [1280, 700]) => { const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, locale: 'en-GB', reducedMotion: 'reduce' }); const p = await ctx.newPage(); p.setDefaultTimeout(15_000); p.on('pageerror', (e) => { if (!/ResizeObserver/.test(e.message)) oops.push(e.message); }); return p; };
  // A night on a stage of its own. A price is set before its day: on the day none goes up.
  const night = async (over, stage) => {
    const made = await ask(SITE.host, 'POST', '/api/stages/judge', { gig: 'longy' }); if (!made.url) throw new Error(`no stage: ${JSON.stringify(made).slice(0, 120)}`);
    const host = `${made.stage}.${SITE.host}`; const link = new URL(made.url); const p = await open(); await p.goto(`http://${host}${link.pathname}${link.search}${link.hash}`);
    const key = await (await p.waitForFunction(() => localStorage.getItem('nutpub-admin'))).jsonValue(); const api = (m, path, b) => ask(host, m, path, b, key);
    await p.waitForLoadState('load'); for (let i = 0; i < 4; i += 1) if (await p.goto(`http://${host}/takings`).then(() => true, () => nap(400))) break; for (let i = 0; i < 40 && !(await api('GET', '/api/show')).artistKey; i += 1) await nap(250); await p.context().close(); // a payment has somebody to lock to
    await api('POST', '/api/admin/stage', { stage: 'doors' }); const was = (await api('GET', '/api/show')).show;
    const it = { ...was, doors: '00:01', streams: '00:02', starts: '', lastOrders: '23:59', comments: true, tipWords: false, ...over, stream: { ...was.stream, ...over.stream }, ticket: { ...was.ticket, on: true, free: false, price: 13_000, fiat: null, ...over.ticket } };
    for (const [s, date] of [[was, ukDay(5)], [it, ukDay(5)], [it, over.date || ukDay()]]) { const put = await api('PUT', '/api/admin/show', { ...s, date }); if (put.status !== 200) throw new Error(`the night: ${put.detail || put.error}`); }
    const to = async (s) => { const r = await api('POST', '/api/admin/stage', { stage: s }); if (r.status !== 200) throw new Error(`${s}: ${r.detail || r.error}`); };
    if (stage === 'on') { await to('open'); await to('on'); }
    const { path } = await api('GET', '/api/show'); return { host, api, to, at: (q) => `http://${host}${q.startsWith('/') ? q : path + q}` };
  };
  // One page in every window.
  const each = async (p, name, { sizes = [...PHONES, ...WIDE], big = false } = {}) => {
    for (const [w, h] of sizes) {
      await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(140); const at = `${engine} ${name} ${w}x${h}`;
      if (SHOTS) await p.screenshot({ path: `${SHOTS}/${engine}-${name}-${w}x${h}.jpg`, type: 'jpeg', quality: 70 });
      const x = await p.evaluate(() => {
        const seen = (e) => e && e.offsetWidth > 0 && getComputedStyle(e).visibility !== 'hidden'; const box = (q) => { const e = [...document.querySelectorAll(q)].find(seen); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
        const over = document.querySelector('.big-tk:not([hidden])'); const root = seen(over) ? over : document.body;
        const cut = [...root.querySelectorAll('.b4 *, .w-who h1, .tk *, .big-tk *, .closing-card *, .free-over *')].filter((e) => seen(e) && !e.closest('svg') && e.textContent.trim()).filter((e) => { const r = e.getBoundingClientRect(); const pic = e.closest('.w-who') && innerWidth >= 760 && document.querySelector('.player').getBoundingClientRect(); return r.left < -1 || r.right > (pic?.width ? pic.right : innerWidth) + 1; }).map((e) => e.textContent.trim().slice(0, 30));
        return { wide: Math.max(document.documentElement.scrollWidth, over && seen(over) ? over.scrollWidth : 0) - innerWidth, cut, player: box('.player'), b4: box('.b4'), say: box('#say'), tk: box('.tk .btn'), qr: box('.big-tk .qf-code img'), back: box('.big-tk .btn'), tall: over && seen(over) ? over.scrollHeight - innerHeight : 0,
          amber: [...root.querySelectorAll('button, a, .big-play')].filter((e) => seen(e) && getComputedStyle(e).backgroundColor === 'rgb(217, 149, 58)').map((e) => e.textContent.trim()) };
      });
      ok(`${at}: no wider than the window`, x.wide <= 0, `${x.wide} px`); ok(`${at}: no words cut`, !x.cut.length, x.cut.join(' · ')); ok(`${at}: one amber press at most`, x.amber.length <= 1, x.amber.join(' · '));
      if (x.b4 && x.player) ok(`${at}: the words are on the picture`, x.b4.t >= x.player.t && x.b4.b <= x.player.b && x.b4.r <= x.player.r + 1, JSON.stringify([x.b4, x.player]));
      if (w < 760 && x.say) ok(`${at}: the comment box is in sight`, x.say.b <= h + 1, `${Math.round(x.say.b)} of ${h}`);
      if (w < 760 && x.tk && !big) ok(`${at}: Show my ticket is in sight and a thumb high`, x.tk.b <= h && x.tk.h >= 40, JSON.stringify(x.tk));
      if (big) ok(`${at}: the ticket and its way back, whole`, x.tall <= 1 && x.back && x.back.b <= h && (!x.qr || (x.qr.w >= 200 && x.qr.t >= 0)), JSON.stringify([x.tall, x.qr, x.back]));
    }
  };
  const go = async (p, url) => { await p.goto(url); await p.locator('body.ready.watch').waitFor(); await nap(700); };
  const parts = {
    // The ticket page it opens on (Rajesh, 30 Dec): refunds with the price, never between the ways to pay and what reassures; in sight at every size.
    async pay() {
      await Promise.all([['one', { stream: { mode: 'off' }, ticket: { price: 62_000, fiat: 50, locked: true } }], ['until', { stream: { mode: 'off' }, ticket: { price: 13_000 }, date: ukDay(12) }], ['both', { stream: { mode: 'ticket' }, online: { price: 9000, fiat: null }, date: ukDay(12) }], ['same', { stream: { mode: 'ticket' }, online: { price: 9000, fiat: null } }]].map(async ([name, over]) => {
        const n = await night(over, ''); if (['until', 'both'].includes(name)) await n.api('POST', '/api/admin/refunds', { mode: 'until', days: 2 }); const p = await open(); await p.goto(n.at('?new')); await p.locator('.tp-pay:visible').first().waitFor(); await nap(500);
        for (const [w, h] of [...PHONES, ...WIDE]) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(140); const at = `${engine} pay ${name} ${w}x${h}`;
          if (SHOTS) await p.screenshot({ path: `${SHOTS}/${engine}-pay-${name}-${w}x${h}.jpg`, type: 'jpeg', quality: 75, fullPage: true });
          const x = await p.evaluate(() => { const box = (q) => { const e = [...document.querySelectorAll(q)].filter((y) => y.offsetWidth).at(-1); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; }; return { refund: box('#tp-refund'), said: document.querySelector('#tp-refund').textContent, lines: Math.round(document.querySelector('#tp-refund').offsetHeight / parseFloat(getComputedStyle(document.querySelector('#tp-refund')).lineHeight)), after: box('#tp-after'), pay: box('.tp-pay'), price: box('#tp-pounds'), wide: document.documentElement.scrollWidth - innerWidth }; });
          ok(`${at}: refunds are said`, x.refund && ({ until: /^Refunds until/, both: /^Room tickets: refunds until/ }[name] || /^No refunds/).test(x.said), x.said); if (name === 'both') ok(`${at}: a line each, neither over two`, x.lines === 2, `${x.lines} lines`); ok(`${at}: no email, no account, under the ways to pay`, x.after && x.after.t >= x.pay.b); ok(`${at}: no wider than the window`, x.wide <= 0, `${x.wide} px`);
          if (x.refund && x.after) ok(`${at}: nothing about refunds between them`, !(x.refund.t >= x.pay.b - 1 && x.refund.b <= x.after.t + 1 && x.refund.l < x.pay.r - 1 && x.refund.r > x.pay.l + 1), JSON.stringify(x));
          if (x.refund && w > 760 && !['both', 'same'].includes(name)) ok(`${at}: refunds under the price`, x.refund.t >= x.price.b - 2 && Math.abs(x.refund.l - x.price.l) < 6, JSON.stringify([x.refund, x.price])); }
      }));
    },
    async home() {
      await Promise.all([
        (async () => { const n = await night({ stream: { mode: 'pay', perMinute: 60 } }, 'on'); const p = await open(); await go(p, n.at('?new')); ok(`${engine}: a by-the-minute link plays at home`, /as=home/.test(p.url()), p.url()); ok(`${engine}: and counts`, await p.locator('.w-count').isVisible()); await each(p, 'minute'); })(),
        (async () => { const n = await night({ artist: LONG, venue: 'The Old Railway Tavern and Assembly Rooms', stream: { mode: 'free' }, date: ukDay(12) }, ''); const p = await open(); await go(p, n.at('?new&as=home')); ok(`${engine}: 12 days to go`, /^Live in/.test(await p.locator('.b4').innerText())); await each(p, 'countdown-long'); })(),
        (async () => { const n = await night({ stream: { mode: 'free' } }, 'on'); const p = await open(); await go(p, n.at('?new')); ok(`${engine}: free: nothing counts`, !(await p.locator('.w-count').isVisible())); await each(p, 'free'); await n.to('closed'); await p.locator('.closing:not([hidden])').waitFor({ timeout: 20_000 }); await each(p, 'goodbye'); })(),
        (async () => { const n = await night({ stream: { mode: 'ticket' }, online: { price: 9000, fiat: null } }, 'on'); const p = await open(); await p.goto(n.at('?new&as=home')); await p.waitForURL(/\/ticket\?as=home/); ok(`${engine}: one price, no ticket: the ticket page`, true); })(),
      ]);
    },
    async room() {
      const n = await night({ artist: LONG, stream: { mode: 'off' }, door: { on: true, reentry: 'stamp' }, drink: { mode: 'artist', reveal: 'door', until: '23:58' } }, '');
      const p = await open(); await p.goto(n.at('?new')); await p.waitForURL(/\/ticket/); await p.locator('.tp-pay:visible', { hasText: 'Bitcoin' }).first().click(); await p.locator('#tp-bought:not([hidden])').waitFor({ timeout: 60_000 });
      await go(p, n.at('?new&live')); await p.locator('.big-tk .qf-code img').waitFor(); ok(`${engine}: doors open: the ticket opens by itself`, true); await each(p, 'ticket', { big: true });
      await p.locator('.big-tk .linkish', { hasText: 'Show a word' }).click(); await p.locator('.big-tk .word').waitFor(); const word = (await p.locator('.big-tk .word').innerText()).trim(); await each(p, 'word', { big: true });
      await p.keyboard.press('Escape'); await p.locator('.big-tk').waitFor({ state: 'hidden' }); await each(p, 'room'); await n.to('open'); await n.to('on'); await p.locator('.b4', { hasText: 'On stage now' }).waitFor({ timeout: 15_000 }); await each(p, 'on-stage');
      const was = await p.locator('.tk .btn').isVisible(); await p.locator('.tk .btn').click(); await p.locator('.big-tk .qf-code img').waitFor();
      ok(`${engine}: let in`, was && (await n.api('POST', '/api/admin/door/let-in', { word })).result === 'in'); await p.locator('.big-tk .in').waitFor({ timeout: 15_000 }); await each(p, 'in', { big: true, sizes: [PHONES[0], PHONES[7], WIDE[3]] });
      await p.locator('.big-tk').waitFor({ state: 'hidden', timeout: 15_000 }); await each(p, 'drink-line', { sizes: [...PHONES, ...WIDE] }); await p.locator('.tk .btn').click(); await p.locator('.big-tk .qf-code img').waitFor(); await each(p, 'drink', { big: true, sizes: PHONES });
      ok(`${engine}: poured`, (await n.api('POST', '/api/admin/bar/pour-word', { word })).result === 'poured'); await p.locator('.big-tk .pour').waitFor({ timeout: 15_000 }); if (SHOTS) await p.screenshot({ path: `${SHOTS}/${engine}-cheers.png` });
      await p.locator('.big-tk').waitFor({ state: 'hidden', timeout: 15_000 }); ok(`${engine}: and the ticket line is gone`, !(await p.locator('.tk').isVisible())); await p.reload(); await p.locator('body.ready').waitFor(); await nap(1200); ok(`${engine}: gone after a reload too`, !(await p.locator('.tk').isVisible()) && !(await p.locator('.big-tk').isVisible()));
    },
  };
  await Promise.all(Object.entries(parts).filter(([k]) => ONLY.test(k)).map(([k, fn]) => fn().catch(async (e) => { ok(`${engine} ${k}`, false, String(e.message).split('\n').slice(0, 2).join(' ')); if (SHOTS) for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) await p.screenshot({ path: `${SHOTS}/${engine}-fail-${k}-${i}.png` }).catch(() => {}); })));
  ok(`${engine}: the page never threw`, !oops.length, [...new Set(oops)].slice(0, 3).join(' | ')); await browser.close();
}
const t = Date.now();
for (const e of (process.env.ENGINES || 'chromium,webkit').split(',')) await run(e);
console.log(`${bad.length ? `✕ ${bad.length} wrong of ${good + bad.length}` : `✓ the show page, ${good} checks`} (${Math.round((Date.now() - t) / 1000)} s)`); process.exit(bad.length ? 1 : 0);
