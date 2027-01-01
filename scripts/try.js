// The demos a stranger finishes alone (dg01a to dg01c, dg01e2), pressed through as one would, in Chrome's engine and Safari's, on a
// running local server; npm run pages runs it. Each demo: get the ticket, show it at the door, and the demo's own night opens in
// phones, with nothing to fill in. Make your own ticket: a night of their own written with real keys and a picture added or borrowed, then
// the same phones with their words: their page, a ticket to it, and their door. Longy at The Fickle Pickle sells two: Watch online is bought, watched and stopped, its two
// prices written, or the one for home left empty. Frankie is watched by the minute, with no ticket. No sound is ever played. It checks: what they wrote or added never leaves the browser; one amber press at most; nothing sideways; a reload stays where it
// was; Go back keeps their words, Back to Demo begins afresh; no email address, and /join is the small way in at the top.
//   SITE=http://localhost:8841 node scripts/try.js        (ENGINES=webkit: one engine; DEMO=frankie: one demo; SHOTS=<folder>: pictures of each step)
import net from 'node:net';
import { existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { quiet } from './quiet.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const QUICK = '--host-resolver-rules=MAP *.localhost 127.0.0.1, MAP localhost 127.0.0.1'; // this Mac can be slow to answer on its other local address, ::1: Chrome's engine then loses files
net.setDefaultAutoSelectFamilyAttemptTimeout(3000); // and Node gives up on an address after 250 ms
const SITE = new URL(process.env.SITE || 'http://localhost:8787');
const ENGINES = (process.env.ENGINES || 'chromium,webkit').split(',').map((e) => e.trim()).filter(Boolean);
const SHOTS = process.env.SHOTS || '';
if (!/^(localhost|127\.0\.0\.1)$/.test(SITE.hostname)) { console.log(`✕ localhost only, not ${SITE.host}`); process.exit(1); }
const dir = [process.env.PLAYWRIGHT, `${ROOT}node_modules/playwright`, `${ROOT}../refueler-share/node_modules/playwright`].filter(Boolean).find((d) => existsSync(`${d}/package.json`));
if (!dir) { console.log('✕ Playwright not found (see scripts/pages.js)'); process.exit(1); }
const playwright = (await import(pathToFileURL(createRequire(`${dir}/`).resolve(dir)).href)).default;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const SIZES = {
  laptop: { viewport: { width: 1280, height: 800 } },
  window: { viewport: { width: 850, height: 740 } }, // as most laptop windows are
  phone: { viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true },
  small: { viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true },
};
const DEMOS = {
  // pic: what the visitor puts on their ticket. A logo, a tall photo, the one that's lent, or nothing.
  bakers: { get: '#get-free', artist: 'Pudding Lane Bakers', yours: 'That’s your meetup.', door: /COME IN\s+GOOD TO SEE YOU!/i, pic: 'logos/pudding-lane-bakers.png' },
  peggysues: { get: '#get-free', artist: 'Longy', yours: 'That’s your night.', door: /COME IN\s+ENJOY THE NIGHT!/i, pic: 'img/frankie-tall.jpg' },
  // two: both prices are on the blank ticket. home: the one written for Watch online; '' is a night in the room only.
  ficklepickle: { get: '.tc[data-kind="room"] [data-way="card"]', artist: 'Longy', yours: 'That’s your night.', door: /COME IN\s+ENJOY THE NIGHT!/i, pic: 'lent', two: true, home: '' },
  online: { gig: 'ficklepickle', watch: true, get: '.tc[data-kind="home"] [data-way="card"]', artist: 'Longy', yours: 'That’s your night.', door: /COME IN\s+ENJOY THE NIGHT!/i, pic: 'img/frankie-tall.jpg', two: true, home: '6' },
  frankie: { gig: 'byminute', minute: true }, // no ticket: a walk of its own, below
  // fm01: the Ravens are a free meetup, as the Bakers are; Longy's two spares, one paid by card and one a VIP pass's.
  ravens: { get: '#get-free', artist: 'Late Night Ravens', yours: 'That’s your meetup.', door: /COME IN\s+GOOD TO SEE YOU!/i, pic: '', page: /FREE/i, never: /£|sats|card|bitcoin|refund|support act/i },
  room: { get: '#pay-card', artist: 'Longy', yours: 'That’s your night.', door: /COME IN\s+ENJOY THE NIGHT!/i, pic: 'logos/pudding-lane-bakers.png', page: /£50[\s\S]*130,000 sats/, never: /watch online|£15|39,000/i },
  vip: { get: '#get-free', artist: 'Longy', yours: 'That’s your night.', door: /COME IN\s+ENJOY THE NIGHT!/i, pic: '', page: /The VIP after party\. £50, included with your VIP pass\./, never: /sats|pay by card|bitcoin|refund|watch online/i },
};
const MEETUP = /\b(gig|artist|stage|tonight|stream)/i; // words a meetup never says, on any screen of its demo
const SIDE = 'That’s the fan’s side. Here’s the organiser’s.';
const NAME = 'Mabel’s Thursday Jazz'; const PLACE = 'The Quince Rooms, Ludlow';
const SAID = /mabel|quince|ludlow|sofa/i;
const sent = (r) => (!/^\/js\/[\w/.-]+\.js$/.test(new URL(r.url()).pathname + new URL(r.url()).search) && SAID.test(decodeURIComponent(r.url()).slice(0, 4000))) || SAID.test(r.postData() || ''); // the page's own files are named by me (sofa.js)
const problems = [];

// One demo opens at a time, then they're walked together. Chromium opening several at once finds the local server not
// answering for a few seconds (26 Dec: the commit before did the same). Only a page that never connected is opened again.
const LOST = /ERR_(SOCKET_NOT_CONNECTED|CONNECTION_\w+)/;
let queue = Promise.resolve();
const opens = (p, url, ready) => {
  const open = async () => {
    for (let left = 4; ; left -= 1) {
      let lost = '';
      const failed = (r) => { if (r.isNavigationRequest() && LOST.test(r.failure()?.errorText)) lost = r.failure().errorText; };
      p.on('requestfailed', failed);
      try { await p.goto(url); await p.locator(ready).waitFor({ timeout: 8000 }); return; } catch (e) { if (!left || !(lost || LOST.test(e.message))) throw e; } finally { p.off('requestfailed', failed); }
      await p.waitForTimeout(1500);
    }
  };
  const mine = queue.then(open);
  queue = mine.catch(() => {});
  return mine;
};

const dropped = new Map(); let again = 0;
async function visitor(browser, size, gig, stage) {
  const ctx = await browser.newContext({ ...SIZES[size], locale: 'en-GB', deviceScaleFactor: SHOTS ? 2 : 1 });
  // This Mac drops some of its own local connections when many open at once: a page then has no looks, or a press no file behind
  // it. Counted here, and that walk is walked again (below). Anything else that fails is a fault, the first time.
  const key = `${browser.browserType().name()} ${stage} ${size}`;
  ctx.on('requestfailed', (r) => { if (new URL(r.url()).host.endsWith(SITE.host) && /ERR_(SOCKET_NOT_CONNECTED|CONNECTION_\w+|TIMED_OUT|ADDRESS_\w+)|Could not connect|connection was lost/i.test(r.failure()?.errorText || '')) dropped.set(key, (dropped.get(key) || 0) + 1); });
  // One practice stage per demo, whoever walks it: 50 at once fill a server. Kept as public/try.html keeps a visitor's own.
  await ctx.addInitScript(([host, d, id]) => { if (location.host === host) try { localStorage.setItem('nutpub-judge-stages', JSON.stringify({ [d]: id })); } catch {} }, [SITE.host, gig, stage]);
  // The show plays with its sound going nowhere.
  await ctx.addInitScript(() => { const P = window.BaseAudioContext?.prototype; const d = P && Object.getOwnPropertyDescriptor(P, 'destination'); if (!d) return; const sinks = new WeakMap(); Object.defineProperty(P, 'destination', { get() { if (!sinks.has(this)) { const g = this.createGain(); g.gain.value = 0; g.connect(d.get.call(this)); sinks.set(this, g); } return sinks.get(this); } }); });
  return ctx;
}

async function walk(browser, engine, demo, size, stage) {
  const at = `${engine} ${demo} ${size}`;
  const D = DEMOS[demo]; const gig = D.gig || demo; const shown = !!D.home; // shown: four phones, with Your show
  const bad = (what) => problems.push(`${at}: ${what}`);
  const need = (ok, what) => { if (!ok) bad(what); };
  const ctx = await visitor(browser, size, gig, stage);
  const p = await ctx.newPage();
  p.setDefaultTimeout(20000);
  p.on('pageerror', (e) => { if (!/^ResizeObserver loop/.test(e.message)) bad(`throws: ${e.message}`); }); // Safari's own note, as in pages.js
  p.on('request', (r) => { if (sent(r)) bad(`what they wrote was sent: ${r.method()} ${r.url().slice(0, 80)}`); if ((r.postData() || '').length > 20_000) bad(`something big was sent: ${r.method()} ${r.url().slice(0, 80)}`); });
  const shot = async (name) => { if (SHOTS) { await p.waitForTimeout(700); await p.screenshot({ path: `${SHOTS}/${demo}-${size}-${engine}-${name}.png` }); } };
  const looks = async (name) => {
    if (DEMOS[demo].yours === 'That’s your meetup.') { const said = MEETUP.exec(await p.locator('body').innerText()); need(!said, `${name}: a meetup says “${said?.[0]}”`); }
    const m = await p.evaluate(() => {
      const shown = (e) => e.offsetWidth > 0 && getComputedStyle(e).visibility !== 'hidden';
      return { over: document.documentElement.scrollWidth - document.documentElement.clientWidth, tall: document.documentElement.scrollHeight - innerHeight, amber: [...document.querySelectorAll('.tp-go')].filter(shown).length };
    });
    need(m.over <= 0, `${name}: ${m.over} px sideways`);
    need(m.amber <= 1, `${name}: ${m.amber} amber presses`);
    if (SHOTS && m.tall > 0) console.log(`  ${at} ${name}: ${m.tall} px to scroll`);
    await shot(name);
  };
  const h1 = async () => (await p.locator('.try-end h1').textContent()).replace(/\s+/g, ' ').trim();
  const tap = (sel) => (SIZES[size].hasTouch ? p.locator(sel).tap() : p.locator(sel).click());
  // Full screen and Stop (dg01e4). A phone: a tip in sats from full screen with an empty wallet, then the sats moved, and the last
  // page. A laptop's window, with no sats: Play calls the ten seconds off, and stopped again they run out by themselves.
  const after = async (f, name) => {
    const phone = !!SIZES[size].hasTouch; const go = (sel) => (phone ? f.locator(sel).tap() : f.locator(sel).click()).catch((e) => { throw new Error(`${sel}: ${/<[^\n]*(intercepts|not visible|outside)[^\n]*/.exec(e.message)?.[0] || e.message.split('\n')[0]}`); });
    const has = (c) => f.locator('body').evaluate((e, x) => e.classList.contains(x), c);
    const over = f.locator('.w-over');
    await go('#full'); await over.waitFor();
    need(await has('turned') === phone && await over.locator('#say').count() === 1 && await over.locator('.w-goal').count() === 1, `${name}: full screen isn’t set out`);
    await go('.f-talk'); need(await has('hush'), `${name}: the bubble doesn’t hide the comments`);
    await p.waitForTimeout(600); need(await f.locator('body').evaluate((_, ph) => ['.w-goal', '#say-text', '.feed-hold'].every((q) => getComputedStyle(document.querySelector(q)).visibility === 'hidden') && (getComputedStyle(document.querySelector('.f-name')).visibility === 'visible') === ph /* a phone's name and Live come and go with its buttons (np01) */ && document.querySelector('video.on').offsetHeight === document.querySelector('.player').offsetHeight, phone), `${name}: with the comments hidden the film isn’t alone`);
    if (phone) { await f.locator('body.idle').waitFor({ timeout: 8000 }); await p.waitForTimeout(600); const at = await f.locator('#full').boundingBox(); await p.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2); await p.waitForTimeout(500); need(await has('full') && await has('hush') && !(await has('idle')), `${name}: the tap that brings the buttons back presses one`); }
    await go('.f-talk'); need(!(await has('hush')), `${name}: the bubble doesn’t bring them back`);
    await go('.f-tip'); need(await f.locator('.taps').innerText().then((t) => /£3\s+£5\s+£10/.test(t)), `${name}: £ doesn’t have its three`);
    if (phone) {
      await go('.seg [data-m="sats"]'); need(/21[\s\S]*210[\s\S]*2,100/.test(await f.locator('.taps').innerText()), `${name}: ₿ doesn’t have the artist’s own three`);
      await go('.taps button >> nth=0'); await f.locator('#say-thanks .linkish').waitFor(); await go('#say-thanks .linkish');
      await f.locator('.on-film', { hasText: 'Add sats to tip' }).waitFor(); await looks(`${name}-add`); await go('.on-film .btn.primary');
      await f.locator('#say-thanks', { hasText: 'added' }).waitFor(); await go('.taps button >> nth=0');
      await f.locator('.received').waitFor(); await looks(`${name}-full`);
    } else { await go('.f-back'); need(!(await has('tipping')), `${name}: ‹ doesn’t go back to the comment`); }
    await go('#full'); need(!(await has('full')) && await f.locator('.w-side #say, #chat #say').count() > 0, `${name}: out of full screen the comment box isn’t back`);
    await go('#play'); await f.locator('body.stopped').waitFor();
    need(await f.locator('.w-stopped').innerText().then((t) => /^stopped$/i.test(t.trim())), `${name}: Stop says ${await f.locator('.w-stopped').innerText()}`);
    await looks(`${name}-stopped`);
    if (phone) {
      need(/These sats are yours/.test(await f.locator('.w-purse').innerText()), `${name}: the sats left aren’t spoken of`);
      await go('.w-btns .btn.primary'); return;
    }
    await go('#big-play'); await p.waitForTimeout(11_000); need(await p.locator('.try-end h1').count() === 0 && await has('playing'), `${name}: Play didn’t call the ten seconds off`);
    await go('#play');
  };
  // To the door, on whichever night the page holds.
  const through = async (name) => {
    await p.locator(DEMOS[demo].get).waitFor();
    await looks(`${name}-page`);
    const offers = await p.locator('body').innerText();
    if (D.page) need(D.page.test(offers) && !D.never.test(offers), `${name}: the page says ${D.never.exec(offers)?.[0] || offers.slice(0, 200)}`);
    await tap(DEMOS[demo].get);
    await p.locator('.try-before .tp-go').waitFor({ timeout: 45000 });
    await looks(`${name}-ticket`);
    // The one press is in sight with the QR on a laptop: Rajesh's window cut it off (25 Dec).
    if (!SIZES[size].hasTouch) need(await p.evaluate(() => { const b = document.querySelector('.try-before .tp-go').getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; }), `${name}: Show at the door isn’t in sight`);
    need(!/Test mint|Test sats/.test(await p.locator('body').innerText()), `${name}: the test strip is on a demo`);
    if (D.watch) {
      // Watch online: no QR on the ticket. One press and it plays; a word in the chat stays here; Stop, and it's the end.
      need(await p.locator('.tk-say .tp-go:visible').count() === 1 && !/plays on this page|Let’s say/.test(await p.locator('#tp-ticket').innerText()), `${name}: Watch now isn’t on the stub on its own`);
      need(!(await p.locator('.tk-stub canvas, #tk-qr-img').first().isVisible().catch(() => false)), `${name}: a QR on an online ticket`);
      await p.locator('iframe.try-show').waitFor({ state: 'attached' });
      await tap('.try-before .tp-go');
      await p.locator('body.tp-watching').waitFor();
      const f = p.frameLocator('iframe.try-show');
      await f.locator('video.on').first().waitFor({ timeout: 30000 });
      await looks(`${name}-show`);
      await f.locator('#say-text').click();
      await p.keyboard.type('From my sofa');
      await p.keyboard.press('Enter');
      await f.locator('#feed li', { hasText: 'From my sofa' }).waitFor();
      need(await f.locator('#feed li', { hasText: 'left by' }).count() === 0, `${name}: somebody else’s words in the chat`);
      await after(f, name);
    } else await tap('.try-before .tp-go');
    await p.locator('.try-end h1').waitFor();
    need(!(await p.locator('.tp-main').isVisible()), `${name}: the ticket page still shows under the last screen`);
  };
  try {
    await opens(p, new URL(`/try/${gig}`, SITE).href, D.get);
    // The demo's own night, as whoever runs it has it: in phones, with nothing to fill in. A reload comes back to it.
    const demos = async (when) => {
      await p.locator('.try-side').waitFor();
      await p.locator('.try-phones iframe.here').nth(D.two ? 4 : 3).waitFor({ state: 'attached' });
      need((await h1()).toLowerCase() === SIDE.toLowerCase(), `${when}: says ${await h1()}`);
      need(await p.locator('.try-phones figure').count() === (D.two ? 4 : 3) && await p.locator('.try-end :is(input, textarea)').count() === 0, `${when}: ${await p.locator('.try-phones figure').count()} phones, or something to fill in`);
      const its = p.frameLocator('.try-phones iframe').first();
      await its.locator('#tp-artist', { hasText: D.artist }).waitFor({ state: 'attached' });
      const page = await its.locator('body').evaluate((e) => e.textContent);
      need(!/mabel|quince/i.test(page) && (!D.two || (/£60/.test(page) && /£10/.test(page))), `${when}: not the demo’s own page`);
      need((await p.locator('.try-phones figcaption b').allTextContents()).join() === (D.two ? 'The page,Fan’s ticket,The show,The door' : 'The page,Fan’s ticket,The door'), `${when}: the names over the phones`);
      need((await p.locator('.try-on').innerText()) === 'Make your own ticket' && (await p.locator('.try-links').innerText()).trim() === 'Back to Demo', `${when}: the ways on`);
    };
    await through('1-demo');
    // A room's ticket has a screen of its own first: the ticket with its line going round, what it does, and one press on. Watch
    // online has no QR, so no such screen.
    const how = async (when) => {
      await p.locator('.try-works, .try-side').first().waitFor();
      need(await p.locator('.try-works').count() === (D.watch ? 0 : 1), `${when}: how the ticket works, ${D.watch ? 'there on Watch online' : 'missing'}`);
      if (D.watch) return;
      need((await h1()) === 'How your ticket works.' && await p.locator('.try-told li').count() === 4, `${when}: says ${await h1()}`);
      const ticket = p.frameLocator('.try-how iframe');
      await ticket.locator('#tk-qr-img[src]').waitFor();
      const says = await ticket.locator('body').innerText();
      need(/Ticket saved/i.test(says) && /Add to your wallet/i.test(says) && says.toLowerCase().includes(D.artist.toLowerCase()), `${when}: the ticket says ${says.slice(0, 160)}`);
      const line = () => ticket.locator('.qf-run').evaluate((e) => getComputedStyle(e).strokeDasharray);
      const was = await line(); await p.waitForTimeout(700); need(was !== await line(), `${when}: the line stands still`);
      if (!SIZES[size].hasTouch) need(await seen(), `${when}: See the organiser’s side isn’t in sight`);
      await looks(when === 'the ticket' ? '2-works' : '2-works-again');
      need((await p.locator('.try-on').innerText()) === 'See the organiser’s side', `${when}: the way on`);
      await tap('.try-on');
    };
    // The way on is in sight on a laptop, on every screen (Rajesh missed it twice, 26 Dec).
    const seen = () => p.evaluate(() => { const b = document.querySelector('.try-on').getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; });
    await how('the ticket');
    await demos('the demo’s own night');
    await looks('2-side');
    await p.reload();
    await how('a reload');
    await demos('a reload of it');
    await tap('.try-on');
    await p.locator('.pt-write').waitFor();
    need((await h1()).toLowerCase() === 'your turn.', `the blank ticket says ${await h1()}`);
    await looks('2-turn');
    if (!SIZES[size].hasTouch) need(await seen(), 'See demo ticket for sale isn’t in sight');
    await tap('.try-links button');
    await demos('Go back from the blank ticket');
    if (!SIZES[size].hasTouch) need(await seen(), 'Make your own ticket isn’t in sight');
    await tap('.try-on');
    await p.locator('.pt-write').waitFor();
    need(!/@|mailto/.test(await p.locator('.try-end').innerHTML()), 'an email address on the last screen');
    need(new URL(await p.locator('.try-invite').getAttribute('href')).pathname === '/join', 'Got an invite? doesn’t open /join');
    // The night on it: the date, the time under it, nothing over the name, the price or the paper's foot. Measured in the
    // paper's own pixels: it lies at an angle.
    const days = await p.evaluate(() => [...document.querySelectorAll('.pt')].map((t) => {
      const box = (q) => { const e = t.querySelector(q); let y = 0; for (let n = e; n && !n.matches('.pt-w'); n = n.offsetParent) y += n.offsetTop; return { top: y, foot: y + e.offsetHeight }; };
      const [name, day, time, big] = ['.pt-name', '.pt-day', '.pt-time', t.querySelector('.pt-prices') ? '.pt-prices' : '.pt-big'].map(box);
      return [t.querySelector('.pt-day').textContent, t.querySelector('.pt-time').textContent, day.top - name.foot, t.querySelector('.pt-w').offsetTop + big.foot - t.querySelector('.pt-b').offsetHeight, day.foot <= time.top + 1 && time.foot <= big.top + 6]; // its letters stand 5 px inside their box
    }));
    need(days.length === 1 && days.every(([d, t, gap, foot, clear]) => clear && gap >= -1 && foot <= -5 && /^\w{3} \d+ \w{3}$/.test(d) && /^Starts \d+(:\d\d)?[ap]m$/.test(t)), `the night on the ticket: ${JSON.stringify(days)}`);
    // It goes on with nothing written; Go back has the empty ticket again.
    need((await p.locator('.try-on').innerText()) === 'See demo ticket for sale', `the press: ${await p.locator('.try-on').innerText()}`);
    await tap('.try-on');
    await p.locator('.try-phones iframe.here').nth(D.two ? 4 : 3).waitFor({ state: 'attached' });
    need(await p.locator('.try-phones figure').count() === (D.two ? 4 : 3), `nothing written: ${await p.locator('.try-phones figure').count()} phones`);
    await p.frameLocator('.try-phones iframe').first().locator('#tp-artist', { hasText: /^Your (night|meetup)$/i }).waitFor({ state: 'attached' });
    await tap('.try-links button');
    await p.locator('.pt-write .pt-name').waitFor();
    need(await p.locator('.pt-write .pt-name').inputValue() === '', 'Go back put a name on the empty ticket');
    // Written with real keys. Enter goes from the name to the place, then the two prices where there are two, then on.
    await tap('.pt-write .pt-name');
    await p.keyboard.type(NAME, { delay: 8 });
    await p.keyboard.press('Enter');
    need(await p.evaluate(() => document.activeElement.matches('.pt-place')), 'Enter doesn’t go on to the place');
    await p.keyboard.type(PLACE, { delay: 8 });
    if (D.two) {
      need((await p.locator('.pt-pound').evaluateAll((x) => x.map((i) => i.value))).join() === '60,10', 'Longy’s two prices aren’t on the blank ticket');
      await p.keyboard.press('Enter'); await p.keyboard.type('£25');
      await p.keyboard.press('Enter');
      if (D.home) await p.keyboard.type(D.home); else await p.keyboard.press('Backspace');
      need((await p.locator('.pt-pound').evaluateAll((x) => x.map((i) => i.value))).join() === `25,${D.home}`, `the two prices: ${await p.locator('.pt-pound').evaluateAll((x) => x.map((i) => i.value))}`);
    }
    const cut = await p.evaluate(() => { const t = document.querySelector('.pt-write .pt-name'); return t.scrollHeight - t.clientHeight; });
    need(cut <= 8, `the name is cut on the blank ticket by ${cut} px`);
    // Their picture: added, borrowed or none.
    const { pic } = DEMOS[demo];
    if (pic === 'lent') await tap('.try-lend'); else if (pic) await p.locator('.try-under input[type=file]').setInputFiles(`${ROOT}public/${pic}`);
    if (pic) await p.locator(pic.startsWith('logos') ? '.pt-write .pt-logo .pt-art:not([hidden])' : '.pt-write .gig.pt-tall').waitFor();
    need((await p.locator('.try-lend').isVisible()) === !pic, 'Use test picture: there with a picture on, or gone without one');
    await looks('3-written');
    // Every button on this screen as wide as the amber one, or the two for a photo together (Rajesh, 26 Dec).
    const edges = await p.evaluate(() => { const b = [...document.querySelectorAll('.try-pic')].filter((x) => x.offsetWidth).map((x) => x.getBoundingClientRect()); const a = document.querySelector('.try-on').getBoundingClientRect(); return [Math.min(...b.map((x) => x.left)) - a.left, Math.max(...b.map((x) => x.right)) - a.right].map(Math.round); });
    need(edges.every((x) => Math.abs(x) <= 1), `the photo buttons and the amber one don’t line up: ${edges}`);
    // The words clear of the picture's half, and of each other.
    const tight = await p.evaluate(() => { const b = (q) => document.querySelector(`.pt-write ${q}`)?.getBoundingClientRect(); const [n, d, l, m] = [b('.pt-name'), b('.pt-day'), b('.pt-place'), b('.pt-prices') || b('.pt-big')]; return [d.top - n.bottom, m.top - l.bottom].map(Math.round); });
    need(tight.every((x) => x >= -8), `the blank ticket’s lines meet: ${tight}`);
    // By the button, or Enter in the last box: the one press works both ways.
    if (size === 'window') await tap('.try-on'); else { await tap(D.two ? '.pt-prices label:last-child input' : '.pt-place'); await p.keyboard.press('Enter'); }
    // One press, and it's theirs: nothing to pay or get again. Their page and their ticket are the real page, in phones; the
    // door is the real door's look and words. A phone shows one at a time.
    const theirs = async (when) => {
      await p.locator('.try-phones iframe.here').nth(shown ? 4 : 3).waitFor({ state: 'attached' });
      need(await p.locator('.try-phones figure').count() === (shown ? 4 : 3), `${when}: ${await p.locator('.try-phones figure').count()} phones`);
      need((await h1()).toLowerCase() === DEMOS[demo].yours.toLowerCase(), `${when}: says ${await h1()}`);
      const frame = (n) => p.frameLocator('.try-phones iframe').nth(n);
      const turn = async (n) => { if (SIZES[size].hasTouch && size !== 'laptop') await tap(`.try-tabs button:nth-child(${n + 1})`); };
      const f = frame(0);
      await turn(0);
      await f.locator('#tp-artist', { hasText: NAME }).waitFor();
      const page = await f.locator('body').innerText();
      need(/Quince Rooms/.test(page), `${when}: their place isn’t on their page`);
      if (!D.two) need(/FREE/i.test(page) && !/£|sats/.test(page), `${when}: their page has a price`);
      else need(/£25/.test(page) && (shown ? /65K sats/ : /65,000 sats/).test(page) && !/£60|£10|156(K|,000)|26(K|,000)|FREE/.test(page) && /£6\b/.test(page) === shown && /Watch online/i.test(page) === shown, `${when}: their prices: ${page.slice(0, 300)}`);
      need(!/Bakers|Ravens|Longy|Fickle|Peggy|Ceremony|loaf|Pudding|Perch|Test mint/i.test(page), `${when}: the demo’s words are still on their page`);
      for (const id of ['tp-share', 'tp-cal', 'tp-open']) need(!(await f.locator(`#${id}`).isVisible()), `${when}: #${id} on their page`);
      const pictured = await f.locator('body').evaluate(async () => { const i = [...document.querySelectorAll('.tp-hero img')].find((x) => x.offsetWidth); await i?.decode().catch(() => {}); return i ? [i.currentSrc.slice(0, 15), i.naturalWidth] : []; });
      need(pictured[1] > 100 && (/^(lent)?$/.test(DEMOS[demo].pic) || pictured[0] === 'data:image/jpeg'), `${when}: the picture on their page is ${pictured}`);
      await turn(1);
      await frame(1).locator('#tk-qr-img[src]').waitFor();
      const kept = await frame(1).locator('body').innerText();
      need(/Ticket saved/i.test(kept) && /Add to your wallet/i.test(kept) && /Show at the door/i.test(kept) && kept.toLowerCase().includes(NAME.toLowerCase()), `${when}: their ticket says ${kept.slice(0, 200)}`);
      // The line round its QR goes round, as on a real one.
      const line = () => frame(1).locator('.qf-run').evaluate((e) => getComputedStyle(e).strokeDasharray);
      const was = await line(); await p.waitForTimeout(700); need(was !== await line(), `${when}: the line round the QR stands still`);
      const door = shown ? 3 : 2;
      if (shown) { await turn(2); need((await frame(2).locator('body').innerText()).toLowerCase().includes(NAME.toLowerCase()), `${when}: their name isn’t on Your show`); if (when === 'theirs') await looks('5-show'); }
      await turn(door);
      need(/Point at the ticket/.test(await frame(door).locator('body').innerText()), `${when}: no scanner`);
      need(D.door.test(await frame(door + 1).locator('body').innerText()), `${when}: the door says ${(await frame(door + 1).locator('body').innerText()).slice(0, 80)}`);
      if (when === 'theirs') await looks('5-door');
      await turn(0);
    };
    await theirs('theirs');
    await looks('4-yours');
    await p.reload();
    await theirs('a reload');
    // Go back, alone under the phones, keeps them; back once more is the demo's own night,
    // theirs still kept; Back to Demo drops them; so does the demo's own address.
    need((await p.locator('.try-links').innerText()).trim() === '‹ Go back', `under the phones: ${await p.locator('.try-links').innerText()}`);
    await tap('.try-links button');
    need(await p.locator('.pt-write .pt-name').inputValue() === NAME && await p.locator('.pt-place').inputValue() === PLACE, 'Go back lost them');
    if (D.two) need((await p.locator('.pt-pound').evaluateAll((x) => x.map((i) => i.value))).join() === `25,${D.home}`, 'Go back lost the prices');
    need((await p.locator('.pt-write :is(.gig, .pt-logo)').count() > 0) === !!DEMOS[demo].pic, 'Go back lost the picture');
    await looks('6-back');
    await tap('.try-links button');
    await demos('back at the demo’s own');
    await tap('.try-on');
    need(await p.locator('.pt-write .pt-name').inputValue() === NAME, 'the demo’s own night lost them');
    await tap('.try-links button');
    await demos('and again');
    // Back to Demo loads the page afresh: the new one, never the one going. A load that never connected is opened again, as above.
    let lost = '';
    p.on('requestfailed', (r) => { if (r.isNavigationRequest() && r.frame() === p.mainFrame() && LOST.test(r.failure()?.errorText)) lost = r.failure().errorText; });
    const here = p.url();
    await tap('.try-links button');
    const afresh = () => p.waitForFunction((n) => { const t = document.getElementById('tp-artist')?.textContent; return !document.querySelector('.try-end') && t && t !== n; }, NAME, { timeout: 8000 });
    await afresh().catch(async (e) => { if (!lost) throw e; console.log(`  ${at}: Back to Demo never connected (${lost}), opened again`); await p.waitForTimeout(1500); await p.goto(here); await afresh(); });
    need(await p.evaluate(() => sessionStorage.length) === 0, 'Back to Demo kept their words');
  } catch (e) { bad(String(e.message || e).split('\n')[0].slice(0, 220)); if (SHOTS) await p.screenshot({ path: `${SHOTS}/${demo}-${size}-${engine}-FAILED.png` }).catch(() => {}); }
  await ctx.close();
}

