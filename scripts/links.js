// Links and presses on real phones and laptops (session fx03), in Chrome's engine and Safari's, on a practice stage of its
// own on a running local server; npm run pages runs it. Somebody's ticket link on a phone that has a ticket asks first, and
// neither ticket is lost; my own ticket moves from the laptop to the phone in one scan. A wrong sign-in link never signs the
// artist out. Any press inside the tip box puts the cursor in it, and only ₿ and £ card change the money. No other site can
// show the pages inside its own; Show Time, Plan gig and the Mod page still show ours. Typed with real key presses.
//   SITE=http://localhost:8841 node scripts/links.js        (ENGINES=webkit: one engine)
import { existsSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { blank } from '../server/shows.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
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
const PHONE = { viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, locale: 'en-GB' };
const LAPTOP = { viewport: { width: 1280, height: 860 }, locale: 'en-GB' };
const stage = async (gig) => {
  const made = await ask(SITE.host, 'POST', '/api/stages/judge', { gig });
  if (!made.stage) throw new Error(`no practice stage: ${JSON.stringify(made).slice(0, 120)}`);
  const at = new URL(made.url);
  const { key } = await ask(at.host, 'POST', '/api/handoff', { code: at.hash.slice(3) });
  const { show } = await ask(at.host, 'GET', '/api/show', null, { 'X-Admin': key });
  return { at, key, show };
};
// Another site, on another address, that puts whatever it's asked for in a frame.
const other = http.createServer((q, r) => { r.setHeader('Content-Type', 'text/html'); r.end(`<!DOCTYPE html><title>Another site</title><iframe id="f" width="900" height="600" src="${decodeURIComponent(q.url.slice(2)).replace(/"/g, '')}"></iframe>`); });
await new Promise((ok) => { other.listen(0, '127.0.0.1', ok); });
const OTHER = `http://127.0.0.1:${other.address().port}`;

async function run(engine) {
  let bad = 0;
  let n = 0;
  const ok = (what, yes, got) => { n += 1; if (yes) return; bad += 1; console.log(`✕ ${engine} ${what}: ${JSON.stringify(got)}`); };
  const browser = await playwright[engine].launch(engine === 'chromium' ? { args: ['--mute-audio'] } : {});
  const open = async (opts, url) => {
    const p = await (await browser.newContext(opts)).newPage();
    p.setDefaultTimeout(12_000);
    p.on('pageerror', (e) => { if (!/^ResizeObserver loop/.test(e.message)) ok('no page errors', false, e.message); }); // Safari's own note, as in pages.js
    if (url) await p.goto(url);
    return p;
  };

  // ---- The tip box, on gig 3's player: every spot in it, a press after typing.
  async function tipBox() {
    const { at, show } = await stage('pickle');
    for (const [size, opts] of [['phone', PHONE], ['laptop', LAPTOP]]) for (const unit of ['btc', 'gbp']) {
      const p = await open(opts);
      await p.addInitScript((u) => { try { localStorage.setItem('nutpub-unit', u); } catch {} }, unit);
      await p.goto(`${at.origin}/${show.page}?live`);
      await p.locator('.say-money').waitFor({ state: 'attached' });
      if (!(await p.locator('#say-sats').isVisible())) for (const t of await p.locator('[data-tab="chat"]').all()) if (await t.isVisible()) await t.click();
      await p.locator('#say-sats').scrollIntoViewIfNeeded();
      await p.waitForTimeout(400);
      const now = () => p.evaluate(() => ({ v: document.getElementById('say-sats').value, at: document.activeElement?.id || document.activeElement?.tagName, card: document.getElementById('say-sats-box').classList.contains('paycard') }));
      for (const card of [false, true]) {
        if (card) await p.locator('.say-m').nth(1).click();
        const typed = card ? '12' : unit === 'btc' ? '210' : '3';
        const spots = await p.evaluate(() => { // a press every few pixels, all over the box, and what's under each
          const r = document.getElementById('say-sats-box').getBoundingClientRect(), out = [];
          for (let y = r.top + 1.5; y < r.bottom; y += (r.height - 3) / 3) for (let x = r.left + 1.5; x < r.right; x += 3.5) {
            const el = document.elementFromPoint(x, y);
            if (el && document.getElementById('say-sats-box').contains(el)) out.push({ x: x - r.left, y: y - r.top, money: !!el.closest('.say-m') });
          }
          return out;
        });
        const seen = { lost: [], out: [], money: [] };
        await p.locator('#say-sats').click();
        await p.keyboard.press('ControlOrMeta+a'); await p.keyboard.type(typed);
        for (const s of spots.filter((q) => !q.money)) {
          const box = await p.locator('#say-sats-box').boundingBox(); // the page may have moved meanwhile
          await p.mouse.click(box.x + s.x, box.y + s.y);
          const is = await now();
          if (is.v !== typed) seen.lost.push([Math.round(s.x), Math.round(s.y), is.v]);
          if (is.at !== 'say-sats') seen.out.push([Math.round(s.x), Math.round(s.y), is.at]);
          if (is.card !== card) seen.money.push([Math.round(s.x), Math.round(s.y)]);
          if (is.v !== typed || is.at !== 'say-sats' || is.card !== card) { if (is.card !== card) await p.locator('.say-m').nth(card ? 1 : 0).click(); await p.locator('#say-sats').fill(''); await p.locator('#say-sats').click(); await p.keyboard.type(typed); }
        }
        const where = `tip box, ${size}, ${unit === 'btc' ? '₿' : '£'} ${card ? 'by card' : ''}`;
        ok(`${where}: enough spots pressed`, spots.length > 60 && spots.some((q) => q.money), spots.length);
        for (const k of ['lost', 'out', 'money']) ok(`${where}: ${{ lost: 'nothing typed is lost', out: 'the cursor is in the box', money: 'the money doesn’t change' }[k]}`, !seen[k].length, [seen[k].length, 'of', spots.length, seen[k].slice(0, 3)]);
        await p.keyboard.press('End'); await p.keyboard.type('5'); // still typing in it
        ok(`${where}: typing goes on`, (await now()).v === `${typed}5`, await now());
        await p.locator('.say-m').nth(card ? 1 : 0).click(); // the money it has already
        const same = await now();
        ok(`${where}: its own money pressed again changes nothing`, same.v === `${typed}5` && same.at === 'say-sats' && same.card === card, same);
      }
      await p.locator('.say-m').nth(0).click();
      const back = await now();
      ok(`tip box, ${size}: ₿ goes back to sats, empty, the cursor in it`, !back.card && back.v === '' && back.at === 'say-sats', back);
      await p.context().close();
    }
  }

  // ---- A ticket link on a paid gig's player page: its door QR's seed is kept too (bt01), and a phone with a ticket asks first.
  async function player() {
    const { at, show } = await stage('pickle');
    const passes = await Promise.all([0, 1].map(async () => (await ask(at.host, 'POST', '/api/pass')).pass));
    const seed = 'A'.repeat(43);
    const url = `${at.origin}/${show.page}?live#ticket=${passes[1]}&seed=${seed}`;
    const has = (p) => p.evaluate(() => [localStorage.getItem('nutpub-pass'), JSON.parse(localStorage.getItem('nutpub-ticket') || 'null')?.seed, location.hash]);
    const p = await open(PHONE, url); await p.locator('.say-money').waitFor({ state: 'attached' });
    ok('the player page takes a ticket link whole, and clears the address', JSON.stringify(await has(p)) === JSON.stringify([passes[1], seed, '']), await has(p));
    await p.context().close();
    const q = await open(PHONE, `${at.origin}/ticket`);
    await q.evaluate((x) => localStorage.setItem('nutpub-pass', x), passes[0]);
    await q.route('**/api/door/me', (r) => r.fulfill({ json: { ticket: true } })); // the site's word that this phone has a ticket: paid ones can't be had here for nothing
    await q.goto('about:blank'); await q.goto(url); await q.locator('#tp-two').waitFor().catch(() => {});
    ok('the player page with a ticket here: asked on the ticket page, mine still here', new URL(q.url()).pathname === '/ticket' && await q.locator('#tp-two').isVisible() && (await has(q))[0] === passes[0], [q.url().split('#')[0], await has(q)]);
    await q.context().close();
  }

  // ---- Ticket links and sign-in links, on a free gig of its own.
  async function links() {
    const { at, key, show } = await stage('pickle');
    const admin = { 'X-Admin': key };
    const date = new Date(Date.now() + 8 * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
    await ask(at.host, 'PUT', '/api/admin/show', { ...blank(), artist: show.artist, page: show.page, venue: 'The Fickle Pickle, 228 London Road', town: 'Westcliff-on-Sea', date, doors: '18:30', streams: '19:00', lastOrders: '23:00', capacity: 20, stream: { mode: 'off' }, ticket: { on: true, free: true }, door: { on: true, reentry: 'stamp' } }, admin);
    const got = async (p) => { await p.locator('#get-free').click(); if (p.viewportSize().width > 700) await p.locator('#get-here').click(); await p.locator('#tp-bought').waitFor(); await p.locator('#tk-qr-img[src^="data:"]').waitFor(); };
    const kept = (p) => p.evaluate(() => ({ pass: localStorage.getItem('nutpub-pass'), seed: JSON.parse(localStorage.getItem('nutpub-ticket') || 'null')?.seed, qr: !document.getElementById('tk-qr').hidden }));
    const linkOf = (t) => `${at.origin}/ticket#ticket=${t.pass}&seed=${t.seed}`;
    const go = async (p, url) => { await p.goto('about:blank'); await p.goto(url); await p.locator('body:not([data-view="wait"])').waitFor(); };
    const laptop = await open(LAPTOP, `${at.origin}/ticket`); await got(laptop);
    const mine = await kept(laptop);
    ok('a ticket on the laptop, with its door QR', !!mine.pass && !!mine.seed && mine.qr, mine);
    // My own, from the laptop to my phone: one scan, nothing asked; the same link again asks nothing either.
    const phone = await open(PHONE);
    for (const time of ['first', 'second']) {
      await go(phone, linkOf(mine)); await phone.locator('#tk-qr-img[src^="data:"]').waitFor();
      const is = await kept(phone);
      ok(`my ticket moves to my phone in one scan (${time})`, is.pass === mine.pass && is.qr && !(await phone.locator('#tp-two').isVisible().catch(() => false)), is);
      ok('and the link leaves the address', !phone.url().includes('ticket='), phone.url());
    }
    // A phone that looked at the page before, with no ticket: still one scan.
    const looked = await open(PHONE); await looked.goto(`${at.origin}/ticket`);
    await looked.evaluate(async () => { localStorage.setItem('nutpub-pass', (await (await fetch('/api/pass', { method: 'POST' })).json()).pass); });
    await go(looked, linkOf(mine)); await looked.locator('#tk-qr-img[src^="data:"]').waitFor().catch(() => {});
    ok('a phone with a pass and no ticket takes it in one scan', (await kept(looked)).pass === mine.pass, await kept(looked));
    // Somebody else's, on that phone: asked first.
    const friend = await open(PHONE, `${at.origin}/ticket`); await got(friend);
    const theirs = await kept(friend);
    for (const page of ['/ticket', `/${show.page}?live`]) {
      // The player page's turn: the same gig with a stream (a free one in the room only is the ticket page all night).
      if (page !== '/ticket') await ask(at.host, 'PUT', '/api/admin/show', { ...(await ask(at.host, 'GET', '/api/show', null, admin)).show, stream: { ...blank().stream, mode: 'free' } }, admin);
      await go(phone, `${at.origin}${page}#ticket=${theirs.pass}&seed=${theirs.seed}`);
      await phone.locator('#tp-two').waitFor().catch(() => {});
      ok(`${page}: somebody’s link asks first`, await phone.locator('#tp-two').isVisible().catch(() => false), await kept(phone));
      const drawn = await phone.locator('#tk-qr-img[src^="data:"]').waitFor({ timeout: 5000 }).then(() => true, () => false);
      ok(`${page}: my ticket and its door QR still here meanwhile`, (await kept(phone)).pass === mine.pass && (await kept(phone)).qr && drawn, [await kept(phone), drawn]);
      if (!(await phone.locator('#tp-two').isVisible().catch(() => false))) { await phone.evaluate((t) => { localStorage.setItem('nutpub-pass', t.pass); localStorage.setItem('nutpub-ticket', JSON.stringify(t)); }, mine); continue; }
      await phone.reload(); await phone.locator('#tp-two').waitFor();
      ok(`${page}: a reload asks again`, (await kept(phone)).pass === mine.pass, await kept(phone));
      await phone.locator('#two-keep').tap(); await phone.locator('#tp-two').waitFor({ state: 'hidden' });
      await phone.reload(); await phone.locator('#tk-qr-img[src^="data:"]').waitFor();
      ok(`${page}: Keep: mine, and nothing of theirs is kept`, (await kept(phone)).pass === mine.pass && !JSON.stringify(await phone.evaluate(() => ({ ...localStorage }))).includes(theirs.pass) && !phone.url().includes('ticket='), await kept(phone));
    }
    // The same link in the tab the ticket is open in: only the end of the address changes.
    await go(phone, `${at.origin}/ticket`); await phone.goto(linkOf(theirs));
    ok('a link in the ticket’s own tab asks too', await phone.locator('#tp-two').waitFor().then(() => true, () => false) && (await kept(phone)).pass === mine.pass, await kept(phone));
    await go(phone, linkOf(theirs));
    if (await phone.locator('#two-open').isVisible().catch(() => false)) {
      await phone.locator('#two-open').tap(); await phone.locator('#two-back').waitFor(); await phone.locator('#tk-qr-img[src^="data:"]').waitFor();
      ok('Show the other: theirs, with its door QR', (await kept(phone)).pass === theirs.pass && (await kept(phone)).qr, await kept(phone));
      await phone.locator('#two-back').tap(); await phone.waitForFunction((x) => localStorage.getItem('nutpub-pass') === x, mine.pass); await phone.locator('#two-back').waitFor(); await phone.locator('#tk-qr-img[src^="data:"]').waitFor();
      ok('Show my other ticket: mine again, door QR and all', (await kept(phone)).seed === mine.seed && (await kept(phone)).qr, await kept(phone));
    } else ok('Show the other', false, 'never asked');
    const sold = await ask(at.host, 'GET', '/api/admin/sold', null, admin);
    ok('two tickets out, no more', sold.room === 2, sold);

    // A wrong sign-in link, on a browser that's signed in.
    const saved = (p) => p.evaluate(() => localStorage.getItem('nutpub-admin'));
    const artist = await open(LAPTOP, `${at.origin}/setup#k=${key}`); await artist.locator('#form').waitFor();
    for (const [page, link] of [['/setup', 'k=oops'], ['/cellar', `k=${'0'.repeat(64)}`], ['/keys', 'k=%3Cb%3E']]) {
      await artist.goto('about:blank'); await artist.goto(`${at.origin}${page}#${link}`);
      await artist.waitForTimeout(900);
      ok(`${page} with a wrong key: still signed in, the page open`, (await saved(artist)) === key && artist.url() === `${at.origin}${page}`, [(await saved(artist)) === key, artist.url()]);
    }
    await artist.evaluate(() => localStorage.setItem('nutpub-admin', 'an old key'));
    await artist.goto('about:blank'); await artist.goto(`${at.origin}/setup#k=${key}`); await artist.locator('#form').waitFor();
    await artist.waitForFunction((x) => localStorage.getItem('nutpub-admin') === x, key).catch(() => {});
    ok('the right key takes an old one’s place', (await saved(artist)) === key && !artist.url().includes('#'), artist.url());

    // Frames: another site's are empty, ours aren't.
    for (const path of ['/setup', '/show', '/ticket', `/${show.page}?live`, '/takings']) {
      const p = await open(LAPTOP); await p.goto(`${OTHER}/?${encodeURIComponent(at.origin + path)}`); await p.waitForTimeout(700);
      const inside = await p.frames()[1]?.evaluate(() => document.querySelectorAll('main, header, form').length).catch(() => 0);
      ok(`another site can’t show ${path}`, !inside, inside);
      await p.context().close();
    }
    await artist.goto(`${at.origin}/setup`); await artist.locator('#preview-frame').scrollIntoViewIfNeeded();
    ok('Plan gig shows its phone', await artist.frameLocator('#preview-frame').locator('#tp-artist', { hasText: show.artist }).waitFor().then(() => true, () => false), show.artist);
    await artist.goto(`${at.origin}/show`); await artist.waitForTimeout(1200);
    ok('Show Time shows ours', artist.frames().length > 1 && await artist.frames()[1].evaluate(() => document.body.children.length > 2).catch(() => false), artist.frames().map((f) => f.url()));
  }
  try { await Promise.all([tipBox(), player(), links()]); } finally { await browser.close(); }
  console.log(`${bad ? '✕' : '✓'} ${engine}: ticket links, sign-in links, the tip box and frames, ${n} checks${bad ? `, ${bad} failed` : ''}`);
  return bad;
}
const results = await Promise.all(ENGINES.map((e) => run(e).catch((err) => { console.log(`✕ ${e}: ${err.message}`); return 1; })));
other.close();
process.exit(results.some(Boolean) ? 1 : 0);
