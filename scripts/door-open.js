// The doors, opened and closed (dr01), in Chrome's engine and Safari's, on stages of its own on a running local server: the
// door phone's first screen, Open the doors from a phone and from Your ticket, a call for help, Close door entry and Open it
// again, on two door phones and Show Time at once; the artist's own phone; a code for a phone when there's none; and every
// screen from 915 down to 600 tall, with a photo, a logo and a very long name: the button in sight, no word cut, nothing off the side.
//   SITE=http://localhost:8841 node scripts/door-open.js   (ENGINES=webkit: one engine; SHOTS=<folder>: pictures; ONLY=sizes)
import net from 'node:net';
import http from 'node:http';
import { existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { invited, passkeyIn } from './invited.js';
import { ticketFrom, unblind, doorProof } from '../server/blind.js';
import { stepAt } from '../server/totp.js';
import { quiet } from './quiet.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const QUICK = '--host-resolver-rules=MAP *.localhost 127.0.0.1, MAP localhost 127.0.0.1'; // as scripts/pages.js
net.setDefaultAutoSelectFamilyAttemptTimeout(3000);
const SITE = new URL(process.env.SITE || 'http://localhost:8787');
const ADMIN = process.env.ADMIN_KEY || 'local-test-only';
const ENGINES = (process.env.ENGINES || 'chromium,webkit').split(',').map((e) => e.trim()).filter(Boolean);
const SHOTS = process.env.SHOTS || '';
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : /./;
if (!/^(localhost|127\.0\.0\.1)$/.test(SITE.hostname)) { console.log(`✕ localhost only, not ${SITE.host}`); process.exit(1); }
const dir = [process.env.PLAYWRIGHT, `${ROOT}node_modules/playwright`, `${ROOT}../refueler-share/node_modules/playwright`].filter(Boolean).find((d) => existsSync(`${d}/package.json`));
if (!dir) { console.log('✕ Playwright not found (see scripts/pages.js)'); process.exit(1); }
const playwright = (await import(pathToFileURL(createRequire(`${dir}/`).resolve(dir)).href)).default;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const PHOTO = `${ROOT}public/img/frankie-tall.jpg`; const LOGO = `${ROOT}public/logos/pudding-lane-bakers.png`;
const LONG = 'The Bethnal Green Bitcoin Builders’ Breakfast';
const PHONE = { viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true };
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });

const ask = (s, method, path, data, headers = { 'X-Admin': s.key }) => new Promise((ok, no) => {
  const r = http.request({ host: SITE.hostname, port: SITE.port || 80, agent: false, method, path, headers: { Host: new URL(s.origin).host, Origin: s.origin, 'Content-Type': 'application/json', ...headers } }, (res) => {
    let text = '';
    res.on('data', (d) => { text += d; });
    res.on('end', () => { let j = {}; try { j = JSON.parse(text); } catch {} ok({ ...j, status: res.statusCode }); });
  });
  r.on('error', no);
  r.end(data ? JSON.stringify(data) : undefined);
});
let bad = 0; let n = 0;
const oks = (engine) => (what, yes, got = '') => { n += 1; if (yes) return; bad += 1; console.log(`✕ ${engine} ${what}: ${typeof got === 'string' ? got : JSON.stringify(got)}`); };

