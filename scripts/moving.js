// Moving sats out in real browsers (session ms01a): Chrome's engine and Safari's, with their own storage, their own locks and
// tabs that really close. The rules (client/move/), a real stage and a passkey, and the tests' mint, from test/move-kit.js:
// nothing leaves the laptop, and no page of the site is opened: these files aren't on any yet.
//   npm run moving        ENGINES=webkit: one engine. ONLY='two tabs': one check. TRACE=1: every step.
// Playwright as scripts/pages.js finds it.
import http from 'node:http';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { world, sums, pressOf, LONGY, TO, TO2 } from '../test/move-kit.js';
import { MINT } from '../test/mint-kit.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const dir = [process.env.PLAYWRIGHT, `${ROOT}node_modules/playwright`, `${ROOT}../refueler-share/node_modules/playwright`].filter(Boolean).find((d) => existsSync(`${d}/package.json`));
if (!dir) { console.log('✕ Playwright not found (see scripts/pages.js)'); process.exit(1); }
const playwright = (await import(pathToFileURL(createRequire(`${dir}/`).resolve(dir)).href)).default;

// What the page runs: the rules over the browser's own database, as ms01b's pages will. quick: coins by name, as in move-kit.js.
const PAGE = `
import { IndexedDbRepositories } from '@cashu/coco-indexeddb';
import { initializeCoco } from '@cashu/coco-core';
import { purse } from './client/move/purse.js';
import { moving, walletLock } from './client/move/moving.js';
const byName = { coin: (amount, seed, counter, k) => { const name = seed + ':' + k + ':' + counter; return { B_: 'B' + name, secret: name, proof: (sig) => ({ id: k, amount: sig.amount, secret: name, C: sig.C_ }) }; }, y: (secret) => 'Y' + secret };
const SEED = new Uint8Array(64).fill(7), quick = new URLSearchParams(location.search).has('quick');
const post = async (path, b) => { const r = await fetch(path, { method: 'POST', body: JSON.stringify(b ?? {}) }); return r.json(); };
const repo = new IndexedDbRepositories({ name: 'nutpub-takings' }); await repo.init();
// Closed at its nth step: told to the check, which closes the tab; nothing after it ever runs.
let steps = 0; const dieAt = Number(new URLSearchParams(location.search).get('die')) || 0;
const step = async (name) => { if ((steps += 1) === dieAt) { fetch('/die?' + name).catch(() => {}); await new Promise(() => {}); } };
const all = (o, name) => new Proxy(o, { get: (t, k) => (typeof t[k] === 'function' ? async (...a) => { await step(name + '.' + String(k)); return t[k](...a); } : t[k]) });
const p = purse({ repo: { proofRepository: all(repo.proofRepository, 'coins'), counterRepository: all(repo.counterRepository, 'numbers') }, mintUrl: '${MINT}', seed: async () => (quick ? 'longy' : SEED), ...(quick ? { maker: byName } : {}),
  ask: async (u, o) => { await step('mint'); return fetch(u.replace('${MINT}', '/mint'), o); } });
const say = (path) => async (b) => { await step('stage' + path); return post('/stage' + path, b); };
window.my = moving({ purse: p, test: true, oops: (e) => { window.oops = String(e?.stack || e); }, stage: { look: say('/look'), open: say('/open'), parts: say('/parts'), landed: say('/landed'), over: say('/over') }, press: async (challenge) => post('/press', { challenge }) });
window.lock = walletLock;
window.steps = () => steps;
window.has = async () => ({ ready: (await repo.proofRepository.getAvailableProofs('${MINT}')).map((c) => ({ amount: Number(c.amount.toString()), secret: c.secret })), held: (await repo.proofRepository.getInflightProofs(['${MINT}'])).length, note: localStorage.getItem('nutpub-moving'), owed: localStorage.getItem('nutpub-moving-owed') });
// Today's own wallet, opened as every page opens it, on the same database.
window.coco = async () => { const off = { disabled: true }; const c = await initializeCoco({ repo, seedGetter: async () => SEED, watchers: { mintOperationWatcher: off, proofStateWatcher: off, meltQuoteWatcher: off }, processors: { mintOperationProcessor: off, meltSettlementProcessor: off } }); };
window.ready = true;
`;
const bundle = (await build({ stdin: { contents: PAGE, resolveDir: ROOT, loader: 'js' }, bundle: true, write: false, format: 'esm', target: 'es2022', logLevel: 'error' })).outputFiles[0].text;

