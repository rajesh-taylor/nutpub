// The demos a stranger finishes alone (dg01a to dg01c), pressed through as one would, in Chrome's engine and Safari's, on a
// running local server; npm run pages runs it. Each demo: get the ticket, show it at the door, the torn ticket and the blank
// one, a night of their own written with real keys and a picture added or borrowed, then the finished page: their page, a
// ticket to it, and their door. It checks: what they wrote or added never leaves the browser; one amber press at most; nothing sideways; a reload stays where it
// was; Start again and the demo's own address begin afresh; no email address, and /join is the small way in at the top.
//   SITE=http://localhost:8841 node scripts/try.js        (ENGINES=webkit: one engine; SHOTS=<folder>: pictures of each step)
import { existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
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
  bakers: { get: '#get-free', big: 'Welcome in.', yours: 'That’s your meetup.', under: 'No name. No email. No account.', door: /COME IN\s+GOOD TO SEE YOU!/i, pic: 'logos/pudding-lane-bakers.png' },
  peggysues: { get: '#get-free', big: 'Enjoy the night.', yours: 'That’s your night.', under: 'No name. No email. No account.', door: /COME IN\s+ENJOY THE NIGHT!/i, pic: 'img/frankie-tall.jpg' },
  ficklepickle: { get: '#pay-card', big: 'Enjoy the night.', yours: 'That’s your night.', under: 'Paid straight to Longy.', door: /COME IN\s+ENJOY THE NIGHT!/i, pic: 'lent' },
  ravens: { get: '#pay-card', big: 'Enjoy the night.', yours: 'That’s your night.', under: 'Paid straight to Late Night Ravens.', door: /COME IN\s+ENJOY THE NIGHT!/i, pic: '' },
};
const NAME = 'Mabel’s Thursday Jazz'; const PLACE = 'The Quince Rooms, Ludlow';
const SAID = /mabel|quince|ludlow/i;
const problems = [];

