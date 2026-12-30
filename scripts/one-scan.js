// One scan for a free ticket (tp09), in Chrome's engine and Safari's, on a practice stage of its own on a running local
// server; npm run pages runs it. A laptop's page: one press and no QR; pressed, one QR, read here from a picture of it, and
// no ticket taken yet. A phone opening that link has the ticket with nothing pressed, once only. A phone, either way up:
// never a QR to scan, and the press on its first screen.
//   SITE=http://localhost:8841 node scripts/one-scan.js        (ENGINES=webkit: one engine)
import net from 'node:net';
import { existsSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import jsQR from 'jsqr';
import { blank } from '../server/shows.js';
import { quiet } from './quiet.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const QUICK = '--host-resolver-rules=MAP *.localhost 127.0.0.1, MAP localhost 127.0.0.1'; // this Mac can be slow to answer on its other local address, ::1: Chrome's engine then loses files
net.setDefaultAutoSelectFamilyAttemptTimeout(3000); // and Node gives up on an address after 250 ms
const SITE = new URL(process.env.SITE || 'http://localhost:8787');
const ENGINES = (process.env.ENGINES || 'chromium,webkit').split(',').map((e) => e.trim()).filter(Boolean);
if (!/^(localhost|127\.0\.0\.1)$/.test(SITE.hostname)) { console.log(`✕ localhost only, not ${SITE.host}`); process.exit(1); }
const dir = [process.env.PLAYWRIGHT, `${ROOT}node_modules/playwright`, `${ROOT}../refueler-share/node_modules/playwright`].filter(Boolean).find((d) => existsSync(`${d}/package.json`));
if (!dir) { console.log('✕ Playwright not found (see scripts/pages.js)'); process.exit(1); }
const playwright = (await import(pathToFileURL(createRequire(`${dir}/`).resolve(dir)).href)).default;

const ask = (host, method, path, data, headers = {}) => new Promise((ok, no) => {
  const r = http.request({ host: SITE.hostname, port: SITE.port || 80, agent: false, method, path, headers: { Host: host, Origin: `http://${host}`, 'Content-Type': 'application/json', ...headers } }, (res) => {
    let text = '';
    res.on('data', (d) => { text += d; });
    res.on('end', () => { try { ok(JSON.parse(text)); } catch { no(new Error(`${method} ${path}: ${res.statusCode}`)); } });
  });
  r.on('error', no);
  r.end(data ? JSON.stringify(data) : undefined);
});
const PHONE = { hasTouch: true, isMobile: true, deviceScaleFactor: 2, locale: 'en-GB' };

async function run(engine) {
  const made = await ask(SITE.host, 'POST', '/api/stages/judge', { gig: 'pickle' });
  if (!made.stage) throw new Error(`no practice stage: ${JSON.stringify(made).slice(0, 120)}`);
  const at = new URL(made.url);
  const { key } = await ask(at.host, 'POST', '/api/handoff', { code: at.hash.slice(3) });
  const admin = { 'X-Admin': key };
  const { artist, page } = (await ask(at.host, 'GET', '/api/show', null, admin)).show;
  const date = new Date(Date.now() + 8 * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
  const save = (ticket, description = '') => ask(at.host, 'PUT', '/api/admin/show', { ...blank(), artist, page, description, venue: 'The Fickle Pickle, 228 London Road', town: 'Westcliff-on-Sea', postcode: 'SS0 7JG', date, doors: '18:30', streams: '19:00', lastOrders: '23:00', capacity: 20, stream: { mode: 'off' }, ticket: { on: true, ...ticket } }, admin);
  const out = async () => (await ask(at.host, 'GET', '/api/admin/sold', null, admin)).room || 0;
  await save({ free: true });

  let bad = 0;
  let n = 0;
  const ok = (what, yes, got) => { n += 1; if (yes) return; bad += 1; console.log(`✕ ${engine} ${what}: ${JSON.stringify(got)}`); };
  const browser = await quiet(playwright[engine].launch({ args: engine === 'chromium' ? [QUICK] : [] }));
  const open = async (opts, url = `${at.origin}/ticket`) => {
    const p = await (await browser.newContext(opts)).newPage();
    p.setDefaultTimeout(10_000);
    p.on('pageerror', (e) => ok('no page errors', false, e.message));
    await p.goto(url);
    return p;
  };
  // On the first screen, whole, before any scroll.
  const first = (p, sel) => p.locator(sel).evaluate((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight; });
  try {
    for (const [name, width, height] of [['a laptop', 1200, 860], ['a tablet', 820, 1100]]) {
      const p = await open({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: width < 1000 });
      await p.locator('#get-free').waitFor();
      const shown = async (id) => p.locator(id).isVisible();
      ok(`${name}: one press, no QR, nothing about one`, await first(p, '#get-free') && !(await shown('#tp-open')) && !(await shown('#tp-scanme')) && !/scan|QR/i.test(await p.locator('#tp-row').innerText()), await p.locator('#tp-row').innerText());
      const before = await out();
      await p.locator('#get-free').click();
      await p.locator('#tp-scanme').waitFor();
      ok(`${name}: pressed: one big QR and what it does`, (await shown('#tp-open-qr')) && !(await shown('#get-free')) && (await p.locator('#tp-row').innerText()).replace(/\s+/g, ' ').trim().toLowerCase() === 'not your ticket yet scan this qr with your phone. your ticket opens there. don’t have your phone to hand? save it here for later', await p.locator('#tp-row').innerText());
      if (width > 1000) ok(`${name}: the words on one line`, await p.locator('#scan-h').evaluate((e) => e.offsetHeight < 1.5 * parseFloat(getComputedStyle(e).fontSize)), 'two');
      ok(`${name}: the press alone takes no ticket`, (await out()) === before, await out());
      if (width > 1000) {
        const png = (await p.locator('#tp-open-qr').screenshot()).toString('base64');
        const [px, w, h] = await p.evaluate(async (b64) => { const im = new Image(); im.src = `data:image/png;base64,${b64}`; await im.decode(); const c = Object.assign(document.createElement('canvas'), { width: im.width + 40, height: im.height + 40 }); const x = c.getContext('2d'); x.fillStyle = '#f2e5ca'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 20, 20); return [Array.from(x.getImageData(0, 0, c.width, c.height).data), c.width, c.height]; }, png);
        const link = jsQR(Uint8ClampedArray.from(px), w, h)?.data || '';
        ok('the QR asks for the ticket', new URL(link || 'http://none/').pathname + new URL(link || 'http://none/').hash === '/ticket#get', link);
      }
      if (width < 1000) { // no phone to hand: kept on this computer
        await p.locator('#get-here').click();
        await p.locator('#tk-qr-img[src^="data:"]').waitFor();
        ok('Save it here for later: the ticket is here', (await out()) === before + 1 && (await p.locator('body').getAttribute('data-view')) === 'bought', await out());
      }
      await p.context().close();
    }
    const was = await out();
    const phone = await open({ ...PHONE, viewport: { width: 412, height: 800 } }, `${at.origin}/ticket#get`);
    await phone.locator('#tk-qr-img[src^="data:"]').waitFor().catch(() => {});
    ok('scanned: the ticket is on the phone, nothing pressed', await phone.locator('#tk-qr-img').isVisible(), await phone.locator('body').getAttribute('data-view'));
    ok('the address forgets the scan', !phone.url().includes('#'), phone.url());
    await phone.goto(`${at.origin}/ticket#get`); await phone.reload(); await phone.locator('#tk-qr-img[src^="data:"]').waitFor();
    ok('scanned again on the same phone: the same one ticket', (await out()) === was + 1, [was, await out()]);

    for (const [width, height] of [[915, 412], [915, 340], [844, 340], [780, 330]]) {
      const p = await open({ ...PHONE, viewport: { width, height } });
      await p.locator('#get-free').waitFor();
      ok(`sideways ${width}x${height}: no QR, the press in view`, !(await p.locator('#tp-open').isVisible()) && (await p.locator('#get-free').innerText()) === 'Get my ticket' && await first(p, '#get-free'), [await p.locator('#tp-open').isVisible(), await first(p, '#get-free')]);
      ok(`sideways ${width}x${height}: no sideways scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'wider');
      await p.context().close();
    }
    const up = await open({ ...PHONE, viewport: { width: 412, height: 800 } });
    await up.locator('#get-free').waitFor();
    ok('upright: no QR, Get my ticket in view', !(await up.locator('#tp-open').isVisible()) && (await up.locator('#get-free').innerText()) === 'Get my ticket' && await first(up, '#get-free'), 'no');
    ok('nothing typed: no What to expect, the space bare', !(await up.locator('#tp-expect').isVisible()), 'shown');

    // What to expect, at its longest: beside the press on a laptop or a tablet, under it on a phone; the QR takes its place.
    await save({ free: true }, 'Two short talks, then the bar. New to this? You’re who it’s for. Bring a laptop, a question or a friend. All very welcome.');
    for (const [name, opts] of [['a wide laptop', { viewport: { width: 1512, height: 860 } }], ['a laptop', { viewport: { width: 1200, height: 860 } }], ['a small laptop', { viewport: { width: 1121, height: 760 } }], ['a small window', { viewport: { width: 1000, height: 760 } }], ['a tablet', { viewport: { width: 768, height: 1024 } }], ['a phone', { ...PHONE, viewport: { width: 412, height: 915 } }], ['a small phone', { ...PHONE, viewport: { width: 375, height: 812 } }]]) {
      const p = await open(opts);
      await p.locator('#tp-expect').waitFor();
      const at = await p.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); const [w, b, c] = [r('#tp-expect'), r('#get-free'), r('#tp-row')]; const words = document.getElementById('expect-words'); return { beside: w.left >= b.right, under: w.top >= b.bottom, inCard: w.right <= c.right + 1 && w.bottom <= c.bottom + 1, high: Math.round(c.height), cut: words.scrollWidth > words.clientWidth, wide: document.documentElement.scrollWidth > innerWidth }; });
      ok(`${name}: What to expect ${opts.isMobile ? 'under' : 'beside'} the press, whole`, (opts.isMobile ? at.under : at.beside && at.high <= (opts.viewport.width > 1120 ? 260 : 310)) && at.inCard && !at.cut && !at.wide && await first(p, '#get-free'), at);
      if (!opts.isMobile) { await p.locator('#get-free').click(); await p.locator('#tp-scanme').waitFor(); ok(`${name}: pressed, the QR takes its place`, !(await p.locator('#tp-expect').isVisible()) && await p.locator('#tp-open-qr').isVisible(), 'both'); }
      await p.context().close();
    }
    const side = await open({ ...PHONE, viewport: { width: 915, height: 412 } });
    await side.locator('#get-free').waitFor();
    ok('sideways: no What to expect, the name still on the first screen', !(await side.locator('#tp-expect').isVisible()) && await first(side, '#tp-artist') && await first(side, '#get-free'), 'no');
    ok('the only looked-at pages took no ticket', (await out()) === was + 1, await out());
  } finally { await browser.close(); }
  console.log(`${bad ? '✕' : '✓'} ${engine}: one scan for a free ticket, ${n} checks`);
  return bad;
}
const bad = await Promise.all(ENGINES.map((e) => run(e).catch((err) => { console.log(`✕ ${e}: ${err.message.slice(0, 300)}`); return 1; })));
process.exit(bad.some(Boolean) ? 1 : 0);
