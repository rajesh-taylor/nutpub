// The page check (session 74): every page opened in Chrome's engine and Safari's (WebKit) on a running local server, as a
// fan, an artist and a judge would open it, on a laptop and on a phone. It fails on: an error on the page (a script that
// throws, console.error), a file or API answer that doesn't load (402 is a price, not an error), a script loaded twice
// under two addresses (with and without ?v=: it runs twice, as Plan gig did in session 69 with all its tests passing),
// and a page in public/ or a built script in public/js that no page here opens (add it to PAGES below).
// Three judge stages are made once (one per demo gig) and kept in a browser profile of the check's own, so each run
// opens the same stages without filling the stage cap; and an invited artist's stage, the same way. Localhost only: it never opens thenutpub.com.
//   npm run pages                                  (the site at http://localhost:8787)
//   SITE=http://localhost:8838 npm run pages
//   ENGINES=webkit npm run pages                   (or chromium; both by default)
// Playwright isn't one of the NutPub's dependencies: it's taken from PLAYWRIGHT=<its folder>, this repo's node_modules,
// or a copy beside the repo (../refueler-share), with its browsers installed (npx playwright install chromium webkit).
import net from 'node:net';
import { existsSync, readdirSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { invited } from './invited.js';
import { quiet } from './quiet.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const QUICK = '--host-resolver-rules=MAP *.localhost 127.0.0.1, MAP localhost 127.0.0.1'; // this Mac can be slow to answer on its other local address, ::1: Chrome's engine then loses files
net.setDefaultAutoSelectFamilyAttemptTimeout(3000); // and Node gives up on an address after 250 ms
const SITE = new URL(process.env.SITE || 'http://localhost:8787');
const ADMIN = process.env.ADMIN_KEY || 'local-test-only'; // the local server's own (serve script: --var ADMIN_KEY)
const ENGINES = (process.env.ENGINES || 'chromium,webkit').split(',').map((e) => e.trim()).filter(Boolean);
const WAIT = Number(process.env.WAIT || 2500); // ms on each page after it loads: its first questions and timers
const AT_ONCE = 4; // pages open at once per engine
if (!/^(localhost|127\.0\.0\.1)$/.test(SITE.hostname)) { console.log(`✕ localhost only, not ${SITE.host}`); process.exit(1); }

async function playwright() {
  const tries = [process.env.PLAYWRIGHT, `${ROOT}node_modules/playwright`, `${ROOT}../refueler-share/node_modules/playwright`].filter(Boolean);
  for (const dir of tries) {
    if (!existsSync(`${dir}/package.json`)) continue;
    const main = createRequire(`${dir}/`).resolve(dir);
    return (await import(pathToFileURL(main).href)).default;
  }
  console.log('✕ Playwright not found: set PLAYWRIGHT=<its folder> (npm i --no-save playwright, then npx playwright install chromium webkit)');
  process.exit(1);
}

// Every page, where it's opened, and as whom. at: 'site' (thenutpub.com's own pages), 'stage' (a judge stage) or 'invited' (an invited artist's).
// fan: the gig's own address (/longy); key: the artist's setup key in the browser; phone: also at phone size.
const PAGES = [
  { file: 'home.html', at: 'site', path: '/home.html', phone: true }, // 8 Dec: / opens on the three demo gigs again
  { file: 'judge.html', at: 'site', path: '/', phone: true }, // also /demo
  { file: 'kitchen.html', at: 'site', path: '/kitchen' },
  { file: 'agents.html', at: 'site', path: '/agents' },
  { file: 'privacy.html', at: 'site', path: '/privacy', phone: true }, // session 85b: the ticket page's footer
  { file: 'support.html', at: 'site', path: '/support', phone: true },
  { file: 'join.html', at: 'site', path: '/join', phone: true },
  { file: 'landlord.html', at: 'site', path: '/landlord', phone: true }, // the NutPub's own (np01)
  { file: 'join.html', at: 'site', path: '/join#back', phone: true, as: 'Sign in, from a menu' }, // fm01
  { file: 'meetups.html', at: 'site', path: '/meetups', phone: true }, // fm01: Free meetups; what its buttons do is scripts/meetups.js
  { file: 'try.html', at: 'site', path: '/try/bakers', phone: true }, // dg01a: opens this profile's own demo, on to its ticket page
  { file: 'try.html', at: 'site', path: '/try/ravens', phone: true },
  { file: 'try.html', at: 'site', path: '/try/room', phone: true }, // fm01: Longy's £50 night
  { file: 'try.html', at: 'site', path: '/try/vip', phone: true }, // and the after party
  { file: 'try.html', at: 'site', path: '/try/ficklepickle', phone: true }, // dg01b
  { file: 'try.html', at: 'site', path: '/try/frankie', phone: true }, // dg01f: straight to its show page
  { file: 'crew.html', at: 'site', path: '/crew' },
  { file: 'menu.html', at: 'site', path: '/menu' },
  { file: 'status.html', at: 'site', path: '/status.html' },
  { file: 'wallet.html', at: 'site', path: '/wallet.html' },
  { file: 'setup.html', at: 'site', path: '/setup', key: true }, // Rajesh's own Cellar: the invites
  { file: 'stage.html', at: 'stage', path: '/', key: true, phone: true },
  { file: 'stage.html', at: 'stage', path: '/', phone: true, as: 'signed out' }, // session 77: Sign in with your passkey
  { file: 'my-ticket.html', at: 'invited', path: '/my-ticket', key: true, phone: true }, // or01b: where an invite opens
  { file: 'stage.html', at: 'invited', path: '/', key: true, as: 'on to your ticket' },
  { file: 'index.html', at: 'stage', path: 'fan', phone: true },
  { file: 'index.html', at: 'stage', path: 'fan', key: true, as: 'the artist' },
  { file: 'index.html', at: 'stage', path: 'fan', phone: true, cut: 5000, as: 'a fan, no signal for 5 s' }, // se24
  { file: 'index.html', at: 'stage', path: 'fan?new', phone: true, as: 'the new show page' }, // sp01
  { file: 'index.html', at: 'stage', path: 'fan?new&as=home', phone: true, as: 'the new show page, at home' },
  { file: 'index.html', at: 'stage', path: 'fan?new&live', key: true, as: 'the new show page, the artist' },
  { file: 'poster.html', at: 'stage', path: 'fan/poster' },
  { file: 'ticket.html', at: 'stage', path: '/ticket', phone: true }, // session 85: the ticket page (the gig's link before it's live)
  { file: 'ticket.html', at: 'stage', path: '/ticket?as=home', as: 'watch online' },
  { file: 'screen.html', at: 'stage', path: 'fan/screen', key: true },
  { file: 'setup.html', at: 'stage', path: '/cellar', key: true, phone: true },
  { file: 'setup.html', at: 'stage', path: '/keys', key: true, phone: true }, // session 77: Your keys
  { file: 'setup.html', at: 'stage', path: '/setup', key: true },
  { file: 'show.html', at: 'stage', path: '/show', key: true, phone: true },
  { file: 'night-takings.html', at: 'stage', path: '/takings', key: true, phone: true },
  { file: 'mod.html', at: 'stage', path: '/mod' },
  { file: 'door.html', at: 'stage', path: '/door.html', key: true, phone: true }, // wn14a: the door phone, the artist's own
  { file: 'door.html', at: 'stage', path: '/door.html', phone: true, as: 'locked' }, // a door helper's before the passkey
  { file: 'practice.html', at: 'stage', path: '/practice' }, // bt02: on a demo gig's stage it says start from the home page
  { file: 'bar.html', at: 'stage', path: '/bar.html', key: true },
];
const GIGS = ['longy', 'frankie', 'pickle']; // the demo page's three gigs (server/stages.js JUDGE_GIGS)
const LAPTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

// Answers that are part of a page's normal life, not errors.
const fine = (status, url, item) => status === 402 // a price
  || (status === 404 && url.pathname === '/api/admin/crew' && item.at === 'site') // Cellar asks: no crew off a stage
  || (status === 404 && url.pathname === '/api/admin/artists' && item.at === 'stage') // Cellar asks: the invites are Rajesh's only
  || (status === 403 && url.pathname === '/api/mod/chat' && item.as === 'a fan') // the Mod page asks: not a mod yet
  || (status === 404 && url.pathname === '/api/door/practice' && item.file === 'practice.html'); // bt02's practice: a door demo's stage only

// ---- Read, not run: each page's scripts and everything they import, including what loads only on a press. The page
// adds ?v=<deploy> to /x.js and /js/x.js inside its HTML (server/app.js, page()); a script's own imports have none.
// A script reached both ways on one page runs twice there, two copies that don't share what they keep.
const PUB = `${ROOT}public`;
const VERSIONED = /^\/(?:[a-z-]+\.css|(?:js\/)?[a-z-]+\.js)$/; // the same rule as page()
const specifiers = (text) => [...text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*|<script[^>]*\bsrc=)(["'])([^"'`$]+?\.js)\1/g)].map((m) => m[2]);
function staticCheck(problems) {
  const reached = new Set();
  for (const file of readdirSync(PUB).filter((f) => f.endsWith('.html'))) {
    const ways = new Map(); // path → { v: by whom with ?v=, plain: by whom without }
    const seen = new Set();
    const visit = (path, versioned, by) => {
      const w = ways.get(path) || {};
      if (versioned) w.v ??= by; else w.plain ??= by;
      ways.set(path, w);
      reached.add(path);
      if (seen.has(path)) return;
      seen.add(path);
      let text;
      try { text = readFileSync(`${PUB}${path}`, 'utf8'); } catch { problems.push({ line: `public/${file}`, errors: [`${by} imports ${path}: no such file`] }); return; }
      for (const s of specifiers(text)) if (!/^[a-z]+:/i.test(s)) visit(new URL(s, `http://x${path}`).pathname, false, path);
    };
    const html = readFileSync(`${PUB}/${file}`, 'utf8');
    for (const s of specifiers(html)) if (s.startsWith('/')) visit(s, VERSIONED.test(s), `public/${file}`);
    for (const [path, w] of ways) if (w.v && w.plain) problems.push({ line: `public/${file}`, errors: [`${path} runs twice: with ?v= from ${w.v}, without from ${w.plain}`] });
  }
  for (const f of readdirSync(`${PUB}/js`).filter((f) => f.endsWith('.js'))) {
    if (!reached.has(`/js/${f}`)) problems.push({ line: `/js/${f}`, errors: ['no page loads it, on opening or on a press'] });
  }
}

const { chromium, webkit } = await playwright();
const BROWSERS = { chromium, webkit };
const failures = [];
let opened = 0;
const outside = new Set(); // what other people's servers did (a public relay down): said, not failed
const files = new Set(); // public/*.html some line in PAGES opens

// One page: open it, wait, and list what went wrong.
async function check(ctx, engine, origin, item, size, label) {
  const page = await ctx.newPage();
  await page.setViewportSize(size);
  const errors = [];
  // Per document (a frame, until it moves on: the stage's home goes on to Plan gig): address without its query → every
  // query it was asked with. A frame of its own (Show Time's fan page, say) has its own copy of every script.
  const scripts = new Map();
  const twice = (doc) => { for (const [path, qs] of doc) if (qs.size > 1) errors.push(`loaded twice: ${[...qs].map((q) => `${path}${q}`).join(' and ')}`); };
  page.on('pageerror', (e) => {
    const text = String(e.message || e).split('\n')[0];
    if (/^ResizeObserver loop/.test(text)) return; // the browser's own note (Safari says it aloud): a size settled a frame late
    errors.push(`throws: ${text}`);
  });
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const text = m.text();
    if (/^Failed to load resource/.test(text)) return; // the answer itself is judged below
    const ws = /^WebSocket connection to '(wss?:\/\/[^/']+)/.exec(text);
    if (ws && new URL(ws[1]).host !== new URL(origin).host) { outside.add(`${new URL(ws[1]).host} turned the browser away`); return; } // a public relay, not the NutPub
    errors.push(`console: ${text.split('\n')[0].slice(0, 200)}`);
  });
  page.on('request', (r) => {
    if (r.resourceType() === 'document') { if (scripts.has(r.frame())) twice(scripts.get(r.frame())); scripts.set(r.frame(), new Map()); return; }
    if (r.resourceType() !== 'script') return;
    const u = new URL(r.url());
    if (u.origin !== origin) return;
    const frame = scripts.get(r.frame()) || new Map();
    scripts.set(r.frame(), frame);
    const qs = frame.get(u.pathname) || new Set();
    qs.add(u.search);
    frame.set(u.pathname, qs);
  });
  page.on('response', async (r) => {
    const u = new URL(r.url());
    if (r.status() < 400 || fine(r.status(), u, item)) return;
    // The test mint's "already paid or pending" (code 20006): two tabs of one browser finishing the same test top-up at
    // once; the second is told so and the coins are the first's (wn14, reproduced: harmless). Only that code passes.
    if (r.status() === 400 && /\/v1\/mint\/bolt11$/.test(u.pathname) && (await r.json().catch(() => null))?.code === 20006) return;
    errors.push(`${r.status()}: ${u.origin === origin ? u.pathname : u.href}`);
  });
  // No signal (se24): every question to the NutPub refused for the first `cut` ms, as when the pub's Wi-Fi drops.
  let cutUntil = 0;
  if (item.cut) await page.route(`${origin}/api/**`, (r) => (Date.now() < cutUntil ? r.abort('internetdisconnected') : r.continue()));
  page.on('requestfailed', (r) => {
    const why = r.failure()?.errorText || '';
    if (Date.now() < cutUntil + 1000) return; // the cut itself
    if (/ERR_ABORTED|cancelled|Load request cancelled/i.test(why)) return; // left behind when the page moves on
    errors.push(`didn't load (${why}): ${r.url()}`);
  });
  const url = new URL(item.resolved, origin);
  try {
    if (item.cut) cutUntil = Date.now() + item.cut;
    const res = await page.goto(url.href, { waitUntil: item.cut ? 'domcontentloaded' : 'load', timeout: 20000 });
    if (!res || res.status() >= 400) errors.push(`the page: ${res ? res.status() : 'no answer'}`);
    if (item.cut) {
      // Said on screen while it waits; gone, and the page made, once the signal's back (tries at 1, 3, 7 s: 7 s here).
      await page.waitForTimeout(2500);
      if (!(await page.evaluate(() => !document.getElementById('no-signal')?.hidden))) errors.push('no "No signal" while the Wi-Fi was gone');
      await page.waitForTimeout(item.cut + 4000 - 2500);
    }
    await page.waitForTimeout(WAIT);
    if (item.cut) {
      const after = await page.evaluate(() => ({ sign: !document.getElementById('no-signal')?.hidden, made: !!document.body.dataset.stage && document.title !== 'The NutPub', pass: Object.keys(localStorage).some((k) => k.startsWith('nutpub-pass')) }));
      if (after.sign) errors.push('still says "No signal" with the Wi-Fi back');
      if (!after.made || !after.pass) errors.push(`the page didn't start once the Wi-Fi was back (${JSON.stringify(after)})`);
    }
  } catch (e) {
    errors.push(`didn't open: ${String(e.message || e).split('\n')[0]}`);
  }
  for (const doc of scripts.values()) twice(doc);
  const found = [...new Set(errors)]; // before closing: a closed page's unanswered questions aren't the page's fault
  await page.close();
  opened += 1;
  const line = `${engine.padEnd(8)} ${label.padEnd(16)} ${item.resolved}${item.as ? ` (${item.as})` : ''}${size === PHONE ? ' · phone' : ''}`;
  if (found.length) { failures.push({ line, errors: found }); console.log(`✕ ${line}`); for (const e of found) console.log(`    ${e}`); }
  else console.log(`✓ ${line}`);
}

