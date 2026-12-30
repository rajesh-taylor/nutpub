// How long each page takes to come (his, 29 Dec: page loads are timed and kept). The pages an artist, a guest and the door open,
// in Chrome's engine and Safari's, on a line as slow as thenutpub.com's: every answer held back 60 ms. Two times each, the first
// time ever and again: when there's something to read, and when nothing more comes. The better of two goes counts.
// Every run is kept in ~/.nutpub/loads.jsonl, a line each, and said beside what it usually is. It fails on a page over its limit,
// or half as long again as usual; a page that looks slow is timed once more first, as a busy Mac is slow too.
//   npm run loads                                (the site at http://localhost:8787)
//   SITE=http://localhost:8841 npm run loads     (ENGINES=webkit: one engine; ONLY=ticket: pages with that in their name)
//   npm run loads -- https://thenutpub.com       (the front pages as they are for anyone: only read, and kept apart)
import http from 'node:http';
import net from 'node:net';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { quiet } from './quiet.js';

export const FILE = process.env.LOADS_FILE || `${homedir()}/.nutpub/loads.jsonl`;
const QUIET = 700; // nothing new for this long, and what the page is for has come: it's all there
const MOST = 8000;

// there: what the page is for, when it comes on its own after the words. limit, on the slow line (ms): something to read and all
// of it, the first time; then both again; then how long the page is there with nothing on it, the first time and again.
export const PAGES = [
  { name: 'Home', at: 'front', path: '/', limit: [500, 700, 400, 450] },
  { name: 'Join', at: 'front', path: '/join', limit: [500, 700, 400, 450] },
  { name: 'Support', at: 'front', path: '/support', limit: [500, 700, 400, 450] },
  { name: 'Free meetups', at: 'front', path: '/meetups', there: '.four figure:last-child img', limit: [500, 1000, 400, 450, 150, 60] },
  { name: 'Signing in', at: 'soon', path: 'code', there: '#tkt iframe:not(.wait)', limit: [800, 1400, 500, 700, 150, 60] },
  { name: 'The stage’s own address', at: 'soon', path: '/', key: true, there: '#tkt iframe:not(.wait)', limit: [900, 1500, 500, 700, 400, 400] },
  { name: 'Your ticket', at: 'soon', path: '/my-ticket', key: true, there: '#tkt iframe:not(.wait)', limit: [600, 1200, 350, 500, 150, 60] },
  { name: 'What a guest opens', at: 'soon', path: 'gig', phone: true, limit: [800, 1000, 350, 450] },
  { name: 'A guest’s own ticket', at: 'soon', path: 'gig', phone: true, got: true, there: '#tk-qr-img', limit: [900, 1500, 900, 1000] },
  { name: 'Plan gig', at: 'soon', path: '/setup', key: true, limit: [1000, 1500, 400, 1200] },
  { name: 'Cellar', at: 'soon', path: '/cellar', key: true, limit: [1000, 1600, 400, 1300] },
  { name: 'Takings', at: 'soon', path: '/takings', key: true, limit: [700, 1600, 400, 1200] },
  { name: 'Your ticket, on the night', at: 'night', path: '/my-ticket', key: true, there: '#tkt iframe:not(.wait)', limit: [600, 1400, 350, 550, 150, 60] },
  { name: 'Show Time', at: 'night', path: '/show', key: true, limit: [700, 1200, 450, 900] },
  { name: 'The door phone', at: 'night', path: 'door', phone: true, limit: [800, 1100, 450, 600] },
  { name: 'The show', at: 'show', path: 'show', there: 'body.ready', limit: [500, 1300, 350, 700, 60, 60] }, // sp01: the new show page, live
  { name: 'The show, on a phone', at: 'show', path: 'show', phone: true, there: 'body.ready', limit: [500, 1300, 350, 700, 60, 60] },
];