async function walk(browser, engine, demo, size, stage) {
  const at = `${engine} ${demo} ${size}`;
  const bad = (what) => problems.push(`${at}: ${what}`);
  const need = (ok, what) => { if (!ok) bad(what); };
  const ctx = await browser.newContext({ ...SIZES[size], locale: 'en-GB', deviceScaleFactor: SHOTS ? 2 : 1 });
  // One practice stage per demo, whoever walks it: 50 at once fill a server. Kept as public/try.html keeps a visitor's own.
  await ctx.addInitScript(([host, d, id]) => { if (location.host === host) try { localStorage.setItem('nutpub-judge-stages', JSON.stringify({ [d]: id })); } catch {} }, [SITE.host, demo, stage]);
  const p = await ctx.newPage();
  p.setDefaultTimeout(20000);
  p.on('pageerror', (e) => bad(`throws: ${e.message}`));
  p.on('request', (r) => { if (SAID.test(decodeURIComponent(r.url()).slice(0, 4000)) || SAID.test(r.postData() || '')) bad(`what they wrote was sent: ${r.method()} ${r.url().slice(0, 80)}`); if ((r.postData() || '').length > 20_000) bad(`something big was sent: ${r.method()} ${r.url().slice(0, 80)}`); });
  const shot = async (name) => { if (SHOTS) { await p.waitForTimeout(700); await p.screenshot({ path: `${SHOTS}/${demo}-${size}-${engine}-${name}.png` }); } };
  const looks = async (name) => {
    const m = await p.evaluate(() => {
      const shown = (e) => e.offsetWidth > 0 && getComputedStyle(e).visibility !== 'hidden';
      return { over: document.documentElement.scrollWidth - document.documentElement.clientWidth, tall: document.documentElement.scrollHeight - innerHeight, amber: [...document.querySelectorAll('.tp-go, .pt-go')].filter(shown).length };
    });
    need(m.over <= 0, `${name}: ${m.over} px sideways`);
    need(m.amber <= 1, `${name}: ${m.amber} amber presses`);
    if (SHOTS && m.tall > 0) console.log(`  ${at} ${name}: ${m.tall} px to scroll`);
    await shot(name);
  };
  const h1 = async () => (await p.locator('.try-end h1').innerText()).replace(/\u00a0/g, ' ');
  const tap = (sel) => (SIZES[size].hasTouch ? p.locator(sel).tap() : p.locator(sel).click());
  // To the door, on whichever night the page holds.
  const through = async (title, name) => {
    await p.locator(DEMOS[demo].get).waitFor();
    await looks(`${name}-page`);
    await tap(DEMOS[demo].get);
    await p.locator('.try-before .tp-go').waitFor({ timeout: 45000 });
    await looks(`${name}-ticket`);
    // The one press is in sight with the QR on a laptop: Rajesh's window cut it off (25 Dec).
    if (!SIZES[size].hasTouch) need(await p.evaluate(() => { const b = document.querySelector('.try-before .tp-go').getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; }), `${name}: Show at the door isn’t in sight`);
    need(!/Test mint|Test sats/.test(await p.locator('body').innerText()), `${name}: the test strip is on a demo`);
    await tap('.try-before .tp-go');
    await p.locator('.try-end h1').waitFor();
    need((await h1()).toLowerCase() === title.toLowerCase(), `${name}: says ${await h1()}`);
    need(!(await p.locator('.tp-main').isVisible()), `${name}: the ticket page still shows under the last screen`);
  };
  try {
    await p.goto(new URL(`/try/${demo}`, SITE).href);
    await through(DEMOS[demo].big, '1-demo');
    await looks('2-end');
    const words = await p.locator('.try-end').innerText();
    need(/Going to one\? That’s all you do\./.test(words) && /Running one\? Now make yours\./.test(words), `the two lines: ${words.slice(0, 200)}`);
    need(words.includes(DEMOS[demo].under), `under the torn ticket: ${words.slice(0, 300)}`);
    need(!/@|mailto/.test(await p.locator('.try-end').innerHTML()), 'an email address on the last screen');
    need(new URL(await p.locator('.try-invite').getAttribute('href')).pathname === '/join', 'Got an invite? doesn’t open /join');
    need(!(await p.locator('.pt-go').isVisible()), 'See it shows before there’s a name');
    // The night on both: the date, the time under it, nothing over the name, the price or the paper's foot. Measured in the
    // paper's own pixels: it lies at an angle.
    const days = await p.evaluate(() => [...document.querySelectorAll('.pt')].map((t) => {
      const box = (q) => { const e = t.querySelector(q); let y = 0; for (let n = e; n && !n.matches('.pt-w'); n = n.offsetParent) y += n.offsetTop; return { top: y, foot: y + e.offsetHeight }; };
      const [name, day, time, big] = ['.pt-name', '.pt-day', '.pt-time', '.pt-big'].map(box); const mine = t.matches('form');
      const aside = mine ? t.querySelector('.pt-time').getBoundingClientRect().right < t.querySelector('.pt-big').getBoundingClientRect().left : time.foot <= big.top + 6; // its letters stand 5 px inside their box
      return [t.querySelector('.pt-day').textContent, t.querySelector('.pt-time').textContent, (mine ? box('input') : day).top - name.foot, t.querySelector('.pt-w').offsetTop + big.foot - t.querySelector('.pt-b').offsetHeight, day.foot <= time.top + 1 && aside];
    }));
    need(days.length === 2 && days.every(([d, t, gap, foot, clear]) => clear && gap >= -1 && foot <= -5 && /^\w{3} \d+ \w{3}$/.test(d) && /^Starts \d+(:\d\d)?[ap]m$/.test(t)), `the night on the tickets: ${JSON.stringify(days)}`);
    // A reload stays at the end; nothing is lost but the words.
    await p.reload();
    await p.locator('.try-end h1').waitFor();
    // Written with real keys. Enter goes from the name to the place, and from the place on.
    await tap('.pt-write textarea');
    await p.keyboard.type(NAME, { delay: 8 });
    await p.keyboard.press('Enter');
    need(await p.evaluate(() => document.activeElement.matches('.pt-write input')), 'Enter doesn’t go on to the place');
    await p.keyboard.type(PLACE, { delay: 8 });
    const cut = await p.evaluate(() => { const t = document.querySelector('.pt-write textarea'); return t.scrollHeight - t.clientHeight; });
    need(cut <= 8, `the name is cut on the blank ticket by ${cut} px`);
    // Their picture: added, borrowed or none.
    const { pic } = DEMOS[demo];
    if (pic === 'lent') await tap('.try-under .tp-link'); else if (pic) await p.locator('.try-under input[type=file]').setInputFiles(`${ROOT}public/${pic}`);
    if (pic) await p.locator(pic.startsWith('logos') ? '.pt-write .pt-logo .pt-art:not([hidden])' : '.pt-write .gig.pt-tall').waitFor();
    need((await p.locator('.try-under .tp-link').isVisible()) === !pic, 'or use one of mine: there with a picture on, or gone without one');
    await looks('3-written');
    if (pic) await tap('.pt-bits input');
    await p.keyboard.press('Enter');
    // One press, and it's theirs: nothing to pay or get again. Their page and their ticket are the real page, in phones; the
    // door is the real door's look and words. A phone shows one at a time.
    const theirs = async (when) => {
      await p.locator('.try-phones iframe.here').nth(3).waitFor({ state: 'attached' });
      need((await h1()).toLowerCase() === DEMOS[demo].yours.toLowerCase(), `${when}: says ${await h1()}`);
      const frame = (n) => p.frameLocator('.try-phones iframe').nth(n);
      const turn = async (n) => { if (SIZES[size].hasTouch && size !== 'laptop') await tap(`.try-tabs button:nth-child(${n + 1})`); };
      const f = frame(0);
      await turn(0);
      await f.locator('#tp-artist', { hasText: NAME }).waitFor();
      const page = await f.locator('body').innerText();
      need(/Quince Rooms/.test(page), `${when}: their place isn’t on their page`);
      need(/FREE/i.test(page) && !/£|sats/.test(page), `${when}: their page has a price`);
      need(!/Bakers|Ravens|Longy|Fickle|Peggy|Ceremony|loaf|Pudding|Perch|Test mint/i.test(page), `${when}: the demo’s words are still on their page`);
      for (const id of ['tp-share', 'tp-cal', 'tp-open']) need(!(await f.locator(`#${id}`).isVisible()), `${when}: #${id} on their page`);
      const pictured = await f.locator('body').evaluate(async () => { const i = [...document.querySelectorAll('.tp-hero img')].find((x) => x.offsetWidth); await i?.decode().catch(() => {}); return i ? [i.currentSrc.slice(0, 15), i.naturalWidth] : []; });
      need(pictured[1] > 100 && (/^(lent)?$/.test(DEMOS[demo].pic) || pictured[0] === 'data:image/jpeg'), `${when}: the picture on their page is ${pictured}`);
      await turn(1);
      await frame(1).locator('#tk-qr-img[src]').waitFor();
      const kept = await frame(1).locator('body').innerText();
      need(/Ticket saved/i.test(kept) && /Add to your wallet/i.test(kept) && /Show at the door/i.test(kept) && kept.toLowerCase().includes(NAME.toLowerCase()), `${when}: their ticket says ${kept.slice(0, 200)}`);
      await turn(2);
      need(/Point at the ticket/.test(await frame(2).locator('body').innerText()), `${when}: no scanner`);
      need(DEMOS[demo].door.test(await frame(3).locator('body').innerText()), `${when}: the door says ${(await frame(3).locator('body').innerText()).slice(0, 80)}`);
      if (when === 'See it') await looks('5-door');
      await turn(0);
    };
    await theirs('See it');
    await looks('4-yours');
    await p.reload();
    await theirs('a reload');
    // Change my ticket keeps them; Start again drops them; so does the demo's own address.
    await tap('.try-links button:first-child');
    need(await p.locator('.pt-write textarea').inputValue() === NAME && await p.locator('.pt-bits input').inputValue() === PLACE, 'Change my ticket lost them');
    need((await p.locator('.pt-write :is(.gig, .pt-logo)').count() > 0) === !!DEMOS[demo].pic, 'Change my ticket lost the picture');
    await looks('6-change');
    await tap('.try-links button:last-child');
    await p.waitForFunction((n) => { const t = document.getElementById('tp-artist')?.textContent; return t && t !== n; }, NAME);
    need(await p.evaluate(() => sessionStorage.length) === 0, 'Start again kept their words');
  } catch (e) { bad(String(e.message || e).split('\n')[0].slice(0, 220)); if (SHOTS) await p.screenshot({ path: `${SHOTS}/${demo}-${size}-${engine}-FAILED.png` }).catch(() => {}); }
  await ctx.close();
}

