// Plan gig typed by hand, key by key, in Chrome's engine and Safari's (tp09). Filling boxes by script missed what an artist
// met in Safari: a time that never left the hours, and one half-typed box that stopped everything after it saving. On a
// practice stage of its own, on a running local server; npm run pages runs it last.
//   SITE=http://localhost:8841 node scripts/typing.js        (ENGINES=webkit: one engine)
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
  const browser = await playwright[engine].launch();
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
  } finally { await browser.close(); }
  console.log(`${bad ? '✕' : '✓'} ${engine}: Plan gig typed by hand, ${n} checks`);
  return bad;
}
const bad = await Promise.all(ENGINES.map((e) => run(e).catch((err) => { console.log(`✕ ${e}: ${err.message.slice(0, 300)}`); return 1; })));
process.exit(bad.some(Boolean) ? 1 : 0);