// Frankie by the minute (dg01f): no ticket. Add sats over the picture (as01b), the mint's charge in its sum, and the show plays by itself; the
// count and the balance are always what went in between them, the limit changed and
// kept to, the film alone with its one line, then Stop, the sats handed to Cashu.me (which is never really opened) and, on a phone,
// taken there by another wallet; and his three phones, then the visitor's own at their price.
async function minute(browser, engine, size, stage) {
  const at = `${engine} frankie ${size}`; const phone = !!SIZES[size].hasTouch;
  const need = (ok, what) => { if (!ok) problems.push(`${at}: ${what}`); };
  const ctx = await visitor(browser, size, 'byminute', stage);
  await ctx.route('https://wallet.cashu.me/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'Cashu.me' }));
  const p = await ctx.newPage(); p.setDefaultTimeout(20000);
  p.on('pageerror', (e) => { if (!/^ResizeObserver loop/.test(e.message)) need(false, `throws: ${e.message}`); });
  p.on('request', (r) => { if (sent(r)) need(false, `what they wrote was sent: ${r.method()} ${r.url().slice(0, 80)}`); });
  const go = (sel) => (phone ? p.locator(sel).tap() : p.locator(sel).click());
  const looks = async (name) => {
    const m = await p.evaluate(() => ({ over: document.documentElement.scrollWidth - document.documentElement.clientWidth, amber: [...document.querySelectorAll('.tp-go, .btn.primary')].filter((e) => e.offsetWidth && getComputedStyle(e).visibility !== 'hidden').length }));
    need(m.over <= 0, `${name}: ${m.over} px sideways`); need(m.amber <= 1, `${name}: ${m.amber} amber presses`);
    if (SHOTS) { await p.waitForTimeout(700); await p.screenshot({ path: `${SHOTS}/frankie-${size}-${engine}-${name}.png` }); }
  };
  // What the card says: the balance and what's been spent.
  const card = () => p.evaluate(() => { const n = (t) => Number((/[\d,]+/.exec(t) || ['0'])[0].replace(/,/g, '')); return { left: n(document.querySelector('.w-big').textContent), spent: n(document.querySelector('.w-count b').textContent), line: parseFloat((/([\d.]+)%/.exec(document.querySelector('.c-line i').style.width) || [0, 0])[1]), film: document.querySelector('.f-count').textContent, word: document.querySelector('.w-stopped').innerText.replace(/\s+/g, ' ').toLowerCase() }; });
  let put = 0;
  const spent = (n) => p.waitForFunction((x) => Number(/\d+/.exec(document.querySelector('.w-count b').textContent)[0]) >= x, n, { timeout: 40000 });
  const sums = async (when) => { const c = await card(); need(c.left + c.spent === put, `${when}: ${c.spent} spent and ${c.left} left of ${put}`); return c; };
  const limit = async (n) => { await go('.c-change'); await p.keyboard.type(String(n)); await p.keyboard.press('Enter'); need(new RegExp(`Stops by itself at ${n}\\b`).test(await p.locator('.w-count').innerText()), `the limit isn’t ${n}`); };
  try {
    await opens(p, new URL('/try/frankie', SITE).href, 'body.ready.watch');
    need(!phone || await p.evaluate(() => document.body.dataset.tab) === 'wallet', 'a phone doesn’t open on the wallet');
    await go('#big-play'); await p.locator('.on-film', { hasText: '60 sats a minute' }).waitFor({ timeout: 10000 });
    put = Number((/([\d,]+) sats(?! a minute)/.exec(await p.locator(phone ? '.on-film .btn.primary' : '.ad-worth').innerText()) || ['', '0'])[1].replace(/,/g, ''));
    need(put >= 660 && put % 66 === 0, `${put} sats isn’t whole minutes with the mint’s charge in them`);
    need(/60 sats a minute[\s\S]*Stops by itself at 500[\s\S]*Add sats first, then press Play/.test(await p.locator('.w-purse').innerText()), 'the card doesn’t say what it costs');
    need(!(await p.evaluate(() => document.body.classList.contains('playing'))), 'it plays with nothing in the wallet');
    await looks('open');
    await go('.on-film .btn.primary'); await p.locator('body.playing').waitFor({ timeout: 45000 }); await spent(1); await sums('playing');
    if (phone) await go('#tabs [data-tab="wallet"]'); await limit(30);
    await go('#full'); await p.locator('.w-over').waitFor(); await go('.f-talk'); await p.waitForTimeout(600);
    need(await p.locator('.f-count').evaluate((e) => /^\d+ sats so far$/.test(e.textContent) && getComputedStyle(e).visibility === 'visible' && e.offsetWidth > 0), 'the film alone hides what it costs');
    await looks('film'); await p.locator('body.stopped').waitFor({ timeout: 45000 });
    let c = await sums('at the limit'); need(Math.abs(c.line - (c.spent / 30) * 100) < 1, `the line is ${c.line}% full at ${c.spent} of 30`); need(c.spent <= 30 && /your limit stopped before 30 sats\. nothing more is charged/.test(c.word), `at the limit: ${c.spent}, “${c.word}”`);
    if (await p.evaluate(() => document.body.classList.contains('full'))) await go('#full');
    await limit(100); await go('#big-play'); await spent(c.spent + 1); await go('#play');
    await p.waitForFunction(() => /nothing more is charged/i.test(document.querySelector('.w-stopped').innerText)); c = await sums('stopped');
    await p.waitForTimeout(1500); need((await sums('later')).spent === c.spent, 'charged after Stop'); await looks('stopped');
    if (size === 'window') { await p.waitForTimeout(11_000); need(await p.locator('.w-btns .btn:has-text("Tip the rest")').isVisible().catch(() => false), 'it left with sats still in the wallet (Rajesh, 29 Dec)'); }
    const [theirs] = await Promise.all([ctx.waitForEvent('page'), go('.w-btns .btn.primary')]);
    await p.locator('.w-out').waitFor(); const note = (await p.locator('.w-out a').getAttribute('href')).split('#token=')[1];
    await theirs.waitForURL(/^https:\/\/wallet\.cashu\.me\/#token=cashu/); await theirs.close(); await looks('out');
    need((await card()).left === 0 && new RegExp(`${c.left.toLocaleString('en-GB')} sats are on their way`).test(await p.locator('.w-line:not(.ty-7)').innerText()), 'the wallet isn’t empty, or doesn’t say where its sats went');
    if (phone) {
      const other = await browser.newContext(); const w = await other.newPage(); await opens(w, `${new URL(p.url()).origin}/wallet.html`, '#receive');
      await w.locator('#receive').click(); await w.locator('#paste-token').fill(note); await w.locator('#paste-go').click(); await w.locator('#status', { hasText: 'added' }).waitFor({ timeout: 30000 }); await other.close();
      await p.locator('.w-line:not(.ty-7)', { hasText: 'moved to your own wallet' }).waitFor();
    } else await go('.w-out .linkish');
    // His three phones (the page with its paper ticket, the show, the mod's); then theirs, at their own price.
    const phones = async (name, names, words) => {
      await p.locator('.try-phones').waitFor(); await p.locator('.try-phones iframe.here').nth(2).waitFor({ state: 'attached' });
      need((await p.locator('.try-phones figcaption b').allTextContents()).join() === names, `${name}: the names over the phones`);
      const f = p.frameLocator('.try-phones iframe'); await f.first().locator('.sofa .pt-rate').waitFor({ state: 'attached' });
      need((await f.first().locator('.pt-rate').textContent()).replace(/\s+/g, ' ').trim() === words[1] && (await f.last().locator('.ml .quiet').count()) === 1, `${name}: the ticket or the mod’s phone`);
      need((await f.first().locator('#tp-artist').textContent()) === words[0] && (await f.nth(1).locator('.wn strong').textContent()) === words[0], `${name}: whose phones?`); await looks(name);
    };
    await phones('phones', 'The page,The show,Chat mods', ['Frankie Peroni', '60sats a minute']); need((await p.locator('.try-side h1, .try-end h1').first().textContent()).replace(/\s+/g, ' ').trim() === SIDE, 'the end says something else');
    await go('.try-on'); await p.locator('.pt-name').click(); await p.keyboard.type(NAME); await p.locator('.pt-place').click(); await p.keyboard.type(PLACE); await p.locator('.pt-pound').click(); await p.keyboard.type('90'); await looks('blank'); await p.keyboard.press('Enter');
    await phones('yours', 'Your page,Your show,Chat mods', [NAME, '90sats a minute']);
    for (let i = 0; i < 3 && await p.locator('.try-links .tp-link').count(); i += 1) { await go('.try-links .tp-link >> nth=-1'); await p.waitForTimeout(500); }
    await p.locator('body.ready.watch').waitFor(); await p.waitForFunction(() => /^0 so far$/.test(document.querySelector('.w-count b').textContent));
  } catch (e) { need(false, String(e.message || e).split('\n')[0].slice(0, 220)); if (SHOTS) await p.screenshot({ path: `${SHOTS}/frankie-${size}-${engine}-FAILED.png` }).catch(() => {}); }
  await ctx.close();
}

// A slow signal: the page's looks come a second late, and the photo is still its full size. Safari had measured it before they
// were in and left a strip (Rajesh, 26 Dec).
async function late(browser, engine, stage) {
  const ctx = await browser.newContext({ ...SIZES.phone, locale: 'en-GB' });
  const p = await ctx.newPage();
  try {
    await p.route('**/*.css*', async (r) => { await new Promise((done) => setTimeout(done, 1000)); await r.continue(); });
    await p.goto(`${SITE.protocol}//${stage}.${SITE.host}/ticket`, { timeout: 20000 });
    await p.locator('body[data-view="buy"]').waitFor({ timeout: 20000 });
    const tall = await p.locator('#tp-hero').evaluate((e) => e.offsetHeight);
    if (tall < 300) problems.push(`${engine}: with the looks a second late the photo is a strip, ${tall} px`);
  } catch (e) { problems.push(`${engine} late looks: ${String(e.message || e).split('\n')[0].slice(0, 220)}`); }
  await ctx.close();
}

const started = Date.now();
for (const d of Object.keys(DEMOS)) if (process.env.DEMO && d !== process.env.DEMO) delete DEMOS[d];
const stages = Object.fromEntries(await Promise.all(Object.keys(DEMOS).map(async (name) => {
  const gig = DEMOS[name].gig || name;
  const made = await fetch(new URL('/api/stages/judge', SITE), { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: SITE.origin }, body: JSON.stringify({ gig }) }).then((r) => r.json());
  if (!made.stage) { console.log(`✕ no practice stage for ${gig}: ${made.detail || JSON.stringify(made)}`); process.exit(1); }
  return [name, made.stage];
})));
let walked = 0;
await Promise.all(ENGINES.map(async (engine) => {
  const browser = await quiet(playwright[engine].launch({ headless: true, args: engine === 'chromium' ? ['--mute-audio', QUICK] : [] }));
  // Every demo on a phone and in a laptop's window; Peggy Sue's at every size.
  const jobs = Object.keys(DEMOS).flatMap((d) => (d === 'peggysues' || SHOTS ? Object.keys(SIZES) : ['window', 'phone']).map((s) => [d, s]));
  await Promise.all(Array.from({ length: engine === 'chromium' ? 2 : 4 }, async () => {
    while (jobs.length) {
      const [d, s] = jobs.shift(); const key = `${engine} ${stages[d]} ${s}`; const at = `${engine} ${d} ${s}:`;
      for (let go = 1; ; go += 1) {
        dropped.delete(key);
        await (DEMOS[d].minute ? minute(browser, engine, s, stages[d]) : walk(browser, engine, d, s, stages[d]));
        if (go === 4 || !dropped.get(key) || !problems.some((p) => p.startsWith(at))) break;
        for (let i = problems.length - 1; i >= 0; i -= 1) if (problems[i].startsWith(at)) problems.splice(i, 1);
        again += 1;
      }
      walked += 1;
    }
  }));
  if (stages.ficklepickle) await late(browser, engine, stages.ficklepickle);
  await browser.close();
}));
const secs = ((Date.now() - started) / 1000).toFixed(0);
if (problems.length) { console.log(`✕ the demos’ end (${secs} s):`); for (const p of problems) console.log(`  ${p}`); process.exit(1); }
console.log(`✓ the demos to their end, ${walked} walks, ${ENGINES.join(' and ')} (${secs} s)${again ? `, ${again} walked again after this Mac dropped a connection` : ''}`);