// A few at a time.
async function pool(jobs) {
  const queue = [...jobs];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (queue.length) await queue.shift()(); }));
}

// The local server, asked straight (Node can't find <id>.localhost by name): JSON back.
const ask = (host, path) => new Promise((ok, no) => {
  http.get({ host: SITE.hostname, port: SITE.port || 80, path, headers: { Host: host } }, (res) => {
    let text = '';
    res.on('data', (d) => { text += d; });
    res.on('end', () => { try { ok(JSON.parse(text)); } catch (e) { no(e); } });
  }).on('error', no);
});

// The judge stages this engine's profile already holds, or new ones (the setup key lands in the profile).
async function stagesFor(ctx, profile, engine) {
  const file = `${profile}/stages.json`;
  let kept = {};
  try { kept = JSON.parse(readFileSync(file, 'utf8')); } catch {}
  const page = await ctx.newPage();
  await page.goto(new URL('/demo', SITE).href, { waitUntil: 'load' });
  const ids = Object.values(kept);
  const { open } = await page.evaluate(async (q) => (await fetch(`/api/stages/open?ids=${q}`)).json(), ids.join(','));
  const stages = {};
  const there = await ctx.newPage(); // the stage's own pages; `page` stays on /demo to make stages
  // The stage's setup key still in this profile and still good (WebKit's test browser once dropped a stage's storage).
  const keyOk = async (id) => {
    await there.goto(`${SITE.protocol}//${id}.${SITE.host}/api/health`, { waitUntil: 'load' });
    return there.evaluate(async () => { const k = localStorage.getItem('nutpub-admin'); return !!k && (await fetch('/api/admin/setlist', { headers: { 'X-Admin': k } })).ok; });
  };
  for (const gig of GIGS) {
    let id = open.includes(kept[gig]) ? kept[gig] : null;
    if (id && !(await keyOk(id))) { console.log(`  (${engine}: ${gig}'s stage ${id} lost its key in this profile: a new one)`); id = null; }
    if (!id) {
      const out = await page.evaluate(async (g) => (await fetch('/api/stages/judge', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ gig: g }) })).json(), gig);
      if (!out.url) throw new Error(`no stage for ${gig}: ${JSON.stringify(out)}`);
      id = out.stage;
      await there.goto(out.url, { waitUntil: 'load' }); // the stage keeps its setup key in this profile
      await there.waitForTimeout(1500);
    }
    const origin = `${SITE.protocol}//${id}.${SITE.host}`;
    stages[gig] = { id, origin, path: (await ask(`${id}.${SITE.host}`, '/api/show')).path };
  }
  // An invited artist's stage (or01b): its passkey is made in Chrome's engine, its key kept in this profile as the others' are.
  let mine = kept.invited;
  if (!mine || !(await keyOk(mine).catch(() => false))) {
    const joiner = await quiet(chromium.launch({ args: [QUICK] }));
    try {
      const made = await invited(joiner, SITE, ADMIN);
      mine = made.id;
      await there.goto(`${made.origin}/api/health`, { waitUntil: 'load' });
      await there.evaluate((k) => localStorage.setItem('nutpub-admin', k), made.key);
    } finally { await joiner.close(); }
  }
  stages.invited = { id: mine, origin: `${SITE.protocol}//${mine}.${SITE.host}` };
  await there.close();
  await page.close();
  writeFileSync(file, JSON.stringify(Object.fromEntries(Object.entries(stages).map(([g, s]) => [g, s.id]))));
  return stages;
}

