// A fan's sats in real browsers (session as01b): Chrome's engine and Safari's, their own storage and locks, the site's real pages,
// and the tests' mint (test/mint-kit.js) in place of the public one, so nothing leaves the laptop. Playing by the minute in one tab
// while the show, the wallet page and the ticket page open on the same wallet in others; the QR read off the screen as it's drawn,
// another one before it runs out, the old one paid late, a note pasted, and paid while the page was away.
//   1. the local site, on this mint:   … wrangler dev --port 8791 --var MINT_URL:http://localhost:8799
//   2. SITE=http://localhost:8791 npm run two-tabs        ENGINES=webkit: one engine. ONLY='pasted': one check. SHOTS=<folder>: a picture of each page when one fails.
// Playwright as scripts/pages.js finds it. Localhost only. No sound.
import http from 'node:http';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { getDecodedToken } from '@cashu/cashu-ts';
import { mint, MINT } from '../test/mint-kit.js';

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
  let body = ''; for await (const d of req) body += d;
  const tag = req.headers['x-check'];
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
  const browser = await playwright[engine].launch(engine === 'chromium' ? { args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required', '--disable-features=LocalNetworkAccessChecks', '--host-resolver-rules=MAP *.localhost 127.0.0.1, MAP localhost 127.0.0.1'] } : {});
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
    if (real) for (const path of ['/api/health', '/api/show', '/ticket']) await ctx.route((u) => u.pathname === path, async (r) => {
      let a; for (let i = 0; !a && i < 4; i += 1) a = await r.fetch().catch(() => nap(500)); // this Mac drops one of its own connections now and then
      if (!a) return r.abort('connectionfailed').catch(() => {});
      const text = await a.text(); const page = path === '/ticket';
      await r.fulfill({ response: a, body: page ? text.replace(/(<script[^>]*id="tp-first"[^>]*>)([\s\S]*?)(<\/script>)/, (_, x, j, y) => { const f = JSON.parse(j); delete f.info.demo; return x + JSON.stringify(f).replace(/</g, '\\u003c') + y; }) : JSON.stringify((({ mint: k, ...j }) => ({ ...j, mint: { ...k, test: false } }))(JSON.parse(text))) });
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
    return { ctx, tag, lost, phone, open, show, go, have, is, scan, worth, oops, end: async () => { eq(oops, [], 'the page threw'); await ctx.close(); } };
  };
  const invoice = (text) => { const r = /^LIGHTNING:(LNBC.+)$/.exec(text)?.[1].toLowerCase(); if (!r) throw new Error(`the QR reads “${text.slice(0, 30)}”`); return r; };
  const adds = (p) => p.locator('.ad-worth').first().textContent().then(num);
  const wallet = (p) => { const u = new URL(p.url()); return `${u.origin}/wallet.html?as=home`; };
  const ticket = (p) => { const u = new URL(p.url()); return `${u.origin}/ticket?as=home`; };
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
        const f = await fan(`qr${size}`, size, { real: true }); const p = await f.show(); await f.go(p, '#big-play'); await p.locator('.ad-paper[href]').waitFor(); const put = await adds(p);
        const first = invoice(await f.scan(p, '.ad-half').catch((e) => { throw new Error(`${size}: ${e.message}`); })); eq(`lightning:${first}`, await p.locator('.ad-paper').getAttribute('href'), `${size}: the QR and the link`);
        await p.waitForFunction((was) => { const h = document.querySelector('.ad-paper')?.getAttribute('href'); return h && h !== was; }, `lightning:${first}`, { timeout: 20_000 });
        const second = invoice(await f.scan(p, '.ad-half')); eq(second !== first, true, `${size}: another`); eq(await f.have(p), 0, `${size}: an unpaid QR`);
        eq(m.scan(first, { late: true }), true, `${size}: paid`); await f.is(p, put); await p.locator('body.playing').waitFor(); if (size === 1280) { eq(m.scan(second), true, 'the new one paid too'); await p.waitForFunction((x) => Number(document.querySelector('.w-big').textContent.replace(/,/g, '')) > x, put, { timeout: 25_000 }).catch(() => { throw new Error('the second payment never landed'); }); }
        await f.end();
      }));
    },
    'a phone: To the end, the QR for another phone, and paid while the page was away': async (fan) => {
      const f = await fan('phone', 412, { real: true }); const p = await f.show(); await f.go(p, '#big-play'); await f.go(p, '.on-film .btn:not(.primary)'); const card = p.locator('.cardbox.adds'); await card.waitFor(); const put = await adds(p);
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
    'Give and Move pressed together: the wallet is emptied once': async (fan) => {
      const f = await fan('both', 1280); const p = await f.show(); await f.ctx.route('https://wallet.cashu.me/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'Cashu.me' }));
      await f.go(p, '#big-play'); await f.go(p, '.ad-keys [data-k="custom"]'); await f.go(p, '.on-film .btn.primary'); await p.locator('body.playing:not(.starting)').waitFor(); await p.evaluate(() => document.querySelector('#play').click()); await p.locator('.w-purse.now').waitFor(); await p.locator('.w-btns .btn:visible', { hasText: 'Give to' }).waitFor(); const left = await f.have(p); let given = 0; p.on('response', (r) => { const t = /\/api\/tip\/(\d+)/.exec(r.url()); if (t && r.ok()) given += Number(t[1]); });
      await p.evaluate(() => { const b = [...document.querySelectorAll('.w-btns .btn')].filter((x) => x.offsetWidth); b.find((x) => /^Give to/.test(x.textContent)).click(); b.find((x) => /Move sats out/.test(x.textContent)).click(); });
      for (let i = 0; i < 30 && !given && !(await p.locator('.w-out a[href*="#token="]').count()); i += 1) await nap(500);
      await nap(1500); const href = await p.locator('.w-out a[href*="#token="]').getAttribute('href', { timeout: 500 }).catch(() => null);
      const out = href ? f.worth(href.split('#token=')[1]) : 0; eq([!!given !== !!out, given + out > left - 3], [true, true], `one of them, once (${given} given, ${out} out, of ${left})`); await f.end(); return out ? `${out} moved out` : `${given} given`;
    },
    'Pay in Bitcoin on the ticket page: read, another before it runs out, paid, one ticket': async (fan) => {
      const f = await fan('ticket', 1000, { real: true }); const host = await new Promise((ok, no) => { const r = http.request({ host: SITE.hostname, port: SITE.port, method: 'POST', path: '/api/stages/judge', headers: { Host: SITE.host, Origin: SITE.origin, 'Content-Type': 'application/json' } }, async (res) => { let t = ''; for await (const d of res) t += d; try { ok(`${JSON.parse(t).stage}.${SITE.host}`); } catch { no(new Error(t.slice(0, 90))); } }); r.on('error', no); r.end('{"gig":"ficklepickle"}'); });
      const p = await f.open(`http://${host}/ticket`, '.tp-pay:visible'); await f.go(p, '.tp-pay:visible:has-text("Bitcoin")'); await p.locator('#btc-open[href]').waitFor(); const first = invoice(await f.scan(p, '#btc-qr-box')); eq(`lightning:${first}`, await p.locator('#btc-open').getAttribute('href'), 'the QR and the link');
      await p.waitForFunction((was) => { const h = document.querySelector('#btc-open').getAttribute('href'); return h && h !== was; }, `lightning:${first}`, { timeout: 20_000 }); const second = invoice(await f.scan(p, '#btc-qr-box')); eq(second !== first, true, 'another');
      eq(m.scan(first, { late: true }), true, 'paid'); await p.locator('#tp-bought:not([hidden])').waitFor(); await f.end();
    },
  };
  const todo = Object.entries(checks).filter(([name]) => ONLY.test(name)); // four at a time an engine: all of them opening at once, and a page now and then never came
  await Promise.all([1, 2, 3, 4].map(async () => { for (let next = todo.shift(); next; next = todo.shift()) { const [name, fn] = next;
    const t = performance.now(); let why = ''; let ok = true; const all = [];
    try { why = await fn(async (...a) => { const f = await fan(...a); mine.set(f.ctx, name); all.push(f); return f; }) || ''; } catch (e) { ok = false; why = String(e.message || e).split('\n').slice(0, 3).join(' ').slice(0, 260); const lost = all.flatMap((f) => f.lost); if (lost.length) why += ` · never answered: ${lost.slice(0, 3).join(', ')}`;
      if (SHOTS) for (const c of browser.contexts().filter((x) => mine.get(x) === name)) for (const [i, p] of c.pages().entries()) await p.screenshot({ path: `${SHOTS}/${engine}-${name.slice(0, 12).replace(/\W+/g, '-')}-${browser.contexts().indexOf(c)}-${i}.png` }).catch(() => {}); }
    results.push(ok); console.log(`${ok ? '✓' : '✕'} ${engine.padEnd(8)} ${name}${why ? `: ${why}` : ''} (${Math.round((performance.now() - t) / 1000)} s)`);
  } }));
  await browser.close();
}
const t = performance.now();
await Promise.all((process.env.ENGINES || 'chromium,webkit').split(',').map((e) => engineRun(e).catch((x) => { results.push(false); console.log(`✕ ${e}: ${x.message}`); })));
console.log(`${results.filter(Boolean).length} of ${results.length} in ${Math.round((performance.now() - t) / 1000)} s`);
process.exit(results.every(Boolean) && results.length ? 0 : 1);
