// Plan gig typed by hand, key by key, in Chrome's engine and Safari's (tp09). Filling boxes by script missed what an artist
// met in Safari: a time that never left the hours, and one half-typed box that stopped everything after it saving. On a
// practice stage of its own, on a running local server; npm run pages runs it last.
//   SITE=http://localhost:8841 node scripts/typing.js        (ENGINES=webkit: one engine)
import net from 'node:net';
import { existsSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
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
  const r = http.request({ host: SITE.hostname, port: SITE.port || 80, agent: false, method, path, headers: { Host: host, Origin: `http://${host}`, 'Content-Type': 'application/json', ...headers } }, (res) => { // a line of its own each time: the server closes an idle one
    let text = '';
    res.on('data', (d) => { text += d; });
    res.on('end', () => { try { ok(JSON.parse(text)); } catch { no(new Error(`${method} ${path}: ${res.statusCode}`)); } });
  });
  r.on('error', no);
  r.end(data ? JSON.stringify(data) : undefined);
});

async function run(engine) {
  const made = await ask(SITE.host, 'POST', '/api/stages/judge', { gig: 'pickle' });
  if (!made.stage) throw new Error(`no practice stage: ${JSON.stringify(made).slice(0, 120)}`);
  const at = new URL(made.url);
  const { key } = await ask(at.host, 'POST', '/api/handoff', { code: at.hash.slice(3) });
  const admin = { 'X-Admin': key };
  const saved = async () => (await ask(at.host, 'GET', '/api/show', null, admin)).show;
  const { artist, page } = await saved();
  await ask(at.host, 'PUT', '/api/admin/show', { ...blank(), artist, page }, admin);

  let bad = 0;
  let n = 0;
  const ok = (what, yes, got) => { n += 1; if (yes) return; bad += 1; console.log(`✕ ${engine} ${what}: ${JSON.stringify(got)}`); };
  const browser = await quiet(playwright[engine].launch({ args: engine === 'chromium' ? [QUICK] : [] }));
  try {
    const p = await browser.newPage({ viewport: { width: 1200, height: 800 }, locale: 'en-GB' });
    p.setDefaultTimeout(8000);
    p.on('pageerror', (e) => ok('no page errors', false, e.message));
    let slow = 0;
    await p.route('**/api/admin/show', async (r) => { const res = await r.fetch(); if (slow) await new Promise((d) => setTimeout(d, slow)); await r.fulfill({ response: res }); });
    await p.goto(`${at.origin}/setup#k=${key}`);
    await p.locator('#plan-head:not([hidden])').waitFor();
    await p.waitForTimeout(500);
    const field = (path) => p.locator(`[data-path="${path}"]`);
    const time = (path) => p.locator(`.clock-in:has(+ [data-path="${path}"])`);
    const type = async (text) => { for (const c of text) { await p.keyboard.press(c); await p.waitForTimeout(30); } };
    const now = async () => { await p.waitForTimeout(1300); return saved(); };
    const retype = async (path, text) => { await field(path).click(); await p.keyboard.press('ControlOrMeta+a'); await type(text); };

    ok('one box each for the date and three times', (await p.locator('.plan-when input:visible').count()) === 4, 'more, or fewer');
    await field('venue').click(); await type('Tales'); await p.keyboard.press('Tab');
    await type('Bath'); await p.keyboard.press('Tab'); await type('BA1'); await p.keyboard.press('Tab');
    await type('21012031');
    await time('doors').click(); await type('1830');
    await time('streams').click(); await type('7');
    await time('lastOrders').click(); await type('12');
    await field('ticket.fiat').click(); await type('30');
    let s = await now();
    ok('a gig typed from nothing saves', [s.venue, s.town, s.date, s.doors, s.streams, s.lastOrders, s.ticket.fiat].join() === 'Tales,Bath,2031-01-21,18:30,19:00,00:00,30', [s.venue, s.town, s.date, s.doors, s.streams, s.lastOrders, s.ticket]);
    const said = await Promise.all(['doors', 'streams', 'lastOrders'].map((k) => time(k).inputValue()));
    ok('the times are said back', said.join() === '6:30pm,7pm,12am', said);

    await time('lastOrders').click(); await type('11pm'); await p.keyboard.press('Tab');
    s = await now(); ok('typing in a filled time replaces it', s.lastOrders === '23:00', s.lastOrders);
    await time('streams').click(); await type('late'); await field('venue').click();
    ok('not a time: back to the last one', (await time('streams').inputValue()) === '7pm', await time('streams').inputValue());
    await retype('ticket.fiat', '12.345'); await retype('town', 'Bristol');
    s = await now(); ok('an odd price stops nothing', s.town === 'Bristol', s.town);

    slow = 1000; // a slow line: what's typed or pressed while a save is on its way stays
    await field('venue').click(); await type('!'); await p.waitForTimeout(900);
    await retype('town', 'Wells'); await field('postcode').click(); await p.locator('#age-row input').check();
    await p.waitForTimeout(3600);
    s = await saved(); ok('typing during a slow save stays', s.town === 'Wells' && s.age === 18 && (await field('town').inputValue()) === 'Wells', [s.town, s.age]);

    // What to expect: only with Free ticket on; 120 letters and no more, on one line; back to paid, it's gone.
    ok('a paid ticket has no What to expect', !(await field('description').isVisible()), 'shown');
    slow = 0;
    await p.locator('#free-on').check(); await field('capacity').click(); await type('40');
    const words = 'Two short talks, then the bar. ';
    await field('description').click(); await type(words); await p.keyboard.press('Enter'); await type('x'.repeat(120));
    ok('it stops at 120 letters, and says so', (await field('description').inputValue()).length === 120 && (await p.locator('#expect-count').innerText()) === '120 of 120', await p.locator('#expect-count').innerText());
    await field('venue').click(); s = await now();
    ok('it saves, on one line', s.description === words + 'x'.repeat(120 - words.length) && s.ticket.free, s.description);
    await p.locator('#free-on').uncheck(); await field('ticket.fiat').click(); await type('5'); await field('venue').click(); s = await now();
    const fan = (await ask(at.host, 'GET', '/api/show')).show;
    ok('paid again: the box goes, and no fan sees the words', !(await field('description').isVisible()) && !s.ticket.free && fan.description === '', [s.ticket, fan.description]);

    // The strip over the page on the day: Today at a meetup, Tonight at a gig, as soon as it's pressed (rh01b).
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
    await ask(at.host, 'PUT', '/api/admin/show', { ...(await saved()), date: today }, admin);
    await p.reload(); await p.locator('#plan-head:not([hidden])').waitFor(); await p.waitForTimeout(800);
    const strip = async (what) => { await p.locator('#plan-head').getByText(what, { exact: true }).click(); await p.waitForTimeout(1800); return p.locator('.gig-stub b').textContent(); };
    const strips = [await strip('Meetup'), await strip('Gig')];
    ok('the strip says Today at a meetup, Tonight at a gig', strips.join() === 'Today,Tonight', strips);

    // Copy ticket link beside Ready (rh01c, Rajesh 24 Dec): it was only under the phone picture, below the bottom of most
    // laptop windows. In sight at every size, the one amber button on the page, and only once the gig's page is worth sharing.
    const was = await saved();
    const whole = { ...was, venue: 'The Fickle Pickle', town: 'Westcliff-on-Sea', meetup: true, doors: '18:00', streams: '19:00', lastOrders: '22:00', capacity: 30, ticket: { ...was.ticket, on: true, free: true }, stream: { ...was.stream, mode: 'off' }, drink: { ...was.drink, mode: 'off' } };
    await ask(at.host, 'PUT', '/api/admin/show', whole, admin);
    await p.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { if (window.noCopy) throw new Error('not allowed'); window.copiedText = t; } } }); });
    await p.reload(); await p.locator('#plan-head:not([hidden])').waitFor(); await p.waitForTimeout(800);
    const top = p.locator('.plan-top').getByRole('button', { name: 'Copy ticket link' });
    for (const [width, height] of [[1280, 700], [860, 700], [412, 915], [375, 667]]) {
      await p.setViewportSize({ width, height }); await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(200);
      const look = await p.evaluate(() => {
        const seen = (e) => e.offsetParent && getComputedStyle(e).visibility !== 'hidden';
        const b = [...document.querySelectorAll('.plan-top button')].find((x) => x.textContent.trim() === 'Copy ticket link');
        const r = b && seen(b) ? b.getBoundingClientRect() : null;
        return { seen: !!r && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth, oneLine: !!r && r.height < 60, amber: [...document.querySelectorAll('.btn.primary')].filter(seen).map((x) => x.textContent.trim()), wide: document.documentElement.scrollWidth > innerWidth };
      });
      ok(`Copy ticket link in sight at ${width} × ${height}, the only amber`, look.seen && look.oneLine && look.amber.join() === 'Copy ticket link' && !look.wide, look);
    }
    await p.setViewportSize({ width: 1200, height: 800 });
    const pressed = async (b) => { await p.evaluate(() => { window.copiedText = ''; }); await b.click(); await p.waitForTimeout(150); return [await p.evaluate(() => window.copiedText), await b.innerText().catch(() => '')]; };
    if (await top.count()) {
      const first = p.locator('.plan-top .btn.primary');
      const width = async () => (await first.boundingBox()).width;
      const before = await width();
      const [link, says] = await pressed(first);
      ok('nothing moves when it says Copied', Math.abs((await width()) - before) < 1, [before, await width()]);
      ok('it copies the ticket page’s own link and says so', /^https?:\/\/[^/]+\/[a-z0-9-]+$/.test(link) && link.replace(/^https?:\/\//, '') === (await p.locator('#share-url').innerText()) && says === 'Copied', [link, says]);
      const [low] = await pressed(p.locator('#copy-ticket'));
      ok('the button under the phone picture still copies the same', low === link, low);
      await p.waitForTimeout(2200);
      await p.evaluate(() => { window.noCopy = true; });
      await first.click(); await p.waitForTimeout(300);
      ok('if the browser won’t copy, the link is shown to copy by hand', (await p.locator('dialog[open]').innerText().catch(() => '')).includes(link.replace(/^https?:\/\//, '')), await p.locator('dialog[open]').count());
      await p.keyboard.press('Escape');
    }
    await ask(at.host, 'PUT', '/api/admin/show', { ...whole, venue: '' }, admin);
    await p.reload(); await p.locator('#plan-head:not([hidden])').waitFor(); await p.waitForTimeout(800);
    ok('no Copy ticket link while something’s still to fill in', /Still to fill in/.test(await p.locator('#ready-box').innerText()) && !(await top.isVisible().catch(() => false)), await p.locator('#ready-box').innerText());
    await ask(at.host, 'PUT', '/api/admin/show', whole, admin);
    await p.reload(); await p.locator('#plan-head:not([hidden])').waitFor(); await p.waitForTimeout(800);

    const off = await ask(at.host, 'POST', '/api/admin/postpone', {}, admin);
    await p.reload(); await p.locator('#plan-head:not([hidden])').waitFor(); await p.waitForTimeout(800);
    ok('nor while it’s postponed: Share the news is the one to press', off.called?.state === 'postponed' && await p.getByRole('button', { name: 'Share the news' }).isVisible() && !(await p.locator('.plan-top .btn.primary').isVisible()), off);
    await ask(at.host, 'POST', '/api/admin/undo-postpone', {}, admin);
    await p.reload(); await p.locator('#plan-head:not([hidden])').waitFor(); await p.waitForTimeout(800);

    // Set up the door phones opens Cellar on that card, in sight; the way back from Stripe opens its own (rh01b).
    const card = async (id) => { const c = p.locator(`#${id}`); await c.locator('.shelf-body').waitFor({ state: 'visible', timeout: 6000 }).catch(() => {}); await p.waitForTimeout(400); return { open: await c.locator('.shelf-body').isVisible(), seen: await c.evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight - 100; }), name: await c.locator('.shelf-name').innerText() }; };
    if (!(await p.locator('#door-on').isChecked())) await p.locator('#door-on').check();
    await now();
    await p.getByRole('link', { name: 'Set up the door phones' }).click();
    await p.waitForURL(/\/cellar/);
    const door = await card('door-card');
    ok('Set up the door phones opens Door phones', door.open && door.seen && door.name === 'Door phones', door);
    // It has jumped to another page: a way back on the card, to the step it came from; never on an ordinary visit.
    const way = p.locator('#door-card').getByRole('link', { name: '← Back to Plan gig' });
    ok('a way back to Plan gig on the card, in sight', (await way.count()) === 1 && await way.evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom < innerHeight; }), await way.count());
    if (await way.count()) {
      await way.click(); await p.waitForURL(/\/setup/); await p.locator('#plan-head:not([hidden])').waitFor(); await p.waitForTimeout(1500);
      const top = await p.locator('.step:has(#door-switch)').evaluate((e) => e.getBoundingClientRect().top);
      ok('it goes back to The door', top > -20 && top < 700, top);
    }
    await p.goto(`${at.origin}/cellar`); await p.locator('#form:not([hidden])').waitFor(); await p.waitForTimeout(1200);
    ok('no way back on an ordinary visit', !(await p.getByText('Back to Plan gig').count()), 'there is one');
    // An invite or a Door pass that can't be made says so right under its button, not only at the page's top (Rajesh, 24 Dec).
    const doorCard = p.locator('#door-card');
    if (!(await doorCard.locator('.shelf-body').isVisible())) await doorCard.locator('.shelf-name').click();
    for (const [what, button, answer] of [['no answer', '#door-pass', (r) => r.abort()], ['a page instead of a pass', '#door-pass', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<p>home</p>' })], ['no answer', '#door-make', (r) => r.abort()]]) {
      await p.route(/\/api\/admin\/crew(\/pass)?$/, (r) => (r.request().method() === 'POST' ? answer(r) : r.continue()));
      await p.locator('#door-name').fill('Sam');
      await p.locator(button).click();
      const under = doorCard.locator('.mod-add + [role=status]');
      await under.waitFor({ timeout: 3000 }).catch(() => {});
      const said = (await under.count()) ? await under.innerText() : '';
      const gap = said ? await under.evaluate((e) => { const r = e.getBoundingClientRect(); return r.bottom <= innerHeight && r.top >= 0; }) : false;
      ok(`${button} with ${what} says so under it, in sight, the name kept`, /^Not made\. /.test(said) && gap && (await p.locator('#door-name').inputValue()) === 'Sam', said || 'nothing');
      await p.unroute(/\/api\/admin\/crew(\/pass)?$/);
    }
    await p.locator('#door-pass').click();
    await p.locator('.door-pass-qr svg').waitFor({ timeout: 6000 }).catch(() => {});
    ok('pressed again, the pass is made and the line goes', (await p.locator('.door-pass-qr svg').count()) === 1 && !(await doorCard.locator('.mod-add + [role=status]').count()), await doorCard.innerText());
    await p.goto(`${at.origin}/api/health`);
    await p.goto(`${at.origin}/cellar#stripe`);
    await p.locator('#form:not([hidden])').waitFor();
    await p.waitForTimeout(1500);
    if (await p.locator('#stripe-card').isVisible()) { const s2 = await card('stripe-card'); ok('the way back from Stripe opens Card payments', s2.open && s2.seen, s2); } // hidden where the server has no Stripe keys
    await p.goto(`${at.origin}/cellar#k=${key}`); await p.reload(); await p.goto(`${at.origin}/api/health`); await p.goto(`${at.origin}/cellar#k=${key}`);
    await p.locator('#form:not([hidden])').waitFor();
    ok('a key never stays in the address', !p.url().includes(key), 'it does');

    // A price put up while the show is on isn't saved, and that's said right under the price, in sight (Rajesh, 24 Dec: the
    // line at the page's foot was never seen). It goes once the price is back.
    const mid = new URL((await ask(SITE.host, 'POST', '/api/stages/judge', { gig: 'frankie' })).url); // a gig with prices, tonight
    const midKey = { 'X-Admin': (await ask(mid.host, 'POST', '/api/handoff', { code: mid.hash.slice(3) })).key };
    await ask(mid.host, 'POST', '/api/admin/stage', { stage: 'on' }, midKey);
    const price = async () => { await p.waitForTimeout(1300); return (await ask(mid.host, 'GET', '/api/show', null, midKey)).show.ticket.fiat; };
    const was30 = await price();
    await p.goto(`${mid.origin}/setup#k=${midKey['X-Admin']}`); await p.locator('#plan-head:not([hidden])').waitFor(); await p.waitForTimeout(800);
    for (const [width, height] of [[1280, 700], [860, 700], [412, 915]]) {
      await p.setViewportSize({ width, height });
      await retype('ticket.fiat', String(was30 + 10)); let is = await price();
      const no = await p.evaluate(() => {
        const e = document.getElementById('price-no'), r = e?.getBoundingClientRect(), box = document.querySelector('[data-path="ticket.fiat"]').getBoundingClientRect();
        return e && { says: e.textContent, under: r.top - box.bottom, seen: r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth };
      });
      ok(`a price put up mid-show: not saved, said under it at ${width} × ${height}`, was30 > 0 && is === was30 && /^Not saved: prices can’t go up/.test(no?.says) && no.under >= 0 && no.under < 40 && no.seen, [was30, is, no]);
      await retype('ticket.fiat', String(was30)); is = await price();
      ok('the price back: saved, and the line goes', is === was30 && !(await p.locator('#price-no').count()), await p.locator('#status').innerText());
    }
  } finally { await browser.close(); }
  console.log(`${bad ? '✕' : '✓'} ${engine}: Plan gig typed by hand, ${n} checks`);
  return bad;
}
const bad = await Promise.all(ENGINES.map((e) => run(e).catch((err) => { console.log(`✕ ${e}: ${err.message.slice(0, 300)}`); return 1; })));
process.exit(bad.some(Boolean) ? 1 : 0);
