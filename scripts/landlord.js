// The NutPub's own sign-in and its three tools (np01), on a running local server: the code and the first passkey, the list, a gig opened
// from it, a comment taken down and put back, a fan made quiet, the stream stopped and put back, each seen from a fan's open page and
// from Show Time; then every main phone's window. One engine to a site, as the code works once:
//   SITE=http://localhost:8841 LANDLORD_CODE=<the server's> ENGINES=webkit node scripts/landlord.js      (SHOTS=<folder>: pictures). No sound.
import http from 'node:http';
import net from 'node:net';
import { existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { quiet } from './quiet.js';
import { passkey } from '../test/landlord-kit.js';

net.setDefaultAutoSelectFamilyAttemptTimeout(3000);
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SITE = new URL(process.env.SITE || 'http://localhost:8787'), CODE = process.env.LANDLORD_CODE || '', engine = process.env.ENGINES || 'webkit';
if (!/^(localhost|127\.0\.0\.1)$/.test(SITE.hostname) || CODE.length < 32) { console.log('✕ localhost only, and the LANDLORD_CODE it was started with'); process.exit(1); }
const dir = [process.env.PLAYWRIGHT, `${ROOT}node_modules/playwright`, `${ROOT}../refueler-share/node_modules/playwright`].filter(Boolean).find((d) => existsSync(`${d}/package.json`));
if (!dir) { console.log('✕ Playwright not found (see scripts/pages.js)'); process.exit(1); }
const playwright = (await import(pathToFileURL(createRequire(`${dir}/`).resolve(dir)).href)).default;
const SHOTS = process.env.SHOTS; if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const began = Date.now(); let good = 0; const bad = [];
const ok = (what, yes, why = '') => { if (yes) good += 1; else { bad.push(what); console.log(`✕ ${what}${why ? `: ${why}` : ''}`); } };
const soon = async (what, is, ms = 9000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await is().catch((e) => e.message); if (v === true) break; await new Promise((r) => setTimeout(r, 120)); } ok(what, v === true, String(v)); };
const PHONES = [[375, 553], [375, 610], [390, 664], [402, 681], [430, 739], [440, 763], [360, 632], [412, 762], [448, 829]], WIDE = [[744, 1026], [850, 700], [1280, 700], [1440, 900]];
const day = (n = 0) => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const ask = (host, method, path, body, h = {}) => new Promise((yes, no) => {
  const r = http.request({ host: SITE.hostname, port: SITE.port || 80, method, path, headers: { Host: host, Origin: `http://${host}`, 'Content-Type': 'application/json', ...h } }, async (res) => { let t = ''; for await (const d of res) t += d; try { yes({ ...JSON.parse(t), status: res.statusCode }); } catch { yes({ status: res.statusCode, text: t }); } });
  r.on('error', no); r.end(body && JSON.stringify(body));
});

