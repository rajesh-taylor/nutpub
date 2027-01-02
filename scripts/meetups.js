// Free meetups (/meetups, fm01) in Chrome's engine and Safari's, on a running local server: the four phones and the button that
// changes them, all together and by a press only; Try demo opening the one that's showing; the second meetup's pictures not asked for
// till the first four are there; no signal; the menu and its Sign in; and the page whole at every window size.
//   SITE=http://localhost:8841 node scripts/meetups.js   (ENGINES=webkit: one engine; SHOTS=<folder>: pictures)
import net from 'node:net';
import { existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MEETUPS, STEPS } from '../client/meetups.js';
import { quiet } from './quiet.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
net.setDefaultAutoSelectFamilyAttemptTimeout(3000);
const SITE = new URL(process.env.SITE || 'http://localhost:8787');
const ENGINES = (process.env.ENGINES || 'chromium,webkit').split(',').map((e) => e.trim()).filter(Boolean); const SHOTS = process.env.SHOTS || '';
if (!/^(localhost|127\.0\.0\.1)$/.test(SITE.hostname)) { console.log(`✕ localhost only, not ${SITE.host}`); process.exit(1); }
const dir = [process.env.PLAYWRIGHT, `${ROOT}node_modules/playwright`, `${ROOT}../refueler-share/node_modules/playwright`].filter(Boolean).find((d) => existsSync(`${d}/package.json`));
if (!dir) { console.log('✕ Playwright not found (see scripts/pages.js)'); process.exit(1); }
const playwright = (await import(pathToFileURL(createRequire(`${dir}/`).resolve(dir)).href)).default;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const LAPTOPS = [[1280, 700], [1000, 700], [850, 700], [1280, 800], [1440, 789], [1512, 860], [1920, 970], [1280, 620], [1024, 768], [820, 1080], [1520, 1090], [2560, 1300]];
const PHONES = [[375, 553], [375, 610], [390, 664], [402, 681], [430, 739], [440, 763], [360, 632], [412, 762], [412, 915], [375, 812], [448, 829], [744, 1026]]; // the main phones' real windows (scripts/door-open.js), and the two sizes every page is checked at
const STEPS4 = Object.keys(STEPS); let bad = 0; let n = 0;

