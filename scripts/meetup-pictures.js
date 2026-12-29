// The Free meetups page's pictures (fm01), taken from the NutPub's own live pages and never drawn: for each meetup, the page its
// link opens, a ticket on the day, the door phone's green answer, and its last screen with how many came. Each is a real free
// meetup made on a running local server (an invited organiser's, server/join.js), its tickets taken and scanned one by one. Then the
// picture a shared link shows, made from two of them. Kept in public/meetups, 618 and 927 pixels wide (a laptop's, and the
// sharpest phones'), WebP. Run it when one of those pages changes its looks, or before DATES has gone by, with the next V: the
// names carry it, so nobody keeps an old one (client/meetups.js, public/meetups.html).
//   SITE=http://localhost:8841 node scripts/meetup-pictures.js      (four of that server's ten invites)
import http from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { invited } from './invited.js';
import '../server/app.js'; // first: the server's files name each other
import { GIGS_FOR_TEST as GIGS } from '../server/setlist.js';
import { ticketFrom, unblind, doorProof } from '../server/blind.js';
import { stepAt } from '../server/totp.js';
import { qrArtSrc } from '../client/qr-art.js';
import { proofDigits } from '../server/doorqr.js';
import { V, WIDTHS } from '../client/meetups.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url)); const OUT = `${ROOT}public/meetups`;
const SITE = new URL(process.env.SITE || 'http://localhost:8787'); const ADMIN = process.env.ADMIN_KEY || 'local-test-only';
if (!/^(localhost|127\.0\.0\.1)$/.test(SITE.hostname)) { console.log(`✕ localhost only, not ${SITE.host}`); process.exit(1); }
const dir = [process.env.PLAYWRIGHT, `${ROOT}node_modules/playwright`, `${ROOT}../refueler-share/node_modules/playwright`].filter(Boolean).find((d) => existsSync(`${d}/package.json`));
if (!dir) { console.log('✕ Playwright not found (see scripts/pages.js)'); process.exit(1); }
const playwright = (await import(pathToFileURL(createRequire(`${dir}/`).resolve(dir)).href)).default;

const DATES = { ravens: '2027-03-20', bakers: '2027-03-18' }; // a Saturday and a Thursday, as their demos
const CAME = { ravens: [58, 54], bakers: [36, 31] }; // tickets taken, and how many came
const HELPER = 'Nell';
const SCREEN = { width: 412, height: 876 }; // the glass of the page's phone (public/meetups.css)
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });

const ask = (s, method, path, data, headers = { 'X-Admin': s.key }) => new Promise((ok, no) => {
  const r = http.request({ host: SITE.hostname, port: SITE.port || 80, agent: false, method, path, headers: { Host: new URL(s.origin).host, Origin: s.origin, 'Content-Type': 'application/json', ...headers } }, (res) => {
    let text = ''; res.on('data', (d) => { text += d; }); res.on('end', () => { let j = {}; try { j = JSON.parse(text); } catch {} ok({ ...j, status: res.statusCode }); });
  });
  r.on('error', no); r.end(data ? JSON.stringify(data) : undefined);
});
const good = (r, what) => { if (r.status !== 200) throw new Error(`${what}: ${JSON.stringify(r).slice(0, 300)}`); return r; };