const browser = await quiet(playwright[engine].launch(engine === 'chromium' ? { args: ['--mute-audio', '--host-resolver-rules=MAP *.localhost 127.0.0.1, MAP localhost 127.0.0.1'] } : {}));
const oops = [];
const open = async (size = [1280, 760]) => { const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, locale: 'en-GB', reducedMotion: 'reduce' }); const p = await ctx.newPage(); p.setDefaultTimeout(15_000); p.on('pageerror', (e) => { if (!/^ResizeObserver loop/.test(e.message)) oops.push(e.message.slice(0, 160)); }); return p; };
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${engine}-${name}.jpg`, type: 'jpeg', quality: 75 }); };
const text = (p, q) => p.locator(q).first().textContent().then((t) => t.trim());

// A password manager that says yes: what it holds is made in node, so both engines have the same one.
const pocket = []; let closed = false; const asked = { make: 0, use: 0 };
async function manager(p) {
  await p.context().exposeFunction('pocketMake', async ({ challenge, origin, kind }) => { asked.make += 1; if (closed) return null; const k = await passkey({ site: origin, counts: kind === 'cross-platform' }); pocket.push(k); return k.make(challenge); });
  await p.context().exposeFunction('pocketUse', async ({ challenge, ids }) => { asked.use += 1; const k = pocket.findLast((x) => ids.includes(x.id)); return closed || !k ? null : k.use(challenge); });
  await p.context().addInitScript(() => {
    const un = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)).buffer, to = (b) => btoa(String.fromCharCode(...new Uint8Array(b.buffer ?? b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const no = () => { throw new DOMException('closed', 'NotAllowedError'); };
    const create = async ({ publicKey: k }) => { if (k.authenticatorSelection.userVerification !== 'required') throw new Error('not asked to unlock'); const r = (await window.pocketMake({ challenge: to(k.challenge), origin: location.origin, kind: k.authenticatorSelection.authenticatorAttachment })) || no();
      return { id: r.id, response: { getPublicKeyAlgorithm: () => r.alg, getPublicKey: () => un(r.publicKey), clientDataJSON: un(r.clientDataJSON), getAuthenticatorData: () => un(r.authenticatorData) } }; };
    const get = async ({ publicKey: k }) => { if (k.userVerification !== 'required') throw new Error('not asked to unlock'); const r = (await window.pocketUse({ challenge: to(k.challenge), ids: k.allowCredentials.map((x) => to(x.id)) })) || no();
      return { id: r.id, response: { clientDataJSON: un(r.clientDataJSON), authenticatorData: un(r.authenticatorData), signature: un(r.signature) } }; };
    Object.defineProperty(navigator, 'credentials', { configurable: true, value: { create, get } });
  });
}
// A gig on tonight, its film free, on a stage of its own.
async function night() {
  const made = await ask(SITE.host, 'POST', '/api/stages/judge', { gig: 'longy' }); if (!made.url) throw new Error(`no stage: ${JSON.stringify(made).slice(0, 120)}`);
  const host = `${made.stage}.${SITE.host}`, link = new URL(made.url), artist = await open(); await artist.goto(`http://${host}${link.pathname}${link.search}${link.hash}`);
  const key = await (await artist.waitForFunction(() => localStorage.getItem('nutpub-admin'))).jsonValue(), api = (m, path, b) => ask(host, m, path, b, { 'X-Admin': key });
  await api('POST', '/api/admin/stage', { stage: 'doors' }); const was = (await api('GET', '/api/show')).show;
  const it = { ...was, doors: '00:01', streams: '00:02', starts: '', lastOrders: '23:59', comments: true, tipWords: false, stream: { ...was.stream, mode: 'pay', perMinute: 60 }, ticket: { ...was.ticket, on: true, free: false, price: 13_000, fiat: null } };
  for (const [s, date] of [[was, day(5)], [it, day(5)], [it, day()]]) { const put = await api('PUT', '/api/admin/show', { ...s, date }); if (put.status !== 200) throw new Error(`the night: ${put.detail || put.error}`); }
  for (const s of ['open', 'on']) await api('POST', '/api/admin/stage', { stage: s });
  const fan = async () => { const { pass } = await ask(host, 'POST', '/api/pass', {}); return { pass, write: async (words) => { const r = await ask(host, 'POST', '/api/message', { text: words }, { 'X-Pass': pass }); if (!r.id) throw new Error(`not sent: ${r.detail || r.error}`); return r.id; } }; };
  return { host, stage: made.stage, artist, api, fan, path: (await api('GET', '/api/show')).path };
}
const feed = (p) => p.evaluate(() => [...document.querySelectorAll('#feed > li:not(.gone)')].map((li) => li.textContent).join(' | '));