async function run(engine, joiner) {
  const ok = oks(engine);
  const browser = await quiet(playwright[engine].launch({ args: engine === 'chromium' ? [QUICK, '--mute-audio', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] : [] }));
  const open = async (size = PHONE, key = '', more = {}) => {
    const ctx = await browser.newContext({ ...size, locale: 'en-GB', ...more });
    if (key) await ctx.addInitScript((k) => { try { localStorage.setItem('nutpub-admin', k); } catch {} }, key);
    const p = await ctx.newPage();
    p.setDefaultTimeout(15_000);
    p.on('pageerror', (e) => { if (!/^ResizeObserver loop/.test(e.message)) ok('no page errors', false, e.message); }); // Safari's own note, as in pages.js
    return p;
  };
  let shots = 0;
  // Each screen: one amber press at most, nothing off the side, every button whole and in sight, no word cut.
  const look = async (p, name, { all = false } = {}) => {
    const at = await p.evaluate(() => {
      const seen = (e) => { const r = e.getBoundingClientRect(); return !e.closest('.leaf') && r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
      const text = (e) => e.textContent.trim().slice(0, 30);
      const over = document.querySelector('.sheet') || document.querySelector('.dkf') || document.body;
      const btns = [...over.querySelectorAll('button, a.btn')].filter(seen);
      return { amber: btns.filter((e) => getComputedStyle(e).backgroundColor === 'rgb(217, 149, 58)').map(text), wide: document.documentElement.scrollWidth - innerWidth,
        low: over.matches('.dkf') ? btns.filter((e) => e.getBoundingClientRect().bottom > innerHeight + 1).map(text) : [],
        cut: [...over.querySelectorAll('h1, .facts, .small, .taken, .told, .ask p, .gig, .thanks, .n, button')].filter((e) => seen(e) && (e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > innerWidth + 1 || e.getBoundingClientRect().left < -1)).map(text),
        under: (() => { const h = document.querySelector('.dkf.tk h1')?.getBoundingClientRect(); return h ? Math.round(h.top) : 99; })(),
        cam: (() => { const [c, b] = ['.cam', '.aim button'].map((q) => document.querySelector(`.dkf ${q}`)?.getBoundingClientRect()); return b ? Math.round(c.bottom - b.bottom) : 9; })(),
        ghost: [...document.querySelectorAll('.dkf img:not([src])')].filter(seen).length,
        gap: (() => { const [g, h] = ['.gig', 'h1'].map((q) => document.querySelector(`.dkf.done ${q}`)?.getBoundingClientRect()); return g && h ? Math.round(h.top - g.bottom) : 99; })(),
        foot: (() => { const g = document.querySelector('.dkf:is(.tk, .done) .bottom .sign'); return g ? Math.round(innerHeight - g.getBoundingClientRect().bottom + parseFloat(getComputedStyle(g).paddingBottom)) : 99; })() };
    });
    ok(`${name}: one amber press`, at.amber.length <= 1, at.amber); ok(`${name}: nothing off the side`, at.wide <= 0, at.wide); ok(`${name}: every button in sight`, !at.low.length, at.low);
    ok(`${name}: no word cut`, !at.cut.length, at.cut); ok(`${name}: the name on the screen`, at.under >= 14, at.under); ok(`${name}: the camera’s button whole`, at.cam >= 0, at.cam); ok(`${name}: no empty picture`, !at.ghost, at.ghost); ok(`${name}: the name clear of Door closed`, at.gap >= 22, at.gap); ok(`${name}: the sign clear of the edge`, at.foot >= 24, at.foot);
    shots += 1;
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/${engine}-${all ? 'all' : String(shots).padStart(3, '0')}-${name}.jpg`, type: 'jpeg', quality: 80 });
  };
  const btn = (p, text) => p.locator('.dkf button:visible', { hasText: text }).last();
  const h1 = (p) => p.locator('.dkf h1').first().textContent();
  const until = async (what, fn, ms = 16_000) => { let got; for (const end = Date.now() + ms; Date.now() < end;) { got = await fn().catch((e) => String(e.message).split('\n')[0]); if (got === true) { ok(what, true); return true; } await new Promise((r) => setTimeout(r, 150)); } ok(what, false, got); return false; };
  // A stage with a gig for today on it, tickets out, and its pictures put up on Your ticket by hand.
  async function stage(name, fields, picture, taken = 3) {
    const s = await invited(joiner, SITE, ADMIN, name);
    const p = await open({ viewport: { width: 1280, height: 800 } }, s.key);
    s.laptop = p;
    const put = await ask(s, 'PUT', '/api/admin/ticket', { kind: 'room', free: true, artist: name, date: today(), venue: 'The Burnt Crust', said: ['who', 'name', 'when', 'price'], ...fields });
    ok(`${name}: the gig saved`, put.status === 200, put);
    await p.goto(`${s.origin}/my-ticket`);
    await p.locator('#ask h1', { hasText: 'Got a picture?' }).waitFor();
    const [f] = await Promise.all([p.waitForEvent('filechooser'), p.locator(`[data-pick="pic:${picture === LOGO ? 'logo' : 'photo'}"]`).click()]);
    await f.setFiles(picture);
    await p.locator('#go:not([disabled])').click();
    await p.locator('#open').click();
    await p.locator('#desk[data-seen]').waitFor();
    s.fans = [];
    for (let i = 0; i < taken; i++) {
      const { pass } = await ask(s, 'POST', '/api/pass', {}, {});
      const t = await ticketFrom(crypto.getRandomValues(new Uint8Array(32)));
      const got = await ask(s, 'POST', '/api/door/free', { blind: t.B_ }, { 'X-Pass': pass });
      s.pub ??= (await ask(s, 'GET', '/api/door/gig', undefined, {})).pub;
      s.fans.push({ t, sig: got.sig });
    }
    return s;
  }
  const helper = async (s, name, size = PHONE, more = {}) => { const { code } = await ask(s, 'POST', '/api/admin/crew/pass', { name }); const p = await open(size, '', more); await p.goto(`${s.origin}/door.html#p=${code}`); await p.locator('.dkf h1, .dkf .cnt').first().waitFor(); return p; };
  const show = async (p, s, i, seen = null) => { const f = s.fans[i]; await p.evaluate((x) => { location.hash = `b=${x}`; }, doorProof(f.t, unblind(f.t, f.sig, s.pub), stepAt(Date.now()))); const w = await p.locator('.ans .word').textContent(); await seen?.(); await p.locator('.ans').click(); return w; };
  const doors = async (s) => (await ask(s, 'GET', '/api/admin/door')).lines.map((l) => `${l.kind} ${l.who || ''}`.trim());

  // ---- A gig: two helpers' phones, Your ticket and Show Time.
  async function gig() {
    const s = await stage('Frankie Peroni', { doors: '19:00', streams: '20:00', lastOrders: '23:00', capacity: 60 }, PHOTO);
    const late = new Date().getHours() >= 20 || new Date().getHours() < 6; // the clock the check runs by: only the words for the time differ
    const tom = await helper(s, 'Tom'); const ann = await helper(s, 'Ann');
    await btn(tom, 'Open the doors').waitFor();
    ok('the first screen: the name, the doors’ time, how many are taken', (await h1(tom)) === 'FRANKIE PERONI' && (await tom.locator('.facts').textContent()) === 'DOORS 7PM' && (await tom.locator('.small').first().textContent()) === 'On stage 8pm' && (await tom.locator('.taken').textContent()) === '3of 60 tickets taken', await tom.locator('.main').textContent());
    ok('a ring for each place', (await tom.locator('.seats i').count()) === 60 && (await tom.locator('.seats .due').count()) === 3);
    await tom.waitForTimeout(400); await look(tom, 'one');
    await btn(ann, 'Try it first').tap(); await ann.locator('.cnt').waitFor(); await look(ann, 'try-first');
    ok('Try it first: the scanner, with Open the doors still to press', (await btn(ann, 'Open the doors').count()) === 1 && !(await btn(ann, 'Close door entry').count()) && !(await doors(s)).length);
    // rh01: a real ticket in Try it first is only read. Nobody's in, nothing is kept, and it still opens the door afterwards.
    ok('Try it first says Practice, never Doors open, and has no numbers', (await ann.locator('.top .st').textContent()) === 'Practice' && await ann.locator('.cnt .note').isVisible() && !(await ann.locator('.cnt b:visible').count()) && !(await ann.locator('.pair:visible').count()), await ann.locator('.dkf').innerText());
    const tried = await show(ann, s, 2, async () => look(ann, 'good-ticket'));
    ok('a real ticket there: Good ticket, and nobody in', tried === 'GOOD TICKET' && (await ask(s, 'GET', '/api/admin/door')).came === 0 && !(await ann.evaluate(() => Object.keys(localStorage).filter((k) => /door-(q:|in$)/.test(k)))).length, tried);
    await btn(ann, 'See each answer').tap(); for (const w of ['COME IN', 'ALREADY IN', 'TRY AGAIN', 'SORRY']) { await ann.locator('.ans .word', { hasText: w }).waitFor(); ok(`practice: ${w}`, (await ann.locator('.ans .gigtop .chip').last().textContent()) === 'Practice'); await ann.locator('.ans').click(); }
    const st = await open({ viewport: { width: 1280, height: 800 } }, s.key); await st.goto(`${s.origin}/show`);
    await st.locator('#doors-row .btn.primary', { hasText: 'Open the doors' }).waitFor(); await look(st, 'show-before');
    ok('Show Time: Open the doors is the one amber press', (await st.locator('.big:not(:disabled)').first().evaluate((e) => getComputedStyle(e).backgroundColor)) !== 'rgb(217, 149, 58)' && (await st.locator('#doors-row b').textContent()) === 'Doors 7pm', await st.locator('#doors-row').textContent());
    await btn(tom, 'Open the doors').tap();
    ok('the screen parts', await tom.locator('.leaf').first().waitFor({ timeout: 4000 }).then(() => true, () => false));
    if (SHOTS) { await tom.waitForTimeout(250); await tom.screenshot({ path: `${SHOTS}/${engine}-000-parting.jpg`, type: 'jpeg', quality: 80 }); }
    await until('and is gone, with the scanner behind it', async () => !(await tom.locator('.leaf').count()) && (await tom.locator('.cnt').count()) === 1);
    await look(tom, 'open');
    await until('the other phone hears the doors are open', async () => (await btn(ann, 'Close door entry').count()) === 1);
    ok('and has its numbers and Out and In now', (await ann.locator('.cnt b:visible').count()) === 2 && await ann.locator('.pair').isVisible() && !(await btn(ann, 'See each answer').count()) && (await ann.locator('.top .st').textContent()) !== 'Practice');
    await until('so does Show Time, with who', async () => /^Tom opened the doors at \d/.test(await st.locator('#doors-row b').textContent()));
    ok('no code: a phone is on the door', await st.locator('#door-code').isHidden());
    ok('a ticket comes in', (await show(tom, s, 0)) === 'COME IN');
    // Help, two presses away.
    await tom.locator('button[aria-label="Menu"]').tap(); await look(tom, 'menu');
    ok('☰ opens on who hears it', (await tom.locator('.sheet .to').textContent()) === 'Tell Frankie Peroni', await tom.locator('.sheet').textContent());
    await tom.locator('.sheet button', { hasText: 'Queue outside' }).tap();
    await until('sent, and said so', async () => (await tom.locator('.told:visible').textContent()) === 'Sent to Frankie Peroni: queue outside');
    await look(tom, 'told');
    await st.locator('.door-news', { hasText: 'Queue outside' }).waitFor(); await look(st, 'show-help');
    for (const w of [360, 375, 412, 440]) { await st.setViewportSize({ width: w, height: 760 }); await st.locator('.door-news').scrollIntoViewIfNeeded(); // Show Time on a phone: both answers side by side, whole
      const b = await st.evaluate(() => [...document.querySelectorAll('.door-news .btn')].map((x) => { const r = x.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.right), x.scrollWidth <= x.clientWidth + 1, Math.round(r.height)]; }));
      ok(`the two answers at ${w}`, b.length === 2 && b[0][0] === b[1][0] && b.every((x) => x[1] <= w && x[2] && x[3] >= 40), JSON.stringify(b)); if (w === 360) await look(st, 'show-help-phone'); }
    await st.setViewportSize({ width: 1280, height: 800 });
    await st.locator('.door-news .btn', { hasText: 'I’m on my way' }).click();
    await until('and that they’re on the way', async () => (await tom.locator('.told:visible').textContent()) === 'Frankie Peroni is on the way: queue outside'); await look(tom, 'on-the-way');
    await tom.locator('button[aria-label="Menu"]').tap(); await tom.locator('.sheet button', { hasText: 'Need help' }).tap(); await st.locator('.door-news .btn', { hasText: 'Somebody’s coming' }).click();
    await until('or that somebody is', async () => (await tom.locator('.told:visible').textContent()) === 'Somebody’s coming: help at the door');
    ok('never on the other phone', !(await ann.locator('.told:visible').count()));
    // Close door entry: asked once, in its own place.
    const was = await btn(tom, 'Close door entry').boundingBox(); const cam = await tom.locator('.cam').boundingBox();
    await btn(tom, 'Close door entry').tap(); await look(tom, 'ask');
    const not = await btn(tom, 'Not yet').boundingBox(); const cam2 = await tom.locator('.cam').boundingBox();
    ok('Not yet is where the press was, and nothing above has moved', Math.abs(was.y - not.y) < 2 && Math.abs(was.height - not.height) < 2 && Math.abs(cam.height - cam2.height) < 1 && Math.abs(cam.y - cam2.y) < 1, { was, not, cam, cam2 });
    await btn(tom, 'Not yet').tap(); ok('Not yet: as it was', (await btn(tom, 'Close door entry').count()) === 1 && (await doors(s)).length === 1);
    await btn(tom, 'Close door entry').tap(); await btn(tom, 'Close door entry').tap();
    await tom.locator('.dkf.done').waitFor(); await look(tom, 'closed');
    ok('closed, at once', (await h1(tom)) === 'DOOR CLOSED' && (await tom.locator('.n').textContent()) === '1came in' && (await tom.locator('.thanks').textContent()) === 'Thanks for helping, Tom.', await tom.locator('.main').textContent());
    await until('the other phone closes, and says who', async () => /^Tom closed it at \d/.test(await ann.locator('.dkf.done .thanks').textContent())); await look(ann, 'closed-other');
    await until('Show Time says who and when', async () => /^Tom closed the door at \d/.test(await st.locator('#doors-row b').textContent())); await look(st, 'show-closed');
    ok('a ticket at a closed door', (await show(ann, s, 1)) === 'DOOR CLOSED'); 
    await st.locator('#doors-row .btn', { hasText: 'Open it again' }).click();
    for (const [p, who] of [[tom, 'Tom'], [ann, 'Ann']]) await until(`${who}’s phone scans again`, async () => (await p.locator('.cnt').count()) === 1);
    ok('and that ticket wasn’t used up', (await show(ann, s, 1)) === 'COME IN');
    ok('each press once, with whose it was', (await doors(s)).join() === 'open Tom,shut Tom,open', await doors(s));
    // No signal: the door still closes and opens here, and the site hears when it can.
    await tom.context().setOffline(true); await btn(tom, 'Close door entry').tap(); await btn(tom, 'Close door entry').tap(); await tom.locator('.dkf.done').waitFor(); await look(tom, 'closed-no-signal');
    await tom.context().setOffline(false);
    await until('closed with no signal: the site hears once it’s back', async () => (await doors(s)).at(-1) === 'shut Tom');
    await btn(tom, 'Open it again').tap(); await tom.locator('.cnt').waitFor();
    // Show Time closes it too, asking first.
    await until('Show Time follows', async () => /^Tom opened/.test(await st.locator('#doors-row b').textContent()));
    await st.locator('#doors-row .btn').click(); await st.locator('dialog.ask .btn.quiet').click(); ok('Not yet, on Show Time', (await doors(s)).at(-1) === 'open Tom');
    await st.locator('#doors-row .btn').click(); await st.locator('dialog.ask .btn.primary').click();
    await until('closed from Show Time', async () => /^Door closed at/.test(await st.locator('#doors-row b').textContent()));
    await until('every phone', async () => /^Frankie Peroni closed it at/.test(await tom.locator('.dkf.done .thanks').textContent()));
    ok('the clock', typeof late === 'boolean');
    for (const p of [tom, ann, st, s.laptop]) await p.context().close();
  }

  // ---- A meetup: the artist's own phone, then a laptop with no phone on the door.
  async function meetup() {
    const s = await stage('Pudding Lane Bakers', { meetup: true, streams: '19:00', capacity: 20 }, LOGO, 2);
    await ask(s, 'PUT', '/api/admin/crew/me', { on: true });
    const p = await open(PHONE, s.key); await p.goto(`${s.origin}/my-ticket`);
    await p.locator('#ask .next', { hasText: 'Open the doors' }).waitFor(); await p.locator('#ask .next').tap();
    await p.waitForURL(/door\.html/); await p.locator('.cnt').waitFor();
    await until('my own phone: one press on Your ticket, and the scanner’s there', async () => (await btn(p, 'Close door entry').count()) === 1 && (await doors(s)).join() === 'open');
    await p.locator('button[aria-label="Menu"]').tap(); await look(p, 'own-menu'); ok('nobody to tell on the organiser’s own phone', !(await p.locator('.sheet .to').count()));
    await p.locator('.sheet button', { hasText: 'Close' }).last().tap();
    await p.reload(); await btn(p, 'Start scanning tickets').waitFor(); ok('opened once: a reload doesn’t press it again', (await doors(s)).length === 1);
    await p.goto(`${s.origin}/my-ticket`); await p.locator('#ask .next', { hasText: 'Scan tickets' }).waitFor(); ok('Your ticket: Scan tickets now', (await p.locator('#ask .next').getAttribute('href')) === '/door.html');
    await s.laptop.goto(`${s.origin}/my-ticket`); await s.laptop.locator('#ask .next', { hasText: 'Show Time' }).waitFor(); await look(s.laptop, 'your-ticket-opened');
    await p.locator('#ask .next').tap(); await p.waitForURL(/door\.html/); await p.locator('.cnt').waitFor(); ok('Scan tickets: straight to the scanner', (await doors(s)).length === 1);
    // rh01: finishing with the door still open asks about it. Just me leaves it open for the others; Close it and finish closes it.
    const finishing = async (name) => { const x = await helper(s, name); await x.locator('.cnt').waitFor(); await x.locator('button[aria-label="Menu"]').tap(); await x.locator('.sheet button', { hasText: 'Finish ticket scanning' }).tap(); return x; };
    const kim = await finishing('Kim'); await look(kim, 'finish-asks'); ok('finishing asks about the door', (await kim.locator('.sheet .to').textContent()) === 'Close the door too?', await kim.locator('.sheet').innerText());
    await kim.locator('.sheet button', { hasText: 'Just me' }).tap(); await until('Just me: finished', async () => /SCANNING\s*FINISHED/i.test(await kim.locator('.dkf').innerText())); ok('and the door’s still open', (await doors(s)).join() === 'open', await doors(s));
    const lee = await finishing('Lee'); await lee.locator('.sheet button', { hasText: 'Close it and finish' }).tap(); await until('Close it and finish: finished', async () => /SCANNING\s*FINISHED/i.test(await lee.locator('.dkf').innerText())); ok('and the door’s closed', (await doors(s)).join() === 'open,shut Lee', await doors(s)); await look(lee, 'finished-both');
    const mo = await helper(s, 'Mo'); await mo.locator('.dkf.done').waitFor(); await btn(mo, 'Open it again').tap(); await mo.locator('.cnt').waitFor();
    await mo.locator('button[aria-label="Menu"]').tap(); await mo.locator('.sheet button', { hasText: 'Finish ticket scanning' }).tap(); await mo.context().setOffline(true); await mo.locator('.sheet button', { hasText: 'Close it and finish' }).tap();
    await until('no signal: closed here, and it says when to finish', async () => (await h1(mo)) === 'DOOR CLOSED' && (await mo.locator('#said').textContent()) === 'No signal. Finish when it’s back.' && await btn(mo, 'Finish ticket scanning').isDisabled()); await look(mo, 'finish-no-signal');
    await mo.context().setOffline(false); await until('back: the site knows, and it can finish', async () => (await doors(s)).at(-1) === 'shut Mo' && !(await btn(mo, 'Finish ticket scanning').isDisabled()) && !(await mo.locator('#said').textContent()), 30_000);
    await btn(mo, 'Open it again').tap(); await mo.locator('.cnt').waitFor(); for (const x of [kim, lee, mo]) await x.context().close();
    const jo = await helper(s, 'Jo'); await jo.locator('.cnt').waitFor(); // opened already: straight in
    await btn(jo, 'Close door entry').tap(); ok('a meetup has no show to carry on', (await jo.locator('.ask p').textContent()) === 'Nobody else gets in.'); await btn(jo, 'Close door entry').tap(); await jo.locator('.dkf.done').waitFor(); await look(jo, 'meetup-closed');
    await jo.locator('.dkf.done button', { hasText: 'Open it again' }).tap(); await jo.locator('.cnt').waitFor();
    await jo.locator('button[aria-label="Menu"]').tap(); ok('Tell the organiser', (await jo.locator('.sheet .to').textContent()) === 'Tell the organiser'); await look(jo, 'meetup-menu');
    for (const x of [p, jo, s.laptop]) await x.context().close();
  }
  async function alone() {
    const s = await stage(LONG, { meetup: true, streams: '19:00', capacity: 60 }, LOGO, 1);
    await s.laptop.goto(`${s.origin}/my-ticket`);
    await s.laptop.locator('#ask .next', { hasText: 'Open the doors' }).click(); await s.laptop.waitForURL(/\/show/);
    const st = s.laptop;
    await until('from the laptop: Show Time, with the doors open', async () => /^Doors opened at/.test(await st.locator('#doors-row b').textContent()) && (await doors(s)).join() === 'open');
    await st.locator('#door-code img').waitFor(); await look(st, 'show-code');
    for (const [w, h] of [[850, 740], [412, 915], [375, 667]]) { await st.setViewportSize({ width: w, height: h }); await look(st, `show-code-${w}`); }
    await st.setViewportSize({ width: 1280, height: 800 });
    const crew = (await ask(s, 'GET', '/api/admin/crew')).crew; ok('one pass made for it', crew.length === 1 && crew[0].name === 'the door phone', crew);
    await st.reload(); await st.locator('#door-code img').waitFor(); ok('the page opened again: still one', (await ask(s, 'GET', '/api/admin/crew')).crew.length === 1);
    const [made] = [await st.locator('#door-code img').getAttribute('src')]; ok('it’s a code', made.startsWith('data:image/svg'));
    const jo = await helper(s, 'Jo'); await jo.locator('.cnt').waitFor();
    await until('a phone joins, and the code goes', async () => st.locator('#door-code').isHidden());
    for (const x of [jo, st]) await x.context().close();
  }

  // ---- A helper with a passkey of their own (Chrome's engine: Safari's test browser has none), from their link to the closed door.
  async function passkey() {
    if (engine !== 'chromium') return;
    const s = await stage('Frankie Peroni', { doors: '19:00', streams: '20:00', capacity: 60 }, PHOTO, 2);
    const row = await ask(s, 'POST', '/api/admin/crew', { role: 'door', name: 'Tom' });
    const p = await open(); const cdp = await p.context().newCDPSession(p);
    await cdp.send('WebAuthn.enable');
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    await p.goto(new URL(`/crew#i=${row.stage}.${row.code}`, SITE).href);
    await p.locator('#inv-make').tap(); await p.waitForURL(/door\.html/);
    await btn(p, 'Open the doors').waitFor(); ok('their link lands on the first screen, before the doors open', (await p.locator('.taken').textContent()) === '2of 60 tickets taken' && !(await doors(s)).length);
    await passkeyIn(p.context(), { passkey: (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials[0], count: 5 }); // Chrome takes no passkey for "localhost" on a stage's own local address: signed here, with theirs
    await p.reload(); await btn(p, 'Try it first').waitFor();
    await btn(p, 'Try it first').tap(); await p.locator('.cnt').waitFor(); await p.locator('button[aria-label="Menu"]').tap(); await p.locator('.sheet button', { hasText: 'Lock now' }).tap();
    await btn(p, 'Open the doors').waitFor(); await look(p, 'locked'); ok('locked: no count to read on it', !(await p.locator('.taken').count()));
    await btn(p, 'Open the doors').tap(); await p.locator('.cnt').waitFor(); await until('one press and their passkey: open', async () => (await doors(s)).join() === 'open Tom');
    ok('and scanning', (await show(p, s, 0)) === 'COME IN');
    await btn(p, 'Close door entry').tap(); await btn(p, 'Close door entry').tap(); await p.locator('.dkf.done').waitFor(); ok('thanked by name', (await p.locator('.thanks').textContent()) === 'Thanks for helping, Tom.');
    await until('Show Time’s list has it', async () => (await doors(s)).join() === 'open Tom,shut Tom');
    await btn(p, 'Finish ticket scanning').tap(); await p.locator('.sheet button', { hasText: 'Yes, finish' }).tap(); await until('finished: nothing kept', async () => !(await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('nutpub-door'))).then((l) => l.length)));
    await until('the last screen', async () => /SCANNING\s*FINISHED/i.test(await p.locator('.dkf').innerText())); await look(p, 'finished');
    ok('the door stays closed for everyone', (await doors(s)).at(-1) === 'shut Tom');
    // Taken off the door: their phone is out at its next question, and opens nothing.
    const kit = await ask(s, 'POST', '/api/admin/crew/pass', { name: 'Kit' }); const k = await open(); await k.goto(`${s.origin}/door.html#p=${kit.code}`); await k.locator('.dkf.done').waitFor(); await look(k, 'closed-arrival');
    await ask(s, 'DELETE', `/api/admin/crew/${kit.id}`); await btn(k, 'Open it again').tap().catch(() => {});
    await until('taken off: Open it again opens nothing', async () => !(await k.locator('.cnt').count()) && (await doors(s)).at(-1) === 'shut Tom');
    for (const x of [p, k, s.laptop]) await x.context().close();
  }

  // ---- Every screen from 915 down to 600 tall.
  async function sizes() {
    const s = await stage('Frankie Peroni', { doors: '19:00', streams: '20:00', capacity: 60 }, PHOTO, 14);
    const l = await stage('Pudding Lane Bakers', { meetup: true, streams: '19:00', capacity: 20 }, LOGO, 5);
    const b = await stage('Rehearsal', { meetup: true, streams: '19:00', capacity: 15 }, LOGO, 2); // four door phones a stage, so the ones with no picture have their own
    const heights = [915, 870, 844, 820, 780, 740, 700, 667, 640, 600];
    // Then what's left of the screen between the browser's own bars on the phones people have (rh01, Rajesh: not only the 13 mini):
    // iPhone SE, 13 mini, 14 to 17, Pro, Plus, Pro Max, Galaxy S, Pixel 9a, Pixel Pro XL; then a small tablet stood upright.
    const real = [[375, 553], [375, 610], [390, 664], [402, 681], [430, 739], [440, 763], [360, 632], [412, 762], [448, 829], [744, 1026]];
    const each = async (p, name) => { for (const [w, h] of [...heights.flatMap((h) => (h > 700 ? [412, 390] : [375, 360]).map((w) => [w, h])), ...real]) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(30); await look(p, `${name}-${w}x${h}`); } };
    const named = async (st, name, bare = false) => { const p = await open(PHONE); if (name || bare) await p.route('**/api/show', async (r) => { const res = await r.fetch(); const j = await res.json(); if (name) j.show.artist = name; if (bare) Object.assign(j, { photo: null, photos: {}, roles: {}, pictures: {}, shelf: [], bare: true }); await r.fulfill({ response: res, json: j }); }); const { code } = await ask(st, 'POST', '/api/admin/crew/pass', { name: 'Tom' }); await p.goto(`${st.origin}/door.html#p=${code}`); await btn(p, 'Open the doors').waitFor(); await p.waitForTimeout(500); return p; };
    await Promise.all([[s, ''], [s, LONG], [l, ''], [l, LONG], [b, 'Rehearsal', true], [b, LONG, true]].map(async ([st, name, bare]) => {
      const p = await named(st, name, bare); await each(p, `one-${bare ? 'bare' : st === l ? 'logo' : 'photo'}${name === LONG ? '-long' : ''}`);
      if (st === l && !name) { await btn(p, 'Try it first').tap(); await btn(p, 'No ticket?').tap(); await p.locator('.sell svg').waitFor(); await each(p, 'no-ticket'); }
      if (st === s) {
        await btn(p, 'Try it first').tap(); await p.locator('.cnt').waitFor(); await each(p, `scan${name ? '-long' : ''}`);
        await p.locator('button[aria-label="Menu"]').tap(); await each(p, `menu${name ? '-long' : ''}`);
      }
      await p.context().close();
    }));
    // Less movement: straight to the scanner.
    const still = await helper(l, 'Still', PHONE, { reducedMotion: 'reduce' }); await btn(still, 'Open the doors').tap();
    await still.locator('.cnt').waitFor(); ok('less movement: no doors in the way', !(await still.locator('.leaf').count()));
    for (const [w, h] of [[412, 915], [375, 667], [360, 600]]) {
      await still.setViewportSize({ width: w, height: h });
      const was = await btn(still, 'Close door entry').boundingBox(); const cam = await still.locator('.cam').boundingBox();
      await btn(still, 'Close door entry').tap(); const not = await btn(still, 'Not yet').boundingBox(); const cam2 = await still.locator('.cam').boundingBox();
      ok(`${w}x${h}: Not yet where the press was, the camera as it was`, Math.abs(was.y - not.y) < 1.5 && Math.abs(was.height - not.height) < 1.5 && Math.abs(cam.height - cam2.height) < 1.5 && cam.height > 150, { was, not, cam, cam2 });
      await btn(still, 'Not yet').tap();
    }
    await btn(still, 'Close door entry').tap(); await each(still, 'ask'); await btn(still, 'Close door entry').tap(); await still.locator('.dkf.done').waitFor(); await each(still, 'closed');
    for (const x of [still, s.laptop, l.laptop, b.laptop]) await x.context().close();
  }
  const parts = { gig, meetup, alone, passkey, sizes };
  await Promise.all(Object.entries(parts).filter(([k]) => ONLY.test(k)).map(([k, fn]) => fn().catch(async (e) => {
    ok(k, false, String(e.message).split('\n').slice(0, 2).join(' '));
    for (const c of browser.contexts()) for (const p of c.pages()) console.log(`  ${engine} ${k}: ${p.url().slice(0, 60)}: ${(await p.locator('.dkf, #ask, body').first().innerText({ timeout: 1000 }).catch(() => '')).replace(/\n+/g, ' | ').slice(0, 200)}`);
  })));
  await browser.close();
}
const joiner = await quiet(playwright.chromium.launch({ args: [QUICK, '--mute-audio'] }));
const t = Date.now();
try { for (const e of ENGINES) await run(e, joiner); } finally { await joiner.close(); }
console.log(`${bad ? '✕' : '✓'} the doors: ${n - bad} of ${n} (${Math.round((Date.now() - t) / 1000)} s)`);
process.exit(bad ? 1 : 0);