async function run(engine) {
  const ok = (what, yes, got = '') => { n += 1; if (!yes) { bad += 1; console.log(`✕ ${engine} ${what}: ${typeof got === 'string' ? got : JSON.stringify(got)}`); } };
  const browser = await quiet(playwright[engine].launch({ args: engine === 'chromium' ? ['--host-resolver-rules=MAP *.localhost 127.0.0.1, MAP localhost 127.0.0.1', '--mute-audio'] : [] }));
  const open = async ([width, height], more = {}, before = null) => {
    const phone = width <= 760; const ctx = await browser.newContext({ viewport: { width, height }, locale: 'en-GB', deviceScaleFactor: phone ? 3 : 2, ...(phone ? { hasTouch: true, isMobile: true } : {}), ...more });
    const p = await ctx.newPage(); p.setDefaultTimeout(15_000); p.on('pageerror', (e) => ok('no page errors', false, e.message)); await before?.(p, ctx);
    await p.goto(new URL('/meetups', SITE).href, { waitUntil: 'domcontentloaded' }); return p;
  };
  // Which meetup each of the four shows, and what Try demo and the other button say.
  const now = (p) => p.evaluate(() => ({ four: [...document.querySelectorAll('.four img')].map((i) => /meetups\/(\w+)-(\w+)-/.exec(i.currentSrc || i.src).slice(1).join(' ')), go: document.getElementById('go').getAttribute('href'), says: document.getElementById('go').ariaLabel || document.getElementById('go').getAttribute('aria-label'), other: document.getElementById('other').innerText.replace(/\s+/g, ' ').trim(), said: document.getElementById('said').textContent }));
  const isAll = (s, key) => { const o = key === 'ravens' ? 'bakers' : 'ravens'; return s.four.join() === STEPS4.map((x) => `${key} ${x}`).join() && s.go === `/try/${key}` && s.says === `Try demo: ${MEETUPS[key].name}` && s.other === `See ${MEETUPS[o].name}`; };
  const drawn = (p) => p.waitForFunction(() => [...document.querySelectorAll('.four img')].every((i) => i.complete && i.naturalWidth));
  // Every frame from here on: which meetups the four are showing between them, and whether each picture is there.
  const watch = (p) => p.evaluate(() => { window.seen = new Set(); const each = () => { const all = [...document.querySelectorAll('.four img')]; window.seen.add([...new Set(all.map((i) => /meetups\/(\w+)-/.exec(i.src)[1]))].join('+') + (all.every((i) => i.complete && i.naturalWidth) ? '' : ' with a gap') + (all.length === 4 ? '' : ` ${all.length} phones`)); requestAnimationFrame(each); }; each(); });
  const seen = async (p) => { await p.waitForTimeout(150); return p.evaluate(() => [...window.seen]); }; const later = async (p, key) => { for (let i = 0; i < 80 && !isAll(await now(p), key); i += 1) await p.waitForTimeout(50); return now(p); };
  const hold = (key) => { let go; const until = new Promise((r) => { go = r; }); return { go, on: (p) => p.route(new RegExp(`/meetups/${key}-`), async (r) => { await until; await r.continue().catch(() => {}); }) }; };

  async function pressing() { // a press changes all four, there and back, and nothing else moves
    const p = await open([1280, 800]); await drawn(p); ok('opens on the Ravens', isAll(await now(p), 'ravens'), await now(p)); await watch(p);
    await p.waitForTimeout(1500); ok('nothing changes by itself', isAll(await now(p), 'ravens') && (await seen(p)).join() === 'ravens', await seen(p));
    const box = () => p.evaluate(() => ['go', 'other'].map((i) => { const r = document.getElementById(i).getBoundingClientRect(); return [r.x, r.y, r.width].map(Math.round).join(' '); }).join(' · ')); const was = await box();
    for (const key of ['bakers', 'ravens', 'bakers']) { await p.locator('#other').click(); const s = await later(p, key); ok(`a press: all four are the ${key}, and both buttons`, isAll(s, key), s); ok('neither button has moved', (await box()) === was, [was, await box()]); }
    ok('never one alone, and never a gap', (await seen(p)).sort().join() === 'bakers,ravens', await seen(p)); ok('said to a screen reader', (await p.locator('#showing').textContent()) === 'Showing Pudding Lane Bakers');
    for (let i = 0; i < 5; i += 1) await p.locator('#other').click({ delay: 0, noWaitAfter: true }); await p.waitForTimeout(300); const s = await now(p); ok('five quick presses: still all one meetup', isAll(s, 'ravens') || isAll(s, 'bakers'), s); ok('and no mix on the way', (await seen(p)).sort().join() === 'bakers,ravens', await seen(p)); await p.context().close();
  }
  async function loading() { // the second meetup's pictures: only once the first four are there
    const first = hold('ravens'); const second = hold('bakers'); const asked = [];
    const p = await open([1280, 800], {}, async (q) => { await first.on(q); await second.on(q); q.on('request', (r) => { const m = /\/meetups\/(\w+)-(\w+)-/.exec(r.url()); if (m) asked.push(m[1]); }); });
    await p.waitForTimeout(1200); ok('the Ravens’ four are asked for, the Bakers’ aren’t yet', asked.join() === 'ravens,ravens,ravens,ravens', asked);
    first.go(); await drawn(p); for (let i = 0; i < 60 && asked.length < 8; i += 1) await p.waitForTimeout(50); ok('then the Bakers’ four, once each', asked.join() === [...Array(4).fill('ravens'), ...Array(4).fill('bakers')].join(), asked);
    await watch(p); await p.locator('#other').click(); await p.waitForTimeout(500); ok('pressed before they’ve come: the Ravens stay, all four', isAll(await now(p), 'ravens'), await now(p));
    second.go(); const s = await later(p, 'bakers'); ok('and they change together when they have', isAll(s, 'bakers') && (await seen(p)).sort().join() === 'bakers,ravens', [s, await seen(p)]); await p.context().close();
  }
  async function noSignal() { // one of the four doesn't come
    let broken = true; const p = await open([412, 762], {}, (q) => q.route(/\/meetups\/bakers-in-/, (r) => (broken ? r.abort() : r.continue())));
    await drawn(p); await watch(p); await p.waitForTimeout(600); await p.locator('#other').tap(); await p.waitForFunction(() => document.getElementById('said').textContent); let s = await now(p);
    ok('one picture missing: all four stay, and it says so', isAll(s, 'ravens') && s.said === 'No signal. Press again.' && (await seen(p)).join() === 'ravens', s); broken = false;
    await p.locator('#other').tap(); s = await later(p, 'bakers'); ok('pressed again with a signal: all four', isAll(s, 'bakers') && !s.said, s); await p.context().close();
  }
  async function demos(key) { // Try demo opens the one that's showing, a stage of their own on the ticket page
    const p = await open(key === 'ravens' ? [1280, 800] : [412, 762]); await drawn(p); if (key === 'bakers') { await p.locator('#other').tap(); await later(p, key); }
    await p.locator('#go').click(); await p.waitForURL((u) => u.pathname === '/ticket', { timeout: 25_000 }); await p.locator('#get-free').waitFor();
    ok(`Try demo opens the ${key}`, (await p.locator('#tp-artist').textContent()).toLowerCase() === MEETUPS[key].name.toLowerCase(), await p.locator('#tp-artist').textContent()); await p.context().close();
  }
  async function menu() {
    const p = await open([412, 762]); const m = p.locator('#menu'); ok('Menu says so on a phone too', await m.locator('summary b').isVisible());
    await m.locator('summary').tap(); ok('Sign in and Free meetups', (await m.locator('li a:visible').allTextContents()).join() === 'Sign in,Free meetups'); if (SHOTS) await p.screenshot({ path: `${SHOTS}/${engine}-menu.png` });
    await p.touchscreen.tap(20, 400); ok('a press anywhere else closes it', !(await m.evaluate((e) => e.open))); await m.locator('summary').tap(); await p.keyboard.press('Escape'); ok('so does Escape', !(await m.evaluate((e) => e.open)));
    await m.locator('summary').tap(); await m.locator('a', { hasText: 'Sign in' }).tap(); await p.waitForURL(/\/join#back$/); await p.locator('#back-go').waitFor();
    ok('Sign in: that and nothing else', (await p.locator('#ask-head').textContent()) === 'Sign in' && (await p.locator('#back-go').textContent()) === 'Sign in with your passkey' && !(await p.locator('#code').isVisible()) && !(await p.locator('#code-go').isVisible()), await p.locator('#ask').innerText()); if (SHOTS) await p.screenshot({ path: `${SHOTS}/${engine}-sign-in.png` });
    await p.locator('#to-code').tap(); await p.locator('#code').waitFor(); ok('Got an invite? is the code box, as /join was', (await p.locator('#ask h1').textContent()) === 'Your NutPub stage' && await p.locator('#code-go').isVisible() && (await p.locator('#back-go').textContent()) === 'Sign in'); await p.context().close();
  }
  async function noScript() { const p = await open([1280, 800], { javaScriptEnabled: false }); await p.waitForTimeout(500); ok('with no script: the Ravens, and Try demo is a link', (await p.locator('.four img').count()) === 4 && (await p.locator('#go').getAttribute('href')) === '/try/ravens'); await p.context().close(); }
  async function sizes(list) {
    for (const size of list) {
      const p = await open(size); await drawn(p); await p.evaluate(() => document.fonts.ready); const name = `${size.join('×')}`;
      for (const key of ['ravens', 'bakers']) {
        if (key === 'bakers') { await p.locator('#other').click(); await later(p, key); await p.waitForTimeout(250); }
        const at = await p.evaluate(() => {
          const box = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; }; const all = (q) => [...document.querySelectorAll(q)];
          return { W: innerWidth, H: innerHeight, wide: document.documentElement.scrollWidth - innerWidth, glass: all('.glass').map(box), caps: all('.four figcaption').map((e) => ({ ...box(e), text: e.textContent })), hint: box(document.querySelector('.hint')), foot: all('.foot a').map(box), title: box(document.querySelector('h1')), top: [box(document.querySelector('.mark')).l, box(document.querySelector('.menu-btn')).r], tall: document.documentElement.scrollHeight, go: box(document.getElementById('go')), other: box(document.getElementById('other')),
            cut: all('h1, figcaption, .two > *, .hint').filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent.trim().slice(0, 30)), amber: all('a, button').filter((e) => getComputedStyle(e).backgroundColor === 'rgb(217, 149, 58)').length, soft: all('.four img').map((i) => (Number(/-(\d+)\.webp/.exec(i.currentSrc)[1]) / (i.getBoundingClientRect().width * devicePixelRatio)).toFixed(2)) };
        });
        const what = `${name}, ${key}`; const phone = size[0] <= 760; ok(`${what}: nothing off the side`, at.wide <= 0, at.wide); ok(`${what}: no words cut`, !at.cut.length, at.cut); ok(`${what}: one amber press`, at.amber === 1, at.amber);
        ok(`${what}: both buttons in sight`, Math.max(at.go.b, at.other.b) <= at.H - 6 || at.H < 640 && !phone, [at.go.b, at.H]); ok(`${what}: the small line whole or not there yet`, at.hint.b <= at.H || at.hint.t >= at.H, [at.hint.t, at.hint.b, at.H]);
        ok(`${what}: four alike, above the buttons`, new Set(at.glass.map((g) => `${Math.round(g.w)} ${Math.round(g.h)} ${Math.round(g.t)}`)).size === 1 && at.glass[0].b <= at.go.t - 8, at.glass); ok(`${what}: the captions apart, on one line`, at.caps.every((c, i) => c.h < 24 && (!i || c.l >= at.caps[i - 1].r + 6)), at.caps.map((c) => [c.l, c.r]));
        ok(`${what}: sharp`, at.soft.every((x) => Number(x) >= 0.99), at.soft);
        if (phone) { const [a, b] = at.glass; ok(`${what}: the first in the middle, the next one’s edge in sight`, Math.abs((a.l + a.r) / 2 - at.W / 2) <= 1.5 && b.l < at.W - 12, [a.l, a.r, b.l]); } else ok(`${what}: all four in sight`, at.glass[0].l >= 0 && at.glass[3].r <= at.W, at.glass);
        ok(`${what}: the footer, in line with the top, under everything`, at.foot.length === 3 && Math.abs(at.foot[0].l - at.top[0]) <= 1 && at.foot.every((f) => f.r <= at.top[1] + 1 && f.t >= at.hint.b + 8 && f.b <= at.tall), [at.foot, at.top]);
        if (!phone && (size[1] >= 740 || size[0] <= 900)) ok(`${what}: air under the title and over the buttons, and the footer in sight, or wholly under a laptop’s screen`, at.caps[0].t - at.title.b >= 30 && at.go.t - at.glass[0].b >= 27 && (size[1] >= 900 ? at.tall <= at.H : at.hint.b <= at.H && at.foot.every((f) => f.t >= at.H || f.b <= at.H)), [at.caps[0].t - at.title.b, at.go.t - at.glass[0].b, at.foot[0].b, at.tall, at.H]); // his, 2 Jan
        if (size[0] === 1520) ok(`${what}: as wide as a big window lets it`, at.glass[3].r - at.glass[0].l > 1380 && at.foot[0].b <= at.H, [at.glass[0].l, at.glass[3].r]); // his window, 2 Jan
        if (SHOTS) await p.screenshot({ path: `${SHOTS}/${engine}-${size.join('x')}-${key}.png` });
      }
      if (size[0] <= 760) { await p.evaluate(() => { document.getElementById('four').scrollLeft = 9999; }); await p.waitForTimeout(300); const r = await p.evaluate(() => { const g = [...document.querySelectorAll('.glass')].at(-1).getBoundingClientRect(); return [Math.round((g.left + g.right) / 2 - innerWidth / 2)]; }); ok(`${name}: the last one swipes to the middle`, Math.abs(r[0]) <= 2, r); await p.locator('#other').click(); await later(p, 'ravens'); await p.waitForTimeout(100); ok(`${name}: a press goes back to the first`, (await p.evaluate(() => document.getElementById('four').scrollLeft)) < 2); }
      await p.context().close();
    }
  }
  const from = Date.now();
  try { await Promise.all([pressing(), loading(), noSignal().then(menu), demos('ravens').then(() => demos('bakers')).then(noScript), sizes(LAPTOPS), sizes(PHONES)].map((x) => x.catch((e) => ok('ran', false, String(e.message).slice(0, 300))))); } finally { await browser.close(); }
  return Math.round((Date.now() - from) / 1000);
}
const took = await Promise.all(ENGINES.map(run));
console.log(`${bad ? '✕' : '✓'} Free meetups: ${n - bad} of ${n} checks, ${ENGINES.join(' and ')} (${Math.max(...took)} s)`); process.exit(bad ? 1 : 0);
