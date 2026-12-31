// The new show page on real gigs (session sp01), in Chrome's engine and Safari's, on a running local server: every kind of night, for
// somebody in the room and somebody at home, in every main phone's real window and on laptops' windows. In each: nothing wider than the
// window, the words on the picture inside it, the ticket whole with its way back in sight, the comment box in sight on a phone, and one
// amber press at most. Then a ticket to the room from the page to the bar: the QR, the word, let in, the drink, poured, gone.
//   SITE=http://localhost:8791 node scripts/show-page.js       (ENGINES=webkit; SHOTS=<folder>; ONLY=pay|room|home|chat|card|goal|out|shut|stream|ways). Test sats only. No sound.
import http from 'node:http';
import net from 'node:net';
import { existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { quiet } from './quiet.js';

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
  const browser = await quiet(playwright[engine].launch(engine === 'chromium' ? { args: ['--mute-audio', '--host-resolver-rules=MAP *.localhost 127.0.0.1, MAP localhost 127.0.0.1'] } : {}));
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
  const changed = (p, at, more) => p.route(at, async (r) => { try { const res = await r.fetch(); const was = await res.json(); await r.fulfill({ response: res, json: { ...was, ...more(was) } }); } catch {} }); // the site's own answer, with something changed. The page may have closed meanwhile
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
        // A phone in full screen, a goal set and nothing given yet: the buttons fade, the comments hidden (30 Dec: they never did).
        (async () => { const n = await night({ stream: { mode: 'free' }, goals: [{ label: 'Encore', at: 5000 }] }, 'on'); const ctx = await browser.newContext({ viewport: { width: 412, height: 839 }, hasTouch: true, isMobile: true }); const p = await ctx.newPage(); p.setDefaultTimeout(15_000);
          await go(p, n.at('?new')); await p.locator('#big-play').tap(); await p.locator('body.playing').waitFor(); await p.locator('#full').tap(); await p.locator('.w-over').waitFor(); await p.locator('.f-talk').tap(); const seen = () => p.evaluate(() => { const b = document.querySelector('#live-badge'); const top = document.querySelector('.f-top'); return !b.hidden && getComputedStyle(top).visibility === 'visible' && Number(getComputedStyle(top).opacity) > 0.9; });
          await p.waitForTimeout(700); ok(`${engine}: the comments hidden, Live stays with the buttons`, await seen());
          ok(`${engine}: a phone's buttons fade in full screen`, await p.locator('body.full.hush.idle').waitFor({ timeout: 6000 }).then(() => true, () => false)); await p.waitForTimeout(900); ok(`${engine}: and Live with them`, !(await seen()));
          await p.touchscreen.tap(200, 420); await p.waitForTimeout(700); ok(`${engine}: a tap brings Live back`, await seen()); await ctx.close(); })(),
      ]);
    },
    // Part 2: a fan's own words, and the mod's tools: each press lands on both pages, and each has its Undo.
    async chat() {
      const n = await night({ stream: { mode: 'free' } }, 'on'); const mod = await n.api('POST', '/api/admin/mods', { name: 'Sam' }); await n.api('POST', `/api/admin/mods/${mod.id}`, { main: true });
      const say = async (text) => { const { pass } = await ask(n.host, 'POST', '/api/pass'); return new Promise((yes) => { const r = http.request({ host: SITE.hostname, port: SITE.port, method: 'POST', path: '/api/message', headers: { Host: n.host, Origin: `http://${n.host}`, 'Content-Type': 'application/json', 'X-Pass': pass } }, (res) => { res.resume(); res.on('end', yes); }); r.end(JSON.stringify({ text })); }); };
      await say('Southend in the house'); await say('Louder please'); await say('What a noise');
      const fan = await open([412, 762]); await go(fan, n.at('?new&as=home')); const m = await open(); await m.addInitScript((k) => localStorage.setItem('nutpub-mod', k), mod.key); await go(m, n.at('?new&as=home'));
      const li = (p, text) => p.locator('#feed li', { hasText: text }); const act = (text) => m.locator('.acts button', { hasText: text }); const both = async (what, text, there) => { for (const [who, p] of [['the fan', fan], ['the mod', m]]) ok(`${engine} mod: ${what}, for ${who}`, await li(p, text).waitFor({ state: there ? 'visible' : 'detached', timeout: 9000 }).then(() => true, () => false)); };
      await li(m, 'What a noise').waitFor(); await fan.locator('#say-text').click(); await fan.keyboard.type('Hello from me'); await fan.keyboard.press('Enter'); const own = await li(fan, 'Hello from me').waitFor({ timeout: 2500 }).then(() => true, () => false); ok(`${engine} chat: their words, at once, as You`, own && /^You/.test(await li(fan, 'Hello from me').innerText())); await li(m, 'Hello from me').waitFor(); ok(`${engine} chat: a guest to everybody else`, /^guest /.test(await li(m, 'Hello from me').innerText()));
      await each(m, 'mod', { sizes: [...PHONES, ...WIDE] });
      for (const [w, h] of [...PHONES, ...WIDE]) { await m.setViewportSize({ width: w, height: h }); await nap(160); await li(m, 'Louder').click(); await act('Take down').waitFor(); const x = await m.evaluate(() => { const r = (e) => e.getBoundingClientRect(); const a = r(document.querySelector('.acts')), f = r(document.querySelector('.feed-hold')), row = document.querySelector('.mr'); return { acts: a.top >= f.top + 30 && a.bottom <= f.bottom + 1, feed: f.height, row: row.scrollWidth <= row.clientWidth, quiet: getComputedStyle(document.querySelector('.taps')).display }; });
        ok(`${engine} mod ${w}x${h}: both presses in sight, the row on one line`, x.acts && x.row && x.feed >= 110, JSON.stringify(x)); if (SHOTS) await m.screenshot({ path: `${SHOTS}/${engine}-acts-${w}x${h}.jpg`, type: 'jpeg', quality: 70 }); await m.keyboard.press('Escape'); await m.locator('.acts').waitFor({ state: 'detached', timeout: 1500 }).catch(async () => li(m, 'Louder').click()); }
      await m.setViewportSize({ width: 1280, height: 700 }); await li(m, 'Louder').click(); await act('Take down').click(); await li(m, 'Taken down.').waitFor(); await both('a line taken down goes', 'Louder', false);
      await li(m, 'What a noise').click(); await act('Quiet tonight').click(); await li(m, 'is quiet tonight.').waitFor(); await both('a quiet guest’s line goes', 'What a noise', false);
      for (const t of ['Taken down.', 'is quiet tonight.']) await li(m, t).locator('.linkish').click(); await both('Undo brings it back', 'Louder', true); await both('and the quiet one', 'What a noise', true);
      const order = (p) => p.locator('#feed li').evaluateAll((l) => l.map((x) => x.lastElementChild.innerText.split('\n').pop()).join('|')); const was = 'Southend in the house|Louder please|What a noise|Hello from me'; ok(`${engine} mod: each in its place`, (await order(m)).endsWith(was) && (await order(fan)).endsWith(was), await order(fan));
      await m.locator('.mr button', { hasText: 'Pin' }).click(); await m.locator('.pinbox textarea').press('ControlOrMeta+a'); await m.keyboard.type('Merch by the bar'); await m.keyboard.press('Enter'); ok(`${engine} mod: pinned for the fan`, await fan.locator('#pin-text', { hasText: 'Merch by the bar' }).waitFor({ timeout: 9000 }).then(() => true, () => false));
      await m.locator('.mr button', { hasText: 'Slow mode' }).click(); await m.locator('.mr [aria-pressed=true]').waitFor(); ok(`${engine} mod: slow mode, read in the fan’s comment box`, await fan.waitForFunction(() => /every 30 seconds/.test(document.getElementById('say-text').placeholder), null, { timeout: 9000 }).then(() => true, () => false));
      await fan.locator('#say-text').click(); await fan.keyboard.type('And again'); await fan.keyboard.press('Enter'); await fan.locator('.say-thanks', { hasText: '30 seconds' }).waitFor(); ok(`${engine} chat: refused, the words kept`, (await fan.locator('#say-text').inputValue()) === 'And again');
      await n.api('PUT', '/api/admin/show', { ...(await n.api('GET', '/api/show')).show, tipWords: true }); ok(`${engine} chat: comments with a tip only, said in the box`, await fan.waitForFunction(() => document.getElementById('say-text').placeholder === 'Your comment, with a tip', null, { timeout: 9000 }).then(() => true, () => false));
      await fan.locator('#say-text').press('Enter'); await fan.locator('.say-thanks', { hasText: 'Add a tip to send it.' }).waitFor(); ok(`${engine} chat: a tip first, nothing sent, the words kept`, (await fan.locator('#say-text').inputValue()) === 'And again' && !(await li(m, 'And again').count()));
    },
    // The goal (Rajesh, 30 Dec): one glass, empty at the left, full at the right, standing over the end of the gold; its title as big as the wallet's.
    async goal() {
      const [n, minute] = await Promise.all([night({ stream: { mode: 'free' } }, 'on'), night({ stream: { mode: 'pay', perMinute: 60 } }, 'on')]);
      const TWO = [{ label: 'Encore', at: 15000 }, { label: 'New strings', at: 35000 }]; const LONGEST = [{ label: 'A brand new song nobody has ever heard before, played twice', at: 1_500_000 }, { label: 'And the whole band back in the van to Leigh for the weekend', at: 3_500_000 }];
      await Promise.all([['none', 0, TWO, 'Tip goals'], ['some', 5410, TWO, 'Tip goals'], ['first', 15000, TWO, 'Tip goals'], ['last', 35000, TWO, 'Tip goals'], ['thanks', 35000, TWO, 'Tip goals', 'Cheers all. The strings are on you, the next song is on me.'], ['one', 9000, TWO.slice(0, 1), 'Tip goal'], ['long', 1_400_000, LONGEST, 'Tip goals'], ['minute', 9000, TWO, 'Tip goals'], ['close', 21000, [{ label: 'Encore', at: 30000 }, TWO[1]], 'Tip goals'], ['small', 400, [{ label: 'Encore', at: 2000 }, TWO[1]], 'Tip goals']].map(async ([name, tipped, goals, title, thanks = '']) => {
        const p = await open(); await changed(p, '**/api/tick?*', () => ({ tipped, goals, thanks })); await go(p, (name === 'minute' ? minute : n).at('?new&as=home')); await p.locator('.g-title', { hasText: title }).waitFor(); await nap(300);
        for (const full of [false, true]) for (const [w, h] of [...PHONES, ...WIDE, ...(full ? [[844, 390]] : [])]) {
          const isFull = () => p.evaluate(() => document.body.classList.contains('full')); if (await isFull()) { await p.locator('#full').click(); await p.waitForFunction(() => !document.fullscreenElement && !document.body.classList.contains('full')); } // Chrome won't size a window that's full
          await p.setViewportSize({ width: w, height: h }); if (w < 760 && !full) await p.locator('#tabs [data-tab=goal]').click(); if (full) { await nap(200); if (!(await isFull())) await p.locator('#full').click(); } await nap(full ? 380 : 180); const at = `${engine} goal ${name} ${w}x${h}${full ? ' full' : ''}`;
          if (SHOTS) await p.screenshot({ path: `${SHOTS}/${engine}-goal-${name}-${w}x${h}${full ? '-full' : ''}.jpg`, type: 'jpeg', quality: 75 });
          const x = await p.evaluate(() => { const r = (q) => { const e = document.querySelector(q); return e && e.offsetParent !== null && !e.hidden ? e.getBoundingClientRect() : null; }; const g = document.querySelector('.g-stand .p2 > path[fill="none"]').getBoundingClientRect(), line = r('.g-line'), gold = r('.g-line i'), rows = [...document.querySelectorAll('.g-list > div, .g-top')].filter((e) => e.offsetParent).map((e) => { const [a, b] = [...e.children].map((c) => c.getBoundingClientRect()); return { apart: b.right <= line.right + 2 && (a.right <= b.left + 1 || a.bottom <= b.top + 8), end: Math.max(a.bottom, b.bottom), says: e.innerText.replace(/\s+/g, ' ').trim() }; }), foot = r('.g-foot'), size = (q) => getComputedStyle(document.querySelector(q)).fontSize; const mid = g.left + g.width / 2;
            return { says: rows.map((e) => e.says), foot: foot && { says: document.querySelector('.g-foot').innerText, wide: Math.round(document.querySelector('.g-foot').scrollWidth - foot.width) }, turned: document.body.classList.contains('turned'), feet: Math.round(g.bottom - line.top), glass: [g.left - line.left, line.right - g.right].map(Math.round), card: Math.round(document.querySelector('.w-goal').getBoundingClientRect().bottom - innerHeight), under: Math.round(mid - gold.right), tick: r('.g-tick') && Math.round(mid - r('.g-tick').left - 1), over: Math.max(...rows.map((e) => e.end)) - g.top, wide: document.documentElement.scrollWidth - innerWidth, sum: rows.every((e) => e.apart), titles: [size('.g-title'), size('.w-top h2')], glasses: document.querySelectorAll('.w-goal .gls').length }; });
          const short = (v) => v < 1000 ? `${v}` : v < 1e6 ? `${v / 1000}K` : `${v / 1e6}M`; const next = goals.find((g) => tipped < g.at); const sats = tipped.toLocaleString('en-GB'); const like = (re, t) => new RegExp(`^${re.replaceAll('.', '\\.').replaceAll('£', '£[\\d,.]+')}$`).test(t);
          if (full) ok(`${at}: one line, the next goal and what it’s out of`, x.says.length === 1 && like(next ? `${next.label} ${sats} of ${short(next.at)} sats` : `Cheers! ${sats} sats`, x.says[0]), JSON.stringify(x.says));
          else { ok(`${at}: both goals listed with what they come to, a tick by one that’s met`, x.says.length === goals.length && goals.every((g, i) => like(`${g.label}${tipped >= g.at ? ' ✓' : ''} £ / ${short(g.at)} sats`, x.says[i])), JSON.stringify(x.says)); if (w >= 1160 && !['long', 'minute'].includes(name)) ok(`${at}: the whole card in the window`, x.card <= 0, `${x.card} px`); ok(`${at}: under the line only what’s in so far`, thanks ? !x.foot : like(next ? `£ / ${sats} sats so far` : `Cheers! £ / ${sats} sats`, x.foot?.says) && x.foot.wide <= 0, JSON.stringify(x.foot)); }
          ok(`${at}: one glass, on the line and under the words`, x.glasses === 1 && (x.turned || (x.glass.every((v) => v >= -4) && x.over <= 3 && Math.abs(x.feet) <= 4)), JSON.stringify(x)); ok(`${at}: nothing wider than the window, no words over each other`, x.turned || (x.wide <= 0 && x.sum), JSON.stringify(x)); ok(`${at}: both titles one size`, x.titles[0] === x.titles[1], x.titles.join(' '));
          if (tipped && !x.turned && tipped < goals.at(-1).at) ok(`${at}: it stands over the end of the gold`, Math.abs(x.under) <= 2, `${x.under} px`); if (name === 'first' && !x.turned) ok(`${at}: and over the mark when the first is met`, Math.abs(x.tick) <= 2, `${x.tick} px`);
        }
        await p.context().close();
      }));
    },
    // Move sats out, and no wallet takes them (Rajesh, 30 Dec): still theirs after a reload, and pasted back they're in the wallet, never said to have moved.
    async out() {
      const n = await night({ stream: { mode: 'free' } }, 'on'); const p = await open(); p.context().on('page', (q) => q.close().catch(() => {})); await go(p, n.at('?new&as=home'));
      const btn = (t) => p.locator('.w-under button:visible, .player button:visible', { hasText: t }).first(); const card = () => p.locator('.w-under').innerText(); const says = (re) => p.waitForFunction((r) => new RegExp(r).test(document.querySelector('.w-under').innerText), re, { timeout: 20_000 }).then(() => true, () => false);
      await btn(/^Add sats/).click(); await btn(/Add test sats/).click(); await btn('Move sats out').waitFor(); await btn('Move sats out').click(); ok(`${engine} out: on their way, to open or to copy`, await says('on their way') && await p.locator('.w-out').isVisible(), await card());
      await p.reload(); await p.locator('body.ready').waitFor(); ok(`${engine} out: still theirs after a reload`, await says('on their way') && await p.locator('.w-out').isVisible(), await card());
      const token = await p.evaluate(() => Object.values(localStorage).map((v) => { try { return JSON.parse(v)?.token; } catch { return null; } }).find((x) => /^cashu/.test(x || ''))); await btn(/^Add sats/).click(); await btn('Paste sats').click(); await p.locator('.ad-field input').fill(token);
      ok(`${engine} out: pasted back, in the wallet`, await says('[1-9][\\d,]* ?sats[\\s\\S]*Move sats out'), await card()); await nap(3200); const now = await card(); ok(`${engine} out: no longer on their way, and never said to have moved`, !/on their way|moved to your own/.test(now) && !(await p.locator('.w-out').isVisible()), now); await p.context().close();
    },
    // A card tip on a real gig: Stripe's own form (a stand-in as tall and as late as the real one), its press in sight in every window.
    async card() {
      const n = await night({ stream: { mode: 'free' } }, 'on'); const p = await open([412, 762]);
      await p.route('https://js.stripe.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.Stripe = () => ({ confirmPayment: async () => ({ error: { message: "Your card was declined." } }), elements: () => ({ submit: async () => ({}), create: () => ({ mount(el) { setTimeout(() => { el.innerHTML = "<div style=height:300px></div>"; }, 500); }, on() {} }), update() {}, getElement() {} }) });' }));
      const made = []; await p.route('**/api/card-tip', (r) => { made.push(r.request().postDataJSON()); return r.fulfill({ json: { secret: 's' } }); });
      for (const [w, h] of [...PHONES, ...WIDE]) {
        await p.setViewportSize({ width: w, height: h }); await go(p, n.at('?new&as=home')); await p.locator('#say-text').click(); await p.keyboard.type('Cheers Longy'); await p.locator('.seg [data-m=card]').click(); await p.locator('#say-sats').click(); await p.keyboard.type('7'); await p.keyboard.press('Enter'); await p.locator('.cardbox .btn.primary:enabled').waitFor(); await nap(900); const at = `${engine} card ${w}x${h}`;
        if (SHOTS) await p.screenshot({ path: `${SHOTS}/${engine}-card-${w}x${h}.jpg`, type: 'jpeg', quality: 70 });
        const x = await p.evaluate(() => { const b = document.querySelector('.cardbox .btn.primary'), r = b.getBoundingClientRect(); return { hit: document.elementFromPoint(r.left + r.width / 2, r.bottom - 4) === b, says: b.textContent, words: document.querySelector('.cb-words')?.textContent, wide: document.documentElement.scrollWidth - innerWidth }; });
        ok(`${at}: Pay is in sight, nothing over it`, x.hit && x.says === 'Pay £7' && x.words === '“Cheers Longy”' && x.wide <= 0, JSON.stringify(x));
        await p.locator('.cardbox .btn.primary').click(); await p.locator('.cb-said', { hasText: 'declined' }).waitFor(); ok(`${at}: refused, and said in sight`, await p.evaluate(() => { const r = document.querySelector('.cb-said').getBoundingClientRect(); return r.bottom <= innerHeight + 1 && r.top >= 0; }));
        await p.locator('.cardbox .linkish').click(); ok(`${at}: Cancel, and nothing typed is lost`, (await p.locator('#say-text').inputValue()) === 'Cheers Longy' && (await p.locator('#say-sats').inputValue()) === '7');
      }
      ok(`${engine} card: asked for what was shown`, made.length === PHONES.length + WIDE.length && made.every((d) => d.pence === 700 && d.text === 'Cheers Longy'), JSON.stringify(made[0]));
    },
    // After End night, with a replay (Rajesh, 30 Dec): a ticket holder's and a stranger's; the comments for whoever paid, and nobody else.
    async replay() {
      const n = await night({ stream: { mode: 'ticket' }, ticket: { on: false }, online: { price: 2000, fiat: null }, lastOrders: '02:02', replay: { mode: 'on', price: null, fiat: 4 }, goals: [{ label: 'Encore', at: 5000 }] }, 'on'); const SAID = ['Southend in the house', 'Louder please', 'What a noise'];
      const fan = await open(); await fan.goto(n.at('?new&as=home')); await fan.waitForURL(/ticket/); await fan.locator('.tp-pay:visible', { hasText: 'Bitcoin' }).first().click(); await fan.locator('#tp-bought:not([hidden])').waitFor({ timeout: 60_000 }); await go(fan, n.at('?new&as=home'));
      for (const text of SAID) { const { pass } = await ask(n.host, 'POST', '/api/pass'); await new Promise((yes, no) => { const r = http.request({ host: SITE.hostname, port: SITE.port, method: 'POST', path: '/api/message', headers: { Host: n.host, Origin: `http://${n.host}`, 'Content-Type': 'application/json', 'X-Pass': pass } }, (x) => { x.resume(); x.on('end', yes); }); r.on('error', no); r.end(JSON.stringify({ text })); }); }
      const reads = (p) => p.locator('#feed li').allInnerTexts().then((l) => l.map((x) => x.split('\n').pop()).filter((x) => SAID.includes(x))); await fan.locator('#feed li', { hasText: SAID[2] }).waitFor(); await n.to('closed'); await fan.locator('.rp.low').waitFor({ timeout: 15_000 });
      ok(`${engine} replay: a page left open keeps the comments`, (await reads(fan)).length === 3 && (await fan.locator('#chat').isVisible()) && !(await fan.locator('#say').isVisible())); await go(fan, n.at('?new&as=home')); await fan.locator('#feed li').first().waitFor(); ok(`${engine} replay: and opened again with a ticket`, (await reads(fan)).length === 3 && /^Yours to watch twice, until/.test(await fan.locator('.rp').innerText()));
      ok(`${engine} replay: the artist’s cheers where the comment box was`, /^Cheers for coming!\s*Longy$/.test(await fan.locator('.w-bye').innerText())); await each(fan, 'replay-ticket');
      const twice = async () => { const q = await open(); const sent = []; q.on('request', (r) => { if (paid(r)) sent.push(1); }); await go(q, n.at('?new&as=home')); await q.locator('.rp .btn').click(); await q.locator('.adds .btn.primary').waitFor(); await q.locator('.of-shut:visible').first().click(); await nap(300); await q.locator('.w-purse .btn:visible', { hasText: 'Add sats' }).click(); await q.locator('.ad-num').waitFor(); await q.locator('.adds [data-k=custom]').click(); for (let i = 0; i < 60 && Number((await q.locator('.ad-num').innerText()).replace(/\D/g, '')) < 11_000; i += 1) await q.locator('.adds [aria-label=More]').click(); await q.locator('.adds .btn.primary').click(); await q.locator('.adds').waitFor({ state: 'hidden', timeout: 30_000 }); await nap(1500); ok(`${engine} replay: sats added for no reason given play nothing`, !(await q.locator('body.playing').count()) && !sent.length); await q.locator('.rp .btn').dblclick(); await q.locator('body.playing').waitFor({ timeout: 20_000 }); await nap(1500); ok(`${engine} replay: pressed twice, paid once`, sent.length === 1, `${sent.length} payments`); };
      const paid = (r) => /\/api\/replay\/buy/.test(r.url()) && Object.keys(r.headers()).some((h) => /cashu/i.test(h));
      const p = await open(); const pays = []; p.on('request', (r) => { if (paid(r)) pays.push(1); }); await go(p, n.at('?new&as=home')); ok(`${engine} replay: a stranger reads none of them`, !(await reads(p)).length && !(await p.locator('#chat').isVisible())); ok(`${engine} replay: the price and the terms, once`, /^Watch it again\s+Watch · [\d,]+ sats\s*· £4\s+Twice through, until .+ It starts at once, so you can’t cancel it\.$/i.test((await p.locator('.rp').innerText()).trim()), await p.locator('.rp').innerText());
      await each(p, 'replay-pay'); for (const [w, h] of [...PHONES, ...WIDE]) { await p.setViewportSize({ width: w, height: h }); await nap(120); const x = await p.evaluate(() => { const b = (q) => document.querySelector(q).getBoundingClientRect(); return { pic: b('.player').bottom - b('.rp p').bottom, badge: b('.rp h2').top - b('.replay-badge').bottom, side: b('.rp h2').left - b('.replay-badge').right, press: b('.rp .btn').height, wallet: b('.w-purse').top < innerHeight }; }); ok(`${engine} replay-pay ${w}x${h}: all of it on the picture, clear of the badge`, x.pic >= 4 && (x.badge >= 0 || x.side >= 6) && x.press >= 44 && x.wallet, JSON.stringify(x)); }
      await p.setViewportSize({ width: 1280, height: 700 }); await p.locator('.rp .btn').click(); await p.locator('.ad-num').waitFor(); const cost = Number((await p.locator('.rp .btn').innerText()).replace(/\D*([\d,]+) sats[^]*/, '$1').replace(/,/g, '')); const add = Number((await p.locator('.ad-num').innerText()).replace(/\D/g, '')); ok(`${engine} replay: Add sats offers enough for it`, add > cost && add <= cost + 110, `${add} for ${cost}`);
      await p.locator('.adds .btn.primary').click(); await p.waitForFunction((c) => Number(document.querySelector('.w-big').textContent.replace(/\D/g, '')) >= c, cost, { timeout: 30_000 }); await p.locator('.adds').waitFor({ state: 'hidden' }); await p.locator('body.playing').waitFor({ timeout: 20_000 }); await nap(1200); ok(`${engine} replay: the sats in, it's paid for once and plays by itself`, !(await p.locator('.rp').isVisible()) && pays.length === 1, `${pays.length} payments`);
      await p.locator('#feed li', { hasText: SAID[0] }).waitFor({ timeout: 15_000 }); ok(`${engine} replay: and the comments are there to read`, (await reads(p)).length === 3); await p.locator('#play').click(); await go(p, n.at('?new&as=home')); ok(`${engine} replay: theirs after a reload, nothing to pay`, await p.locator('.rp.low').isVisible());
      await changed(p, '**/api/tick?*', (j) => ({ replay: { ...j.replay, state: 'gone' }, messages: [], goals: [] })); await go(p, n.at('?new&as=home')); await p.locator('.after-gone').waitFor({ timeout: 15_000 }); ok(`${engine} replay: gone says so`, /^The replay has gone\s+Replays stay for 7 days\.$/i.test((await p.locator('.rp').innerText()).trim()) && !(await p.locator('#big-play').isVisible())); await each(p, 'replay-gone'); await twice();
    },
    // A mint that can't be reached (Rajesh, 30 Dec: the card offered only to give the artist sats he didn't have): said, and nothing to press.
    async shut() {
      for (const mode of ['free', 'pay']) {
        const n = await night({ stream: { mode, ...(mode === 'pay' ? { perMinute: 60 } : {}) } }, 'on'); const { mint } = await n.api('GET', '/api/show'); const p = await open(); await p.route((u) => u.origin === new URL(mint.url).origin, (r) => r.abort());
        await p.goto(n.at('?new&as=home')); await p.locator('body.ready').waitFor(); const shown = () => p.locator('.w-purse .w-btns .btn:visible').allInnerTexts(); const first = await shown();
        ok(`${engine} shut ${mode}: before the wallet opens, nothing to give or move`, first.every((x) => x === 'Add sats'), first); await p.locator('.w-line', { hasText: 'didn’t open' }).waitFor({ timeout: 25_000 }); const then = await shown(); ok(`${engine} shut ${mode}: nothing to press`, !then.length, then);
      }
    },
    // The artist sells for real, so no film stands in for the stream (sp01b): no Play till it's there, none while it's dropped, then Play again.
    async stream() {
      for (const mode of ['pay', 'free']) {
        const n = await night({ stream: { mode, ...(mode === 'pay' ? { perMinute: 60 } : {}) } }, 'on');
        for (const [w, h] of [[390, 664], [1280, 700]]) {
          const at = `${engine} stream ${mode} ${w}`; const p = await open([w, h]); const asked = []; let live = false; p.on('request', (r) => { if (/\/api\/set|\.mp4/.test(r.url())) asked.push(r.url()); });
          await p.route((u) => u.host === n.host && !/^\/(api|js|fonts)\//.test(u.pathname) && !/\.\w+$/.test(u.pathname), async (r) => { const res = await r.fetch().catch(() => null); if (res) await r.fulfill({ response: res, body: (await res.text()).replace(/(id="w-first"[^>]*>)[^<]*/, '$1{}') }); }); await changed(p, '**/api/show', () => ({ film: false })); await changed(p, '**/api/stage*', () => ({ live })); await changed(p, '**/api/tick?*', () => ({ live })); await p.route('**/api/live/token*', (r) => r.fulfill({ status: 409, json: { error: 'not_live' } }));
          const play = p.locator('#play:visible, #big-play:visible').first(); const says = async () => (await p.locator('#status').textContent()).trim();
          await go(p, n.at('?new&as=home')); await p.locator('.b4', { hasText: 'Starting now' }).waitFor(); ok(`${at}: not there: no Play`, !(await play.isVisible()));
          if (mode === 'pay' && w > 760) { await p.locator('.w-purse .btn:visible', { hasText: 'Add sats' }).click(); await p.locator('.on-film.adds').waitFor(); ok(`${at}: Add sats open: no words behind it`, !(await p.locator('.b4').isVisible())); await p.locator('.of-shut:visible').first().click(); await p.locator('.b4').waitFor(); }
          live = true; await play.waitFor(); ok(`${at}: there: Play, and no word on the picture`, !(await p.locator('.b4').isVisible()));
          live = false; await play.waitFor({ state: 'hidden' }); ok(`${at}: dropped: said once, under the picture`, (await says()) === 'The stream has stopped.' && !(await p.locator('.b4').isVisible()), await says());
          live = true; await play.waitFor(); ok(`${at}: back: Play, and the line gone`, !(await says())); ok(`${at}: no film asked for`, !asked.length, asked[0]);
          if (mode === 'free' && w < 760) { await play.click(); await p.locator('body.playing').waitFor(); live = false; await p.locator('body.stopped').waitFor({ timeout: 25_000 }); ok(`${at}: dropped while it plays: stopped, and said`, !(await play.isVisible()) && (await says()) === 'The stream has stopped.', await says()); live = true; await play.waitFor(); }
          await p.context().close();
        }
      }
      // Mod, then Back (31 Dec): the page comes back as it was left, and the stream starts again from now. Stopped, it stays stopped.
      const n = await night({ stream: { mode: 'free' } }, 'on'); const p = await open(); const starts = []; await changed(p, '**/api/stage*', () => ({ live: true })); await changed(p, '**/api/tick?*', () => ({ live: true }));
      await p.route('**/api/live/token*', (r) => { starts.push(/start=1/.test(r.request().url())); return r.fulfill({ json: { url: 'https://stream.test/token/manifest/video.m3u8', every: 30 } }); }); await p.route('https://stream.test/**', () => {}); // a stream that never answers: only the asking is looked at
      const back = async () => { await p.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))); await nap(600); }; const again = () => starts.filter(Boolean).length;
      await go(p, n.at('?new&as=home')); await p.locator('#big-play:visible, #play:visible').first().click(); await p.locator('body.playing.live-video').waitFor(); await nap(500); const first = again(); await back(); ok(`${engine}: back from another page: the stream starts again from now`, first === 1 && again() === 2 && await p.locator('body.playing').count() === 1, `${first}, then ${again()}`);
      await p.locator('#play').click(); await p.locator('body.stopped').waitFor(); await back(); ok(`${engine}: stopped before, stopped after`, again() === 2 && await p.locator('body.stopped').count() === 1, `${again()}`); await p.context().close();
    },
    // ww01: both ways to watch on sale. The gig's link is its prices, in sight and none of them amber; By the minute opens the picture.
    async ways() {
      const n = await night({ stream: { mode: 'pay', whole: true, perMinute: 150, freeMinutes: null }, online: { price: 26_000, fiat: null } }, 'on'); const p = await open(); await p.goto(n.at('?new')); await p.waitForURL(/\/ticket/); await p.locator('#tw-go:visible', { hasText: 'Watch now' }).waitFor();
      for (const [w, h] of [...PHONES, ...WIDE]) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(140); const at = `${engine} ways ${w}x${h}`; if (SHOTS) await p.screenshot({ path: `${SHOTS}/${engine}-ways-ticket-${w}x${h}.jpg`, type: 'jpeg', quality: 70 });
        const x = await p.evaluate(() => { const seen = (e) => e.offsetWidth > 0 && getComputedStyle(e).visibility !== 'hidden'; const b = [...document.querySelectorAll('#tp-cards button, #tp-cards a')].filter(seen); const r = b.map((e) => e.getBoundingClientRect()); return { wide: document.documentElement.scrollWidth - innerWidth, n: b.length, last: Math.max(...r.map((q) => q.bottom)), thumb: Math.min(...r.map((q) => q.height)), amber: [...document.querySelectorAll('button, a')].filter((e) => seen(e) && getComputedStyle(e).backgroundColor === 'rgb(217, 149, 58)').length, cut: b.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent.trim()), words: b.map((e) => e.innerText.replace(/\s+/g, ' ').trim()).join(' | ') }; });
        ok(`${at}: no wider than the window`, x.wide <= 0, x.wide); ok(`${at}: every price in sight, a thumb high, none amber, none cut`, x.n === 3 && x.last <= h && x.thumb >= 44 && !x.amber && !x.cut.length, JSON.stringify(x)); }
      await p.setViewportSize({ width: 1280, height: 700 }); await p.locator('#tw-go').click(); await p.locator('body.ready.watch').waitFor(); await p.locator('.c-stop span', { hasText: 'Never more than 26,000' }).waitFor(); ok(`${engine} ways: By the minute opens the picture`, /as=home/.test(p.url()), p.url()); await each(p, 'ways');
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
  // A few at a time: with twenty pages at once Safari's engine gives up on some.
  const some = (names) => Promise.all(names.filter((k) => parts[k] && ONLY.test(k)).map((k) => parts[k]().catch(async (e) => { ok(`${engine} ${k}`, false, String(e.message).split('\n').slice(0, 2).join(' ')); if (SHOTS) for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) await p.screenshot({ path: `${SHOTS}/${engine}-fail-${k}-${i}.png` }).catch(() => {}); })));
  await some(['pay', 'home', 'chat']); await some(['card', 'room', 'replay']); await some(['goal', 'out', 'shut']); await some(['stream', 'ways']);
  const threw = oops.filter((x) => !/Failed to fetch mint/.test(x)); // 'shut' cuts the mint off
  ok(`${engine}: the page never threw`, !threw.length, [...new Set(threw)].slice(0, 3).join(' | ')); await browser.close();
}
const t = Date.now();
for (const e of (process.env.ENGINES || 'chromium,webkit').split(',')) await run(e);
console.log(`${bad.length ? `✕ ${bad.length} wrong of ${good + bad.length}` : `✓ the show page, ${good} checks`} (${Math.round((Date.now() - t) / 1000)} s)`); process.exit(bad.length ? 1 : 0);