// One world, on its own port, so its own storage: the mint, the stage and the page.
async function serve(w) {
  const s = { die: null, hold: null, port: 0 };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost'); let text = ''; for await (const d of req) text += d;
    const send = (status, body, type = 'application/json') => { if (!res.destroyed) { res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(body); } };
    try {
      if (url.pathname === '/') return send(200, '<!doctype html><meta charset="utf-8"><title>moving</title><link rel="icon" href="data:,"><script type="module" src="/page.js"></script>', 'text/html');
      if (url.pathname === '/page.js') return send(200, bundle, 'text/javascript');
      if (url.pathname === '/die') { s.die?.(url.search.slice(1)); return; }
      if (url.pathname === '/press') { w.presses += 1; return send(200, JSON.stringify(await pressOf(LONGY, JSON.parse(text).challenge))); }
      if (url.pathname.startsWith('/mint/')) { const r = await w.mint.fetch(MINT + url.pathname.slice(5), { method: req.method, body: text || undefined }); const body = await r.text(); await s.hold?.(url.pathname); return send(r.status, body); }
      const path = url.pathname.replace('/stage', '').replace(/^\/(look|open)$/, ''), look = url.pathname === '/stage/look';
      const r = await w.call(look ? 'GET' : 'POST', `/api/admin/moving${path}`, look ? undefined : JSON.parse(text));
      return send(200, JSON.stringify(r)); // its own status is in it, as move-kit gives it
    } catch (e) { console.log('  the check itself:', e.message); send(500, '{}'); }
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  s.port = server.address().port; s.close = () => { server.closeAllConnections(); server.close(); };
  return s;
}