const browser = await playwright.chromium.launch({ args: ['--host-resolver-rules=MAP *.localhost 127.0.0.1, MAP localhost 127.0.0.1', '--mute-audio', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const phone = async (at = null) => {
  const ctx = await browser.newContext({ viewport: SCREEN, deviceScaleFactor: 3, hasTouch: true, isMobile: true, locale: 'en-GB', timezoneId: 'Europe/London', reducedMotion: 'reduce' });
  const p = await ctx.newPage(); p.setDefaultTimeout(20_000);
  if (at) await p.clock.install({ time: new Date(at) });
  return p;
};
const shots = {};
// One amber on the page, and it's Try demo: Get my ticket is quiet here, as it is in Your ticket's own phone (public/look.css).
const QUIET = '#get-free { background: rgb(242 229 202 / .06) !important; color: #f2e5ca !important; box-shadow: inset 0 0 0 1px rgb(242 229 202 / .42) !important; border-color: transparent !important; }';
const keep = async (p, name) => { await p.evaluate(() => document.fonts.ready); await p.addStyleTag({ content: `::-webkit-scrollbar { display: none; } .tp-foot { display: none !important; } * { transition: none !important; } ${QUIET}` });
  await p.evaluate(() => { for (const e of document.querySelectorAll('.tp-keep *, .tp-row ~ * *, .tp-bought ~ * *, .tp-main button, .tp-main a, .tp-main p')) { const r = e.getBoundingClientRect(); if (r.height && r.top < innerHeight && r.bottom > innerHeight - 10) (e.closest('.tp-expect') || e).style.visibility = 'hidden'; } }); // a line or a button the glass would cut in half, its heading with it
  shots[name] = await p.screenshot({ type: 'png' }); console.log(`  ${name}`); };

// A meetup of its own, open, with its logo put up on Your ticket as an organiser does.
async function meetup(name, date) {
  const { show, photos } = GIGS[name];
  const s = await invited(browser, SITE, ADMIN, show.artist);
  const p = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-GB' })).newPage();
  await p.addInitScript((k) => { try { localStorage.setItem('nutpub-admin', k); } catch {} }, s.key);
  good(await ask(s, 'PUT', '/api/admin/ticket', { kind: 'room', free: true, meetup: true, artist: show.artist, date, venue: show.venue, town: show.town, description: show.description || '', streams: show.streams, lastOrders: show.lastOrders, capacity: show.capacity, said: ['who', 'name', 'when', 'price'] }), 'the meetup');
  await p.goto(`${s.origin}/my-ticket`); await p.locator('#ask h1', { hasText: 'Got a picture?' }).waitFor();
  const [f] = await Promise.all([p.waitForEvent('filechooser'), p.locator('[data-pick="pic:logo"]').click()]); await f.setFiles(`${ROOT}public${photos.logo}`);
  await p.locator('#go:not([disabled])').click(); await p.locator('#open').click(); await p.locator('#desk[data-seen]').waitFor();
  await p.context().close();
  return s;
}
const take = async (s) => { // one free ticket, and the code it shows at the door
  const { pass } = good(await ask(s, 'POST', '/api/pass', {}, {}), 'a pass'); const t = await ticketFrom(crypto.getRandomValues(new Uint8Array(32)));
  const got = good(await ask(s, 'POST', '/api/door/free', { blind: t.B_ }, { 'X-Pass': pass }), 'a ticket'); s.pub ??= (await ask(s, 'GET', '/api/door/gig', undefined, {})).pub;
  return () => doorProof(t, unblind(t, got.sig, s.pub), stepAt(Date.now()));
};

// What the link opens, weeks before; then the ticket got there, on the day.
async function guest(name) {
  const s = await meetup(name, DATES[name]); const { show } = GIGS[name];
  const p = await phone(); await p.goto(`${s.origin}/ticket`); await p.locator('#get-free').waitFor(); await p.waitForLoadState('networkidle'); await keep(p, `${name}-page`);
  // Got, and saved with a passkey (a test browser's own, gone with it).
  const cdp = await p.context().newCDPSession(p); await cdp.send('WebAuthn.enable'); await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await p.locator('#get-free').tap(); await p.locator('#tk-qr-img').waitFor(); for (let i = 0; i < 3 && !(await p.locator('#keep-done').isVisible()); i += 1) { await p.locator('#keep').tap(); await p.locator('#keep-done').waitFor({ timeout: 2500 }).catch(() => {}); } // some passkeys take one more press
  if (!(await p.locator('#keep-done').isVisible())) throw new Error(`not saved: ${await p.locator('#tp-ticket').locator('xpath=..').innerText()} ${await p.locator('[role=status]:visible, .said:visible').allInnerTexts()}`);
  const stored = await p.context().storageState(); await p.context().close();
  // The day itself: the page's own clock an hour before it starts, and the server's answers dated the same.
  const at = Date.parse(`${DATES[name]}T${show.streams}:00Z`) - 3_600_000;
  const ctx = await browser.newContext({ viewport: SCREEN, deviceScaleFactor: 3, hasTouch: true, isMobile: true, locale: 'en-GB', timezoneId: 'Europe/London', reducedMotion: 'reduce', storageState: stored, serviceWorkers: 'block' });
  const day = await ctx.newPage(); day.setDefaultTimeout(20_000);
  await day.addInitScript((d) => { const R = Date; window.Date = class extends R { constructor(...a) { if (a.length) super(...a); else super(R.now() + d); } static now() { return R.now() + d; } }; }, at - Date.now());
  await day.route('**/ticket*', async (r) => { const got = await r.fetch(); const html = (await got.text()).replace(/"now":\d{13}/g, `"now":${at}`); await r.fulfill({ response: got, body: html }); });
  await day.goto(`${s.origin}/ticket`); await day.waitForFunction(() => document.getElementById('tk-qr-img')?.naturalWidth);
  // Its code holds a localhost address: the same art, with a code of the NutPub's own that no door takes (as Your ticket's phone shows).
  await day.waitForLoadState('networkidle'); const { eye } = (await ask(s, 'GET', '/api/show', undefined, {})).colours; const t = await ticketFrom(crypto.getRandomValues(new Uint8Array(32)));
  const code = qrArtSrc(`https://thenutpub.com/door.html#d=${proofDigits(doorProof(t, t.B_, stepAt(at), true))}`, { eye, peanut: true, quiet: 1.4 }); const ours = () => day.evaluate((c) => document.getElementById('tk-qr-img').src === c, code);
  for (let i = 0; !(await ours()) || !shots[`${name}-ticket`]; i += 1) { // the page draws its own again every 10 seconds
    if (i > 5) throw new Error('the code wouldn’t stay'); await day.evaluate(async (c) => { const im = document.getElementById('tk-qr-img'); im.src = c; await im.decode(); }, code); await keep(day, `${name}-ticket`);
  }
  await ctx.close();
}
// The door today: everybody who came scanned, the green answer, then the last screen.
async function door(name) {
  const s = await meetup(name, today); const [taken, came] = CAME[name];
  const codes = []; for (let i = 0; i < taken; i += 6) codes.push(...await Promise.all(Array.from({ length: Math.min(6, taken - i) }, () => take(s))));
  const { code } = await ask(s, 'POST', '/api/admin/crew/pass', { name: HELPER });
  const p = await phone(); await p.goto(`${s.origin}/door.html#p=${code}`); const btn = (text) => p.locator('.dkf button:visible', { hasText: text }).last();
  await btn('Open the doors').tap(); await p.locator('.cnt').waitFor(); await p.waitForFunction(() => !document.querySelector('.leaf'));
  for (const c of codes.slice(1, came)) { const r = await ask(s, 'POST', '/api/door/scan', { proof: c() }); if (r.result !== 'in') throw new Error(`a scan: ${JSON.stringify(r)}`); }
  await p.evaluate((x) => { location.hash = `b=${x}`; }, codes[0]()); await p.locator('.ans .word', { hasText: 'COME IN' }).waitFor(); await p.waitForTimeout(500); await keep(p, `${name}-in`);
  await p.locator('.ans').click(); await p.waitForFunction((n) => document.querySelector('.cnt')?.textContent.includes(String(n)), came);
  await btn('Close door entry').tap(); await btn('Close door entry').tap(); await p.locator('.dkf.done').waitFor();
  await p.waitForFunction((n) => document.querySelector('.dkf.done')?.textContent.includes(String(n)), came); await p.waitForTimeout(600); await keep(p, `${name}-came`); await p.context().close();
}
try {
  await Promise.all(['ravens', 'bakers'].map(async (name) => { await guest(name); await door(name); }));

  // Smaller, sharply (ffmpeg's lanczos), then WebP: whichever is lighter, one with nothing lost or a very good one.
  mkdirSync(OUT, { recursive: true }); const tmp = `${tmpdir()}/nutpub-meetups`; rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp);
  for (const f of readdirSync(OUT)) if (!f.includes(`-${V}`)) rmSync(`${OUT}/${f}`);
  const p = await browser.newPage(); const webp = (png, q) => p.evaluate(async ({ b64, q }) => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode(); const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }); c.getContext('2d').drawImage(img, 0, 0);
    const all = new Uint8Array(await (await new Promise((ok) => c.toBlob(ok, 'image/webp', q))).arrayBuffer()); let s = ''; for (const b of all) s += String.fromCharCode(b); return btoa(s);
  }, { b64: png.toString('base64'), q }).then((s) => Buffer.from(s, 'base64'));
  for (const [name, png] of Object.entries(shots)) {
    writeFileSync(`${tmp}/${name}.png`, png);
    for (const w of WIDTHS) {
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', `${tmp}/${name}.png`, '-vf', `scale=${w}:-1:flags=lanczos`, `${tmp}/${name}-${w}.png`]); const small = readFileSync(`${tmp}/${name}-${w}.png`);
      const [exact, near] = [await webp(small, 1), await webp(small, 0.92)]; const best = exact.length < near.length ? exact : near;
      writeFileSync(`${OUT}/${name}-${V}-${w}.webp`, best); console.log(`public/meetups/${name}-${V}-${w}.webp  ${Math.round(best.length / 1024)} KB${best === exact ? ', exact' : ''}`);
    }
  }
  // The picture a shared link shows: 1200 by 630, a JPEG (every chat app takes one).
  const uri = (f, type) => `data:${type};base64,${readFileSync(f).toString('base64')}`; const font = (n) => uri(`${ROOT}public/fonts/${n}`, 'font/ttf');
  const share = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await share.setContent(`<style>@font-face { font-family: B; src: url(${font('BebasNeue-Regular.ttf')}); }
    * { box-sizing: border-box; } body { margin: 0; width: 1200px; height: 630px; overflow: hidden; position: relative; color: #f2e5ca; background: radial-gradient(ellipse 62% 78% at 70% 60%, #4a3826 0, #33271b 38%, #1c1611 78%) #1c1611; }
    .mark { position: absolute; left: 72px; top: 60px; font: 40px/1 B; letter-spacing: .08em; } .mark i { font-style: normal; color: #f7931a; } h1 { position: absolute; left: 72px; top: 232px; margin: 0; font: 400 136px/.92 B; letter-spacing: .02em; }
    img { position: absolute; width: 296px; border: 9px solid #0b0d12; border-radius: 40px; box-shadow: 0 0 0 1.5px rgb(242 229 202 / .28), 0 34px 60px rgb(0 0 0 / .55); } .a { left: 546px; top: 54px; } .b { left: 862px; top: 54px; }</style>
    <div class="mark">THE NUTPU<i>₿</i></div><h1>Free<br>meetups.</h1><img class="a" src="${uri(`${tmp}/ravens-page.png`, 'image/png')}"><img class="b" src="${uri(`${tmp}/ravens-in.png`, 'image/png')}">`);
  await share.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map((i) => i.decode())); });
  writeFileSync(`${OUT}/share-${V}.jpg`, await share.screenshot({ type: 'jpeg', quality: 90 })); console.log(`public/meetups/share-${V}.jpg`);
} finally { await browser.close(); }