// ---- What's kept, and what's slow. A run is { at, code, engine, line, pages: { name: [words, there, words again, there again, empty, empty again] }, slow: [names] }.
export const readRuns = (text) => text.split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
// What a page usually is: the middle of its last five on the same line, the slow ones left out so slow never becomes usual.
export function usualOf(runs, { name, engine, line }) {
  const was = runs.filter((r) => r.engine === engine && r.line === line && r.pages?.[name] && !r.slow?.includes(name)).slice(-5).map((r) => r.pages[name]);
  return was.length ? [0, 1, 2, 3, 4, 5].map((i) => { const all = was.map((w) => w[i]).filter((x) => x != null).sort((a, b) => a - b); return all.length ? all[Math.floor((all.length - 1) / 2)] : null; }) : null;
}
// Why a page is slow, or ''. Half as long again as usual, and by enough to see.
export function slowOf(ms, limit, usual) {
  const what = ['something to read, the first time', 'all of it, the first time', 'something to read, again', 'all of it, again', 'an empty page before the words, the first time', 'an empty page before the words, again'];
  for (let i = 0; i < 6; i += 1) if (ms[i] != null) {
    if (limit?.[i] != null && ms[i] > limit[i]) return `${what[i]}: ${ms[i]} ms, over its ${limit[i]}`;
    if (usual?.[i] != null && ms[i] > usual[i] * 1.5 && ms[i] > usual[i] + 250) return `${what[i]}: ${ms[i]} ms, usually ${usual[i]}`;
  }
  return '';
}

