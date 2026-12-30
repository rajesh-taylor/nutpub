// When things fail at the door (session wn14e-a): the door page and a fan's ticket page in Chrome's engine and Safari's, on
// a running local server, with the site answering errors, not answering, and no signal at all; each page closed and opened
// again like that; and finishing at the door (rh01b). Real practice tickets on a demo's door stage, read by the page itself (a ticket's QR is a link it takes).
//   SITE=http://localhost:8841 npm run no-signal        (ENGINES=webkit: one engine)
// Playwright as scripts/pages.js finds it. Localhost only.
import net from 'node:net';
import { existsSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ticketFrom, unblind, doorProof, readProof } from '../server/blind.js';
import { proofIn } from '../server/doorqr.js';
import { stepAt } from '../server/totp.js';
import { quiet } from './quiet.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const QUICK = '--host-resolver-rules=MAP *.localhost 127.0.0.1, MAP localhost 127.0.0.1'; // this Mac can be slow to answer on its other local address, ::1: Chrome's engine then loses files
net.setDefaultAutoSelectFamilyAttemptTimeout(3000); // and Node gives up on an address after 250 ms
const SITE = new URL(process.env.SITE || 'http://localhost:8787');
if (!/^(localhost|127\.0\.0\.1)$/.test(SITE.hostname)) { console.log(`✕ localhost only, not ${SITE.host}`); process.exit(1); }
const dir = [process.env.PLAYWRIGHT, `${ROOT}node_modules/playwright`, `${ROOT}../refueler-share/node_modules/playwright`].filter(Boolean).find((d) => existsSync(`${d}/package.json`));
if (!dir) { console.log('✕ Playwright not found (see scripts/pages.js)'); process.exit(1); }
const playwright = (await import(pathToFileURL(createRequire(`${dir}/`).resolve(dir)).href)).default;

// The local server asked straight (Node can't find <id>.localhost by name).
const ask = (host, method, path, data, headers = {}) => new Promise((ok, no) => {
  const r = http.request({ host: SITE.hostname, port: SITE.port || 80, method, path, headers: { Host: host, Origin: `http://${host}`, 'Content-Type': 'application/json', ...headers } }, (res) => {
    let text = '';
    res.on('data', (d) => { text += d; });
    res.on('end', () => { try { ok(JSON.parse(text)); } catch { no(new Error(`${path}: ${res.statusCode} ${text.slice(0, 120)}`)); } });
  });
  r.on('error', no);
  r.end(data ? JSON.stringify(data) : undefined);
});
const judge = async (gig) => { const r = await ask(SITE.host, 'POST', '/api/stages/judge', { gig }); if (!r.stage) throw new Error(JSON.stringify(r)); return `${r.stage}.${SITE.host}`; };

const doorHost = await judge('door');
const { pass, pub } = await ask(doorHost, 'GET', '/api/door/practice');
const START = 'Start scanning tickets';
async function practiceTicket() {
  const t = await ticketFrom(crypto.getRandomValues(new Uint8Array(32)));
  const { sig } = await ask(doorHost, 'POST', '/api/door/practice', { B_: t.B_ });
  const C = unblind(t, sig, pub);
  return (ahead = 0) => doorProof(t, C, stepAt(Date.now() + ahead));
}

const results = [];
// The local server restarts with a new page address (?v=) at each deploy: an old kept page is made by hand below.
const note = (engine, name, ok, why = '') => { results.push({ ok }); console.log(`${ok ? '✓' : '✕'} ${engine.padEnd(8)} ${name}${ok ? '' : `: ${why}`}`); };
const PHONE = { viewport: { width: 412, height: 915 } };
const word = (page) => page.locator('.ans .word').textContent({ timeout: 12_000 });
// ahead: the page's clock was put on by the check.
const show = async (page, qr, ahead = 0) => { await page.evaluate((p) => { location.hash = `b=${p}`; }, qr(ahead)); const w = await word(page); await page.locator('.ans').click(); return w; };

