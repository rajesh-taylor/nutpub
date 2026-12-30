// The guest's page in the phone on Your ticket (up01b), in Chrome's engine and Safari's, on stages of its own on a running local
// server. What's typed shows before it's saved, and a reload shows only what's saved; nothing in the phone can be pressed as a
// guest, by hand or by key; a page of somebody else's can neither put words on it nor hear any; its code is refused at a real
// door. Then every night (a gig with a photo, a meetup with a logo, none, a name of 40 letters), from the first question to
// after, on laptops' windows and every main phone's: the phone whole and in sight, no line cut in half, no second amber, and a
// meetup's own words.   SITE=http://localhost:8841 node scripts/my-ticket-frame.js   (ENGINES=webkit; SHOTS=<folder>; ONLY=safe|wild|nights; WILD=<seconds>, WILD_SEED=<seed>; FULL=1: every phone)
import net from 'node:net';
import http from 'node:http';
import { existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import jsQR from 'jsqr';
import { invited } from './invited.js';
import { quiet } from './quiet.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const QUICK = '--host-resolver-rules=MAP *.localhost 127.0.0.1, MAP localhost 127.0.0.1'; // as scripts/pages.js
net.setDefaultAutoSelectFamilyAttemptTimeout(3000);
const SITE = new URL(process.env.SITE || 'http://localhost:8787');
const ADMIN = process.env.ADMIN_KEY || 'local-test-only';
const ENGINES = (process.env.ENGINES || 'chromium,webkit').split(',').map((e) => e.trim()).filter(Boolean);
const SHOTS = process.env.SHOTS || ''; const ONLY = process.env.ONLY || '';
if (!/^(localhost|127\.0\.0\.1)$/.test(SITE.hostname)) { console.log(`✕ localhost only, not ${SITE.host}`); process.exit(1); }
const dir = [process.env.PLAYWRIGHT, `${ROOT}node_modules/playwright`, `${ROOT}../refueler-share/node_modules/playwright`].filter(Boolean).find((d) => existsSync(`${d}/package.json`));
if (!dir) { console.log('✕ Playwright not found (see scripts/pages.js)'); process.exit(1); }
const playwright = (await import(pathToFileURL(createRequire(`${dir}/`).resolve(dir)).href)).default;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const PHOTO = `${ROOT}public/img/frankie-tall.jpg`; const LOGO = `${ROOT}public/logos/pudding-lane-bakers.png`;
const LONG = 'Pudding Lane Bakers Bitcoin Meetup No 12'; // 40 letters
const LAPTOPS = [[1280, 800], [1280, 700], [1000, 700], [850, 700]];
const ALL = !!process.env.FULL; // every phone's real window (scripts/door-open.js); without it, the ones that go wrong first
const PHONES = [[412, 915], [375, 553], [360, 632], [440, 763], ...(ALL ? [[375, 812], [375, 610], [390, 664], [402, 681], [430, 739], [412, 762]] : [])];
const day = (d) => new Date(Date.now() + d * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });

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
  const browser = await quiet(playwright[engine].launch({ args: engine === 'chromium' ? [QUICK, '--mute-audio'] : [] }));
  const open = async (s, [width, height], signedIn = true) => {
    const small = width <= 760;
    const ctx = await browser.newContext({ viewport: { width, height }, locale: 'en-GB', ...(small ? { hasTouch: true, isMobile: true } : {}) });
    if (signedIn) await ctx.addInitScript((k) => { try { localStorage.setItem('nutpub-admin', k); } catch {} }, s.key);
    const p = await ctx.newPage();
    p.setDefaultTimeout(10_000);
    p.on('pageerror', (e) => { if (!/^ResizeObserver loop/.test(e.message)) ok('no page errors', false, e.message); });
    return p;
  };
  const type = async (p, text) => { for (const c of text) { await p.keyboard.press(c === ' ' ? 'Space' : c); await p.waitForTimeout(12); } };
  // The ticket as it stands, once nothing more is on its way.
  const still = async (p) => { for (let was = '', same = 0, i = 0; i < 120; i += 1) { const now = await p.locator('#tkt').evaluate((e) => (!e.offsetParent || e.dataset.drawn === e.dataset.asked ? e.dataset.drawn || '-' : '')); same = now && now === was ? same + 1 : 0; was = now; if (same >= 3) return; await p.waitForTimeout(80); } ok('the ticket settles', false, p.url()); };
  const glass = (p) => p.frameLocator('#tkt iframe:not(.wait)');
  const inside = async (p) => { const h = await p.locator('#tkt iframe:not(.wait)').elementHandle(); return h.contentFrame(); };
  const go = async (p, s) => { await p.goto(`${s.origin}/my-ticket`); await p.locator('#ask h1').waitFor(); await still(p); };
  const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${engine}-${name}.jpg`, type: 'jpeg', quality: 82, fullPage: false }); };

  // Each screen, with the ticket in it.
  const look = async (p, name, { meetup = false, whole = true } = {}) => {
    await still(p);
    const [w] = [p.viewportSize().width]; const small = w <= 760;
    const out = await p.evaluate(() => { const r = document.getElementById('tkt').getBoundingClientRect(); const amber = [...document.querySelectorAll('button, a')].filter((e) => e.offsetParent && getComputedStyle(e).backgroundColor === 'rgb(217, 149, 58)').length; return { shown: !!document.getElementById('tkt').offsetParent, top: r.top, bottom: r.bottom, left: r.left, right: r.right, wide: document.documentElement.scrollWidth - innerWidth, h: innerHeight, amber, words: document.getElementById('ask').innerText }; });
    if (!out.shown) return shot(p, name);
    ok(`${name}: nothing off the side`, out.wide <= 0 && out.left >= 0 && out.right <= w, out);
    if (!small && whole) ok(`${name}: the whole phone in sight`, out.bottom <= out.h, out);
    ok(`${name}: one amber press`, out.amber <= 1, out.amber);
    if (await p.locator('#tkt').evaluate((e) => !e.classList.contains('card'))) ok(`${name}: as tall as it was measured at`, await (await inside(p)).evaluate((small) => innerHeight >= 840 || !small, small), await (await inside(p)).evaluate(() => innerHeight));
    if (small) { const [foot, high] = await p.locator('#tkt').evaluate((e) => [parseFloat(e.style.getPropertyValue('--foot')) || 0, e.clientHeight]); ok(`${name}: something in the window`, foot < high / 2, [foot, high]);
      const half = await p.evaluate(([down, tall]) => { if (tall > 320) return []; const w = document.getElementById('tkt').getBoundingClientRect(), f = document.querySelector('#tkt iframe:not(.wait)'), r = f.getBoundingClientRect(), k = r.width / 412;
        return [...f.contentDocument.querySelectorAll('h1, h2, p, b, small, span, li, a, button, div')].filter((e) => e.offsetParent && [...e.childNodes].some((x) => x.nodeType === 3 && x.data.trim())).filter((e) => { if (f.contentWindow.getComputedStyle(e).visibility === 'hidden') return false; const text = f.contentDocument.createRange(); text.selectNodeContents(e); const fs = parseFloat(f.contentWindow.getComputedStyle(e).fontSize) * k * .36; return [...text.getClientRects()].filter((b) => b.width > 1).some((b) => { const mid = r.top + (b.top + b.bottom) / 2 * k; return [w.top, w.bottom - down].some((edge) => mid - fs < edge && mid + fs > edge); }); }).map((e) => e.textContent.trim().slice(0, 40)); }, [foot, high]);
      ok(`${name}: no line cut in the window`, !half.length, half); }
    const f = await inside(p);
    const at = await f.evaluate(() => {
      const vis = (e) => { const c = getComputedStyle(e); const r = e.getBoundingClientRect(); return e.offsetParent && c.visibility !== 'hidden' && r.width > 1 && r.height > 1; };
      const words = [...document.querySelectorAll('h1, h2, p, b, small, span, li, a, button, div')].filter((e) => vis(e) && [...e.childNodes].some((x) => x.nodeType === 3 && x.data.trim()));
      const r = (e) => e.getBoundingClientRect(); const t = (e) => e.textContent.trim().slice(0, 40);
      return { amber: words.filter((e) => getComputedStyle(e).backgroundColor === 'rgb(217, 149, 58)').map(t), half: words.filter((e) => r(e).top < innerHeight && r(e).bottom > innerHeight + 1).map(t), cut: words.filter((e) => r(e).right > innerWidth + 1 || r(e).left < -1 || (e.scrollWidth > e.clientWidth + 1 && e.clientWidth)).map(t),
        text: words.map((e) => e.textContent.trim()).join(' | '), w: innerWidth, name: [...document.querySelectorAll('#tp-artist, #tk-artist')].filter(vis).map((e) => e.textContent) };
    });
    ok(`${name}: no amber in the phone`, !at.amber.length, at.amber); ok(`${name}: no line cut in half`, !at.half.length, at.half); ok(`${name}: no word cut`, !at.cut.length, at.cut); ok(`${name}: a guest's phone inside`, at.w === 412, at.w);
    const said = `${at.text} | ${out.words.replace(/\bA gig\b/, '')}`; // the question itself: A gig, or An event
    if (meetup) ok(`${name}: a meetup's words`, !/\b(artist|stage|gig|tonight|stream(ed)?)\b/i.test(said), said.match(/.{0,24}\b(artist|stage|gig|tonight|stream(ed)?)\b.{0,24}/i)?.[0]);
    await shot(p, name);
    return at;
  };

  // ---- Nobody but Your ticket speaks to it, and it's only to look at.
  async function safe() {
    const s = await invited(joiner, SITE, ADMIN, 'Pudding Lane Bakers');
    const other = await invited(joiner, SITE, ADMIN, 'Somebody Else');
    await ask(s, 'PUT', '/api/admin/ticket', { kind: 'room', free: true, artist: 'Pudding Lane Bakers', meetup: true, date: day(40), streams: '19:00', venue: 'The Burnt Crust', capacity: 40, said: ['who', 'name', 'when', 'price', 'pic'] });
    const p = await open(s, [1280, 800]);
    const sent = []; p.on('request', (r) => { if (r.method() !== 'GET') sent.push(`${r.method()} ${new URL(r.url()).pathname}`); });
    await go(p, s);
    ok('the guest’s page, filled in', /Pudding Lane Bakers/i.test(await glass(p).locator('#tp-artist').textContent()) && /The Burnt Crust/.test(await glass(p).locator('#tp-phone-where').textContent()));
    // Pressed as a guest would: by hand all over it, then with the keyboard. A part only asks its question.
    const hits = [];
    for (const id of ['#get-free', '#tp-buy', '#tp-chips', '#tp-artist', '#tp-phone-day']) {
      const b = await glass(p).locator(id).first().boundingBox(); if (!b) { hits.push(`${id}: not there`); continue; }
      await p.mouse.click(b.x + b.width / 2, b.y + Math.min(b.height / 2, 60)); await p.waitForTimeout(60);
      hits.push(await p.locator('#ask h1').textContent());
      if (await p.locator('#go').count()) { await p.locator('#go').click(); await p.locator('#open').waitFor(); await still(p); }
    }
    ok('a press on a part asks about that part', hits.join() === 'How much is a ticket?,How much is a ticket?,Who’s it for?,What’s it called?,When and where?', hits);
    const f2 = await inside(p);
    await f2.evaluate(() => { for (const e of document.querySelectorAll('button, a')) e.click(); for (const e of document.querySelectorAll('button, a')) { e.focus(); e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); } });
    await p.waitForTimeout(500);
    ok('nothing in it did a guest’s thing', !sent.some((x) => !/^PUT \/api\/admin\/(ticket|artist-key|recover-key)$|^POST \/api\/speed$/.test(x)), sent);
    ok('no ticket’s been given', !(await ask(s, 'GET', '/api/admin/sold')).room);
    ok('still the ticket page, in the phone', /\/ticket\?mine$/.test((await inside(p)).url()), (await inside(p)).url());
    await go(p, s);
    if (engine === 'chromium') { // Safari's Tab leaves buttons out
      for (let i = 0; i < 30 && (await p.evaluate(() => document.activeElement?.tagName)) !== 'IFRAME'; i += 1) await p.keyboard.press('Tab');
      await p.keyboard.press('Enter'); await p.locator('#go').waitFor().then(() => ok('by keyboard: a part asks its question', true), () => ok('by keyboard: a part asks its question', false));
      await go(p, s);
    }

    // What's typed shows before it's saved; a reload shows what's saved.
    await p.route('**/api/admin/ticket', (r) => r.abort('internetdisconnected'));
    await glass(p).locator('#tp-artist').click(); await p.locator('[data-k="name"]').click(); await p.keyboard.press('End'); await type(p, ' Zwei');
    await still(p);
    ok('typed, not saved: it’s on the ticket', /Bakers Zwei/i.test(await glass(p).locator('#tp-artist').textContent()), await glass(p).locator('#tp-artist').textContent());
    ok('and nowhere else', (await ask(s, 'GET', '/api/show')).show.artist === 'Pudding Lane Bakers');
    await p.reload(); await p.locator('#ask h1').waitFor(); await still(p);
    const kept = (await ask(s, 'GET', '/api/show')).show.artist; // Chrome's last word as the page closes gets past this check's no signal
    ok('a reload: what’s saved, and no more', (await glass(p).locator('#tp-artist').textContent()) === kept, [kept, await glass(p).locator('#tp-artist').textContent()]);
    await p.unroute('**/api/admin/ticket');
    // Out, a change waits for Done: on the ticket as it's typed, and gone with a reload.
    await ask(s, 'POST', '/api/admin/open', {}); await go(p, s);
    await glass(p).locator('#tp-phone-day').click(); await p.locator('[data-k="place"]').click(); await p.keyboard.press('End'); await type(p, ' Zwei'); await still(p);
    ok('out, and typed: it’s on the ticket', /Crust Zwei/.test(await glass(p).locator('#tp-phone-where').textContent()), await glass(p).locator('#tp-phone-where').textContent());
    await go(p, s); ok('not Done, and reloaded: as it was', !/Zwei/.test(await glass(p).locator('#tp-phone-where').textContent()) && (await ask(s, 'GET', '/api/show')).show.venue === 'The Burnt Crust', await glass(p).locator('#tp-phone-where').textContent());

    // Somebody else's page, open beside it with its hands on the window: it talks to everything there, and listens.
    const e = await p.context().newPage(); await e.goto(`${other.origin}/ticket`); // another address, this same site
    const [w] = await Promise.all([p.context().waitForEvent('page'), e.evaluate((u) => { window.heard = []; addEventListener('message', (x) => window.heard.push(x.data)); window.w = open(u); }, `${s.origin}/my-ticket`)]);
    await w.locator('#ask h1').waitFor(); await still(w);
    const before = [await w.locator('#ask h1').textContent(), await glass(w).locator('#tp-artist').textContent()];
    await e.evaluate(() => {
      const night = { v: 'before', n: 1, show: { artist: 'EVIL', date: '2030-01-01', venue: 'EVIL', ticket: { on: true, free: true }, stream: { mode: 'off' } }, blank: [], pictures: {}, live: true };
      for (const t of [window.w, ...Array.from({ length: window.w.length }, (_, i) => window.w[i])]) for (const m of [{ nutpub: 'ticket', night }, { nutpub: 'ticket', says: 'press', part: 'name' }, { nutpub: 'ticket', says: 'ready' }, { nutpub: 'ticket', says: 'drawn', n: 1, end: 5, card: 5, where: {} }]) t.postMessage(m, '*');
    });
    await w.waitForTimeout(900);
    ok('somebody else’s page changes nothing', JSON.stringify([await w.locator('#ask h1').textContent(), await glass(w).locator('#tp-artist').textContent()]) === JSON.stringify(before), before);
    await glass(w).locator('#tp-artist').click(); await w.locator('[data-k="name"]').click(); await type(w, 'x'); await still(w); // the next one, which was waiting while it was spoken to
    ok('nor the next one', !/EVIL/.test(await glass(w).locator('body').innerText()));
    ok('and hears nothing', (await e.evaluate(() => window.heard.length)) === 0, await e.evaluate(() => window.heard));
    // It can't be framed there, and opened by itself it's only the guest's page.
    await e.evaluate((u) => { const i = document.createElement('iframe'); i.id = 'steal'; i.src = u; document.body.append(i); }, `${s.origin}/ticket?mine`); await e.waitForTimeout(900);
    const framed = e.frames().find((x) => x.parentFrame() && x.url().startsWith(s.origin)); ok('never in somebody else’s page', !framed || !(await framed.locator('#tp-artist').count().catch(() => 0)));
    await e.goto(`${s.origin}/ticket?mine`); await e.waitForTimeout(500); ok('by itself: the guest’s page, as ever', !(await e.evaluate(() => document.documentElement.classList.contains('lk'))));
    await p.context().close();
  }

  // ---- Anything, in any order: typed, pressed, resized and reloaded by chance, on a laptop and a phone at once, each with a
  // night of its own. After every press the phone holds what's in the boxes, nothing has moved under the finger, and nobody
  // but the organiser has done anything. The seed is said when it goes wrong.
  async function wild() {
    const seed = Number(process.env.WILD_SEED || crypto.getRandomValues(new Uint32Array(1))[0]); const until = Date.now() + Number(process.env.WILD || 30) * 1000; const from = Date.now();
    const one = async (small) => {
      let a = (seed + (small ? 1 : 0)) >>> 0; const n = (k) => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) % k; }; // as the tests' chance()
      const who = `wild ${small ? 'phone' : 'laptop'}`; const w = await invited(joiner, SITE, ADMIN, small ? 'Pocket Night' : 'Desk Night'); const p = await open(w, small ? PHONES[0] : LAPTOPS[0]); const did = []; const sent = [];
      if (engine === 'chromium') await p.context().grantPermissions(['clipboard-write']);
      p.on('request', (q) => { if (q.method() !== 'GET') sent.push(`${q.frame() === p.mainFrame() ? '' : 'the phone: '}${q.method()} ${new URL(q.url()).pathname}`); });
      // Every frame: where this question's heading is. The same heading somewhere else is a jump, under a finger about to press.
      await p.addInitScript(() => { window.jumps = []; let e, at; const look = () => { const h = document.querySelector('#ask h1'); if (h && h.offsetParent) { const t = Math.round(h.getBoundingClientRect().top + scrollY); if (h === e && Math.abs(t - at) > 1) window.jumps.push([h.textContent, at, t]); e = h; at = t; } requestAnimationFrame(look); }; if (window === top) requestAnimationFrame(look); });
      const fail = (what, got) => ok(`${who}, WILD_SEED=${seed}: ${what}`, false, [got, did.slice(-8)]);
      await go(p, w); let steps = 0; const been = new Set();
      const made = { kind: 'room', free: true, artist: 'Half Made', meetup: true, date: day(40), streams: '19:00', venue: 'The Burnt Crust', capacity: 40, said: ['who', 'name', 'when', 'price', 'pic'] };
      const stages = [() => ask(w, 'PUT', '/api/admin/ticket', made), async () => { await ask(w, 'PUT', '/api/admin/ticket', made); return ask(w, 'POST', '/api/admin/open', {}); }]; // a third from nothing, a third made, a third out
      while (Date.now() < until) {
        if (stages.length && Date.now() > from + ((until - from) * (3 - stages.length)) / 3) { await p.goto('about:blank'); await p.waitForTimeout(400); const out = await stages.shift()(); if (out.status !== 200) fail('on to the next part of the night', out); await go(p, w); did.push('on'); }
        const seen = await p.evaluate(() => { const on = (e) => e.offsetParent && !e.disabled && (e.tagName === 'SUMMARY' || !e.closest('details:not([open])')); const all = (q) => [...document.querySelectorAll(`#ask ${q}`)].filter(on);
          return { h1: document.querySelector('#ask h1').textContent, picks: all('[data-pick]').map((e) => e.dataset.pick).filter((x) => !x.startsWith('pic:')), boxes: all('input[data-k]').map((e) => e.dataset.k), next: all('.next').map((e) => e.textContent), buttons: all('button').map((e) => e.textContent), folds: all('summary').length }; });
        const can = [['size'], ['size'], ['reload'], ['press'], ['press'], ...seen.picks.map((x) => ['pick', x]), ...seen.boxes.flatMap((k) => [['type', k], ['type', k], ['rub', k]]), ...Array.from({ length: seen.folds }, (_, i) => ['fold', i]), ...(seen.buttons.includes('Back') ? [['back']] : []), ...(seen.next.length ? [['next'], ['next'], ['next'], ['next']] : [])];
        let [what, x] = can[n(can.length)];
        if (what === 'next' && /^How much/.test(seen.h1)) { if (!seen.picks.includes('free:true')) what = 'back'; else await p.locator('[data-pick="free:true"]').click(); } // a price goes on, on Plan gig: not this page's
        been.add(seen.h1); did.push(x === undefined ? what : `${what} ${x}`); steps += 1;
        if (what === 'size') { const list = small ? PHONES : LAPTOPS; const [width, height] = list[n(list.length)]; await p.setViewportSize({ width, height }); }
        else if (what === 'reload') await go(p, w);
        else if (what === 'press') { const parts = glass(p).locator('[data-go]:visible'); const c = await parts.count(); if (c) await parts.nth(n(c)).click({ timeout: 3000 }).catch(() => {}); } // it may be swapped for a newer one as it's pressed
        else if (what === 'pick') await p.locator(`[data-pick="${x}"]`).click();
        else if (what === 'fold') await p.locator('#ask summary').nth(x).click();
        else if (what === 'back') await p.locator('#ask button', { hasText: /^Back$/ }).click();
        else if (what === 'next') { await p.locator('#ask .next').first().click(); await p.waitForTimeout(150); }
        else if (x === 'date') { const to = day(3 + n(80)); const i = p.locator('[data-k="date"]'); if ((await i.getAttribute('type')) === 'date') await i.fill(to); else { await i.click(); await p.keyboard.press('ControlOrMeta+a'); await type(p, new Date(to).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })); await p.keyboard.press('Tab'); } }
        else { await p.locator(`[data-k="${x}"]`).click(); await p.keyboard.press('End'); if (what === 'rub') for (let i = 0; i < 4; i += 1) await p.keyboard.press('Backspace'); else await type(p, x === 'cap' ? String(1 + n(90)) : /^(time|doors|ends)$/.test(x) ? '' : ['ab', ' the', ' Zed', '12', 'q w'][n(5)]); }
        await still(p);
        const moved = await p.evaluate(() => { const m = window.jumps.splice(0); return m; }); if (/^(next|press|back|pick|reload)$/.test(what) && moved.length) fail('a question moved after it was on show', moved);
        const f = await (await inside(p)).evaluate(() => { const t = (id) => { const e = document.getElementById(id); return e.offsetParent ? e.textContent.replace(/\s+/g, ' ').trim() : ''; }; return { name: t('tp-artist'), where: t('tp-phone-where'), w: innerWidth, amber: [...document.querySelectorAll('button, a')].filter((e) => e.offsetParent && getComputedStyle(e).backgroundColor === 'rgb(217, 149, 58)').length }; });
        const o = await p.evaluate(() => ({ boxes: Object.fromEntries([...document.querySelectorAll('#ask input[data-k]')].map((e) => [e.dataset.k, e.value.replace(/\s+/g, ' ').trim()])), wide: document.documentElement.scrollWidth - innerWidth, amber: [...document.querySelectorAll('button, a')].filter((e) => e.offsetParent && getComputedStyle(e).backgroundColor === 'rgb(217, 149, 58)').length, h1: document.querySelector('#ask h1').textContent }));
        if (o.boxes.name && f.name.toLowerCase() !== o.boxes.name.toLowerCase()) fail('the name on it is the name in the box', [f.name, o.boxes.name]);
        if (o.boxes.name === '' && !/^your (night|event)$/i.test(f.name)) fail('no name yet, said so', f.name);
        if (o.boxes.place && !f.where.includes(o.boxes.place)) fail('the place on it is the place in the box', [f.where, o.boxes.place]);
        if (o.wide > 0 || o.amber > 1 || f.amber || f.w !== 412) fail('nothing off the side, one amber press, none in the phone', [o, f]);
        if (bad > 12) break;
      }
      // (A challenge is Your ticket's own, ready for Plans changed?)
      const odd = sent.filter((q) => !/^PUT \/api\/admin\/(ticket|artist-key|recover-key)$|^POST \/api\/(admin\/open|passkey\/challenge)$|^(the phone: )?POST \/api\/speed$/.test(q)); ok(`${who}, WILD_SEED=${seed}: nothing but the organiser's own saves`, !odd.length, odd);
      const room = (await ask(w, 'GET', '/api/admin/sold')).room || 0; ok(`${who}: no ticket was given`, room === 0, room); n_ += steps; ok(`${who}, WILD_SEED=${seed}: it was made, and out`, been.has('That’s your ticket') && been.has('Send your link'), [...been]); await p.context().close();
    };
    let n_ = 0; await Promise.all([one(false), one(true)]); console.log(`  ${engine}, by chance: ${n_} presses (WILD_SEED=${seed})`);
  }

  // ---- Every night, every moment, every size.
  const NIGHTS = [ // on one stage, one after another: those with no picture first
    ['none', { artist: 'Pudding Lane Bakers', meetup: true, venue: 'The Burnt Crust', capacity: 40, streams: '19:00', doors: '', lastOrders: '21:00' }, ''],
    ['forty', { artist: LONG, meetup: true, venue: 'The Burnt Crust', town: 'London', postcode: 'EC3R 8AB', capacity: 40, streams: '19:00', description: 'Bring a loaf and a question. Tea and cake at half time, and somebody will show you a wallet if you haven’t got one.' }, ''],
    ['photo', { artist: 'Frankie Peroni', meetup: false, venue: 'The Fickle Pickle', town: 'London', capacity: 15, streams: '20:00', doors: '19:00', lastOrders: '23:00', description: '' }, PHOTO],
    ['logo', { artist: 'Pudding Lane Bakers', meetup: true, venue: 'The Burnt Crust', capacity: 40, streams: '19:00', doors: '', lastOrders: '21:00', description: '' }, LOGO],
  ];
  let s;
  async function night([name, fields, picture]) {
    if (s) { const next = await ask(s, 'POST', '/api/admin/next-ticket', {}); ok(`${name}: after the last one`, next.status === 200, next); } else s = await invited(joiner, SITE, ADMIN, fields.artist.slice(0, 30));
    await ask(s, 'PUT', '/api/admin/ticket', { said: [] });
    const meetup = fields.meetup; const said = ['who', 'name', 'when', 'price', 'pic'];
    const each = async (p, moment, list) => { for (const [w, h] of list) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(260); await look(p, `${name}-${moment}-${w}x${h}`, { meetup }); } };
    // Being made: from nothing, on a laptop and on a phone.
    const lap = await open(s, LAPTOPS[0]); const pho = await open(s, PHONES[0]);
    const both = async (moment, all = false) => { await Promise.all([go(lap, s), go(pho, s)]); await each(lap, moment, all ? LAPTOPS : LAPTOPS.slice(0, 1)); await each(pho, moment, all ? PHONES : PHONES.slice(0, 1)); await lap.setViewportSize({ width: 1280, height: 800 }); await pho.setViewportSize({ width: 412, height: 915 }); };
    if (name === 'none') for (const kind of ['both', 'home']) { // a price goes on, on Plan gig: only its question is here
      await ask(s, 'PUT', '/api/admin/ticket', { kind, ...fields, meetup: false, date: day(40), said: ['who', 'name', 'when'] }); await Promise.all([go(lap, s), go(pho, s)]);
      for (const [p, list] of [[lap, LAPTOPS], [pho, PHONES]]) for (const [width, height] of [...list, list[0]]) { await p.setViewportSize({ width, height }); await p.waitForTimeout(260); await look(p, `price-${kind}-${width}x${height}`); }
      const seen = await pho.evaluate(() => { const f = document.querySelector('#tkt iframe:not(.wait)'); const w = document.getElementById('tkt').getBoundingClientRect(), r = f.getBoundingClientRect(), k = r.width / 412, foot = parseFloat(document.getElementById('tkt').style.getPropertyValue('--foot')) || 0; return [...f.contentDocument.querySelectorAll('.tc-price b, .tp-price-top')].filter((e) => e.offsetParent && e.textContent === '£').map((e) => { const b = e.getBoundingClientRect(); return r.top + b.top * k >= w.top && r.top + b.bottom * k <= w.bottom - foot; }); });
      ok(`${kind}: every price asked for is in the window`, seen.length === (kind === 'both' ? 2 : 1) && seen.every(Boolean), seen);
    }
    await ask(s, 'PUT', '/api/admin/ticket', { kind: 'room', artist: '', said: [] });
    await both('0-start', name === 'none');
    for (const [i, q] of said.entries()) {
      const upTo = said.slice(0, i); const got = { who: { kind: 'room' }, name: { artist: fields.artist, meetup }, when: { date: day(40), ...fields }, price: { free: true } };
      if (i) await ask(s, 'PUT', '/api/admin/ticket', { ...got[said[i - 1]], said: upTo });
      else { await ask(s, 'PUT', '/api/admin/ticket', { said: ['who'] }); }
      if (i) await both(`${i + 1}-${q}`, name === 'forty');
    }
    if (picture) {
      const [f] = await Promise.all([lap.waitForEvent('filechooser'), lap.locator(`[data-pick="pic:${picture === LOGO ? 'logo' : 'photo'}"]`).click()]);
      await f.setFiles(picture); await lap.locator('#go:not([disabled])').click(); await lap.locator('#open').waitFor();
    } else await ask(s, 'PUT', '/api/admin/ticket', { said });
    await both('6-made', true);
    const out = await ask(s, 'POST', '/api/admin/open', {}); ok(`${name}: out`, out.status === 200, out);
    await both('7-open', true);
    for (const part of ['name', 'when', 'pic']) { await go(pho, s); if (part === 'pic' && !picture) { await pho.locator('#ask button', { hasText: 'Add a picture' }).click(); } else { await glass(pho).locator(`[data-go="${part}"]`).first().click(); } await each(pho, `7-change-${part}`, PHONES.slice(0, 3)); await pho.setViewportSize({ width: 412, height: 915 }); }
    await ask(s, 'PUT', '/api/admin/ticket', { date: day(1) }); await both('8-eve', true);
    ok(`${name}: the day before, what they show at the door`, (await lap.locator('#cap').textContent()) === 'What they show at the door' && await glass(lap).locator('#tk-qr-img').isVisible());
    await ask(s, 'PUT', '/api/admin/ticket', { date: day(0) }); await both('9-day', name !== 'forty');
    // The page's one-second clock, stopped: the code comes with the ticket, never at the next tick.
    { const q = await open(s, PHONES[0]); await q.addInitScript(() => { window.setInterval = ((real) => (f, ms, ...a) => (ms === 1000 ? 0 : real(f, ms, ...a)))(window.setInterval); }); await q.goto(`${s.origin}/my-ticket`); ok(`${name}: the code comes with the ticket`, await glass(q).locator('#tk-qr-img').evaluate((i) => i.naturalWidth > 0).catch(() => false)); await q.context().close(); }
    // Its code, read off the glass and shown at this night's own door.
    const { w: qw, h: qh, px } = await (await inside(lap)).evaluate(async () => { const i = document.getElementById('tk-qr-img'); const c = Object.assign(document.createElement('canvas'), { width: 600, height: 600 }); const g = c.getContext('2d'); g.fillStyle = '#f2e5ca'; g.fillRect(0, 0, 600, 600); g.drawImage(i, 0, 0, 600, 600); return { w: 600, h: 600, px: [...g.getImageData(0, 0, 600, 600).data] }; });
    const link = jsQR(Uint8ClampedArray.from(px), qw, qh)?.data || ''; ok(`${name}: a code on it, for this stage's door`, link.startsWith(`${s.origin}/door.html#d=`), link);
    for (const r of (await ask(s, 'GET', '/api/admin/crew')).crew) await ask(s, 'DELETE', `/api/admin/crew/${r.id}`);
    ok(`${name}: never Doors open before it's pressed`, !/doors open\b/i.test(`${await lap.locator('body').innerText()} ${await glass(lap).locator('body').innerText()}`));
    // A door phone, by touch: tried first, then with the doors open, then with no signal. Each time a camera opens the code's link.
    const { code: pass } = await ask(s, 'POST', '/api/admin/crew/pass', { name: 'Sam' }); const door = await open(s, PHONES[0], false); const answers = [];
    const scan = async () => { await door.evaluate((h) => { location.hash = h; }, link.split('#')[1]); answers.push(await door.locator('.ans .word').textContent().catch(() => 'no answer')); await door.locator('.ans').waitFor({ state: 'detached' }).catch(() => {}); };
    await door.goto(`${s.origin}/door.html#p=${pass}`);
    await door.getByRole('button', { name: 'Try it first' }).tap(); await door.locator('.cnt').first().waitFor(); await scan();
    await door.getByRole('button', { name: 'Open the doors' }).tap(); for (let i = 0; i < 40 && (await ask(s, 'GET', '/api/admin/door')).doors?.is !== 'open'; i += 1) await door.waitForTimeout(100);
    await door.reload(); await door.locator('.cnt').first().waitFor(); await scan();
    await door.context().setOffline(true); await scan();
    ok(`${name}: the door says no to it: tried first, open, and with no signal`, answers.length === 3 && answers.every((x) => /sorry|demo ticket/i.test(x)) && (await ask(s, 'GET', '/api/admin/door')).came === 0, answers); await door.context().close();
    await ask(s, 'POST', '/api/admin/stage', { stage: 'closed' });
    for (const [p, list] of [[lap, LAPTOPS], [pho, PHONES]]) { await p.route('**/api/admin/sold', (r) => r.fulfill({ json: { room: 33, came: 31, over: true, closed: true } })); await go(p, s); await each(p, '10-after', list); }
    ok(`${name}: torn, with how many came`, /31\s*came\s*of 33 tickets/i.test((await glass(lap).locator('.lk-stub').innerText()).replace(/\n+/g, ' ')), await glass(lap).locator('.lk-stub').innerText());
    await lap.context().close(); await pho.context().close();
  }
  try {
    if (!ONLY || ONLY === 'safe') await safe();
    if (!ONLY || ONLY === 'wild') await wild();
    if (!ONLY || ONLY === 'nights') for (const x of NIGHTS) if (!process.env.NIGHT || process.env.NIGHT === x[0]) await night(x);
  } finally { await browser.close(); }
}

const started = Date.now();
const joiner = await quiet(playwright.chromium.launch({ args: [QUICK] }));
for (const e of ENGINES) await run(e, joiner).catch((err) => { bad += 1; console.log(`✕ ${e}: ${String(err.stack || err).split('\n').slice(0, 6).join('\n   ')}`); });
await joiner.close();
const secs = ((Date.now() - started) / 1000).toFixed(0);
if (bad) { console.log(`\n✕ the ticket in the phone: ${bad} of ${n} went wrong (${secs} s)`); process.exit(1); }
console.log(`\n✓ the ticket in the phone, every night, moment and size: ${n} checks, ${ENGINES.join(' and ')} (${secs} s)`);