const started = Date.now();
const stages = Object.fromEntries(await Promise.all(Object.keys(DEMOS).map(async (gig) => {
  const made = await fetch(new URL('/api/stages/judge', SITE), { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: SITE.origin }, body: JSON.stringify({ gig }) }).then((r) => r.json());
  if (!made.stage) { console.log(`✕ no practice stage for ${gig}: ${made.detail || JSON.stringify(made)}`); process.exit(1); }
  return [gig, made.stage];
})));
let walked = 0;
await Promise.all(ENGINES.map(async (engine) => {
  const browser = await playwright[engine].launch({ headless: true, args: engine === 'chromium' ? ['--mute-audio'] : [] });
  // Every demo on a phone and in a laptop's window; Peggy Sue's at every size.
  const jobs = Object.keys(DEMOS).flatMap((d) => (d === 'peggysues' || SHOTS ? Object.keys(SIZES) : ['window', 'phone']).map((s) => [d, s]));
  await Promise.all(Array.from({ length: 4 }, async () => { while (jobs.length) { const [d, s] = jobs.shift(); await walk(browser, engine, d, s, stages[d]); walked += 1; } }));
  await browser.close();
}));
const secs = ((Date.now() - started) / 1000).toFixed(0);
if (problems.length) { console.log(`✕ the demos’ end (${secs} s):`); for (const p of problems) console.log(`  ${p}`); process.exit(1); }
console.log(`✓ the demos to their end, ${walked} walks, ${ENGINES.join(' and ')} (${secs} s)`);