const results = [], ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : /./;
const START = 300_000;
async function engineRun(engine) {
  const browser = await playwright[engine].launch(engine === 'chromium' ? { args: ['--host-resolver-rules=MAP localhost 127.0.0.1'] } : {});
  const is = async (name, fn) => { if (!ONLY.test(name)) return; const t = performance.now(); let why = ''; try { why = await fn() || ''; } catch (e) { results.push(false); console.log(`✕ ${engine.padEnd(8)} ${name}: ${String(e.message || e).split('\n').slice(0, 3).join(' ')}`); return; } results.push(true); console.log(`✓ ${engine.padEnd(8)} ${name}${why ? ` (${why})` : ''} ${((performance.now() - t) / 1000).toFixed(1)} s`); };
  // A night: the sats are there under this key, and the browser finds them by itself, as after a passkey.
  const night = async (set = {}, { quick = false } = {}) => {
    const w = world({ quick }); Object.assign(w.mint.set, set); await w.fund(w.browser(), START);
    const s = await serve(w), ctxs = [];
    const phone = async () => { const c = await browser.newContext(); ctxs.push(c); return c; };
    const open = async (ctx, q = '') => { const p = await ctx.newPage(); await p.goto(`http://localhost:${s.port}/?${quick ? 'quick&' : ''}${q}`, { waitUntil: 'commit' }); await p.waitForFunction(() => window.ready, null, { timeout: 15_000 }); return p; };
    const run = async (p, name, ...a) => { const r = await p.evaluate(async ([n, x]) => ({ r: await window.my[n](...x), oops: window.oops }), [name, a]); if (r.oops) throw new Error(r.oops); if (process.env.TRACE) console.log(name, JSON.stringify(r.r)); return r.r; };
    const see = async (p, meanwhile = () => {}) => { let r; for (let i = 0; i < 40; i += 1) { r = await run(p, 'step'); if (['over', 'still'].includes(r.state)) return r; w.time += 5000; await meanwhile(i); } throw new Error(`it never ends: ${JSON.stringify(r)}`); };
    const check = async (p, list) => { const h = await p.evaluate(() => window.has()); return sums(w, { kept: new Map(Object.entries({ 'nutpub-moving': h.note ?? undefined, 'nutpub-moving-owed': h.owed })), repo: { proofRepository: { getAvailableProofs: async () => h.ready, getInflightProofs: async () => Array(h.held) } } }, START, { list }); };
    return { w, m: w.mint, s, phone, open, run, see, check, melts: () => w.mint.asked['/v1/melt/onchain'] || 0, end: async () => { for (const c of ctxs) await c.close().catch(() => {}); s.close(); } };
  };
  const eq = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what}: ${JSON.stringify(a)}, not ${JSON.stringify(b)}`); };

  await Promise.all([
    is('a move, from the address to landed', async () => {
      const n = await night({ ppk: 100, keeps: 0.5, max: 60_000 }), p = await n.open(await n.phone());
      const q = await n.run(p, 'ask', TO, 100_000); eq([q.no, q.payments], [undefined, 2], 'the page'); eq((await n.run(p, 'move', q)).state, 'going', 'pressed');
      const r = await n.see(p); eq([r.state, r.moved], ['over', 100_000], 'landed'); eq(await n.check(p, true), 100_000, 'paid'); await n.end();
    }),
    is('two tabs both press', async () => {
      const n = await night({ ppk: 100 }), c = await n.phone(), a = await n.open(c), b = await n.open(c);
      const qa = await n.run(a, 'ask', TO, 100_000), qb = await n.run(b, 'ask', TO2, 90_000);
      n.s.hold = () => new Promise((ok) => setTimeout(ok, 40)); // a mint on a slow line
      const both = Promise.all([n.run(a, 'move', qa), n.run(b, 'move', qb)]);
      await new Promise((ok) => setTimeout(ok, 250)); const third = await n.open(c), t = await n.run(third, 'step'); eq([t.state, t.here, t.say], ['tab', null, 'Moving in your other tab.'], 'a third tab, meanwhile');
      const rs = await both; n.s.hold = null; eq(rs.map((r) => r.no ?? r.state).sort(), ['going', 'tab'], 'one of them'); eq(n.w.presses, 1, 'one press');
      const [x, y] = await Promise.all([n.see(a), n.see(b)]); const out = rs[0].no ? 90_000 : 100_000;
      eq(await n.check(a, true), out, 'paid once'); eq(n.melts(), 1, 'asked once'); eq((await n.run(a, 'step')).here, (await n.run(b, 'step')).here, 'the same figure'); void x; void y; await n.end();
    }),
    is('the tab that’s moving them closes; the other carries on', async () => {
      const n = await night({ ppk: 100, max: 60_000 }), c = await n.phone(), a = await n.open(c), b = await n.open(c);
      const q = await n.run(a, 'ask', TO, 100_000); let closed;
      n.s.hold = async (path) => { if (path.endsWith('/v1/melt/onchain') && !closed) { closed = a.close(); await closed; } }; // the mint has it, and the answer has nobody to go to
      n.run(a, 'move', q).catch(() => {}); while (!closed) await new Promise((ok) => setTimeout(ok, 20)); await closed; n.s.hold = null;
      const r = await n.see(b); eq([r.state, r.moved], ['over', 100_000], 'the other tab'); eq(await n.check(b, true), 100_000, 'paid once'); eq(new Set(n.m.paid.map((x) => x.q)).size, 2, 'two payments'); await n.end();
    }),
    is('two phones with one key both press', async () => {
      const n = await night({ ppk: 100, pays: 'held' }), a = await n.open(await n.phone()), b = await n.open(await n.phone());
      const [qa, qb] = [await n.run(a, 'ask', TO, 100_000), await n.run(b, 'ask', TO, 100_000)];
      const rs = await Promise.all([n.run(a, 'move', qa), n.run(b, 'move', qb)]); eq(rs.map((r) => r.no ?? r.state).sort(), ['going', 'phone'], 'one of them');
      const other = rs[0].no ? a : b, w = await n.run(other, 'step'); eq([w.state, w.here], ['phone', null], 'the other watches'); n.m.mine();
      await n.see(rs[0].no ? b : a); const r = await n.see(other); eq(r.here, START - 100_000 - n.m.taken, 'its figure'); eq(n.melts(), 1, 'asked once');
      eq(await n.check(a, true), 100_000, 'one phone'); eq(await n.check(b, 'sats'), 100_000, 'the other'); await n.end();
    }),
    is('wiped while they’re on their way; the passkey brings it back', async () => {
      const n = await night({ ppk: 100, pays: 'held', keeps: 0.4 }), a = await n.open(await n.phone());
      await n.run(a, 'move', await n.run(a, 'ask', TO, 100_000)); await a.context().close();
      const b = await n.open(await n.phone()), w = await n.run(b, 'step'); eq([w.state, w.going, w.here], ['phone', 100_000, null], 'still there'); n.m.mine();
      const r = await n.see(b); eq([r.state, r.moved], ['over', 100_000], 'landed'); eq(n.melts(), 1, 'never sent again'); eq(await n.check(b, 'sats'), 100_000, 'paid once'); await n.end();
    }),
    is('today’s wallet opened again and again in another tab lets go of nothing', async () => {
      const n = await night({ ppk: 100, pays: 'held', max: 60_000 }), c = await n.phone(), a = await n.open(c), b = await n.open(c);
      const q = await n.run(a, 'ask', TO, 200_000); n.s.hold = () => b.evaluate(() => window.coco()).catch(() => {});
      eq((await n.run(a, 'move', q)).going, 200_000, 'on their way'); n.s.hold = null; await b.evaluate(() => window.coco()); eq((await a.evaluate(() => window.has())).held > 0, true, 'still held');
      n.m.mine(); eq((await n.see(a)).moved, 200_000, 'landed'); eq(await n.check(a, true), 200_000, 'paid once'); await n.end();
    }),
  ]);
  // Closed at every step it takes, storage and all, and opened again. Quick coins; the storage, the tab and the lock are real.
  await is('the tab closed at every step, and opened again', async () => {
    const one = async (at, later) => {
      const n = await night({ ppk: 100, keeps: 0.5, max: 200_000 }, { quick: true }), c = await n.phone(), spare = await c.newPage(); // one tab stays, or Playwright's Safari forgets the database
      await spare.goto(`http://localhost:${n.s.port}/page.js`);
      try {
        const p = await n.open(c, at ? `die=${at}` : ''); let name = ''; const died = new Promise((ok) => { n.s.die = async (x) => { name = x; await p.close(); ok(null); }; });
        const whole = (async () => { const q = await n.run(p, 'ask', TO, 250_000); const r = await n.run(p, 'move', q); if (!r.no) await n.see(p); return p.evaluate(() => window.steps()); })().catch((e) => { if (at) return new Promise(() => {}); throw e; });
        const steps = await Promise.race([whole, died]); if (steps) return steps;
        n.w.time += later; const again = await n.open(c), r = await n.see(again);
        const out = await n.check(again, true).catch((e) => { throw new Error(`closed at ${at} (${name}), ${later / 1000} s: ${e.message.split('\n')[0]}`); }); if (r.here !== START - out - n.m.taken) throw new Error(`closed at ${at} (${name}): the figure is ${r.here}`);
        if (later < 60_000 && out && out !== 250_000) throw new Error(`closed at ${at}: ${out} of them`);
        return out;
      } finally { await n.end(); }
    };
    const n = await one(0), all = []; for (let at = 1; at <= n; at += 1) all.push([at, at % 3 ? 1000 : 180_000]);
    const seen = { none: 0, all: 0, some: 0 }, q = [...all];
    await Promise.all(Array.from({ length: 4 }, async () => { while (q.length) { const out = await one(...q.shift()); seen[out === 0 ? 'none' : out === 250_000 || out > 250_000 ? 'all' : 'some'] += 1; } }));
    return `${n} steps: ${seen.none} nothing gone, ${seen.all + seen.some} seen through`;
  });
  await browser.close();
}
const t = performance.now();
await Promise.all((process.env.ENGINES || 'chromium,webkit').split(',').map((e) => engineRun(e).catch((x) => { results.push(false); console.log(`✕ ${e}: ${x.message}`); })));
console.log(`${results.filter(Boolean).length} of ${results.length} in ${Math.round((performance.now() - t) / 1000)} s`);
process.exit(results.every(Boolean) && results.length ? 0 : 1);