try {
  const me = await open(); await manager(me); const list = `http://${SITE.host}/landlord`;
  // ---- The first passkey.
  await me.goto(list); await me.locator('#first').waitFor(); await shot(me, 'first');
  const code = async (words) => { await me.locator('#code').click(); await me.keyboard.press('ControlOrMeta+a'); await me.keyboard.type(words); await me.locator('#make').click(); };
  await code('x'.repeat(40)); await soon('a wrong code is refused, and says so', async () => /doesn’t work/.test(await text(me, '#first-said'))); ok('and no passkey is made for it', asked.make === 0, `${asked.make}`);
  // Safari can refuse the sheet after a wait: the next press must open it with nothing asked in between.
  let looked = 0; me.on('request', (r) => { if (r.url().endsWith('/landlord/code')) looked += 1; }); closed = true; await code(CODE); await soon('the sheet refused: it asks for the press again', async () => (await text(me, '#first-said')) === 'Press Make my passkey again.'); closed = false;
  await me.locator('#make').click(); await me.locator('#all').waitFor(); ok('and that press waits for nothing', looked === 1, `${looked}`); ok('the code makes the first passkey', pocket.length === 1);
  // ---- The list.
  const gig = await night(); await gig.artist.waitForLoadState('load'); for (let i = 0; i < 5; i += 1) if (await gig.artist.goto(`http://${gig.host}/show`).then(() => true, () => new Promise((r) => setTimeout(r, 400)))) break; const dave = await gig.fan(), eve = await gig.fan();
  await me.reload(); const rows = () => me.locator('#gigs li:visible'), heads = async () => (await me.locator('#gigs h2').allTextContents()).join(' | '), mine = () => me.locator('#gigs details li', { hasText: gig.stage });
  await soon('a practice gig is folded away, however long its film plays', async () => /^Practice · \d+$/.test(await text(me, '#gigs summary')) && (await mine().count()) === 1 && !(await mine().isVisible())); await shot(me, 'list'); const shut = await rows().count();
  ok('Sign out, What you’ve done and Your passkeys are above the gigs', await me.evaluate(() => { const b = (q) => document.querySelector(q).getBoundingClientRect(); return b('#out').bottom <= b('#all h1').top && b('#all h1').bottom <= b('#log').top && b('#log').top === b('#keys').top && b('#keys').bottom <= b('#find').top && b('#find').bottom <= b('#gigs').top; }));
  await me.locator('#gigs summary').click(); ok('one press opens them, and it says what’s on', await mine().isVisible() && /Stream on/.test(await mine().textContent()) && /Chat on/.test(await mine().textContent())); await shot(me, 'list-open'); const all = await rows().count();
  await me.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await me.waitForTimeout(700); ok('looked at again, they stay open', await mine().isVisible()); await me.locator('#gigs summary').click(); ok('and shut again', !(await mine().isVisible()) && all > shut);
  await me.locator('#find').fill(`http://${gig.host}${gig.path}?as=home`); ok('a pasted link finds its gig', await rows().count() === 1 && (await text(me, '#gigs li')).includes(gig.stage));
  await me.locator('#find').fill('nobody of that name'); ok('a name nobody has', /No gig by that name/.test(await text(me, '#gigs'))); await me.locator('#find').fill(''); ok('and folded again', await rows().count() === shut);
  // A list as it could be on a night, said by the server: who goes where.
  const g = (stage, artist, is = {}) => ({ stage, artist, venue: 'The Fickle Pickle', date: day(), practice: false, on: false, stream: false, live: false, chat: false, stopped: false, ...is });
  const on = { on: true, stream: true, chat: true };
  await me.route('**/api/landlord/gigs', (route) => route.fulfill({ json: { gigs: [g('aaaaa1', 'Longy', on), g('aaaaa2', 'Frankie Peroni', { ...on, practice: true, live: true }), g('aaaaa3', 'Longy', { practice: true, stopped: true, on: true, chat: true }), g('aaaaa4', 'Longy'), g('aaaaa5', 'Longy', { ...on, practice: true }), g('aaaaa6', 'Longy', { practice: true })] } }));
  await me.reload(); await soon('on now, stopped, the rest, and practice last', async () => (await heads()) === 'On now | Stopped | The rest' && (await text(me, '#gigs summary')) === 'Practice · 2');
  ok('somebody really streaming on a practice gig is on now', (await me.locator('#gigs ul').first().locator('li').count()) === 2 && /aaaaa2/.test(await me.locator('#gigs ul').first().textContent())); ok('one that was stopped is where it can be put back', /aaaaa3/.test(await me.locator('#gigs ul').nth(1).textContent())); await shot(me, 'list-night');
  await me.unroute('**/api/landlord/gigs'); await me.reload(); await me.locator('#gigs summary').waitFor();
  // ---- The gig.
  const fan = await open([390, 664]); await fan.goto(`http://${gig.host}${gig.path}?as=home&live&new`); await fan.locator('body.ready.watch').waitFor();
  const [vile, fine] = [await dave.write('something vile'), await eve.write('lovely tune')]; ok('two comments', vile && fine);
  await me.locator('#gigs summary').click(); await mine().locator('button').click(); await me.waitForURL((u) => u.host === gig.host); await me.locator('.hs:visible').first().waitFor();
  ok('the way in isn’t left in the address', !me.url().includes('landlord'), me.url()); ok('nothing to write or pay with', await me.evaluate(() => !document.querySelector('.w-say').offsetWidth && !document.querySelector('.cardbox')?.offsetWidth));
  ok('a fan’s page has none of it', await fan.evaluate(() => !document.querySelector('.hs, .hl, .housing'))); await soon('both comments are there', async () => /vile/.test(await feed(me)) && /lovely/.test(await feed(me)) && /vile/.test(await feed(fan))); await shot(me, 'gig');
  const line = (words) => me.locator('#feed > li', { hasText: words }); const act = async (words, press) => { await line(words).click({ position: { x: 5, y: 5 } }); await me.locator('.acts button', { hasText: press }).click(); };
  await me.route('**/api/landlord/messages/**', (r) => r.abort()); await act('something vile', 'Take down'); await soon('no signal: it says so, and the comment stays', async () => (await text(me, '.hd')) === 'No signal. Press again.' && /vile/.test(await feed(me))); await me.unroute('**/api/landlord/messages/**');
  await act('something vile', 'Take down'); await soon('taken down: gone from a fan’s open page', async () => !/vile/.test(await feed(fan))); await soon('counted', async () => (await text(me, '.mr')).includes('1 taken down')); await shot(me, 'down');
  await me.locator('.gone button').click(); await soon('Undo: back on a fan’s open page', async () => /vile/.test(await feed(fan)));
  await act('something vile', 'Take down'); await soon('down again', async () => !/vile/.test(await feed(fan)));
  await soon('Show Time says who did', async () => (await text(gig.artist, '#chat-quiet-text')) === 'The NutPub took a comment down.', 12_000);
  await me.reload(); await me.locator('.hs:visible').first().waitFor(); await me.locator('.mr button').click(); await soon('after a reload it can still be put back', async () => (await text(me, '.hl li')).includes('something vile')); await shot(me, 'done');
  await me.locator('.hl button').click(); await soon('and is', async () => /vile/.test(await feed(fan)));
  await soon('the list of what’s done empties', async () => me.locator('.hl').isHidden());
  await soon('the comment is back for the NutPub too', async () => (await line('something vile').count()) === 1); await act('something vile', 'Quiet'); await soon('quiet: their words go', async () => !/vile/.test(await feed(fan)) && /lovely/.test(await feed(fan))); await dave.write('another one').catch(() => {});
  await soon('Show Time names them', async () => /^The NutPub made guest \w{4} quiet tonight\.$/.test(await text(gig.artist, '#chat-quiet-text')), 12_000); ok('with no Undo of the artist’s for it', await gig.artist.locator('#chat-undo').isHidden());
  // ---- Stop.
  ok('a fan can press Play', await fan.locator('#big-play').isEnabled());
  ok('the logo is where the fans have it', await me.locator('.ov-mark').isVisible()); const now = (t) => me.locator('.hs:visible', { hasText: t }); const words = async () => (await me.locator('.hs:visible').allTextContents()).join(' | ');
  const spot = await now('Stop stream to fans').boundingBox(); const mid = [spot.x + spot.width / 2, spot.y + spot.height / 2];
  await now('Stop stream to fans').click(); ok('Stop asks first, with two answers', (await text(me, '.hq p')) === 'Stop Longy’s stream for every fan?' && (await words()) === 'Yes, stop it | Keep it on', await words()); ok('and hasn’t yet', !(await ask(gig.host, 'GET', '/api/stage')).stopped); await shot(me, 'sure');
  await now('Keep it on').click(); ok('Keep it on: nothing has changed', (await words()) === 'Stop stream to fans' && !(await ask(gig.host, 'GET', '/api/stage')).stopped, await words());
  await me.mouse.dblclick(...mid); await me.waitForTimeout(700); ok('a double press stops nothing', !(await ask(gig.host, 'GET', '/api/stage')).stopped, await words()); if ((await words()) !== 'Stop stream to fans') await now('Keep it on').click();
  await now('Stop stream to fans').focus(); await me.keyboard.press('Enter'); await me.keyboard.press('Enter'); await me.waitForTimeout(500); ok('nor does Enter twice', !(await ask(gig.host, 'GET', '/api/stage')).stopped && (await words()) === 'Stop stream to fans', await words());
  await now('Stop stream to fans').click(); await soon('left alone, the question goes', async () => (await words()) === 'Stop stream to fans', 10_000);
  await now('Stop stream to fans').click(); await now('Yes, stop it').click(); await soon('stopped: one button, the way back', async () => (await words()) === 'Put stream back');
  await soon('a fan reads it, and has no Play and no Live', async () => (await fan.locator('#live-badge').isHidden()) && (await text(fan, '#status')) === 'The stream has stopped.' && (await fan.locator('#big-play').isDisabled()) && !(await fan.locator('#big-play').isVisible())); await shot(fan, 'stopped-fan'); await soon('the same for the NutPub', async () => (await me.locator('#big-play').isHidden()) && (await text(me, '#status')) === 'The stream has stopped.'); await shot(me, 'stopped');
  ok('and isn’t told who', !/nutpub (stopped|took)/i.test(await fan.evaluate(() => document.body.innerText)));
  const fresh = await open([390, 664]); await fresh.goto(`http://${gig.host}${gig.path}?as=home&live&new`); await fresh.locator('body.ready.watch').waitFor(); await soon('somebody who comes now reads the same', async () => (await text(fresh, '#status')) === 'The stream has stopped.' && !(await fresh.locator('#big-play').isVisible())); await fresh.context().close();
  await soon('Show Time says who, and where to write', async () => (await text(gig.artist, '#signal-head')) === 'The NutPub stopped your stream.' && (await text(gig.artist, '#signal-text')) === 'Write to support@refueler.io.', 12_000); await shot(gig.artist, 'showtime');
  const eleven = await eve.write('is it back?').catch((e) => e.message); ok('the chat carries on', Number(eleven) > 0 || /30 seconds|wait/i.test(eleven), eleven);
  await now('Put stream back').click(); await soon('put back: a fan can press Play again', async () => (await fan.locator('#big-play').isEnabled()) && (await text(fan, '#status')) !== 'The stream has stopped.');
  // ---- Every window.
  for (const [w, h] of [...PHONES, ...WIDE]) {
    await me.setViewportSize({ width: w, height: h }); await me.waitForTimeout(150); if (SHOTS && [390, 412, 850].includes(w)) await shot(me, `gig-${w}`);
    const x = await me.evaluate(() => { const box = (q) => { const e = document.querySelector(q); if (!e?.offsetWidth) return null; const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; }; return { over: document.documentElement.scrollWidth - innerWidth, hs: box('.hs:not([hidden])'), top: box('.f-top'), player: box('.player'), row: box('.mr'), feed: box('#feed'), over_: (() => { const s = document.querySelector('.hs:not([hidden])').getBoundingClientRect(); return [...document.querySelectorAll('.w-who > :not(.hs)')].filter((o) => { const r = o.getBoundingClientRect(); return r.width && r.left < s.right - 1 && r.right > s.left + 1 && r.top < s.bottom - 1 && r.bottom > s.top + 1; }).map((o) => o.className || o.id); })() }; });
    const at = `${w}x${h}`; ok(`${at}: no wider than the window`, x.over <= 0, `${x.over}`); ok(`${at}: Stop is under the picture, off it, a thumb high`, x.hs && x.hs.t >= x.player.b && x.hs.r <= w && x.hs.b - x.hs.t >= 44 && x.hs.t < h, JSON.stringify([x.hs, x.player]));
    ok(`${at}: beside the name, over nothing`, !x.over_.length, JSON.stringify([x.hs, x.over_])); ok(`${at}: the row and the comments are in sight`, x.row && x.row.r <= w && x.feed && x.feed.t < h, JSON.stringify([x.row, x.feed]));
  }
  // ---- The question, on every phone and wide window: it fits, over nothing, and a thumb's second tap stops nothing.
  for (const [w, h] of [...PHONES, ...WIDE]) {
    await me.setViewportSize({ width: w, height: h }); await me.waitForTimeout(120); const at = `${w}x${h}`; const b = await now('Stop stream to fans').boundingBox(); await now('Stop stream to fans').click(); if (SHOTS && [360, 390, 850].includes(w)) await shot(me, `sure-${w}`);
    const x = await me.evaluate(([px, py, fl, ft, fr, fb]) => { const r = (e) => e.getBoundingClientRect(); const [q, yes, no] = [document.querySelector('.hq p'), ...document.querySelectorAll('.hq .hs')].map(r); const hit = document.elementFromPoint(px, py); return { wide: document.documentElement.scrollWidth - innerWidth, tall: Math.min(yes.height, no.height), apart: no.left - yes.right, level: Math.abs(yes.top - no.top), under: q.top >= r(document.querySelector('.player')).bottom, bottom: no.bottom <= innerHeight, right: no.right <= innerWidth, hit: hit?.textContent.slice(0, 20), yes: hit === document.querySelector('.hq .sure') || (yes.left < fr && yes.right > fl && yes.top < fb && yes.bottom > ft) }; }, [b.x + b.width / 2, b.y + b.height / 2, b.x + 1, b.y + 1, b.x + b.width - 1, b.y + b.height - 1]);
    ok(`${at}: the question fits, its two buttons side by side`, x.wide <= 0 && x.tall >= 44 && x.apart >= 8 && x.level < 1 && x.under && x.bottom && x.right, JSON.stringify(x)); ok(`${at}: Yes isn’t where the first press was`, !x.yes, JSON.stringify(x)); await now('Keep it on').click();
  }
  for (const [w, h] of [[1280, 760], [390, 664], [844, 340]]) {
    await me.setViewportSize({ width: w, height: h }); await me.waitForTimeout(400); if (!(await me.evaluate(() => document.body.classList.contains('full')))) await me.locator('#full').click(); await me.waitForTimeout(700); // a phone lying down opens that way
    const x = await me.evaluate(() => { const r = document.querySelector('.hs:not([hidden])').getBoundingClientRect(); const e = r.width && document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2); return { full: document.body.classList.contains('full'), hit: !!e && e.classList.contains('hs') }; }); ok(`full screen ${w}x${h}: no Stop to press by a slip`, x.full && !x.hit, JSON.stringify(x));
    await me.locator('#player').hover(); await me.locator('#full').click(); await me.waitForTimeout(500); ok(`${w}x${h}: one press out, and it's there`, await now('Stop stream to fans').isVisible());
  }
  // ---- Back to the list: what's been done, a spare, signing out.
  await me.setViewportSize({ width: 390, height: 664 }); await me.locator('.mr a').click(); await me.locator('#all').waitFor(); await soon('back on the list', async () => (await rows().count()) > 0);
  await me.locator('#log summary').click(); await soon('each press is written down, never the words', async () => { const t = await text(me, '#log-list'); return /Stream put back/.test(t) && /Stream stopped/.test(t) && /Fan made quiet/.test(t) && /Comment taken down/.test(t) && !/vile/.test(t); }); ok('however long, it leaves the gigs near', await me.locator('#log-list').evaluate((e) => e.offsetHeight <= 340)); await shot(me, 'log');
  await me.locator('#keys summary').click(); await me.locator('#key-list li').waitFor(); ok('one of the two open at a time', !(await me.locator('#log').evaluate((d) => d.open))); ok('the only passkey can’t be removed', await me.locator('#key-list button').count() === 0);
  // More than five minutes since a passkey was used: one button, which says so, and only then the two to add.
  let ago = true; me.on('request', (r) => { if (r.url().endsWith('/api/landlord/in') && r.method() === 'POST') ago = false; }); await me.route('**/api/landlord/keys', async (route) => { if (route.request().method() !== 'GET') return route.continue(); const res = await route.fetch(), was = await res.json(); return route.fulfill({ response: res, json: { ...was, freshUntil: ago ? Date.now() - 1 : was.freshUntil } }); });
  const shown = async () => (await me.locator('#keys .two button:visible').allTextContents()).join(' | ');
  await me.locator('#keys summary').click(); await me.locator('#keys summary').click(); await soon('a while after: one button, and it says sign in', async () => (await shown()) === 'Sign in again to change these'); await shot(me, 'keys-later');
  const used = asked.use; await me.locator('#use').click(); await soon('signed in: now they can be added', async () => (await shown()) === 'Add a passkey | Add a security key'); ok('with one sheet', asked.use === used + 1, `${asked.use - used}`);
  await me.locator('#add-key').click(); await soon('a spare is added', async () => (await me.locator('#key-list li').count()) === 2); await soon('and it says so, not as a fault', async () => /^Added\./.test(await text(me, '#keys-said')) && await me.locator('#keys-said.ok').count() === 1); ok('the only security key has no number', /^Security key(Added|This)/.test(await me.locator('#key-list li').nth(1).locator('span').first().textContent()), await me.locator('#key-list li').nth(1).textContent()); await shot(me, 'keys'); await me.unroute('**/api/landlord/keys');
  await me.locator('#out').click(); await me.locator('#in').waitFor(); ok('signed out', await me.locator('#all').isHidden());
  closed = true; await me.locator('#go').click(); await soon('the sheet closed: nothing happens', async () => me.locator('#go').isEnabled()); ok('and still signed out', await me.locator('#all').isHidden()); closed = false;
  await me.locator('#go').click(); await me.locator('#all').waitFor(); ok('signed in with the spare', true);
  const old = await open(); await old.goto(`http://${gig.host}/landlord`); ok('on a stage there’s no such page', new URL(old.url()).pathname === '/', old.url());
  for (const [w, h] of [...PHONES, ...WIDE]) { await me.setViewportSize({ width: w, height: h }); await me.waitForTimeout(60); const over = await me.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok(`the list, ${w}x${h}: no wider than the window`, over <= 0, `${over}`); }
  ok('no page errors', !oops.length, oops.join(' · '));
} catch (e) { bad.push(e.message); console.log(`✕ ${e.stack?.split('\n').slice(0, 4).join('\n') || e}`); } finally { await browser.close(); }
console.log(`${bad.length ? '✕' : '✓'} the NutPub’s own sign-in, ${good} checks${bad.length ? `, ${bad.length} failed` : ''}, ${engine} (${Math.round((Date.now() - began) / 1000)} s)`);
process.exit(bad.length ? 1 : 0);
