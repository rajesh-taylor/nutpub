// A fan's sats in real browsers (session as01b): Chrome's engine and Safari's, their own storage and locks, the site's real pages,
// and the tests' mint (test/mint-kit.js) in place of the public one, so nothing leaves the laptop. Playing by the minute in one tab
// while the show, the wallet page and the ticket page open on the same wallet in others; the QR read off the screen as it's drawn,
// another one before it runs out, the old one paid late, a note pasted, and paid while the page was away.
//   1. the local site, on this mint:   … wrangler dev --port 8791 --var MINT_URL:http://localhost:8799
//   EVENINGS=12: random evenings instead (evenings.js), one at a time; SEED=<n> runs one again.
//   2. SITE=http://localhost:8791 npm run two-tabs        ENGINES=webkit: one engine. ONLY='pasted': one check. SHOTS=<folder>: a picture of each page when one fails.
// Playwright as scripts/pages.js finds it. Localhost only. No sound.
import http from 'node:http';
import net from 'node:net';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { getDecodedToken, getEncodedToken, Wallet } from '@cashu/cashu-ts';
import { mint, MINT } from '../test/mint-kit.js';
import { quiet } from './quiet.js';
import { evenings } from './evenings.js';

net.setDefaultAutoSelectFamilyAttemptTimeout(3000); // this Mac can be slow to answer itself (scripts/show-page.js)
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SITE = new URL(process.env.SITE || 'http://localhost:8791'); const PORT = Number(process.env.MINT_PORT) || 8799;
if (!/^(localhost|127\.0\.0\.1)$/.test(SITE.hostname)) { console.log(`✕ localhost only, not ${SITE.host}`); process.exit(1); }
const dir = [process.env.PLAYWRIGHT, `${ROOT}node_modules/playwright`, `${ROOT}../refueler-share/node_modules/playwright`].filter(Boolean).find((d) => existsSync(`${d}/package.json`));
if (!dir) { console.log('✕ Playwright not found (see scripts/pages.js)'); process.exit(1); }
const playwright = (await import(pathToFileURL(createRequire(`${dir}/`).resolve(dir)).href)).default;
const nap = (ms) => new Promise((ok) => setTimeout(ok, ms));

