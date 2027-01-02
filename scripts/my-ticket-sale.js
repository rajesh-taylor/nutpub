// Your ticket once it's out (or01b, the second half), as scripts/my-ticket.js runs it, beside the rest and on stages of its own.
// First from the invite to a ticket in a fan's hand, by keyboard only and by touch only, its presses and boxes counted; then on
// sale, who's on the door, plans changed, the day before and the day, and the next one.
import http from 'node:http';
import { invited, passkeyIn } from './invited.js';

const YEAR = new Date().getUTCFullYear() + 1;
const WAS = { presses: 12, boxes: 36 }; // Plan gig's, for the same free night (plan.md, or01b's first test)
const ukDay = (d) => new Date(Date.now() + d * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });

export async function sale({ engine, joiner, launch, SITE, ADMIN, ok, look, ask, sizes }) {
  const { LAPTOP, WINDOW, PHONE, SMALL } = sizes;
  const browser = await launch();
  const says = [];
  const open = async (s, size, { passkey = true, signedIn = true } = {}) => {
    const ctx = await browser.newContext({ ...size, locale: 'en-GB', ...(engine === 'chromium' ? { permissions: ['clipboard-read', 'clipboard-write'] } : {}) });
    const key = passkey ? await passkeyIn(ctx, s) : null;
    if (signedIn) await ctx.addInitScript((k) => { try { localStorage.setItem('nutpub-admin', k); } catch {} }, s.key);
    const p = await ctx.newPage();
    p.setDefaultTimeout(8000);
    p.on('pageerror', (e) => ok('no page errors', false, e.message));
    return Object.assign(p, { key });
  };
  const settle = async (p, head) => { await p.locator('#ask h1', { hasText: head }).waitFor(); await p.waitForTimeout(150); };
  const h1 = (p) => p.locator('#ask h1').textContent();
  const type = async (p, text) => { for (const c of text) { await p.keyboard.press(c === ' ' ? 'Space' : c); await p.waitForTimeout(12); } };
  const go = async (p, s, head = '') => { await p.goto(`${s.origin}/my-ticket`); if (head) await settle(p, head); else { await p.locator('#ask h1').waitFor(); await p.waitForTimeout(250); } };
  const saved = (s) => ask(s, 'GET', '/api/show');
  const button = (p, text) => p.locator('#ask').locator('button, a', { hasText: text }).first();
  const boxes = (p) => p.locator('#ask').evaluate((e) => [...e.querySelectorAll('input, select, textarea')].filter((x) => x.offsetParent && !x.classList.contains('native')).length);

  // ---- From the invite to a fan's ticket. Every press is counted; letters typed and Tab aren't.
  async function first(by) {
    const s = await invited(joiner, SITE, ADMIN, 'Pudding Lane Bakers');
    const hand = by === 'keyboard';
    const p = await open(s, hand ? LAPTOP : PHONE);
    const n = { presses: 2, boxes: 1 }; // the invite's own page: Make my passkey, the passkey's press, and the address
    const tab = engine === 'webkit' ? 'Alt+Tab' : 'Tab'; // Safari's own key for every button
    const to = async (sel) => { // by Tab alone, as somebody with no mouse
      for (let i = 0; i < 40; i += 1) { if (await p.evaluate((q) => !!document.activeElement?.matches(q), sel)) return true; await p.keyboard.press(tab); }
      ok(`by keyboard: Tab reaches ${sel}`, false); await p.locator(sel).focus(); return false;
    };
    const press = async (sel) => { n.presses += 1; if (hand) { await to(sel); await p.keyboard.press('Enter'); } else await p.locator(sel).first().tap(); };
    const fill = async (k, text, native) => { if (hand) { await to(`[data-k="${k}"]`); await type(p, text); } else if (native) await p.locator(`[data-k="${k}"]`).fill(native); else { await p.locator(`[data-k="${k}"]`).tap(); await type(p, text); } };
    const next = async (head) => { n.boxes += await boxes(p); await press('#go'); await settle(p, head); };
    await go(p, s, 'Make your first ticket');
    await press('.next'); await settle(p, 'Who’s it for?');
    await press('[data-pick="kind:room"]'); await next('What’s it called?');
    await next('When and where?');
    await fill('date', `11 march ${YEAR}`, `${YEAR}-03-11`); await fill('place', 'The Burnt Crust');
    if (hand) { n.boxes += await boxes(p); n.presses += 1; await p.keyboard.press('Enter'); await settle(p, 'How much is a ticket?'); } else await next('How much is a ticket?');
    await press('[data-pick="free:true"]'); await next('Got a picture?');
    await press('#ask .plain:last-child'); await settle(p, 'That’s your ticket');
    await press('#open'); await settle(p, 'Send your link');
    await press('#ask .next'); await p.locator('#tip', { hasText: 'Ticket link copied' }).waitFor().catch(() => {});
    const { path } = await saved(s);
    const link = engine === 'chromium' ? await p.evaluate(() => navigator.clipboard.readText()) : `${s.origin}${path}`;
    ok(`${by}: the link copied is the gig’s own`, link === `${s.origin}/pudding-lane-bakers`, link);
    const fan = await open(s, PHONE, { passkey: false, signedIn: false }); // a fan's on a phone: a laptop shows them a code to scan
    await fan.addInitScript(() => { window.setInterval = ((real) => (f, ms, ...a) => (ms === 1000 ? 0 : real(f, ms, ...a)))(window.setInterval); }); // the page's one-second clock, stopped: the code comes with the ticket
    await fan.goto(link); const get = fan.locator('#get-free'); await get.waitFor(); await get.tap(); await get.waitFor({ state: 'hidden' });
    ok(`${by}: the code’s there with the ticket`, await fan.waitForFunction(() => document.getElementById('tk-qr-img').naturalWidth > 0, null, { timeout: 5000 }).then(() => true, () => false));
    let room; for (let i = 0; i < 20 && !room; i += 1) { ({ room } = await ask(s, 'GET', '/api/admin/sold')); if (!room) await fan.waitForTimeout(200); }
    ok(`${by}: a ticket in a fan’s hand`, room === 1, room);
    ok(`${by}: fewer presses than Plan gig’s ${WAS.presses}, and far fewer boxes than its ${WAS.boxes}`, n.presses <= WAS.presses && n.boxes <= WAS.boxes / 4, n);
    says.push(`${engine}, by ${by}: ${n.presses} presses and ${n.boxes} boxes`);
    await fan.context().close();
    return { s, p };
  }

  // ---- On a laptop, by hand.
  async function laptop() {
    const { s, p } = await first('keyboard');
    const day = async (text) => { await p.frameLocator('#tkt iframe:not(.wait)').locator('[data-go="when"]').first().click(); await p.locator('[data-k="date"]').click(); await type(p, text); await p.keyboard.press('Tab'); await p.locator('#go').click(); await p.locator('#go').waitFor({ state: 'detached' }); await p.waitForTimeout(250); };
    await go(p, s, '1 ticket taken'); await look(p, 'sale');
    ok('on sale: days to go, a poster, and no address to read', /days to go/.test(await p.locator('.count').textContent()) && !(await p.locator('.url').count()) && !/localhost/.test(await p.locator('#ask').innerText()) && (await ask(s, 'GET', await button(p, 'Make a poster').getAttribute('href'))).code === 200);
    await p.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('no')) } }); });
    await button(p, 'Copy ticket link').click(); await p.locator('.url').waitFor();
    ok('a browser that won’t copy: the address, picked out to copy by hand', (await p.evaluate(() => getSelection().toString().trim())) === `${s.origin}/pudding-lane-bakers` && /Copy it from here/.test(await p.locator('#tip').textContent()), await p.evaluate(() => getSelection().toString())); await look(p, 'sale-by-hand');
    await go(p, s, '1 ticket taken');
    ok('due the day before', /Wed 10 Mar|10 Mar/.test(await p.locator('#door-job small').textContent()), await p.locator('#door-job small').textContent());

    // Who's on the door? Me: a code for the phone, once.
    await p.locator('#door-job').click(); await settle(p, 'Who’s on the door?'); await look(p, 'door');
    const [made] = await Promise.all([p.waitForResponse('**/api/admin/handoff'), button(p, 'Me').click()]);
    const { code } = await made.json();
    await settle(p, 'Use your own phone'); await look(p, 'door-me');
    ok('a code shown isn’t a phone', !(await ask(s, 'GET', '/api/admin/crew')).me);
    const phone = await open(s, PHONE, { passkey: false, signedIn: false });
    await phone.goto(`${s.origin}/my-ticket#h=${code}`); await settle(phone, 'Your phone is ready'); await look(phone, 'phone-ready');
    ok('the phone’s signed in, and the code’s out of the address', !phone.url().includes('#') && (await phone.evaluate(() => localStorage.getItem('nutpub-admin'))) === s.key, phone.url());
    await settle(p, 'Your phone is ready');
    const late = await open(s, PHONE, { passkey: false, signedIn: false });
    await late.goto(`${s.origin}/my-ticket#h=${code}`); await settle(late, 'That code has run out'); await look(late, 'phone-late');
    ok('the same code again: nothing', (await late.evaluate(() => localStorage.getItem('nutpub-admin'))) === null);
    await late.context().close(); await phone.context().close();
    await p.locator('summary', { hasText: 'Going out and back in' }).click(); await button(p, 'Hand stamp').click(); await p.waitForTimeout(500);
    ok('going out and back in: kept', (await saved(s)).show.door.reentry === 'stamp' && (await button(p, 'Hand stamp').getAttribute('aria-pressed')) === 'true');
    await p.locator('#ask .next').click(); await settle(p, '1 ticket taken');
    ok('the job’s done: ✓ Yours', (await p.locator('#door-job small').textContent()) === '✓ Yours', await p.locator('#door-job small').textContent());

    // Somebody else: a name, Copy their link.
    await p.locator('#door-job').click(); await button(p, 'Somebody else').click(); await settle(p, 'Who’s on the door?'); await button(p, 'Somebody else').click();
    ok('no name: nothing to copy', await p.locator('#ask .next').isDisabled()); await look(p, 'door-name');
    await type(p, 'Sam'); await p.keyboard.press('Enter'); await settle(p, 'Sam has the link'); await look(p, 'sam');
    const links = () => p.evaluate(() => Object.values(JSON.parse(localStorage.getItem('nutpub-crew-links') || '{}')));
    const [link] = await links();
    ok('their link’s copied, on the front door', link.startsWith(`${SITE.protocol}//`) && /\/crew#i=/.test(link) && (engine !== 'chromium' || (await p.evaluate(() => navigator.clipboard.readText())) === link), link);
    await button(p, 'Somebody else').click(); await button(p, 'Somebody else').click(); await type(p, 'Sam'); await p.keyboard.press('Enter'); await settle(p, 'Sam has the link');
    ok('Sam again, not opened yet: the same link, nobody twice', (await links()).length === 1 && (await links())[0] === link, await links());
    // Sam's phone: once, and the door only.
    const helper = await joiner.newContext({ ...PHONE, locale: 'en-GB' });
    const h = await helper.newPage(); h.setDefaultTimeout(8000);
    const cdp = await helper.newCDPSession(h); await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    await h.goto(link); await h.locator('#inv-make').tap(); await h.waitForURL(/door/);
    ok('Sam’s link opens the door page, and never the artist’s key', (await h.evaluate(() => localStorage.getItem('nutpub-admin'))) === null, h.url());
    const again = await helper.newPage(); await again.goto(link); await again.waitForTimeout(800);
    ok('opened again: it’s been used', !(await again.locator('#inv-make').isVisible()), await again.locator('body').innerText());
    await helper.close();
    await go(p, s, '1 ticket taken'); ok('the job says who', (await p.locator('#door-job small').textContent()) === '✓ Yours, Sam', await p.locator('#door-job small').textContent());
    await p.locator('#door-job').click(); await settle(p, 'On the door');
    for (const d of await p.locator('#ask summary').all()) { await d.click(); await p.waitForTimeout(60); await look(p, 'on-the-door'); }
    await p.locator('summary', { hasText: 'Sam' }).click(); await button(p, 'Take Sam off').click(); await settle(p, 'Take Sam off the door?'); await look(p, 'door-off');
    await p.locator('#ask .next').click(); await settle(p, 'Your phone is ready');
    ok('Sam’s off', !(await ask(s, 'GET', '/api/admin/crew')).crew.length);
    // Odd names, only words (the site takes < and > out); and a link nobody opened.
    for (const name of ['<img src=x onerror=a>', 'Llanfairpwllgwyngyllgoge', 'سامي 🎸']) {
      await button(p, 'Somebody else').click(); await button(p, 'Somebody else').click(); await p.keyboard.insertText(name); await p.keyboard.press('Enter'); await settle(p, name.replace(/[<>]/g, ' ').trim());
      await look(p, 'door-odd-name'); ok(`a helper called ${name}: only words`, !(await p.locator('#ask img').count()));
    }
    await p.route('**/api/admin/crew', async (r) => (r.request().method() === 'GET' ? r.fulfill({ json: { crew: [], max: { door: 4 }, me: false, ranOut: [{ id: 99, role: 'door', name: 'Sam' }] } }) : r.continue()));
    await go(p, s, '1 ticket taken'); ok('a link that ran out is said', (await p.locator('#door-job small').textContent()) === 'Sam’s link ran out'); await look(p, 'ran-out-job');
    await p.locator('#door-job').click(); await settle(p, 'Sam’s link ran out'); await look(p, 'ran-out'); await p.unroute('**/api/admin/crew');

    // Plans changed? A closed passkey sheet changes nothing. Postpone, a new date, Cancel, Undo.
    await go(p, s, '1 ticket taken'); await button(p, 'Plans changed?').click(); await settle(p, 'Plans changed?'); await p.waitForTimeout(400); await look(p, 'plans');
    await button(p, 'Postpone it').click(); await settle(p, 'Postpone it?'); await look(p, 'postpone');
    await p.locator('#ask input').click(); await type(p, 'The oven broke'); await p.keyboard.insertText('. <b>Sorry</b> 🥖');
    p.key.closed = true; await p.locator('#ask .next').click(); await p.waitForTimeout(500);
    ok('the passkey’s sheet closed: nothing changed', p.key.asked === 1 && !(await saved(s)).called && (await h1(p)) === 'Postpone it?', p.key);
    p.key.closed = false; await p.locator('#ask .next').click(); await settle(p, 'Postponed'); await look(p, 'postponed');
    let at = await saved(s);
    ok('postponed, with their line, and every ticket kept', at.called.state === 'postponed' && at.called.line === 'The oven broke. <b>Sorry</b> 🥖' && !at.show.date && (await ask(s, 'GET', '/api/admin/sold')).room === 1, at.called);
    const news = button(p, 'Share the news'); await news.click(); await p.locator('#tip', { hasText: 'copied' }).waitFor().catch(() => {});
    if (engine === 'chromium') ok('the news, copied', /^Pudding Lane Bakers, .*postponed\.\nThe oven broke/.test(await p.evaluate(() => navigator.clipboard.readText())));
    await go(p, s, 'Postponed');
    await button(p, 'Undo, back to').click(); await settle(p, '1 ticket taken'); ok('Undo: the old date again', (await saved(s)).show.date === `${YEAR}-03-11` && !(await saved(s)).called);
    await button(p, 'Plans changed?').click(); await button(p, 'Postpone it').click(); await settle(p, 'Postpone it?'); await p.locator('#ask .next').click(); await settle(p, 'Postponed');
    await button(p, 'Set a new date').click(); await settle(p, 'When and where?');
    ok('a new date: the box is empty, and Done waits', (await p.locator('[data-k="date"]').inputValue()) === '' && await p.locator('#go').isDisabled()); await look(p, 'new-date');
    await type(p, `18 march ${YEAR}`); await p.keyboard.press('Tab'); await p.locator('#go').click(); await settle(p, '1 ticket taken'); await look(p, 'moved');
    at = await saved(s);
    ok('moved: the ticket kept, and what it was is said', at.show.date === `${YEAR}-03-18` && at.called.state === 'moved' && at.draft === false && /11 Mar/.test(await p.locator('#ask').textContent()), at.called);
    await button(p, 'Plans changed?').click(); await button(p, 'Set a new date').click(); await settle(p, 'When and where?'); await p.locator('[data-k="date"]').click(); await type(p, `25/3/${YEAR}`); await p.keyboard.press('Tab'); await p.locator('#go').click(); await settle(p, '1 ticket taken');
    ok('moved again, without postponing', (await saved(s)).show.date === `${YEAR}-03-25` && (await ask(s, 'GET', '/api/admin/sold')).room === 1);
    await button(p, 'Plans changed?').click(); await button(p, 'Cancel it').click(); await settle(p, 'Cancel it?'); await look(p, 'cancel');
    ok('Cancel says who it’s for', /1 ticket is out\. It’ll stop working\./.test(await p.locator('.say').textContent()), await p.locator('.say').textContent());
    await button(p, 'Keep it').click(); await settle(p, 'Plans changed?'); await button(p, 'Cancel it').click(); await settle(p, 'Cancel it?');
    await p.locator('#ask .next').click(); await settle(p, 'Cancelled'); await look(p, 'cancelled');
    await button(p, 'Undo').click(); await settle(p, '1 ticket taken'); ok('Cancel, undone', (await saved(s)).called?.state === 'moved');

    // The day before, and the day.
    await day('tomorrow'); await look(p, 'eve');
    ok('tomorrow, somebody’s on the door: the link’s still the amber press', (await p.locator('.count').textContent()) === 'Tomorrow' && (await p.locator('#ask .next').textContent()) === 'Copy ticket link', await p.locator('#ask .next').textContent());
    for (const r of (await ask(s, 'GET', '/api/admin/crew')).crew) await ask(s, 'DELETE', `/api/admin/crew/${r.id}`);
    await ask(s, 'PUT', '/api/admin/crew/me', { on: false });
    await go(p, s, '1 ticket taken'); ok('and with nobody: Set up a door phone', (await p.locator('#ask .next').textContent()) === 'Set up a door phone' && !(await p.locator('#door-job').count()), await p.locator('#ask .next').textContent()); await look(p, 'eve-nobody');
    await day('today'); await look(p, 'today');
    ok('today: Open the doors', /^Tonight/.test(await p.locator('.count').textContent()) && (await p.locator('#ask .next').textContent()) === 'Open the doors' && (await button(p, 'Show Time').getAttribute('href')) === '/show' && (await p.locator('#door-job small').textContent()) === 'Now', await p.locator('.count').textContent());
    ok('nothing on a free night says Demo', !/demo/i.test(await p.locator('body').innerText()));

    // Its date gone, and End night never pressed: the tickets can still go with it. (The site's answer is the check's own here:
    // no date can be typed that has already gone.)
    await p.route('**/api/admin/sold', (r) => r.fulfill({ json: { room: 1, over: true, came: 0, closed: false, holds: { any: true, room: true } } }));
    await go(p, s, 'That’s your night'); ok('over: how many, of what', (await p.locator('.say').textContent()) === '1 ticket taken.'); await look(p, 'date-gone'); await button(p, 'It moved?').click(); await settle(p, 'When and where?');
    ok('it moved: a new date, from empty', (await p.locator('[data-k="date"]').inputValue()) === '' && /keeps every ticket/.test(await p.locator('#ask').textContent()));
    await button(p, 'Back').click(); await settle(p, 'That’s your night'); await p.unroute('**/api/admin/sold');
    const told = [];
    await p.route('**/api/admin/ticket', async (r) => { told.push(r.request().postDataJSON()); if (told.length === 1) await r.fulfill({ status: 400, json: { error: 'Not saved yet', happened: { was: ukDay(0), sold: 1 } } }); else await r.continue(); });
    await go(p, s, '1 ticket taken'); await button(p, 'Plans changed?').click(); await button(p, 'Set a new date').click(); await settle(p, 'When and where?'); await p.locator('[data-k="date"]').click(); await type(p, `1 april ${YEAR}`); await p.keyboard.press('Tab'); await p.locator('#go').click();
    await settle(p, 'go ahead?'); await look(p, 'happened'); await button(p, 'No, it moved').click(); await settle(p, '1 ticket taken'); await p.unroute('**/api/admin/ticket');
    ok('asked once, answered once, and the ticket moves', told.length === 2 && !told[0].happened && told[1].happened === 'no' && told[1].date === `${YEAR}-04-01` && (await saved(s)).show.date === `${YEAR}-04-01` && (await ask(s, 'GET', '/api/admin/sold')).room === 1, told);

    // After: how many came, and the next one: the same ticket, asking only for its date.
    await day('today'); await ask(s, 'POST', '/api/admin/stage', { stage: 'closed' });
    await go(p, s); await look(p, 'after'); ok('after: the next one', (await p.locator('#ask .next').textContent()) === 'Plan the next one', await h1(p));
    await p.locator('#ask .next').click(); await settle(p, 'When and where?'); await look(p, 'next-when');
    ok('only the date’s asked, with everything else there', (await p.locator('#go').textContent()) === 'Done' && (await p.locator('[data-k="date"]').inputValue()) === '' && (await p.locator('[data-k="place"]').inputValue()) === 'The Burnt Crust', [await p.locator('#go').textContent(), await p.locator('[data-k="place"]').inputValue()]);
    await type(p, `8 april ${YEAR}`); await p.keyboard.press('Tab'); await p.reload(); await p.waitForTimeout(300);
    await settle(p, 'That’s your ticket').catch(async () => { ok('closed halfway: the date’s still there', /8 Apr/.test(await p.locator('[data-k="date"]').inputValue()), await h1(p)); await p.locator('#go').click(); await settle(p, 'That’s your ticket'); });
    at = await saved(s); ok('the next one: held, no tickets, the same name', at.draft === true && at.show.date === `${YEAR}-04-08` && at.show.artist === 'Pudding Lane Bakers' && !(await ask(s, 'GET', '/api/admin/sold')).room, at.show);
    await p.locator('#open').click(); await settle(p, 'Send your link'); ok('and out', (await saved(s)).draft === false);

    // In a laptop's usual window, and on a small phone: every screen again, only to look at.
    for (const [name, size] of [['window', WINDOW], ['small', SMALL]]) {
      const w = await open(s, size); await go(w, s, 'Send your link'); await look(w, `${name}-sale`);
      await w.locator('#door-job').click(); await settle(w, 'Who’s on the door?'); await look(w, `${name}-door`);
      if (size === WINDOW) { await button(w, 'Me').click(); await settle(w, 'Use your own phone'); await look(w, `${name}-door-me`); await button(w, 'Back').click(); await settle(w, 'Who’s on the door?'); }
      await button(w, 'Somebody else').click(); await look(w, `${name}-door-name`); await go(w, s);
      await button(w, 'Plans changed?').click(); await settle(w, 'Plans changed?'); await look(w, `${name}-plans`); await button(w, 'Cancel it').click(); await settle(w, 'Cancel it?'); await look(w, `${name}-cancel`); await w.locator('#ask .next').click(); await settle(w, 'Cancelled'); await look(w, `${name}-cancelled`);
      await button(w, 'Plan the next one').click(); await settle(w, 'Plan the next one?'); await look(w, `${name}-next`); await button(w, 'Back').click(); await settle(w, 'Cancelled'); await button(w, 'Undo').click(); await settle(w, 'Send your link');
      await w.context().close();
    }
    await p.context().close();
  }

  // ---- On a phone, by touch only.
  async function phone() {
    const { s, p } = await first('touch');
    const tap = (text) => button(p, text).tap();
    await go(p, s, '1 ticket taken'); await look(p, 'phone-sale');
    await p.locator('#door-job').tap(); await settle(p, 'Who’s on the door?'); await look(p, 'phone-door');
    await tap('Me'); await settle(p, 'Your phone is ready'); ok('on a phone, Me is this one', (await ask(s, 'GET', '/api/admin/crew')).me === true); await look(p, 'phone-me');
    await tap('Somebody else'); await settle(p, 'Who’s on the door?'); await tap('Somebody else'); await p.locator('#ask input').tap(); await type(p, 'Jo'); await look(p, 'phone-door-name'); await tap('Copy their link'); await settle(p, 'Jo has the link'); await look(p, 'phone-jo');
    await tap('Done'); await settle(p, '1 ticket taken'); await tap('Plans changed?'); await settle(p, 'Plans changed?'); await look(p, 'phone-plans');
    await tap('Postpone it'); await settle(p, 'Postpone it?'); await look(p, 'phone-postpone'); await p.locator('#ask .next').tap(); await settle(p, 'Postponed'); await look(p, 'phone-postponed');
    await tap('Set a new date'); await settle(p, 'When and where?'); await p.locator('[data-k="date"]').fill(ukDay(0)); await p.locator('#go').tap(); await settle(p, '1 ticket taken'); await look(p, 'phone-today');
    ok('today, on the door’s own phone: Open the doors (scripts/door-open.js presses it)', (await p.locator('#ask .next').textContent()) === 'Open the doors' && (await button(p, 'Show Time').getAttribute('href')) === '/show');
    await ask(s, 'POST', '/api/admin/stage', { stage: 'closed' }); await go(p, s); await look(p, 'phone-after');
    await tap('Plan the next one'); await settle(p, 'When and where?'); await p.locator('[data-k="date"]').fill(`${YEAR}-04-08`); await look(p, 'phone-next-when'); await p.locator('#go').tap(); await settle(p, 'That’s your ticket'); await look(p, 'phone-next-made');
    ok('the next one, held', (await saved(s)).draft === true);
    await p.context().close();
  }
  const failing = (what) => async (e) => { for (const c of browser.contexts()) for (const p of c.pages()) console.log(`  ${engine}, ${what} stopped with ${p.url()}: ${(await p.locator('#ask, body').first().innerText().catch(() => '')).replace(/\n+/g, ' | ').slice(0, 220)} [${await p.locator('#tip').textContent().catch(() => '')}]`); throw e; };
  const errors = (await Promise.allSettled([laptop().catch(failing('the laptop')), phone().catch(failing('the phone'))])).filter((r) => r.status === 'rejected').map((r) => r.reason);
  await browser.close();
  if (errors.length) throw errors[0];
  return says;
}
