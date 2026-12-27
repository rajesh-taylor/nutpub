// Your ticket (/my-ticket, or01b) from the invite to the open page, typed by hand, key by key, in Chrome's engine and
// Safari's, on stages of its own on a running local server; npm run pages runs it. The five questions with the keyboard, then
// on a phone by touch; typing a whole date over one that's there; closed halfway; no signal; odd names; a price going on to
// Plan gig; Plan gig saying it isn't open; no picture and no borrowed one; one amber press at a time; nothing off the side.
// Then once it's out, scripts/my-ticket-sale.js: the presses counted, the door, plans changed and the next one.
//   SITE=http://localhost:8841 node scripts/my-ticket.js   (ENGINES=webkit: one engine; SHOTS=<folder>: pictures of each step)
import net from 'node:net';
import http from 'node:http';
import { existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { invited } from './invited.js';
import { sale } from './my-ticket-sale.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const QUICK = '--host-resolver-rules=MAP *.localhost 127.0.0.1, MAP localhost 127.0.0.1'; // as scripts/pages.js
net.setDefaultAutoSelectFamilyAttemptTimeout(3000);
const SITE = new URL(process.env.SITE || 'http://localhost:8787');
const ADMIN = process.env.ADMIN_KEY || 'local-test-only';
const ENGINES = (process.env.ENGINES || 'chromium,webkit').split(',').map((e) => e.trim()).filter(Boolean);
const SHOTS = process.env.SHOTS || '';
if (!/^(localhost|127\.0\.0\.1)$/.test(SITE.hostname)) { console.log(`✕ localhost only, not ${SITE.host}`); process.exit(1); }
const dir = [process.env.PLAYWRIGHT, `${ROOT}node_modules/playwright`, `${ROOT}../refueler-share/node_modules/playwright`].filter(Boolean).find((d) => existsSync(`${d}/package.json`));
if (!dir) { console.log('✕ Playwright not found (see scripts/pages.js)'); process.exit(1); }
const playwright = (await import(pathToFileURL(createRequire(`${dir}/`).resolve(dir)).href)).default;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const LOGO = `${ROOT}public/logos/pudding-lane-bakers.png`;
const LAPTOP = { viewport: { width: 1280, height: 800 } }; const WINDOW = { viewport: { width: 850, height: 740 } };
const PHONE = { viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true }; const SMALL = { viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true };
const YEAR = new Date().getUTCFullYear() + 1;

const ask = (s, method, path, data, admin = true) => new Promise((ok, no) => {
  const host = new URL(s.origin).host;
  const r = http.request({ host: SITE.hostname, port: SITE.port || 80, agent: false, method, path, headers: { Host: host, Origin: s.origin, 'Content-Type': 'application/json', ...(admin ? { 'X-Admin': s.key } : {}) } }, (res) => {
    let text = '';
    res.on('data', (d) => { text += d; });
    res.on('end', () => { let j = {}; try { j = JSON.parse(text); } catch {} ok({ ...j, code: res.statusCode }); });
  });
  r.on('error', no);
  r.end(data ? JSON.stringify(data) : undefined);
});

let bad = 0; let n = 0;
const oks = (engine) => (what, yes, got = '') => { n += 1; if (yes) return; bad += 1; console.log(`✕ ${engine} ${what}: ${typeof got === 'string' ? got : JSON.stringify(got)}`); };
const launch = (engine) => playwright[engine].launch({ args: engine === 'chromium' ? [QUICK, '--mute-audio'] : [] });
function looker(engine, ok, set = '') {
  let shots = 0;
  return async (p, name) => { // each screen: one amber press at most, nothing off the side, no word cut in a button
    const at = await p.evaluate(() => {
      const pen = (e) => { const g = document.createElement('canvas').getContext('2d'); g.font = getComputedStyle(e).font; return g.measureText(e.placeholder).width; }; // a box's grey words aren't in scrollWidth
      const seen = (e) => e.offsetParent && getComputedStyle(e).backgroundColor === 'rgb(217, 149, 58)';
      return { amber: [...document.querySelectorAll('button, a')].filter(seen).length, wide: document.documentElement.scrollWidth - innerWidth,
        off: [...document.querySelectorAll('#ask *')].filter((e) => e.offsetParent && e.getBoundingClientRect().right > innerWidth + 1).length,
        cut: [...document.querySelectorAll('#ask button, #ask .f input')].filter((e) => e.offsetParent && ((e.tagName === 'BUTTON' && e.scrollWidth > e.clientWidth + 1) || (e.placeholder && !e.value && pen(e) > e.offsetWidth - 2 - 2 * parseFloat(getComputedStyle(e).paddingLeft)))).map((e) => e.textContent || e.value || e.placeholder) };
    });
    ok(`${name}: one amber press`, at.amber <= 1, at); ok(`${name}: nothing off the side`, at.wide <= 0 && !at.off, at); ok(`${name}: nothing cut short`, !at.cut.length, at.cut);
    shots += 1;
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/${engine}${set}-${String(shots).padStart(2, '0')}-${name}.jpg`, type: 'jpeg', quality: 80 });
  };
}
async function run(engine, joiner) {
  const ok = oks(engine);
  const s = await invited(joiner, SITE, ADMIN, 'Pudding Lane Bakers');
  ok('the invite opens on your ticket', s.landed === '/my-ticket', s.landed);
  const saved = () => ask(s, 'GET', '/api/show');
  const browser = await launch(engine);
  const open = async (size) => {
    const ctx = await browser.newContext({ ...size, locale: 'en-GB' });
    await ctx.addInitScript((k) => { try { localStorage.setItem('nutpub-admin', k); } catch {} }, s.key);
    const p = await ctx.newPage();
    p.setDefaultTimeout(8000);
    p.on('pageerror', (e) => ok('no page errors', false, e.message));
    return p;
  };
  const go = async (p, path = '/my-ticket') => { await p.goto(s.origin + path); await p.locator('#ask h1').waitFor(); await p.waitForTimeout(300); };
  const type = async (p, text) => { for (const c of text) { await p.keyboard.press(c === ' ' ? 'Space' : c); await p.waitForTimeout(15); } };
  const h1 = (p) => p.locator('#ask h1').textContent();
  const val = (p, k) => p.locator(`[data-k="${k}"]`).inputValue();
  const fits = (page) => page.evaluate(() => { const w = document.querySelector('#deck .pt-name'); const b = document.querySelector('#deck .pt-bits'); const f = document.querySelector('#deck .pt-b'); return { text: w.textContent, imgs: w.querySelectorAll('img').length, over: w.offsetTop + w.offsetHeight - b.offsetTop, tall: b.offsetTop + b.offsetHeight - f.clientHeight }; }); // the name clear of the date, and all of it on the paper
  const look = looker(engine, ok);
  try {
    // ---- With the keyboard, on a laptop. Safari's Tab goes from box to box; its buttons are pressed with the pointer.
    const p = await open(LAPTOP);
    const press = async (sel) => { if (engine === 'chromium') { await p.locator(sel).focus(); await p.keyboard.press('Enter'); } else await p.locator(sel).click(); };
    await go(p);
    ok('it starts with one press', (await h1(p)) === 'Make your first ticket' && (await p.locator('#ask button').count()) === 1);
    ok('the invite’s name is on the ticket', /pudding lane bakers/i.test(await p.locator('#deck').textContent()));
    await look(p, 'start');
    await press('.next');
    ok('Next waits for an answer', await p.locator('#go').isDisabled());
    await press('[data-pick="kind:room"]'); await look(p, 'who'); await press('#go');
    ok('the name is there, and picked to type in', (await p.evaluate(() => document.activeElement.value)) === 'Pudding Lane Bakers');
    await p.keyboard.press('ControlOrMeta+a'); await type(p, 'The Pudding Lane Bakers');
    await press('[data-pick="what:event"]'); await look(p, 'name'); await p.locator('[data-k="name"]').focus(); await p.keyboard.press('Enter');
    ok('Enter goes on', (await h1(p)) === 'When and where?', await h1(p));
    ok('the date is picked to type in', (await p.evaluate(() => document.activeElement.dataset.k)) === 'date');
    await type(p, 'smarch'); await p.keyboard.press('Tab');
    ok('no such date: said, and Next waits', /11 March/.test(await p.locator('#tip').textContent()) && await p.locator('#go').isDisabled());
    await p.locator('[data-k="date"]').click(); await type(p, `11 march ${YEAR}`); await p.keyboard.press('Tab');
    ok('one Tab from the date to the time', (await p.evaluate(() => document.activeElement.dataset.k)) === 'time');
    await type(p, '730pm'); await p.keyboard.press('Tab');
    await type(p, 'The Burnt Crust'); await p.keyboard.press('Tab'); await type(p, '40'); await look(p, 'when');
    await p.waitForTimeout(1200);
    let at = await saved();
    ok('saved as it’s typed', [at.show.artist, at.show.meetup, at.show.date, at.show.streams, at.show.venue, at.show.capacity].join() === `The Pudding Lane Bakers,true,${YEAR}-03-11,19:30,The Burnt Crust,40`, at.show);

    // ---- Closed halfway, and back. Then a whole date typed over the one that's there.
    await p.reload(); await p.locator('#ask h1').waitFor(); await p.waitForTimeout(300);
    ok('closed halfway: back at the same question, all of it there', (await h1(p)) === 'When and where?' && (await val(p, 'place')) === 'The Burnt Crust' && (await val(p, 'time')) === '7:30pm', [await h1(p), await val(p, 'place'), await val(p, 'time')]);
    await p.locator('[data-k="place"]').click();
    await p.locator('[data-k="date"]').click(); await type(p, `12/3/${YEAR}`); await p.keyboard.press('Tab');
    ok('a date typed over a date', new RegExp(`12 Mar ${YEAR}`).test(await val(p, 'date')), await val(p, 'date'));
    await p.locator('[data-k="place"]').click();
    await p.locator('[data-k="time"]').click(); await type(p, '8'); await p.keyboard.press('Tab');
    ok('a time typed over a time', (await val(p, 'time')) === '8pm', await val(p, 'time'));
    await p.locator('[data-k="cap"]').click(); await p.keyboard.press('Enter');

    // ---- A price goes on to Plan gig, and is never set here.
    ok('the price', (await h1(p)) === 'How much is a ticket?');
    await press('[data-pick="free:false"]');
    ok('a price: on to Plan gig', (await p.locator('#go').textContent()) === 'Sell tickets or stream it' && !(await p.locator('#ask input').count())); await look(p, 'price');
    await press('[data-pick="free:true"]'); await press('#go');
    await look(p, 'picture');
    await p.locator('#ask .plain', { hasText: 'Later' }).click(); await p.locator('#open').waitFor();
    await p.waitForTimeout(800); await look(p, 'made');
    at = await saved();
    ok('not open yet', at.draft === true && !at.making?.open, at.making);
    ok('and no ticket is given', (await ask(s, 'POST', '/api/door/free', { blind: 'x' }, false)).code >= 400);

    // ---- No picture: none is borrowed, on the page in the phone or the poster.
    const longy = [];
    p.on('request', (r) => { if (/longy/i.test(r.url()) && r.resourceType() === 'image') longy.push(r.url()); });
    await p.locator('#see').click(); await p.frameLocator('#fan iframe').locator('#get-free').waitFor(); await p.waitForTimeout(500); await look(p, 'on-a-phone');
    ok('the fan’s page as it will be', /The Pudding Lane Bakers/i.test(await p.frameLocator('#fan iframe').locator('h1').first().textContent()));
    await p.keyboard.press('Escape'); ok('Escape: back to the ticket', await p.locator('#fan').isHidden() && await p.locator('#pile').isVisible());
    await go(p); 
    const q = await open(LAPTOP); q.on('request', (r) => { if (/longy/i.test(r.url()) && r.resourceType() === 'image') longy.push(r.url()); });
    await q.goto(`${s.origin}${at.path}/poster`); await q.waitForTimeout(1200);
    ok('never somebody else’s photo', !longy.length, longy);
    await q.goto(`${s.origin}/setup`); await q.locator('#ready-box').waitFor(); await q.waitForTimeout(1500);
    ok('Plan gig says it isn’t open', /Not open yet/.test(await q.locator('#ready-box').textContent()) && await q.locator('#copy-top').isHidden(), await q.locator('#ready-box').textContent());
    await q.context().close();

    // ---- Each part of the ticket pressed, by key: its own question, Done, and nothing lost.
    for (const [part, head] of [['who', 'Who’s it for?'], ['name', 'What’s it called?'], ['when', 'When and where?'], ['price', 'How much is a ticket?'], ['pic', 'Got a picture?']]) {
      await p.locator(`[data-go="${part}"]`).focus(); await p.keyboard.press('Enter');
      ok(`the ticket’s ${part}, pressed`, (await h1(p)) === head && (await p.locator('#go').textContent()) === 'Done', await h1(p));
      for (const d of await p.locator('#ask summary').all()) { await d.click(); await p.waitForTimeout(60); }
      ok(`${part}: one fold open at a time`, (await p.locator('#ask details[open]').count()) <= 1);
      await look(p, `change-${part}`);
      if (part === 'when') { await p.locator('summary', { hasText: 'Doors' }).click(); await p.locator('[data-k="doors"]').click(); await type(p, '9pm'); await p.keyboard.press('Tab'); ok('doors after the start: said', /before the start/.test(await p.locator('#gone').textContent()) && await p.locator('#go').isDisabled()); await p.locator('[data-k="doors"]').click(); await type(p, '7pm'); await p.keyboard.press('Tab'); await type(p, '11pm'); }
      if (part === 'pic') { const [f] = await Promise.all([p.waitForEvent('filechooser'), p.locator('[data-pick="pic:logo"]').click()]); await f.setFiles(LOGO); await p.locator('#deck img.pt-art').waitFor(); }
      await p.locator('#go').click(); await p.locator('#open').waitFor(); await p.waitForTimeout(300);
    }
    at = await saved();
    ok('all of it kept', [at.show.doors, at.show.streams, at.show.lastOrders, at.show.date, at.show.ticket.free, !!at.pictures.logo].join() === `19:00,20:00,23:00,${YEAR}-03-12,true,true`, at.show);

    // ---- No signal: said, tried again, and nothing typed is lost.
    await p.locator('[data-go="name"]').click(); await p.route('**/api/admin/ticket', (r) => r.abort('internetdisconnected'));
    await p.locator('[data-k="name"]').click(); await p.keyboard.press('End'); await type(p, ' 2');
    await p.locator('#tip', { hasText: 'No signal'.toLowerCase() }).waitFor({ timeout: 4000 }).then(() => ok('no signal: said', true), () => ok('no signal: said', false));
    await p.unroute('**/api/admin/ticket'); await p.waitForTimeout(4000);
    ok('back: saved by itself', (await saved()).show.artist === 'The Pudding Lane Bakers 2' && await p.locator('#tip').isHidden(), (await saved()).show.artist);
    // Odd names: only words, and never off the ticket.
    for (const [k, name] of [['html', '<img src=x onerror=alert(1)>'], ['one-long-word', 'Llanfairpwllgwyngyllgogerychwyrndrobwll'], ['arabic', 'مقهى الفن 🎸🔥'], ['full', 'Pudding Lane Bakers Bitcoin Meetup No 12']]) {
      await p.locator('[data-k="name"]').click(); await p.keyboard.press('ControlOrMeta+a'); await p.keyboard.insertText(name); await p.waitForTimeout(150);
      const t = await fits(p);
      ok(`a name of ${k}`, t.text === name && !t.imgs && t.over <= 4 && t.tall <= 0, t); await look(p, `name-${k}`);
    }
    await p.locator('[data-k="name"]').click(); await p.keyboard.press('ControlOrMeta+a'); await type(p, 'Pudding Lane Bakers'); await p.locator('#go').click();

    // ---- The one press.
    await p.locator('#open').waitFor(); await p.waitForTimeout(500); await press('#open'); await p.locator('h1', { hasText: 'Open for tickets' }).waitFor(); await look(p, 'open');
    at = await saved();
    ok('open: pressed, and its page gives tickets', at.making?.open === true && at.draft === false, at.making);
    ok('its address is its name', at.path === '/pudding-lane-bakers', at.path);
    await p.locator('[data-go="when"]').click(); await p.locator('[data-k="place"]').click(); await p.keyboard.press('End'); await type(p, 'X'); await p.waitForTimeout(1200);
    ok('open: a change waits for Done', (await saved()).show.venue === 'The Burnt Crust');
    await p.locator('#ask .plain', { hasText: 'Back' }).click(); ok('Back leaves it as it was', !/CrustX/.test(await p.locator('#deck').textContent()));
    await p.context().close();

    // ---- By touch, on a phone and a small one; and a laptop's usual window.
    const s2 = await invited(joiner, SITE, ADMIN, 'Kat');
    Object.assign(s, s2);
    const t = await open(PHONE); const tap = (sel) => t.locator(sel).tap();
    await go(t); await look(t, 'phone-start'); await tap('.next'); await tap('[data-pick="kind:room"]'); await look(t, 'phone-who'); await tap('#go'); await look(t, 'phone-name'); await tap('#go');
    await t.locator('[data-k="date"]').fill(`${YEAR}-03-11`); await tap('[data-k="place"]'); await type(t, 'The Fickle Pickle'); await look(t, 'phone-when');
    ok('a phone: the venue’s whole on the ticket', await t.evaluate(() => { const e = document.querySelector('#deck .pt-place'); return e.scrollWidth <= e.clientWidth + 1; }));
    ok('a phone: 8pm unless it’s changed, and no number is no limit', (await val(t, 'time')) === '20:00' && (await val(t, 'cap')) === '');
    await tap('#go'); await tap('[data-pick="free:true"]'); await tap('#go'); await look(t, 'phone-picture'); await t.locator('#ask .plain', { hasText: 'Later' }).tap(); await t.locator('#open').waitFor(); await look(t, 'phone-made');
    await tap('#see'); await t.waitForTimeout(1500); await look(t, 'phone-whole-page'); await tap('#see'); await tap('[data-go="when"]'); await look(t, 'phone-change-when'); await tap('#go');
    await tap('#open'); await t.locator('h1', { hasText: 'Open for tickets' }).waitFor(); await look(t, 'phone-open');
    at = await saved(); ok('a phone: open', at.making?.open === true && at.show.capacity == null && at.show.streams === '20:00' && at.show.artist === 'Kat', at.show);
    await t.context().close();
    for (const [name, size] of [['window', WINDOW], ['small', SMALL]]) { const w = await open(size); await go(w); await look(w, `${name}-open`); for (const part of ['who', 'name', 'when', 'pic']) { await w.locator(`[data-go="${part}"]`).click(); await look(w, `${name}-${part}`); if (part === 'name') { await w.locator('[data-k="name"]').click(); await w.keyboard.press('ControlOrMeta+a'); await w.keyboard.insertText('Pudding Lane Bakers Bitcoin Meetup No 12'); await w.waitForTimeout(150); const f = await fits(w); ok(`${name}: a full name fits`, f.over <= 4 && f.tall <= 0, f); await look(w, `${name}-full-name`); } await w.locator('#ask .plain', { hasText: 'Back' }).click(); } await w.context().close(); }
    // ---- People at home: on to Plan gig with what's been typed.
    const u = await open(LAPTOP); await go(u); await u.locator('[data-go="who"]').click(); await u.locator('[data-pick="kind:home"]').click(); await u.locator('#go').click(); await u.locator('#go', { hasText: 'Sell tickets or stream it' }).waitFor(); await look(u, 'at-home');
    await u.locator('#go').click(); await u.waitForURL(/\/setup/); at = await saved();
    ok('on to Plan gig: what’s typed goes too, no price, and nothing on sale', at.show.artist === 'Kat' && at.show.date === `${YEAR}-03-11` && !at.show.ticket.on && at.show.stream.mode === 'ticket' && at.draft === true, [at.show.artist, at.show.date, at.show.ticket, at.show.stream.mode, at.draft]);
    await u.context().close();
  } finally { await browser.close(); }
}

const started = Date.now();
const joiner = await playwright.chromium.launch({ args: [QUICK] });
const says = [];
const caught = (e) => (err) => { bad += 1; console.log(`✕ ${e}: ${String(err.stack || err).split('\n').slice(0, 6).join('\n   ')}`); };
const second = (e) => { const ok = oks(e); return sale({ engine: e, joiner, launch: () => launch(e), SITE, ADMIN, ok, look: looker(e, ok, '-sale'), ask, sizes: { LAPTOP, WINDOW, PHONE, SMALL } }).then((list) => says.push(...list)); };
const PART = process.env.PART || ''; // PART=make or PART=sale: that half only
await Promise.all(ENGINES.flatMap((e) => [PART === 'sale' ? null : run(e, joiner).catch(caught(e)), PART === 'make' ? null : second(e).catch(caught(`${e}, on sale`))]));
await joiner.close();
const secs = ((Date.now() - started) / 1000).toFixed(0);
for (const line of says) console.log(`  ${line}`);
if (bad) { console.log(`\n✕ Your ticket: ${bad} of ${n} went wrong (${secs} s)`); process.exit(1); }
console.log(`\n✓ Your ticket, from an invite to open, typed by hand: ${n} checks, ${ENGINES.join(' and ')} (${secs} s)`);