// The mint. An invoice lasts 20 seconds here, so a new one is due after 15. auto: this wallet's invoices are paid at once, as the public
// test mint does (a tag the page's check puts on its own asks). on(path, tag): called while the answer waits.
const m = mint({ named: true }); m.set.invoice = 20_000; m.set.ppk = 100;
const holds = new Map(); // a check's tag → what happens while its swap waits: 'asked', before the mint has done it, or 'done', before the page knows
http.createServer(async (req, res) => {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Cache-Control': 'no-store' };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  let body = ''; try { for await (const d of req) body += d; } catch { return res.destroy(); } // the browser went half way
  const tag = req.headers['x-check']; if (m.away) return res.destroy();
  try {
    if (req.url === '/v1/swap') await holds.get(tag)?.('asked');
    const r = await m.fetch(MINT + req.url, { method: req.method, body: body || undefined }); const text = await r.text();
    if (req.url === '/v1/mint/quote/bolt11' && tag?.startsWith('auto')) setTimeout(() => m.scan(JSON.parse(text).request), 200);
    if (req.url === '/v1/swap') await holds.get(tag)?.('done');
    if (!res.destroyed) { res.writeHead(r.status, { ...cors, 'Content-Type': 'application/json' }); res.end(text); }
  } catch (e) { if (!res.destroyed) { res.writeHead(500, cors); res.end(JSON.stringify({ detail: e.message })); } }
}).listen(PORT).unref();
let theirs = null; // asked again: this Mac drops some of its own local connections (scripts/try.js)
for (let i = 0; i < 4 && !theirs; i += 1) theirs = await fetch(new URL('/api/health', SITE)).then((r) => r.json()).catch(() => nap(700));
if (!theirs || new URL(theirs.mint.url).port !== String(PORT)) { console.log(`✕ ${SITE.host} ${theirs ? `uses ${theirs.mint.url}, not this check’s mint: start it with --var MINT_URL:http://localhost:${PORT}` : 'isn’t running'}`); process.exit(1); }

const JSQR = (await build({ stdin: { contents: 'import q from "jsqr"; window.read = async (b64) => { const i = new Image(); i.src = "data:image/png;base64," + b64; await i.decode(); const c = document.createElement("canvas"); c.width = i.width; c.height = i.height; const x = c.getContext("2d"); x.drawImage(i, 0, 0); const d = x.getImageData(0, 0, c.width, c.height); return q(d.data, c.width, c.height)?.data || ""; };', resolveDir: ROOT }, bundle: true, write: false, logLevel: 'error' })).outputFiles[0].text;
const results = []; const SHOTS = process.env.SHOTS; const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : /./;
const eq = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what}: ${JSON.stringify(a)}, not ${JSON.stringify(b)}`); };
const num = (t) => Number((/[\d,]+/.exec(t) || ['-1'])[0].replace(/,/g, ''));
const SIZES = { 1280: [1280, 800], 1000: [1000, 760], 850: [850, 760], 768: [768, 1024], 412: [412, 915] };

async function engineRun(engine) {
  const browser = await quiet(playwright[engine].launch(engine === 'chromium' ? { args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required', '--disable-features=LocalNetworkAccessChecks', '--host-resolver-rules=MAP *.localhost 127.0.0.1, MAP localhost 127.0.0.1'] } : {}));
  const reader = await (await browser.newContext()).newPage(); await reader.addScriptTag({ content: JSQR });
  // (LocalNetworkAccessChecks: a page the check has changed on its way counts as from outside, and Chrome would keep it from this mint.)
  let made = Promise.resolve(); // one demo stage at a time
  // One fan's browser. real: the page is told it isn't a test mint, nor a demo's ticket, so the invoice on show is the one to pay, and nobody
  // pays it but the check.
  const fan = async (name, size, { real = false } = {}) => {
    const [width, height] = SIZES[size]; const phone = width < 760; const tag = `${real ? 'real' : 'auto'}-${engine}-${name}`;
    const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: phone, ...(phone && engine === 'chromium' ? { isMobile: true } : {}) }); ctx.setDefaultTimeout(20_000);
    const oops = []; const lost = []; ctx.on('requestfailed', (r) => { const w = r.failure()?.errorText || ''; if (!/ABORTED|cancell?ed/i.test(w)) lost.push(`${new URL(r.url()).pathname} ${w}`); });
    await ctx.route(`http://localhost:${PORT}/**`, (r) => r.continue({ headers: { ...r.request().headers(), 'x-check': tag } }));
    const notTest = ({ mint: k, ...j }) => ({ ...j, mint: { ...k, test: false } });
    // The show page has the show's answer in it (server/standing.js, sp01): changed there too.
    if (real) await ctx.route((u) => u.port === SITE.port && !/^\/(api|js|img|fonts|try|ticket|set-media)\b|\.\w+$/.test(u.pathname), async (r) => {
      if (r.request().resourceType() !== 'document') return r.fallback();
      const a = await r.fetch({ maxRedirects: 0 }).catch(() => null); if (!a) return r.abort('connectionfailed').catch(() => {}); if (a.status() >= 300) return r.fulfill({ response: a });
      await r.fulfill({ response: a, body: (await a.text()).replace(/(<script[^>]*id="w-first"[^>]*>)([\s\S]*?)(<\/script>)/, (_, x, j, y) => { const f = JSON.parse(j); f['/api/show'] = notTest(f['/api/show']); return x + JSON.stringify(f).replace(/</g, '\\u003c') + y; }) });
    });
    if (real) for (const path of ['/api/health', '/api/show', '/ticket']) await ctx.route((u) => u.pathname === path, async (r) => {
      let a; for (let i = 0; !a && i < 4; i += 1) a = await r.fetch().catch(() => nap(500)); // this Mac drops one of its own connections now and then
      if (!a) return r.abort('connectionfailed').catch(() => {});
      const text = await a.text(); const page = path === '/ticket';
      await r.fulfill({ response: a, body: page ? text.replace(/(<script[^>]*id="tp-first"[^>]*>)([\s\S]*?)(<\/script>)/, (_, x, j, y) => { const f = JSON.parse(j); delete f.info.demo; return x + JSON.stringify(f).replace(/</g, '\\u003c') + y; }) : JSON.stringify(notTest(JSON.parse(text))) });
    });
    const open = async (url, ready = 'body.ready.watch') => { const p = await ctx.newPage(); p.on('pageerror', (e) => oops.push(e.message)); await p.goto(url); if (ready) await p.locator(ready).first().waitFor(); return p; };
    const show = async () => { const mine = made.then(() => open(new URL('/try/frankie', SITE).href)); made = mine.catch(() => {}); return mine; };
    const go = (p, sel) => (phone ? p.locator(sel).first().tap() : p.locator(sel).first().click());
    const have = (p) => p.locator('.w-big').textContent().then(num);
    const is = (p, n) => p.waitForFunction((x) => Number(document.querySelector('.w-big').textContent.replace(/,/g, '')) === x, n, { timeout: 15_000 });
    // The QR as a phone would see it: a picture of the screen, read.
    const scan = async (p, sel) => { await nap(500); return reader.evaluate((b) => window.read(b), (await p.locator(sel).first().screenshot()).toString('base64')); };
    // Everything in this wallet, out as one note: so much of it, and every coin good at the mint.
    const worth = (token) => { const { proofs } = getDecodedToken(token, [m.keyset.id]); eq(proofs.some((c) => m.isSpent(c.secret)), false, 'a spent coin'); return proofs.reduce((n, c) => n + Number(c.amount), 0); };
    return { ctx, tag, lost, phone, open, show, go, have, is, scan, worth, oops, end: async () => { eq(oops.filter((x) => !/^ResizeObserver loop/.test(x)), [], 'the page threw'); await ctx.close(); } };
  };
  const invoice = (text) => { const r = /^LIGHTNING:(LNBC.+)$/.exec(text)?.[1].toLowerCase(); if (!r) throw new Error(`the QR reads “${text.slice(0, 30)}”`); return r; };
  // Sats from any wallet of this mint's, as a note to paste.
  const some = async (sats) => { const w = new Wallet(theirs.mint.url, { unit: 'sat' }); await w.loadMint(); const q = await w.createMintQuoteBolt11(sats); m.scan(q.request); return getEncodedToken({ mint: theirs.mint.url, unit: 'sat', proofs: await w.mintProofsBolt11(sats, q.quote) }); };
  const adds = (p) => p.locator('.ad-worth').first().textContent().then(num);
  const wallet = (p) => { const u = new URL(p.url()); return `${u.origin}/wallet.html?as=home`; };
  const ticket = (p) => { const u = new URL(p.url()); return `${u.origin}/ticket?as=home`; };
  // A stage of its own for the artist (session as01c): { host, key }, signed in in this browser, on its night.
  const post = (host, path, body, key, method = 'POST') => new Promise((ok, no) => { const r = http.request({ host: SITE.hostname, port: SITE.port, method, path, headers: { Host: host, Origin: `http://${host}`, 'Content-Type': 'application/json', ...(key ? { 'X-Admin': key } : {}) } }, async (res) => { let t = ''; for await (const d of res) t += d; try { ok({ status: res.statusCode, ...JSON.parse(t) }); } catch { ok({ status: res.statusCode, text: t.slice(0, 90) }); } }); r.on('error', no); r.end(body && JSON.stringify(body)); });
  const stageOf = async (f) => {
    const made = await post(SITE.host, '/api/stages/judge', { gig: 'longy' }); const host = `${made.stage}.${SITE.host}`; const link = new URL(made.url); const p = await f.open(`http://${host}${link.pathname}${link.search}${link.hash}`, null);
    const key = await (await p.waitForFunction(() => localStorage.getItem('nutpub-admin'))).jsonValue();
    const was = (await post(host, '/api/show', null, key, 'GET')).show; const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
    const put = await post(host, '/api/admin/show', { ...was, date: day, doors: '00:01', streams: '00:02', starts: '', lastOrders: '23:59', stream: { ...was.stream, mode: 'free' }, comments: true, tipWords: false }, key, 'PUT'); eq(put.status, 200, `the night (${put.detail || put.error})`);
    return { host, key, p, api: (method, path, body) => post(host, path, body, key, method), at: (path) => `http://${host}${path}` };
  };
  // A night on its own stage with both ways to watch on sale (ww01), its film on.
  const bothOf = async (f, { whole, perMinute, more = {} }) => {
    const st = await stageOf(f); const day = (n = 0) => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
    await f.open(st.at('/takings'), null); for (let i = 0; i < 40 && !(await st.api('GET', '/api/show')).artistKey; i += 1) await nap(250);
    await st.api('POST', '/api/admin/stage', { stage: 'doors' }); const { show, path } = await st.api('GET', '/api/show'); const it = { ...show, stream: { ...show.stream, mode: 'pay', whole: true, perMinute, freeMinutes: null }, online: { ...show.online, price: whole, fiat: null }, ticket: { ...show.ticket, on: true, free: false, price: 5000 }, ...more };
    for (const x of [{ ...show, date: day(5) }, { ...it, date: day(5) }, { ...it, date: day() }]) { const put = await st.api('PUT', '/api/admin/show', x); eq(put.status, 200, `the night (${put.detail || put.error})`); }
    for (const stage of ['open', 'on']) await st.api('POST', '/api/admin/stage', { stage });
    const to = async (stage) => { const r = await st.api('POST', '/api/admin/stage', { stage }); if (r.status !== 200) throw new Error(`${stage}: ${r.detail || r.error}`); };
    return { ...st, path, to, taken: async () => { const { locked } = await st.api('GET', '/api/admin/takings'); return ['piece', 'ticket'].reduce((n, k) => n + (locked[k]?.waiting || 0) + (locked[k]?.collected || 0), 0); } };
  };
  const mine = new Map(); // whose window it is, for a picture when a check fails
  const checks = {
    'playing by the minute, the same wallet opened in three other tabs': async (fan) => {
      const f = await fan('tabs', 1280); const a = await f.show(); await f.go(a, '#big-play'); const put = await adds(a);
      await f.go(a, '.on-film .btn.primary'); await a.locator('body.playing').waitFor();
      // While a payment's coins are out at the mint, other tabs open the wallet: the show and the wallet page before the mint has done it, the
      // ticket page and the wallet page again after. The second show is played too, at once: that's where a wallet with no lock paid with coins
      // the first had out already.
      const others = [[a.url(), 'body.ready.watch'], [wallet(a), '#where-note:not([hidden])'], [ticket(a), null], [wallet(a), '#where-note:not([hidden])']]; const opened = []; let from = 0; /* a second show's count starts where this browser's was */ let n = 0; let last;
      holds.set(f.tag, async (when) => { if (n >= others.length || when !== (n ? 'done' : 'asked')) return; const two = others.slice(n, n += 2); last = Promise.all(two.map(async ([url, ready]) => { const p = await f.open(url, ready); opened.push(p); if (ready !== others[0][1]) return; from = num(await p.locator('.w-count b').textContent()); await f.go(p, '#big-play'); })); last.catch(() => {}); await Promise.race([last, nap(5000)]); });
      for (let i = 0; i < 80 && opened.length < others.length; i += 1) await nap(500);
      holds.delete(f.tag); await last; eq(opened.length, others.length, 'tabs opened in the middle of a payment'); await nap(1500);
      const c = opened.find((p) => p.url() === a.url()); let went = 0;
      for (const p of [a, c]) await p.waitForFunction(() => Number(document.querySelector('.w-count b').textContent.replace(/\D/g, '')) > 0);
      eq(await Promise.all([a, c].map((p) => p.evaluate(() => document.body.classList.contains('playing')))), [true, true], 'both still playing');
      await Promise.all([a, c].map((p) => p.evaluate(() => document.querySelector('#play').click()))); for (const p of [a, c]) await p.locator('body.stopped:not(.playing)').waitFor(); await nap(1500);
      // One may still be on its way: written down on this phone, and it lands by itself. Then the sums.
      const since = Date.now(); await a.waitForFunction(() => !Object.keys(localStorage).some((k) => k.includes('-paying:')), null, { timeout: 20_000 }).catch(() => { throw new Error('a payment never landed'); }); const late = Date.now() - since; await nap(500);
      for (const p of [a, c]) went += num(await p.locator('.w-count b').textContent()); went -= from;
      const w = opened.find((x) => /wallet\.html/.test(x.url())); await w.reload(); await w.locator('#where-note:not([hidden])').waitFor(); const left = num(await w.locator('#balance').textContent()); eq(left + went, put, `what went (${went}) and what’s left (${left})`);
      await w.locator('#home').click(); await w.locator('#takeout:not([hidden])').waitFor(); eq(f.worth(await w.locator('#token').inputValue()), left, 'out of the wallet page'); await f.end();
      return `${went} sats played, ${left} left`;
    },
    'sats added while it plays, twice, on a laptop and a phone: the film never stops, and nothing is charged twice': async (fan) => {
      await Promise.all([1000, 412].map(async (size) => {
        const f = await fan(`more${size}`, size); const p = await f.show(); await f.go(p, '#big-play'); await f.go(p, f.phone ? '.on-film .btn:not(.primary)' : '.ad-keys [data-k="custom"]'); let put = await adds(p); await f.go(p, '.adds .btn.primary'); await p.locator('body.playing:not(.starting)').waitFor();
        await p.evaluate(() => { window.stops = 0; new MutationObserver(() => { if (!document.body.classList.contains('playing')) window.stops += 1; }).observe(document.body, { attributes: true }); });
        for (let i = 0; i < 2; i += 1) {
          if (f.phone) await f.go(p, '#tabs [data-tab="wallet"]'); await f.go(p, '.w-btns .btn:has-text("Add sats")'); const card = p.locator('.adds:not(.opening)'); await card.waitFor(); const n = await card.locator('.ad-worth').textContent().then(num);
          await f.go(p, '.adds:not(.opening) .btn.primary'); put += n; await card.waitFor({ state: 'detached' });
        }
        await nap(11_000); eq(await p.evaluate(() => window.stops), 0, `${size}: it stopped`); await p.evaluate(() => document.querySelector('#play').click()); await p.locator('body.stopped:not(.playing)').waitFor(); await nap(800);
        eq(num(await p.locator('.w-count b').textContent()) + await f.have(p), put, `${size}: what went and what’s left`); await f.end();
      }));
    },
    'the QR, read off the screen at every size; another before it runs out; the old one paid at the last moment': async (fan) => {
      await Promise.all([1280, 1000, 850, 768].map(async (size) => {
        const f = await fan(`qr${size}`, size, { real: true }); const p = await f.show(); await f.go(p, '#big-play'); await p.locator('.ad-paper[href]').waitFor(); await f.go(p, '.ad-keys [data-k="end"]'); const put = await adds(p); // To the end, pressed again: the QR is still there to read (fz01a)
        const first = invoice(await f.scan(p, '.ad-half').catch((e) => { throw new Error(`${size}: ${e.message}`); })); eq(`lightning:${first}`, await p.locator('.ad-paper').getAttribute('href'), `${size}: the QR and the link`);
        await p.waitForFunction((was) => { const h = document.querySelector('.ad-paper')?.getAttribute('href'); return h && h !== was; }, `lightning:${first}`, { timeout: 20_000 });
        const second = invoice(await f.scan(p, '.ad-half')); eq(second !== first, true, `${size}: another`); eq(await f.have(p), 0, `${size}: an unpaid QR`);
        eq(m.scan(first, { late: true }), true, `${size}: paid`); await f.is(p, put); await p.locator('body.playing').waitFor(); if (size === 1280) { eq(m.scan(second), true, 'the new one paid too'); await p.waitForFunction((x) => Number(document.querySelector('.w-big').textContent.replace(/,/g, '')) > x, put, { timeout: 25_000 }).catch(() => { throw new Error('the second payment never landed'); }); }
        await f.end();
      }));
    },
    'a phone: To the end, the QR for another phone, and paid while the page was away': async (fan) => {
      const f = await fan('phone', 412, { real: true }); const p = await f.show(); await f.go(p, '#big-play'); await f.go(p, '.on-film .btn:not(.primary)'); const card = p.locator('.cardbox.adds'); await card.waitFor(); await p.locator('.adds .btn.primary[href]').waitFor(); await f.go(p, '.ad-keys [data-k="custom"]'); const put = await adds(p); // pressed again: Open my wallet still opens it
      await f.go(p, '.adds button:has-text("QR")'); await p.locator('.adds .ad-paper[href]').waitFor(); const r = invoice(await f.scan(p, '.adds .ad-paper')); eq(`lightning:${r}`, await p.locator('.adds .btn.primary').getAttribute('href'), 'Open my wallet');
      const url = p.url(); await p.close(); eq(m.scan(r), true, 'paid'); const again = await f.open(url); await f.is(again, put); eq(await again.evaluate(() => document.body.classList.contains('playing')), false, 'nothing plays by itself'); await f.end();
    },
    'sats pasted: a good one lands once; pasted twice, another mint’s and nonsense say so': async (fan) => {
      const g = await fan('giver', 1000); const a = await g.show(); await g.go(a, '#big-play'); await g.go(a, '.ad-keys [data-k="custom"]'); const put = await adds(a); await g.go(a, '.on-film .btn.primary'); await a.locator('body.playing:not(.starting)').waitFor(); await a.evaluate(() => document.querySelector('#play').click()); await a.locator('.w-purse.now').waitFor(); await nap(500);
      const w = await g.open(wallet(a), '#where-note:not([hidden])'); await w.locator('#home').click(); await w.locator('#takeout:not([hidden])').waitFor(); const token = await w.locator('#token').inputValue(); const n = g.worth(token); eq(n < put, true, 'some of it played');
      const f = await fan('paste', 1000, { real: true }); const p = await f.show(); await f.go(p, '#big-play');
      const paste = async (text) => { const box = p.locator('.adds:not(.opening) input[aria-label="Paste your sats here"]'); if (!(await box.isVisible().catch(() => false))) await f.go(p, '.adds:not(.opening) button:has-text("Paste sats")'); await box.fill(text); await box.press('Enter'); };
      const no = async (text, says) => { await paste(text); await p.locator('.adds:not(.opening)', { hasText: says }).waitFor(); };
      await no('hello', 'No sats in that'); await no(m.token(m.coins(64)), 'another mint'); await paste(token); await p.locator('body.playing').waitFor(); const got = await f.have(p); eq(got <= n && got >= n - 14, true, `${got} landed of ${n}`);
      await f.go(p, '.w-btns .btn:has-text("Add sats")'); await p.locator('.on-film:not(.opening)').waitFor(); await no(token, 'used already'); await g.end(); await f.end();
    },
    // ty01b: their sats ran out, and Add sats is closed. Thanks for watching, but never while a payment is still out, and gone again if it lands.
    'the sats ran out and Add sats closed: the thanks wait for a payment still out, and go when it lands': async (fan) => {
      // One pays and closes it; the other only closes it.
      const out = async (name) => { const f = await fan(name, 1280, { real: true }); const p = await f.show(); await f.go(p, '#big-play'); const token = await some(24); await p.locator('.adds:not(.opening) button', { hasText: 'Paste sats' }).click(); await p.locator('.adds:not(.opening) input[aria-label="Paste your sats here"]').fill(token); await p.locator('body.playing').waitFor(); await p.locator('body.stopped .on-film .ad-paper[href]').waitFor({ timeout: 60_000 }); eq(/^Your sats ran out/i.test(await p.locator('.of-why').innerText()), true, 'ran out');
        return { f, p, says: () => p.locator('.w-stopped').innerText().then((t) => t.trim()), shut: () => p.evaluate(() => document.querySelector('.of-shut').click()) }; };
      await Promise.all([out('ranout').then(async ({ f, p, says, shut }) => {
        const request = (await p.locator('.on-film .ad-paper[href]').getAttribute('href')).replace('lightning:', ''); await p.evaluate(() => { navigator.clipboard.writeText = async () => {}; }); await p.locator('.on-film button', { hasText: 'Copy' }).click(); await shut(); await nap(300); const seen = [await says()]; eq(m.scan(request), true, 'paid'); for (let i = 0; i < 24; i += 1) { await nap(250); seen.push(await says()); }
        eq(seen.filter((x) => /Thanks/i.test(x)), [], 'thanked while it was still out'); eq(await f.have(p) > 50, true, 'and it landed'); await f.end();
      }), out('closed').then(async ({ f, p, says, shut }) => {
        await shut(); await p.waitForFunction(() => /^Thanks for watching$/i.test(document.querySelector('.w-stopped').innerText.trim()), null, { timeout: 8000 }).catch(async () => { throw new Error(`no thanks: ${await says()}`); }); eq(await p.locator('#big-play').isVisible(), true, 'Play still there'); await f.end();
      })]);
    },
    'Give and Move pressed together: the wallet is emptied once': async (fan) => {
      const f = await fan('both', 1280); const p = await f.show(); await f.ctx.route('https://wallet.cashu.me/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'Cashu.me' }));
      await f.go(p, '#big-play'); await f.go(p, '.ad-keys [data-k="custom"]'); await f.go(p, '.on-film .btn.primary'); await p.locator('body.playing:not(.starting)').waitFor(); await p.evaluate(() => document.querySelector('#play').click()); await p.locator('.w-purse.now').waitFor(); await p.locator('.w-btns .btn:visible', { hasText: 'Tip the rest' }).waitFor(); const left = await f.have(p); let given = 0; p.on('response', (r) => { const t = /\/api\/tip\/(\d+)/.exec(r.url()); if (t && r.ok()) given += Number(t[1]); });
      await p.evaluate(() => { const b = [...document.querySelectorAll('.w-btns .btn')].filter((x) => x.offsetWidth); b.find((x) => /^Tip the rest/.test(x.textContent)).click(); b.find((x) => /Move to my own wallet/.test(x.textContent)).click(); });
      for (let i = 0; i < 80 && !given && !(await p.locator('.w-out a[href*="#token="]').count()); i += 1) await nap(500); // five seconds to change your mind, then this mint's answer: slow with every check at once
      await nap(1500); const href = await p.locator('.w-out a[href*="#token="]').getAttribute('href', { timeout: 500 }).catch(() => null);
      const out = href ? f.worth(href.split('#token=')[1]) : 0; eq([!!given !== !!out, given + out > left - 3], [true, true], `one of them, once (${given} given, ${out} out, of ${left})`); await f.end(); return out ? `${out} moved out` : `${given} given`;
    },
    'Pay in Bitcoin on the ticket page: read, another before it runs out, paid, one ticket': async (fan) => {
      const f = await fan('ticket', 1000, { real: true }); const host = await new Promise((ok, no) => { const r = http.request({ host: SITE.hostname, port: SITE.port, method: 'POST', path: '/api/stages/judge', headers: { Host: SITE.host, Origin: SITE.origin, 'Content-Type': 'application/json' } }, async (res) => { let t = ''; for await (const d of res) t += d; try { ok(`${JSON.parse(t).stage}.${SITE.host}`); } catch { no(new Error(t.slice(0, 90))); } }); r.on('error', no); r.end('{"gig":"ficklepickle"}'); });
      const p = await f.open(`http://${host}/ticket`, '.tp-pay:visible'); await f.go(p, '.tp-pay:visible:has-text("Bitcoin")'); await p.locator('#btc-open[href]').waitFor(); const first = invoice(await f.scan(p, '#btc-qr-box')); eq(`lightning:${first}`, await p.locator('#btc-open').getAttribute('href'), 'the QR and the link');
      await p.waitForFunction((was) => { const h = document.querySelector('#btc-open').getAttribute('href'); return h && h !== was; }, `lightning:${first}`, { timeout: 20_000 }); const second = invoice(await f.scan(p, '#btc-qr-box')); eq(second !== first, true, 'another');
      eq(m.scan(first, { late: true }), true, 'paid'); await p.locator('#tp-bought:not([hidden])').waitFor(); await f.end();
    },
    // sp01: a ticket holder is never counted by the minute, on any tab or after a reload.
    'a ticket bought in another tab: the one playing by the minute stops, and nothing more is charged there, reloaded or at ?as=home': async (fan) => {
      const f = await fan('held', 1000); const st = await stageOf(f); const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
      await f.open(st.at('/takings'), null); for (let i = 0; i < 40 && !(await st.api('GET', '/api/show')).artistKey; i += 1) await nap(250); // a payment has somebody to lock to
      await st.api('POST', '/api/admin/stage', { stage: 'doors' }); const { show, path } = await st.api('GET', '/api/show'); const later = new Date(Date.now() + 5 * 864e5).toLocaleDateString('en-CA', { timeZone: 'Europe/London' }); const soon = { ...show, stream: { ...show.stream, mode: 'pay', perMinute: 60 }, ticket: { ...show.ticket, on: true, free: false, price: 5000 } };
      for (const it of [{ ...show, date: later }, { ...soon, date: later }, { ...soon, date: day }]) { const put = await st.api('PUT', '/api/admin/show', it); eq(put.status, 200, `the night (${put.detail || put.error})`); }
      for (const stage of ['open', 'on']) await st.api('POST', '/api/admin/stage', { stage });
      const g = await fan('holder', 1000); const a = await g.open(st.at(`${path}?new&as=home`)); let asked = 0; g.ctx.on('response', (r) => { if (/\/api\/(set|live)\//.test(r.url()) && r.status() === 402) asked += 1; });
      await g.go(a, '#big-play'); await g.go(a, '.on-film .btn.primary'); await a.locator('body.playing').waitFor(); await a.waitForFunction(() => /[1-9]/.test(document.querySelector('.w-count b').textContent)); eq(asked > 0, true, 'counted by the minute');
      const b = await g.open(st.at('/ticket?new'), '.tp-pay:visible'); await g.go(b, '.tp-pay:visible:has-text("Bitcoin")'); await b.locator('#tp-bought:not([hidden])').waitFor({ timeout: 30_000 });
      const shut = async (p) => { if (await p.locator('.big-tk').isVisible()) await p.locator('.big-tk .btn').first().click(); };
      const free = async (p, what) => { await p.locator('body.ready').waitFor(); await nap(1200); await shut(p); eq(await p.locator('.w-count:visible').count(), 0, `${what}: no count`); asked = 0; await g.go(p, '#big-play'); await p.locator('body.playing').waitFor(); await nap(2500); eq([asked, await p.locator('.adds:visible').count()], [0, 0], `${what}: asked for sats`); };
      await a.waitForURL((u) => !/as=home/.test(u.search), { timeout: 15_000 }); await free(a, 'the tab that was playing'); await a.reload(); await free(a, 'reloaded'); await free(await g.open(st.at(`${path}?new&as=home`)), '?as=home'); await g.end(); await f.end();
    },
    // ww01: both ways to watch on sale. The minutes come to the whole show's price and stop there by themselves, in however many tabs.
    'both ways on sale, two tabs by the minute: at the whole show’s price nothing more is paid, neither stops, and it’s theirs after a reload': async (fan) => {
      await Promise.all([1000, 412].map(async (size) => {
        const f = await fan(`ways${size}`, size); const st = await bothOf(f, { whole: 35, perMinute: 60 }); const g = await fan(`waysfan${size}`, size); let asked = 0; let adds_ = 0; g.ctx.on('response', (r) => { if (/\/api\/(set|live)\//.test(r.url()) && r.status() === 402) asked += 1; });
        // The gig's link opens on the prices; By the minute is the way in to the picture.
        const a = await g.open(st.at(`${st.path}?new`), '#tw-go:visible'); eq(new URL(a.url()).pathname, '/ticket', `${size}: the link`); eq((await a.locator('#tw-go').textContent()).includes('Watch now'), true, `${size}: Watch now`); await g.go(a, '#tw-go'); await a.locator('body.ready.watch').waitFor(); const url = a.url();
        if (g.phone) await g.go(a, '#tabs [data-tab="wallet"]'); await a.locator('.c-stop span', { hasText: /^Never more than 35 \+ fees$/ }).waitFor();
        await g.go(a, '#big-play'); const put = await a.locator('.on-film .btn.primary small, .ad-worth').first().textContent().then(num); eq(put, 39, `${size}: To the end is only what’s left, with the mint’s charge`); await g.go(a, '.on-film .btn.primary'); await a.locator('body.playing').waitFor();
        await a.waitForFunction(() => /[1-9]/.test(document.querySelector('.w-count b').textContent)); const b = await g.open(url);
        for (const p of [a, b]) await p.evaluate(() => { window.stops = 0; window.asks = 0; new MutationObserver(() => { if (window.on && !document.body.classList.contains('playing')) window.stops += 1; window.on = document.body.classList.contains('playing'); if (document.querySelector('.adds:not(.opening)')) window.asks += 1; }).observe(document.body, { attributes: true, childList: true, subtree: true }); });
        await g.go(b, '#big-play'); if (!(await b.locator('.adds:visible').count())) await b.locator('body.playing').waitFor();
        await Promise.all([a, b].map((p) => p.locator('.c-yours', { hasText: 'The whole show is yours.' }).waitFor({ state: 'attached', timeout: 60_000 }))); eq(await a.locator('.w-count p').first().textContent().then((t) => t.startsWith('Nothing more to pay')), true, `${size}: nothing more`);
        asked = 0; await nap(12_000); eq([asked, await a.evaluate(() => [document.body.classList.contains('playing'), window.stops])], [0, [true, 0]], `${size}: asked for nothing more, and it plays on`); eq(await st.taken(), 35, `${size}: what the artist has`);
        await a.reload(); await a.locator('body.ready').waitFor(); await nap(600); eq(await a.locator('.w-count').count(), 0, `${size}: reloaded, no count`); await g.go(a, '#big-play'); await a.locator('body.playing').waitFor(); await nap(2500); eq([asked, await a.locator('.adds:visible').count()], [0, 0], `${size}: reloaded, nothing asked for`);
        const c = await g.open(st.at(`${st.path}?new`), 'body.ready.watch'); eq(new URL(c.url()).search.includes('as=home'), true, `${size}: the gig’s link plays it now`); eq(await st.taken(), 35, `${size}: still`); await g.end(); await f.end();
      }));
    },
    'the whole show bought in another tab while it plays by the minute: what’s been paid comes off, it never stops, and nothing is paid twice': async (fan) => {
      await Promise.all([[1280, 0], [850, 1]].map(async ([size, ahead]) => { // the second is bought in the middle of ten seconds being paid for
        const f = await fan(`rest${size}`, size); const st = await bothOf(f, { whole: 500, perMinute: 60 }); const g = await fan(`restfan${size}`, size); let asked = 0; g.ctx.on('response', (r) => { if (/\/api\/(set|live)\//.test(r.url()) && r.status() === 402) asked += 1; });
        const a = await g.open(st.at(`${st.path}?new&as=home`)); await g.go(a, '#big-play'); await g.go(a, '.ad-keys [data-k="custom"]'); eq(await adds(a) <= 550, true, `${size}: never more than the whole show`); await g.go(a, '.on-film .btn.primary'); await a.locator('body.playing').waitFor(); await a.waitForFunction(() => Number(document.querySelector('.w-count b').textContent.replace(/\D/g, '')) > 20, null, { timeout: 40_000 });
        await a.evaluate(() => { window.stops = 0; new MutationObserver(() => { if (!document.body.classList.contains('playing')) window.stops += 1; }).observe(document.body, { attributes: true }); });
        const b = await g.open(st.at('/ticket?new&as=home'), '.tp-pay:visible'); const off = num(await b.locator('#tp-state').textContent()); eq(/taken off/.test(await b.locator('#tp-state').textContent()) && off >= 20 && off < 100, true, `${size}: ${off} taken off`);
        if (ahead) { let went = false; const at = async (when) => { if (went || when !== 'asked') return; went = true; b.evaluate(() => [...document.querySelectorAll('.tc-home .tp-pay, #tp-cards .tp-pay')].filter((e) => e.offsetWidth && /Bitcoin/.test(e.textContent)).at(-1).click()).catch(() => {}); await nap(700); }; holds.set(g.tag, at); for (let i = 0; i < 60 && !went; i += 1) await nap(250); holds.delete(g.tag); } else await b.locator('#tp-cards .tp-pay:visible', { hasText: 'Bitcoin' }).last().click();
        await b.locator('#tp-bought:not([hidden])').waitFor({ timeout: 40_000 }); await a.locator('.c-yours').waitFor({ state: 'attached', timeout: 15_000 }); await nap(1000); asked = 0; await nap(12_000);
        eq([asked, await a.evaluate(() => [document.body.classList.contains('playing'), window.stops]), await a.locator('.adds:visible').count()], [0, [true, 0], 0], `${size}: it plays on, and asks for nothing`); eq(await st.taken(), 500, `${size}: what the artist has, minutes and all`); await g.end(); await f.end();
      }));
    },
    // The replay, less the minutes (ty01b, part 2): one payment for the rest, whichever tabs and sides it's pressed on, and with the signal gone.
    'the rest of the replay: pressed in two tabs and on the plain link at once, or cut off half way: paid once': async (fan) => {
      await Promise.all([false, true].map(async (cut) => {
        const f = await fan(`again${cut}`, 1280); const st = await bothOf(f, { whole: 90_000, perMinute: 6000, more: { lastOrders: '02:02', replay: { mode: 'on', price: 20_000, fiat: null, locked: true } } }); const g = await fan(`againfan${cut}`, 1280); const home = st.at(`${st.path}?new&as=home`);
        const a = await g.open(home); await g.go(a, '#big-play'); await g.go(a, '.on-film .btn.primary'); await a.locator('body.playing:not(.starting)').waitFor(); await nap(500); await g.go(a, '#play'); await a.locator('body.stopped:not(.playing)').waitFor(); await nap(1500); await st.api('POST', '/api/admin/stage', { stage: 'closed' }); await a.locator('body.ty-end .ty-re').waitFor({ timeout: 25_000 });
        const rest = num((await a.locator('.ty-re .btn span').textContent()).split('sats')[0]); const replay = async () => (await st.api('GET', '/api/admin/takings')).locked.replay.waiting; const mark = () => a.evaluate(() => localStorage.setItem('nutpub-left', localStorage.getItem('nutpub-left-home'))); const theirs = (p) => p.waitForFunction(() => /^Watch it againUntil/.test(document.querySelector('.ty-re')?.textContent), null, { timeout: 20_000 });
        eq(rest > 0 && rest < 20_000, true, `the rest: ${rest}`);
        if (cut) { // paid, and the answer never came: the page is shut. The plain link finds it on its way, and finishes it where it was paid
          let gone = true; await g.ctx.route('**/api/replay/buy', async (r) => { if (!gone || !r.request().headers()['x-cashu']?.startsWith('cashu')) return r.fallback(); await r.fetch().catch(() => {}); await r.abort('connectionfailed').catch(() => {}); }); await g.go(a, '.ty-re .btn'); await a.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith('nutpub-home-paying:')), null, { timeout: 20_000 }); await nap(1500); await mark(); await a.close(); gone = false;
          const b = await g.open(st.at(`${st.path}?new`)); await theirs(b); eq([/as=home/.test(b.url()), await replay()], [true, rest], 'finished where it was paid, once'); await b.waitForFunction(() => !Object.keys(localStorage).some((k) => k.includes('-paying:')), null, { timeout: 20_000 }); eq(await replay(), rest, 'once');
        } else {
          const b = await g.open(home); await mark(); const c = await g.open(st.at(`${st.path}?new`)); eq(/as=home/.test(c.url()), false, 'the plain link stays'); await Promise.all([b, c].map((p) => p.locator('body.ty-end .ty-re .btn').waitFor())); eq(num((await c.locator('.ty-re .btn span').textContent()).split('sats')[0]), rest, 'the same rest there');
          await g.go(c, '.ty-re .btn'); await c.locator('.adds .btn.primary').waitFor(); await Promise.all([a.evaluate(() => document.querySelector('.ty-re .btn').click()), b.evaluate(() => document.querySelector('.ty-re .btn').click()), c.evaluate(() => document.querySelector('.adds .btn.primary').click())]);
          await Promise.all([a, b, c].map((p) => p.waitForFunction(() => document.body.classList.contains('playing') || /^Watch it againUntil/.test(document.querySelector('.ty-re')?.textContent), null, { timeout: 40_000 }))); await nap(2500); eq(await replay(), rest, 'three presses, one payment');
        }
        await g.end(); await f.end();
      }));
    },
    // A live stream on this laptop answers as the server does (test/two-ways.test.js), one minute after another: only the page is looked at.
    'both ways on sale, live: it waits while the whole show is being paid for, and at its price nothing more is asked': async (fan) => {
      await Promise.all([850, 412].map(async (size) => {
        const f = await fan(`live${size}`, size); const st = await bothOf(f, { whole: 300, perMinute: 150 }); const g = await fan(`livefan${size}`, size); let n = 0; const url = 'https://stream.test/token/manifest/video.m3u8';
        const said = [{ url, every: 3, spent: 150 }, null, { url, every: 3, spent: 300, whole: true }, { url, every: 3, whole: true }]; await g.ctx.route('https://stream.test/**', () => {}); // a stream that never answers
        await g.ctx.route('**/api/live/token*', (r) => { const x = said[Math.min(n, said.length - 1)]; n += 1; return r.fulfill(x ? { json: x } : { status: 409, json: { error: 'paying' } }); }); for (const path of ['stage*', 'tick?*']) await g.ctx.route(`**/api/${path}`, async (r) => { let a = null; for (let i = 0; !a && i < 4; i += 1) a = await r.fetch().catch((e) => { if (/closed|disposed/.test(e.message)) i = 4; else console.log(`  (${size}: lost on this Mac, asked again: ${new URL(r.request().url()).pathname} ${String(e.message).split('\n')[0].slice(0, 90)})`); return null; }); if (!a) return r.abort(); await r.fulfill({ response: a, json: { ...(await a.json()), live: true } }); });
        const p = await g.open(st.at(`${st.path}?new&as=home`)); await p.waitForFunction(() => document.querySelector('#play').disabled === false); await g.go(p, '#big-play'); const end = p.locator('.on-film .btn.primary small, .ad-worth').first(); for (let w = 0; w < 24 && num(await end.textContent()) !== 302; w += 1) await nap(500); /* a demo’s film is paid for in tens of seconds, 312, till the page hears the stream is on: then it puts itself right */ eq(num(await end.textContent()), 302, `${size}: To the end`); await g.go(p, '.on-film .btn.primary'); await p.locator('body.playing.live-video').waitFor();
        const count = (words) => p.waitForFunction((w) => document.querySelector('.w-count').textContent.includes(w), words, { timeout: 12_000 }); const says = () => p.locator('#status').textContent(); await count('150 so far'); await count('Never more than 300'); await p.waitForFunction(() => document.querySelector('#status').textContent === 'Your ticket is being paid for.'); eq(await p.locator('body.playing').count(), 1, `${size}: waits, and never stops`);
        await count('The whole show is yours.'); eq([await says(), await p.locator('body.playing').count(), await p.locator('.adds:visible').count()], ['', 1, 0], `${size}: the line gone, still playing`); const was = n; await nap(4000); eq([n > was, await p.locator('body.playing').count()], [true, 1], `${size}: it goes on asking for the picture`); await g.end(); await f.end();
      }));
    },
    // Tips for the chat (session as01c), on one gig from start to finish.
    'tips for the chat: set aside in two tabs, the page shut half way; left by two at once; one a fan; the rest back, once': async (fan) => {
      const f = await fan('artist', 1000); const st = await stageOf(f); await st.p.close(); const gifts = () => st.api('GET', '/api/admin/gifts'); const box = '#chat-tips .gv-box';
      const plan = async () => { const p = await f.open(st.at('/setup'), null); await p.locator(`${box} .ft`).waitFor({ state: 'attached' }); await p.evaluate((q) => { for (let x = document.querySelector(q); x; x = x.parentElement) { if (x.tagName === 'DETAILS') x.open = true; x.hidden = false; } }, box); return p; };
      const a = await plan(); await a.locator(`${box} .gv-set`).click(); await a.locator('.gv-card [aria-label="Fewer"]').click(); await a.locator('.gv-card .ad-num b', { hasText: '10' }).waitFor(); await a.locator('.gv-card .gv-open').click();
      await a.locator(box, { hasText: /[3-9] of 10 set aside/ }).waitFor({ timeout: 30_000 }); await a.close({ runBeforeUnload: false }); // shut half way
      const two = await Promise.all([plan(), plan()]); for (const p of two) await p.locator(box, { hasText: '10 tips set aside' }).waitFor({ timeout: 40_000 }); await nap(1500); eq((await gifts()).aside, 10, 'set aside, once each'); await two[1].close();
      // The artist and the main mod press Leave at the same moment: one of them, and never the same tip twice.
      await st.api('POST', '/api/admin/stage', { stage: 'open' }); const on = await st.api('POST', '/api/admin/stage', { stage: 'on' }); eq(on.status, 200, `on (${on.detail || on.error})`);
      const [show, also] = await Promise.all([0, 1].map(async () => { const p = await f.open(st.at('/show'), null); await p.locator('#tab-chat').click(); await p.locator('#gv-here .nut-tip').waitFor(); await p.locator('#gv-here [aria-label="Fewer"]').click(); await p.locator('#gv-here .ft-words b', { hasText: '5 tips' }).waitFor(); return p; }));
      await Promise.all([show, also].map((p) => p.locator('#gv-here .nut-tip').click())); await show.locator('#gv-here', { hasText: '5 left' }).waitFor(); await nap(500); eq(await gifts().then((g) => [g.aside, g.left]), [5, 5], 'left, once');
      // Fans: one in two tabs, both pressed, one of them twice; three more; then two after the last one.
      const page = (await st.api('GET', '/api/show')).path; const said = (p) => p.locator('#say-thanks').textContent(); const watch = async (x) => { const p = await x.open(st.at(`${page}?as=home`), null); await p.locator('.ft .nut-tip').waitFor({ timeout: 40_000 }); return p; };
      const fans = await Promise.all([1280, 850, 1000, 1000, 412, 1000].map((size, i) => fan(`fan${i}`, size))); const pages = await Promise.all(fans.map(watch)); const twin = await watch(fans[0]);
      const press = (p, times = 1) => p.evaluate((n) => { const b = document.querySelector('.ft .nut-tip'); for (let i = 0; i < n; i += 1) b.click(); }, times); const gone = (p) => p.locator('.ft').waitFor({ state: 'detached' });
      await Promise.all([press(pages[0], 2), press(twin, 2)]); await Promise.all([pages[0], twin].map(gone)); eq((await gifts()).left, 4, 'one fan, two tabs, pressed four times');
      await pages[0].reload(); await pages[0].locator('#say-text').waitFor(); await nap(3000); eq(await pages[0].locator('.ft').count(), 0, 'after a reload'); await twin.close();
      // One of them by the keyboard, Enter twice: the words go with the tip, on one line.
      const byKeys = async (p) => { await p.locator('#say-text').click(); await p.keyboard.type('With it'); await p.keyboard.press('Enter'); await p.keyboard.press('Enter'); };
      await Promise.all(pages.slice(1, 4).map(async (p, i) => { await (i ? press(p) : byKeys(p)); await gone(p); })); eq((await gifts()).left, 1, 'one left');
      eq((await st.api('GET', '/api/tick?after=0')).messages.filter((x) => x.text === 'With it').map((x) => x.sats), [210], 'Enter: the words with the tip, once');
      await Promise.all(pages.slice(4).map((p) => press(p))); await Promise.all(pages.slice(4).map(gone)); await nap(300);
      const words = (await Promise.all(pages.slice(4).map(said))).map((t) => (/Cheers!/.test(t) ? 'had it' : /all gone/.test(t) ? 'gone' : t)).sort(); eq(words, ['gone', 'had it'], 'two fans after the last one');
      for (const x of fans) await x.end();
      const chat = (await st.api('GET', '/api/tick?after=0')).messages.filter((x) => x.gift && x.sats); eq([chat.length, chat.reduce((n, x) => n + x.sats, 0)], [5, 1050], 'in the chat');
      // Take them back and Leave at the same moment: the five are in the chat or back, never both. Then the night ends.
      const [left, back] = await Promise.all([st.api('POST', '/api/admin/gifts/leave', { n: 5 }), st.api('POST', '/api/admin/gifts/back')]); const now = await gifts(); eq([now.aside + now.left === 0 || now.left === 5, left.status === 200 || back.status === 200], [true, true], `left (${left.status}) or back (${back.status})`);
      const before = await st.api('GET', '/api/admin/takings'); eq([before.locked.tip.count, before.locked.own.waiting], [0, now.left ? 1050 : 2100], 'before the end: none in Tips, and those in the chat not back yet');
      const end = await st.api('POST', '/api/admin/stage', { stage: 'closed' }); eq(end.status, 200, `the end (${end.detail || end.error})`);
      const t = await f.open(st.at('/takings'), null); await t.locator('#t-own:not([hidden])').waitFor(); eq(num(await t.locator('#v-own').textContent()), 2100, 'Tips on you'); eq(num(await t.locator('#v-tips').textContent()), 0, 'Tips');
      const o = (await st.api('GET', '/api/admin/takings')).line; eq([o.own, o.ownN, o.sats, o.tips], [2100, 5, 2100, 0], 'the receipt'); if (SHOTS) await t.screenshot({ path: `${SHOTS}/${engine}-takings.png` });
      // And they move, once: Move pressed in two tabs.
      const t2 = await f.open(st.at('/takings'), null); await t2.locator('#move:not(:disabled)').waitFor(); await Promise.all([t, t2].map((p) => p.locator('#move').click())); const out = await Promise.all([t, t2].map((p) => p.locator('#moved:not([hidden])').waitFor({ timeout: 15_000 }).then(() => p.locator('#cashu-me').getAttribute('href')).catch(() => null)));
      const notes = [...new Set(out.filter(Boolean).map((h) => h.split('#token=')[1]))]; const got = notes.reduce((n, x) => n + f.worth(x), 0); eq([notes.length, got <= 2100 && got > 2075], [1, true], `moved once (${got} of 2100)`);
      await f.end(); return `${left.status === 200 ? 'left' : 'back'} won the last race, ${got} of 2,100 moved out`;
    },
  };
  const many = Number(process.env.EVENINGS) || 0; const SEED = Number(process.env.SEED) || Math.floor(Math.random() * 1e9);
  const todo = Object.entries(many ? evenings({ m, bothOf, nap, num, mintUrl: theirs.mint.url, count: many, seed: SEED }) : checks).filter(([name]) => ONLY.test(name)); // four at a time an engine: all of them opening at once, and a page now and then never came
  await Promise.all((many ? [1] : [1, 2, 3, 4]).map(async () => { for (let next = todo.shift(); next; next = todo.shift()) { const [name, fn] = next;
    const t = performance.now(); let why = ''; let ok = true; const all = [];
    try { why = await fn(async (...a) => { const f = await fan(...a); mine.set(f.ctx, name); all.push(f); return f; }) || ''; } catch (e) { ok = false; why = String(e.message || e).split('\n').slice(0, 3).join(' ').slice(0, many ? 2500 : 260); const lost = all.flatMap((f) => f.lost); if (lost.length) why += ` · never answered: ${lost.slice(0, 3).join(', ')}`;
      if (SHOTS) for (const c of browser.contexts().filter((x) => mine.get(x) === name)) for (const [i, p] of c.pages().entries()) await p.screenshot({ path: `${SHOTS}/${engine}-${name.slice(0, 12).replace(/\W+/g, '-')}-${browser.contexts().indexOf(c)}-${i}.png` }).catch(() => {});
      if (many) for (const f of all) await f.ctx.close().catch(() => {}); } // its tabs would go on paying, and the next evenings share its mint: one that failed made eleven more look wrong (2 Jan)
    results.push(ok); console.log(`${ok ? '✓' : '✕'} ${engine.padEnd(8)} ${name}${why ? `: ${why}` : ''} (${Math.round((performance.now() - t) / 1000)} s)`);
  } }));
  await browser.close();
}
const t = performance.now();
await Promise.all((process.env.ENGINES || 'chromium,webkit').split(',').map((e) => engineRun(e).catch((x) => { results.push(false); console.log(`✕ ${e}: ${x.message}`); })));
console.log(`${results.filter(Boolean).length} of ${results.length} in ${Math.round((performance.now() - t) / 1000)} s`);
process.exit(results.every(Boolean) && results.length ? 0 : 1);