const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : /./; // ONLY='old kept': one check
async function engineRun(engine) {
  const browser = await quiet(playwright[engine].launch(engine === 'chromium' ? { args: [QUICK] } : {}));
  const is = async (name, fn) => { if (!ONLY.test(name)) return; try { const why = await fn(); note(engine, name, !why, why); } catch (e) { note(engine, name, false, String(e.message || e).split('\n')[0]); } };
  const door = `http://${doorHost}/door.html`;
  const open = async (ctx) => {
    const page = await ctx.newPage();
    await page.goto(`${door}#k=${pass}`, { waitUntil: 'load' });
    await page.getByRole('button', { name: 'Start scanning tickets' }).click();
    await page.locator('.cnt').waitFor();
    return page;
  };
  // Asked again and again from here: waitForFunction takes an async answer for a yes before it's in.
  const until = async (page, fn, arg, ms = 15_000) => { for (const end = Date.now() + ms; ;) { if (await page.evaluate(fn, arg)) return; if (Date.now() > end) throw new Error(`never came: ${String(fn).slice(0, 90)}`); await new Promise((ok) => setTimeout(ok, 100)); } };
  const kept = (page, name) => until(page, async (n) => { for (const k of await caches.keys()) if (k.startsWith(`np-${n}-`) && (await (await caches.open(k)).keys()).some((r) => /^\/(ticket|door\.html)$/.test(new URL(r.url).pathname))) return !!(await navigator.serviceWorker.getRegistrations())[0]?.active; return false; }, name);
  // Closed, and opened again with the network gone: another page of the same phone stays open and holds
  // the saved pages, or Playwright's throwaway Safari loses them with the last page that used them (a phone keeps them on disk).
  const reopen = async (ctx, page, url) => { const spare = await ctx.newPage(); await spare.goto(new URL('/privacy', url).href); await spare.evaluate(async () => { window.held = await Promise.all((await caches.keys()).map((k) => caches.open(k).then(async (c) => [c, await c.keys()]))); }); await page.close(); await ctx.setOffline(true); const again = await ctx.newPage(); await again.goto(url, { waitUntil: 'load' }); return again; };
  const count = async (page) => Number(await page.locator('.cnt b').first().textContent());
  // ☰ › Finish ticket scanning › Yes, finish (Just me, if the door's open), to the last screen; what it says there.
  const sheet = (page, text) => page.locator('.sheet button', { hasText: text });
  const finish = async (page) => { await page.locator('button[aria-label="Menu"]').click(); await sheet(page, 'Finish ticket scanning').click(); await sheet(page, 'Yes, finish').or(sheet(page, 'Just me')).dblclick(); await page.locator('.dkf.done').waitFor({ timeout: 10_000 }); return page.locator('.dkf.done').innerText(); };
  // Everything a page can keep on a phone, but the site's own list of gigs.
  const leftOn = (page) => page.evaluate(async () => [...Object.keys(localStorage), ...Object.keys(sessionStorage), ...(await caches.keys()), ...(await navigator.serviceWorker.getRegistrations()).map((r) => r.scope)].filter((k) => !/gig/.test(k)));
  // A Door pass's phone on this stage, its door open.
  const passPhone = async (ctx, { host, admin }) => { ctx.setDefaultTimeout(12_000); const page = await ctx.newPage(); await page.clock.install(); const p = await ask(host, 'POST', '/api/admin/crew/pass', { name: 'Jo' }, admin); await page.goto(`http://${host}/door.html#p=${p.code}`, { waitUntil: 'load' }); await page.locator('.cnt').waitFor({ timeout: 10_000 }); return page; };

  await is('the site answering errors: a ticket is let in, and counted once when it’s back', async () => {
    const ctx = await browser.newContext(PHONE);
    const page = await open(ctx);
    const was = await count(page);
    await ctx.route('**/api/**', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"server_error"}' }));
    const said = await show(page, await practiceTicket().catch((e) => { throw e; }));
    if (said !== 'COME IN') return `the door said ${said}`;
    await ctx.unroute('**/api/**');
    await page.waitForFunction(() => document.querySelector('.band.cream').hidden, null, { timeout: 15_000 });
    const now = await count(page);
    await ctx.close();
    return now === was + 1 ? '' : `${was} inside, then ${now}`;
  });

  await is('the door page closed, then opened again with no signal, still lets people in', async () => {
    const ctx = await browser.newContext(PHONE);
    const page = await open(ctx);
    await kept(page, 'door');
    const t = await practiceTicket();
    const again = await reopen(ctx, page, door);
    await again.getByRole('button', { name: START }).click();
    const said = await show(again, t);
    await ctx.close();
    return said === 'COME IN' ? '' : `the door said ${said}`;
  });

  await is('a fan’s ticket page closed, then opened again with no signal, shows the door QR', async () => {
    const { host } = await freeStage();
    const ctx = await browser.newContext({ ...PHONE, deviceScaleFactor: 3 }); // a phone's sharp screen: the QR read from a picture of it
    const page = await ctx.newPage();
    await page.goto(`http://${host}/ticket`, { waitUntil: 'load' });
    await page.locator('#get-free').click();
    await page.locator('#tk-qr-img[src^="data:"]').waitFor({ timeout: 10_000 });
    await kept(page, 'ticket');
    await ctx.addInitScript(() => { const was = Date.now; Date.now = () => was() + 4 * 60_000; }); // opened again 4 minutes later
    const again = await reopen(ctx, page, `http://${host}/ticket`);
    await again.locator('#tk-qr-img[src^="data:"]').waitFor({ timeout: 10_000 });
    await again.waitForTimeout(1500);
    const step = await qrStep(again); const want = stepAt(Date.now() + 4 * 60_000); // now, not after the rest: on a busy Mac that was 10 seconds late
    const says = await again.locator('#tk-note').textContent();
    const top = await again.locator('#no-signal').isVisible();
    // After the night: the page opens once more, then nothing of it is kept.
    await ctx.setOffline(false);
    await again.evaluate(() => { const was = Date.now; Date.now = () => was() + 3 * 86_400_000; });
    await again.close();
    const later = await ctx.newPage();
    await later.addInitScript(() => { const was = Date.now; Date.now = () => was() + 3 * 86_400_000; });
    await later.goto(`http://${host}/ticket`, { waitUntil: 'load' });
    await until(later, async () => !(await caches.keys()).length && !(await navigator.serviceWorker.getRegistrations()).length && localStorage.getItem('nutpub-ticket-me') === null);
    await ctx.close();
    return Math.abs(step - want) > 1 ? `its QR is for ${(want - step) * 10} seconds ago: the door says Try again` : !/your ticket still works/.test(says) ? `under the QR it says “${says}”` : top ? 'the line is at the top too' : '';
  });

  // ---- A real helper: their own passkey, made by the artist's invite (Chrome's engine has a pretend password manager; Safari's has none).
  if (engine === 'chromium') await is('a helper’s phone left 11 minutes with no signal opens again with the same passkey, and another passkey doesn’t open it', async () => {
    const { host, admin } = await freeStage();
    const ctx = await browser.newContext(PHONE);
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    const manager = async () => (await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } })).authenticatorId;
    const first = await manager();
    const inv = await ask(host, 'POST', '/api/admin/crew', { role: 'door', name: 'Sam' }, admin);
    await page.clock.install();
    await page.goto(`http://${DEV}/crew#i=${inv.stage}.${inv.code}`, { waitUntil: 'load' });
    await page.locator('#inv-make').click();
    await page.waitForURL(/door\.html/, { timeout: 15_000 });
    await page.locator('.cnt').waitFor({ timeout: 15_000 });
    const ticket = await freeTicket(host);
    await ctx.setOffline(true);
    const one = await show(page, ticket);
    await page.clock.fastForward(11 * 60_000);
    const start = page.getByRole('button', { name: START });
    await start.waitFor({ timeout: 5000 });
    const waiting = await page.locator('#said').textContent();
    await start.click();
    await page.locator('.cnt').waitFor({ timeout: 8000 });
    const here = await count(page);
    await ctx.setOffline(false);
    await page.clock.fastForward(11_000);
    await page.waitForFunction(() => document.querySelector('.band.cream')?.hidden, null, { timeout: 15_000 });
    const site = await ask(host, 'GET', '/api/admin/door', null, admin);
    // Somebody else's password manager, with no signal.
    await page.clock.fastForward(11 * 60_000);
    await start.waitFor({ timeout: 5000 });
    const { credentials: [own] } = await cdp.send('WebAuthn.getCredentials', { authenticatorId: first });
    await cdp.send('WebAuthn.clearCredentials', { authenticatorId: first });
    const bad = await page.evaluate(async () => { const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']); return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey('pkcs8', k.privateKey)))); });
    await cdp.send('WebAuthn.addCredential', { authenticatorId: first, credential: { ...own, privateKey: bad } }); // the same name, another key
    await ctx.setOffline(true);
    await start.click();
    await page.waitForTimeout(1500);
    const opened = await page.locator('.cnt').count();
    await ctx.close();
    return one !== 'COME IN' ? `it said ${one}` : !/1 to send/.test(waiting) ? `locked, it says “${waiting}”` : here !== 1 || site.inside !== 1 ? `${here} here, ${site.inside} on the site` : opened ? 'another key opened it' : '';
  });

  await is('a Door pass for tonight: the QR opens the door, 11 minutes with no signal don’t lock it, and End stops it with nothing left behind and nothing to press', async () => {
    const { host, admin } = await freeStage();
    const ctx = await browser.newContext(PHONE);
    const page = await ctx.newPage();
    await page.clock.install();
    const p = await ask(host, 'POST', '/api/admin/crew/pass', { name: 'Jo' }, admin);
    await page.goto(`http://${host}/door.html#p=${p.code}`, { waitUntil: 'load' });
    await page.locator('.cnt').waitFor({ timeout: 10_000 });
    const second = await ctx.browser().newContext(PHONE);
    const other = await second.newPage();
    await other.goto(`http://${host}/door.html#p=${p.code}`, { waitUntil: 'load' });
    await other.getByText('That pass has run out').waitFor({ timeout: 8000 });
    const dead = await other.locator('button').count();
    await second.close();
    const before = await freeTicket(host);
    await ctx.setOffline(true);
    await page.clock.fastForward(11 * 60_000);
    const one = await show(page, before, 11 * 60_000);
    await page.locator('button[aria-label="Menu"]').click();
    const menu = await page.locator('.sheet').textContent();
    await page.locator('.sheet button', { hasText: 'Close' }).last().click();
    await ask(host, 'DELETE', `/api/admin/crew/${p.id}`, null, admin);
    await ctx.setOffline(false);
    await page.clock.fastForward(11_000);
    await page.getByText('off the door now').waitFor({ timeout: 25_000 });
    const deadToo = await page.locator('button').count();
    const left = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('nutpub-door')));
    const site = await ask(host, 'GET', '/api/admin/door', null, admin);
    await ctx.close();
    // Playwright's clock runs ahead of the server's, so this ticket's own time is after the end: flagged, never hidden.
    return one !== 'COME IN' ? `it said ${one}` : /Lock now/.test(menu) ? 'Lock now is offered' : dead || deadToo ? `a button that does nothing: ${dead} on a pass that has run out, ${deadToo} on one that was ended` : left.length ? `left behind: ${left}` : site.came + site.flags.length !== 1 ? JSON.stringify(site) : '';
  });

  // ---- Finishing (rh01b, Rajesh's solo run on 24 Dec): the end of one helper's shift, never of the gig.
  await is('the last screen has the count and no dead button, stays put, and nothing is kept', async () => {
    const stage = await freeStage();
    const ctx = await browser.newContext(PHONE);
    const page = await passPhone(ctx, stage);
    for (let i = 0; i < 2; i++) if (await show(page, await freeTicket(stage.host)) !== 'COME IN') return 'a ticket wasn’t let in';
    await page.getByRole('button', { name: 'One person out' }).click(); // two came in, one is inside: it says 2
    const says = await finish(page);
    const buttons = await page.locator('button').count();
    const left = await leftOn(page);
    await page.evaluate((h) => { location.hash = h; }, `b=${(await freeTicket(stage.host))()}`); // a ticket opened here by the camera app
    await page.clock.fastForward(11 * 60_000);
    await page.waitForTimeout(800);
    const still = await page.locator('.dkf.done').count() && !(await page.locator('.ans').count());
    const site = await ask(stage.host, 'GET', '/api/admin/door', null, stage.admin);
    const { stage: goesOn } = await ask(stage.host, 'GET', '/api/stage');
    await ctx.close();
    return !/SCANNING\s+FINISHED\s+2\s*came in\s+Thanks for helping\.\s+This page can be closed now\./.test(says) ? `it says ${JSON.stringify(says)}` : buttons ? `${buttons} buttons` : left.length ? `left: ${left.join(', ')}` : !still ? 'it went back to another screen' : site.came !== 2 || site.inside !== 1 ? `${site.came} came in, ${site.inside} inside on the site` : goesOn === 'closed' ? 'the gig was closed too' : '';
  });

  // The page reloaded, or its tab opened again later (Rajesh's iPhone, 24 Dec): Start was back.
  await is('a finished door phone stays finished after a reload, and a new Door pass still opens it', async () => {
    const stage = await freeStage();
    const ctx = await browser.newContext(PHONE);
    const page = await passPhone(ctx, stage);
    if (await show(page, await freeTicket(stage.host)) !== 'COME IN') return 'a ticket wasn’t let in';
    await finish(page);
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(1500);
    const says = await page.locator('body').innerText();
    const buttons = await page.locator('button').count();
    const left = await leftOn(page);
    const again = await ask(stage.host, 'POST', '/api/admin/crew/pass', { name: 'Jo again' }, stage.admin);
    await page.evaluate((h) => { location.hash = h; }, `p=${again.code}`); // the new pass's QR, opened in this same tab
    const opened = await page.locator('.cnt').waitFor({ timeout: 10_000 }).then(() => true, () => false);
    const kept = page.url().includes(again.code);
    await ctx.close();
    return !/SCANNING\s+FINISHED\s+Thanks for helping\.\s+This page can be closed now\./.test(says) ? `it says ${JSON.stringify(says.slice(0, 160))}` : /came in/.test(says) ? 'a count it can’t know' : buttons ? `${buttons} buttons` : left.length ? `left: ${left.join(', ')}` : !opened ? 'a new pass didn’t open it' : kept ? 'the code stayed in the address' : '';
  });

  if (engine === 'chromium') await is('a passkey helper can start again', async () => {
    const { host, admin } = await freeStage();
    const ctx = await browser.newContext(PHONE);
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    const inv = await ask(host, 'POST', '/api/admin/crew', { role: 'door', name: 'Sam' }, admin);
    await page.goto(`http://${DEV}/crew#i=${inv.stage}.${inv.code}`, { waitUntil: 'load' });
    await page.locator('#inv-make').click();
    await page.waitForURL(/door\.html/, { timeout: 15_000 });
    await page.locator('.cnt').waitFor({ timeout: 15_000 });
    await show(page, await freeTicket(host));
    await finish(page);
    const buttons = await page.locator('button').allTextContents();
    await page.getByRole('button', { name: 'Start again' }).click();
    await page.locator('.cnt').waitFor({ timeout: 10_000 });
    const one = await count(page);
    const said = await show(page, await freeTicket(host));
    // Opened again for real: closed with no signal, it still opens.
    await kept(page, 'door');
    const again = await reopen(ctx, page, `http://${host}/door.html`);
    await again.locator('.cnt').waitFor({ timeout: 10_000 });
    const two = await count(again);
    await ctx.close();
    return buttons.join() !== 'Start again' ? `its buttons: ${buttons}` : one !== 1 || two !== 2 ? `${one} inside, then ${two}` : said !== 'COME IN' ? `it said ${said}` : '';
  });

  await is('scans still waiting to be sent can’t be finished away', async () => {
    const stage = await freeStage();
    const ctx = await browser.newContext(PHONE);
    const page = await passPhone(ctx, stage);
    const [a, b] = [await freeTicket(stage.host), await freeTicket(stage.host)];
    const menu = page.locator('button[aria-label="Menu"]');
    // One comes in while Just me is already on the screen.
    await menu.click();
    await sheet(page, 'Finish ticket scanning').click();
    await ctx.setOffline(true);
    if (await show(page, a) !== 'COME IN') return 'a ticket wasn’t let in';
    await sheet(page, 'Just me').click();
    await page.locator('.band.cream').waitFor({ timeout: 8000 });
    const back = !(await page.locator('.dkf.done').count());
    // And with it waiting, the button is grey and says why.
    await show(page, b);
    await menu.click();
    const f = sheet(page, 'Finish ticket scanning');
    const [grey, why] = [await f.isDisabled(), await f.innerText()];
    await sheet(page, 'Close').last().click();
    await ctx.setOffline(false);
    await page.clock.fastForward(11_000);
    await page.waitForFunction(() => document.querySelector('.band.cream')?.hidden, null, { timeout: 15_000 });
    const says = await finish(page);
    const site = await ask(stage.host, 'GET', '/api/admin/door', null, stage.admin);
    await ctx.close();
    return !back ? 'it finished with one waiting' : !grey || !/Once everything’s sent/.test(why) ? `the button says ${why}, grey: ${grey}` : site.came !== 2 ? `${site.came} came in on the site` : !/\b2\s*came in/.test(says) ? `it says ${JSON.stringify(says)}` : '';
  });

  await is('a meetup’s door never says tonight, stage or artist, from the start to the last screen', async () => {
    const stage = await freeStage({ meetup: true });
    const ctx = await browser.newContext(PHONE);
    const read = [];
    const note = async (page) => read.push(await page.locator('body').innerText());
    const start = await ctx.newPage();
    await start.goto(`http://${stage.host}/door.html`, { waitUntil: 'load' });
    await start.getByRole('button', { name: START }).waitFor();
    await note(start);
    await start.close();
    const page = await passPhone(ctx, stage);
    await note(page);
    await page.locator('button[aria-label="Menu"]').click(); await note(page);
    await sheet(page, 'Queue outside').click(); await page.locator('.told', { hasText: 'Sent to the organiser' }).waitFor(); await note(page);
    await show(page, () => 'x'.repeat(222)).catch(() => {});
    await page.locator('.tools .btn-quiet:visible').click(); await note(page);
    await page.getByRole('button', { name: 'Back to the door' }).click();
    read.push(await finish(page));
    await ctx.close();
    const bad = read.map((t) => t.replace(/The answer shows here/g, '')).filter((t) => /tonight|\bstage\b|artist/i.test(t));
    return bad.length ? JSON.stringify(bad[0]).slice(0, 300) : !/Starts \d/i.test(read[0]) ? `the start screen says ${JSON.stringify(read[0]).slice(0, 200)}` : '';
  });

  // Rajesh's door run (mo36a): the Pixel showed Start for 2 seconds, then the scanner by itself.
  await is('an open door closed and opened again, the site not answering, goes straight to the scanner', async () => {
    const { host, admin } = await freeStage();
    const ctx = await browser.newContext(PHONE);
    const page = await ctx.newPage();
    const url = `http://${host}/door.html`;
    const p = await ask(host, 'POST', '/api/admin/crew/pass', { name: 'Jo' }, admin);
    await page.goto(`${url}#p=${p.code}`, { waitUntil: 'load' });
    await page.locator('.cnt').waitFor({ timeout: 10_000 });
    await page.close();
    await ctx.route('**/api/**', () => {}); // asked, and never answered
    const again = await ctx.newPage();
    await again.addInitScript(() => { window.starts = 0; new MutationObserver(() => { if (document.querySelector('.btn-amber')) window.starts += 1; }).observe(document, { childList: true, subtree: true }); });
    await again.goto(url, { waitUntil: 'load' });
    await again.locator('.cnt').waitFor({ timeout: 2000 });
    const strip = await again.locator('.band.cream').isVisible();
    await again.waitForTimeout(5000);
    const [starts, still] = [await again.evaluate(() => window.starts), await again.locator('.cnt').count()];
    const quiet = await again.locator('.band.cream').isVisible();
    const t = await freeTicket(host);
    const said = await show(again, t);
    const says = await again.locator('.band.cream').textContent();
    await ctx.close();
    return starts || !still ? `Start came up ${starts} times` : strip || quiet ? 'a strip with nothing waiting' : said !== 'COME IN' ? `it said ${said}` : says !== 'No signal. Your scans still count.' ? `the strip says ${says}` : '';
  });

  await is('nonsense kept on the phone: both pages still open, and nothing says Come in by itself', async () => {
    const ctx = await browser.newContext(PHONE);
    const errors = [];
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e.message)));
    const host = (await freeStage()).host;
    const NAMES = ['key', 'open', 'at', 'tonight', 'in', 'count', 'gig', 'passkeys', `q:${'a'.repeat(32)}`, 'q:', 'queue'].map((k) => `nutpub-door-${k}`).concat('nutpub-door', 'nutpub-ticket', 'nutpub-ticket-me', 'nutpub-pass');
    const JUNK = ['', 'null', '{}', '[]', '1', '1e400', '{"gig":', '"x"', '{"show":{"date":"2026-12-20","artist":"x"},"info":{},"front":{}}', `{"id":"${'a'.repeat(32)}","kind":"scan","at":1,"n":0,"proof":"${'x'.repeat(222)}"}`, 'a'.repeat(64), '\u0000\ud800', '{"pass":"x","d":{"ticket":true,"ticketKind":"room","inside":[[1,2]],"sig":{"C_":"00"}}}'];
    for (const junk of JUNK) {
      await page.goto(`http://${host}/privacy`);
      await page.evaluate(([names, j]) => { localStorage.clear(); for (const n of names) localStorage.setItem(n, j); }, [NAMES, junk]);
      for (const [path, ready] of [['/door.html', '.btn-amber, .cnt'], ['/ticket', '#tp-artist:not(:empty)']]) {
        await page.goto(`http://${host}${path}`, { waitUntil: 'load' });
        await page.locator(ready).first().waitFor({ timeout: 12_000 }).catch(() => { throw new Error(`${path} didn’t open with ${junk.slice(0, 40)}`); });
        if (await page.locator('.ans').count()) return `${path} says ${await page.locator('.ans').textContent()} with ${junk.slice(0, 40)}`;
      }
    }
    await ctx.close();
    return errors.length ? errors.slice(0, 3).join(' | ') : '';
  });

  await is('an old kept page gives way to the new one once there’s a signal; Finish ticket scanning leaves nothing', async () => {
    const { host, admin } = await freeStage();
    const ctx = await browser.newContext(PHONE);
    const page = await ctx.newPage();
    const url = `http://${host}/door.html`;
    const p = await ask(host, 'POST', '/api/admin/crew/pass', { name: 'Jo' }, admin);
    await page.goto(`${url}#p=${p.code}`, { waitUntil: 'load' });
    await page.locator('.cnt').waitFor({ timeout: 10_000 });
    await kept(page, 'door');
    // As if it was kept before the last deploy: every address in it, and its name, from an older one.
    await page.evaluate(async () => {
      const [name] = (await caches.keys()).filter((k) => k.startsWith('np-door-'));
      const v = name.slice('np-door-'.length);
      const was = await caches.open(name); const old = await caches.open('np-door-100');
      for (const r of await was.keys()) {
        const res = await was.match(r); const html = r.url.endsWith('.html');
        await old.put(r.url.replace(`v=${v}`, 'v=100'), html ? new Response((await res.text()).replaceAll(`v=${v}`, 'v=100'), { headers: { 'Content-Type': 'text/html' } }) : res);
      }
      await caches.delete(name);
    });
    const again = await reopen(ctx, page, url);
    await again.locator('.cnt').waitFor({ timeout: 10_000 });
    const src = () => again.evaluate(() => [document.querySelector('script[type=module]').getAttribute('src'), 'kept' in document.documentElement.dataset]);
    const [old, was] = await src();
    if (!/v=100$/.test(old) || !was) return `opened ${old}, not the kept one`;
    await ctx.setOffline(false);
    await again.waitForFunction(() => !/v=100$/.test(document.querySelector('script[type=module]')?.getAttribute('src') || 'v=100'), null, { timeout: 25_000 });
    await again.locator('.cnt').waitFor({ timeout: 10_000 });
    await finish(again);
    const left = await leftOn(again);
    await ctx.close();
    return left.length ? `left: ${left.join(', ')}` : '';
  });
  await browser.close();
}
// The ticket's door QR read as the door reads it: its 10-second step.
const { PNG } = createRequire(import.meta.url)('pngjs');
const jsQR = createRequire(import.meta.url)('jsqr');
async function qrStep(page, more = 2) { // read again if it was changing as the picture was taken, as a camera would
  const shot = await page.locator('#tk-qr-img').screenshot();
  if (process.env.SHOT) (await import('node:fs')).writeFileSync(process.env.SHOT, shot);
  const png = PNG.sync.read(shot);
  const m = 24; // a clear edge round it, as the page's cream frame gives a camera
  const w = png.width + 2 * m, h = png.height + 2 * m, px = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < png.height; y++) px.set(png.data.subarray(y * png.width * 4, (y + 1) * png.width * 4), ((y + m) * w + m) * 4);
  const link = jsQR(px, w, h)?.data;
  if (!link && more) { await page.waitForTimeout(400); return qrStep(page, more - 1); }
  if (!link) throw new Error('no QR read');
  return readProof(proofIn(new URLSearchParams(new URL(link).hash.slice(1)))).step;
}
// A free room only gig on a stage of its own, tonight.
const DEV = `nutpub.${SITE.host}`; // development's thenutpub.com: a passkey made there opens <id>.nutpub.localhost
async function freeStage(more = {}) {
  const r = await ask(SITE.host, 'POST', '/api/stages/judge', { gig: 'pickle' });
  const host = `${r.stage}.${DEV}`;
  const { key } = await ask(host, 'POST', '/api/handoff', { code: new URL(r.url).hash.slice(3) });
  const { show: s } = await ask(host, 'GET', '/api/show', null, { 'X-Admin': key });
  const out = await ask(host, 'PUT', '/api/admin/show', { ...s, ...more, capacity: 20, ticket: { ...s.ticket, on: true, free: true }, stream: { ...s.stream, mode: 'off' }, drink: { ...s.drink, mode: 'off' }, door: { ...s.door, on: true } }, { 'X-Admin': key });
  if (!out.show?.ticket?.free) throw new Error(`no free gig: ${JSON.stringify(out).slice(0, 200)}`);
  await ask(host, 'POST', '/api/admin/stage', { stage: 'doors' }, { 'X-Admin': key });
  return { host, admin: { 'X-Admin': key } };
}
// A free ticket from that gig, as a fan's phone gets one: its door QR, now.
async function freeTicket(host) {
  const t = await ticketFrom(crypto.getRandomValues(new Uint8Array(32)));
  const { pass: mine } = await ask(host, 'POST', '/api/pass');
  const { sig } = await ask(host, 'POST', '/api/door/free', { blind: t.B_ }, { 'X-Pass': mine });
  const { pub: K } = await ask(host, 'GET', '/api/door/gig');
  const C = unblind(t, sig, K);
  return (ahead = 0) => doorProof(t, C, stepAt(Date.now() + ahead));
}

for (const engine of (process.env.ENGINES || 'chromium,webkit').split(',')) await engineRun(engine.trim());
const bad = results.filter((r) => !r.ok).length;
console.log(bad ? `\n✕ ${bad} of ${results.length} failed` : `\n✓ ${results.length} checks, no signal and the site down`);
process.exit(bad ? 1 : 0);