// ---- The slow line: a door in front of the local site that holds each request back, and knows it by its own address.
export function slowLine(site, hold) {
  const there = Number(site.port || 80); let here = 0;
  const sent = (req) => { const h = { ...req.headers }; for (const k of ['host', 'origin', 'referer']) if (h[k]) h[k] = h[k].replace(`:${here}`, `:${there}`); return h; };
  const server = http.createServer((req, res) => setTimeout(() => {
    const r = http.request({ host: site.hostname, port: there, method: req.method, path: req.url, headers: sent(req) }, (got) => { res.writeHead(got.statusCode, got.headers); got.pipe(res); });
    r.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
    req.pipe(r);
  }, hold));
  server.on('upgrade', (req, socket) => {
    const up = net.connect(there, site.hostname, () => { up.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(sent(req)).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`); up.pipe(socket); socket.pipe(up); });
    for (const s of [up, socket]) s.on('error', () => { up.destroy(); socket.destroy(); });
  });
  return new Promise((ok) => server.listen(0, () => { here = server.address().port; ok({ port: here, close: () => { server.closeAllConnections(); server.close(); } }); }));
}

// In the page, each frame: what there is to read, and the pictures and the phone's page that have come. Digits don't count: a clock is never done.
const watch = (there) => {
  if (top !== self || !/^http/.test(location.protocol)) return; // the empty tab it starts from isn't the page
  let was = null;
  const each = () => {
    const b = document.body;
    if (b) {
      const x = there && document.querySelector(there); const have = !there || !!(x && (x.tagName !== 'IMG' || (x.naturalWidth && x.offsetParent)));
      const now = [have, b.innerText.replace(/\d/g, ''), [...document.images].filter((i) => i.complete && i.naturalWidth && i.offsetParent).length, document.querySelectorAll('iframe:not(.wait)').length].join('|');
      if (now !== was) { was = now; window.changed(!!(document.querySelector('main') || b).innerText.trim(), Date.now(), have); }
    }
    requestAnimationFrame(each);
  };
  each();
};

async function main() {
  const { invited } = await import('./invited.js');
  net.setDefaultAutoSelectFamilyAttemptTimeout(3000);
  const ROOT = fileURLToPath(new URL('..', import.meta.url));
  const SITE = new URL(process.argv[2] || process.env.SITE || 'http://localhost:8787'); const live = SITE.origin === 'https://thenutpub.com';
  if (!live && !/^(localhost|127\.0\.0\.1)$/.test(SITE.hostname)) { console.log(`✕ localhost or thenutpub.com only, not ${SITE.host}`); process.exit(1); }
  const HOLD = live ? 0 : Number(process.env.LINE || 60); const line = live ? 'live' : `${HOLD} ms`;
  const ENGINES = (process.env.ENGINES || 'chromium,webkit').split(',').map((e) => e.trim()).filter(Boolean); const ONLY = (process.env.ONLY || '').toLowerCase();
  const pages = PAGES.filter((p) => (!live || p.at === 'front') && p.name.toLowerCase().includes(ONLY));
  const dir = [process.env.PLAYWRIGHT, `${ROOT}node_modules/playwright`, `${ROOT}../refueler-share/node_modules/playwright`].filter(Boolean).find((d) => existsSync(`${d}/package.json`));
  if (!dir) { console.log('✕ Playwright not found (see scripts/pages.js)'); process.exit(1); }
  const playwright = (await import(pathToFileURL(createRequire(`${dir}/`).resolve(dir)).href)).default;
  const QUICK = ['--host-resolver-rules=MAP *.localhost 127.0.0.1, MAP localhost 127.0.0.1', '--mute-audio'];
  const code = (() => { try { const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); return git('rev-parse', '--short', 'HEAD') + (git('status', '--porcelain') ? '+' : ''); } catch { return ''; } })();
  const runs = existsSync(FILE) ? readRuns(readFileSync(FILE, 'utf8')) : []; const started = Date.now(); let bad = 0; let broke = 0;
  const near = live ? null : await slowLine(SITE, HOLD);
  const day = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
  const ask = (s, method, path, data) => new Promise((ok, no) => {
    const r = http.request({ host: SITE.hostname, port: SITE.port || 80, agent: false, method, path, headers: { Host: new URL(s.origin).host, Origin: s.origin, 'Content-Type': 'application/json', 'X-Admin': s.key } }, (res) => { let t = ''; res.on('data', (d) => { t += d; }); res.on('end', () => { try { ok(JSON.parse(t)); } catch { ok({}); } }); });
    r.on('error', no); r.end(data ? JSON.stringify(data) : undefined);
  });

  async function run(engine) {
    const b = await quiet(playwright[engine].launch({ args: engine === 'chromium' ? QUICK : [] })); let s; let live2; let gig = ''; // live2: a night that's streaming, on a stage of its own: with a ticket out, the first one stays as it is
    if (pages.some((p) => p.at !== 'front')) { // a free night with a picture, weeks away, on a stage of its own
      const joiner = await quiet(playwright.chromium.launch({ args: QUICK }));
      try {
        s = await invited(joiner, SITE, process.env.ADMIN_KEY || 'local-test-only', 'Pudding Lane Bakers');
        await ask(s, 'PUT', '/api/admin/ticket', { kind: 'room', free: true, artist: 'Pudding Lane Bakers', date: day(40), doors: '19:00', streams: '20:00', venue: 'The Burnt Crust', capacity: 40, said: ['who', 'name', 'when', 'price'] });
        const ctx = await joiner.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-GB' }); await ctx.addInitScript((k) => { try { localStorage.setItem('nutpub-admin', k); } catch {} }, s.key);
        const p = await ctx.newPage(); p.setDefaultTimeout(15_000); await p.goto(`${s.origin}/my-ticket`);
        const [f] = await Promise.all([p.waitForEvent('filechooser'), p.locator('[data-pick="pic:photo"]').click()]); await f.setFiles([`${ROOT}public/img/frankie-tall.jpg`, `${ROOT}public/logos/pudding-lane-bakers.png`].find(existsSync));
        await p.locator('#go:not([disabled])').click(); await p.locator('#open').click(); await p.locator('#desk[data-seen]').waitFor();
        gig = (await ask(s, 'GET', '/api/show')).path;
        if (pages.some((x) => x.at === 'show')) {
          live2 = await invited(joiner, SITE, process.env.ADMIN_KEY || 'local-test-only', 'The Bakers Live'); const { show } = await ask(live2, 'GET', '/api/show');
          const put = await ask(live2, 'PUT', '/api/admin/show', { ...show, artist: 'The Bakers Live', venue: 'The Burnt Crust', date: day(0), doors: '00:01', streams: '00:02', stream: { ...show.stream, mode: 'free' }, comments: true }); if (put.error) throw new Error(`the show: ${put.detail || put.error}`);
          for (const stage of ['open', 'on']) await ask(live2, 'POST', '/api/admin/stage', { stage }); live2.gig = (await ask(live2, 'GET', '/api/show')).path;
        }
      } finally { await joiner.close(); }
    }
    const via = (origin) => (near ? origin.replace(/:\d+$/, `:${near.port}`) : origin);
    // One page, the first time and again, in a browser that's never been here.
    const once = async (item) => {
      const origin = via(item.at === 'front' ? SITE.origin : item.at === 'show' ? live2.origin : s.origin); let saw = [];
      const c = await b.newContext({ viewport: item.phone ? { width: 412, height: 762 } : { width: 1280, height: 800 }, locale: 'en-GB' });
      await c.exposeFunction('changed', (...it) => { saw.push(it); }); await c.addInitScript(watch, item.there || '');
      if (item.key) await c.addInitScript((k) => { try { if (location.hostname !== 'localhost') localStorage.setItem('nutpub-admin', k); } catch {} }, s.key);
      const p = await c.newPage(); p.setDefaultTimeout(15_000); const ms = []; const empty = [];
      const to = async (again) => (item.path === 'code' ? `${(await ask(s, 'GET', '/api/admin/setlist')).to === '/my-ticket' ? '/my-ticket?in' : '/'}#h=${(await ask(s, 'POST', '/api/admin/handoff', {})).code}` : item.path === 'gig' ? gig : item.path === 'show' ? `${live2.gig}?new&as=home` : item.path === 'door' ? `/door.html${again ? '' : `#p=${(await ask(s, 'POST', '/api/admin/crew/pass', { name: 'Tom' })).code}`}` : item.path);
      try {
        if (item.got) { await p.goto(origin + gig); await p.locator('#get-free').click(); await p.locator('#tk-qr-img').waitFor(); await p.waitForTimeout(300); }
        for (const again of [false, true]) {
          const url = origin + await to(again); await p.goto('about:blank'); saw = [];
          const from = Date.now(); await p.goto(url, { waitUntil: 'commit' });
          for (;;) { await p.waitForTimeout(50); const last = saw.at(-1)?.[1] || from; if (Date.now() - from > MOST || (saw.some(([w]) => w) && saw.at(-1)[2] && Date.now() - last > QUIET)) break; }
          const words = saw.find(([w]) => w); ms.push(words ? words[1] - from : MOST, saw.at(-1)?.[2] ? saw.at(-1)[1] - from : MOST); // never came: the most there is
          empty.push(words ? words[1] - saw[0][1] : MOST); // painted, and nothing to read yet
        }
      } finally { await c.close(); }
      return item.got ? [null, null, ...ms.slice(2), null, empty[1]] : [...ms, ...empty]; // a ticket got just now is in this browser already
    };
    const best = (all) => [0, 1, 2, 3, 4, 5].map((i) => { const x = all.map((a) => a[i]).filter((v) => v != null); return x.length ? Math.min(...x) : null; });
    const kept = {}; const slow = []; const said = [];
    try {
      await once(pages[0]).catch(() => {}); // the site's awake
      for (const at of ['front', 'soon', 'night', 'show']) {
        const some = pages.filter((x) => x.at === at); if (at === 'night' && some.length) await ask(s, 'PUT', '/api/admin/ticket', { date: day(0) });
        for (const item of some) {
          const usual = usualOf(runs, { name: item.name, engine, line }); const all = [await once(item), await once(item)]; const limit = live ? null : item.limit;
          if (slowOf(best(all), limit, usual)) all.push(await once(item));
          const ms = best(all); const why = slowOf(ms, limit, usual); kept[item.name] = ms; if (why) slow.push(item.name);
          const one = (i) => (ms[i] == null ? '' : `${String(ms[i]).padStart(5)}${usual?.[i] != null ? ` (${usual[i]})` : ''}`).padEnd(14);
          said.push(`${why ? '✕' : '✓'} ${item.name.padEnd(26)}${one(0)}${one(1)}${one(2)}${one(3)}${one(4)}${one(5)}${why ? ` slow: ${why}` : ''}`);
        }
      }
    } finally { await b.close(); }
    bad += slow.length;
    mkdirSync(dirname(FILE), { recursive: true });
    appendFileSync(FILE, `${JSON.stringify({ at: new Date().toISOString(), code, engine, line, pages: kept, ...(slow.length ? { slow } : {}) })}\n`);
    console.log(`\n${engine === 'webkit' ? 'Safari' : 'Chrome'}, ${live ? 'thenutpub.com' : `every answer held ${HOLD} ms`}: ms (and what it usually is)\n  ${''.padEnd(26)}${['read', 'all there', 'again: read', 'all there', 'empty', 'again: empty'].map((x) => x.padEnd(14)).join('')}\n${said.join('\n')}`);
  }
  try { await Promise.all(ENGINES.map((e) => run(e).catch((err) => { broke += 1; console.log(`✕ ${e}: ${String(err.stack || err).split('\n').slice(0, 3).join(' ')}`); }))); } finally { near?.close(); }
  console.log(`\n${broke ? '✕ not all timed' : bad ? `✕ ${bad} slow` : '✓ nothing slow'}: ${pages.length} pages, ${ENGINES.join(' and ')} (${Math.round((Date.now() - started) / 1000)} s). Kept in ${FILE.replace(homedir(), '~')}`);
  process.exit(bad || broke ? 1 : 0);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