async function run(engine) {
  const profile = `${tmpdir()}/nutpub-pages/${engine}-${SITE.port || 80}`;
  mkdirSync(profile, { recursive: true });
  const ctx = await quiet(BROWSERS[engine].launchPersistentContext(`${profile}/browser`, { headless: true, viewport: LAPTOP, args: engine === 'chromium' ? [QUICK] : [] }));
  try {
    // thenutpub.com's own setup key (Rajesh's Cellar), as the local server has it.
    const first = ctx.pages()[0] || await ctx.newPage();
    await first.goto(new URL('/kitchen', SITE).href, { waitUntil: 'load' });
    await first.evaluate((k) => localStorage.setItem('nutpub-admin', k), ADMIN);
    const stages = await stagesFor(ctx, profile, engine);
    // A fan has no setup key: their lines open in a fresh window of their own; the artist's in the profile with the key.
    const fanBrowser = await quiet(BROWSERS[engine].launch({ headless: true, args: engine === 'chromium' ? [QUICK] : [] }));
    const fan = await fanBrowser.newContext({ viewport: LAPTOP });
    const jobs = [];
    const add = (where, origin, item, label) => {
      files.add(item.file);
      // A cut line gets a fresh window of its own: one phone. Two windows of one fan both filling the test wallet as the
      // signal came back raced at the mint (one claim refused: found session 75, not the cut's doing).
      for (const size of item.phone ? [LAPTOP, PHONE] : [LAPTOP]) jobs.push(async () => {
        const own = item.cut ? await fanBrowser.newContext({ viewport: LAPTOP }) : null;
        try { await check(own || where, engine, origin, item, size, label); } finally { await own?.close(); }
      });
    };
    for (const item of PAGES.filter((p) => p.at === 'site')) add(item.key ? ctx : fan, SITE.origin, { ...item, resolved: item.path }, 'thenutpub.com');
    for (const gig of GIGS) {
      const s = stages[gig];
      for (const item of PAGES.filter((p) => p.at === 'stage')) {
        const resolved = item.path.startsWith('fan') ? item.path.replace('fan', s.path) : item.path;
        add(item.key ? ctx : fan, s.origin, { ...item, resolved, as: item.as || (item.key ? '' : 'a fan') }, `${s.id} ${gig}`);
      }
    }
    for (const item of PAGES.filter((p) => p.at === 'invited')) add(ctx, stages.invited.origin, { ...item, resolved: item.path }, `${stages.invited.id} invited`);
    await pool(jobs);
    await fanBrowser.close();
  } finally {
    await ctx.close();
  }
}

const started = Date.now();
staticCheck(failures);
await Promise.all(ENGINES.map((e) => run(e).catch((err) => { failures.push({ line: `${e}: the run`, errors: [String(err.stack || err).split('\n').slice(0, 3).join(' ')] }); console.log(`✕ ${e}: ${err.message}`); })));

// Every page in public/ opened by some line above (the built scripts: staticCheck).
for (const f of readdirSync(`${ROOT}public`).filter((f) => f.endsWith('.html'))) {
  if (!files.has(f)) failures.push({ line: `public/${f}`, errors: ['no line in PAGES opens it (scripts/pages.js)'] });
}
for (const o of outside) console.log(`  (outside the NutPub: ${o})`);

const secs = ((Date.now() - started) / 1000).toFixed(0);
if (failures.length) {
  console.log(`\n✕ ${failures.length} of ${opened} pages and files failed (${secs} s):`);
  for (const f of failures) console.log(`  ${f.line}\n    ${f.errors.join('\n    ')}`);
  process.exit(1);
}
console.log(`\n✓ ${opened} pages, ${ENGINES.join(' and ')}, no errors (${secs} s)`);
