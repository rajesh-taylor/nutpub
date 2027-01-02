// Your ticket with a price (or01c), typed by hand in both engines and at four sizes: the room at a price, the room and people at home, only
// at home; refunds; a price typed and the page shut; £0; Put it on sale, then a price changed and what stays once somebody has a ticket.
// PART=prices node scripts/my-ticket.js, one engine at a time on a new local site: it takes all 10 of the artists a site has.
import { invited } from './invited.js';

const YEAR = new Date().getUTCFullYear() + 1;
const NIGHTS = [
  { name: 'room', kind: 'room', room: '50', refunds: '3' },
  { name: 'both', kind: 'both', room: '12.50', home: '10', each: '', again: true },
  { name: 'home', kind: 'home', home: '7', again: true },
  { name: 'minutes', kind: 'home', each: '250', again: true },
  { name: 'free-at-home', kind: 'both', room: '20', free: true },
];
export async function prices({ engine, joiner, launch, SITE, ADMIN, ok, look, ask, sizes }) {
  const browser = await launch();
  const one = async (night, size, where) => {
    const s = await invited(joiner, SITE, ADMIN, 'Kat'), at = `${night.name}, ${where}`, touch = !!size.hasTouch;
    const ctx = await browser.newContext({ ...size, locale: 'en-GB' });
    await ctx.addInitScript((k) => { try { localStorage.setItem('nutpub-admin', k); } catch {} }, s.key);
    const p = await ctx.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', (e) => ok(`${at}: no page errors`, false, e.message));
    const press = (sel) => (touch ? p.locator(sel).tap() : p.locator(sel).click());
    const type = async (text) => { for (const c of text) { await p.keyboard.press(c === ' ' ? 'Space' : c); await p.waitForTimeout(12); } };
    const h1 = () => p.locator('#ask h1').textContent(), words = () => p.locator('#ask').innerText(), saved = () => ask(s, 'GET', '/api/show');
    const still = async () => { for (let i = 0, same = 0; i < 100 && same < 4; i += 1) { same = (await p.locator('#tkt').evaluate((e) => !!e.dataset.asked && e.dataset.drawn === e.dataset.asked)) ? same + 1 : 0; await p.waitForTimeout(50); } };
    const see = async (name) => { await p.waitForTimeout(220); await still(); await look(p, `${at.replace(', ', '-')}-${name}`);
      const low = await p.locator('#go, #open').first().evaluate((e) => { const r = e.getBoundingClientRect(); return Math.round(r.bottom - innerHeight); }).catch(() => 0); if (where !== 'small' && name !== 'refunds') ok(`${at}, ${name}: the next press is on the screen`, low <= 0, low); };
    const frame = p.frameLocator('#tkt iframe:not(.wait)');
    const jobs = (text) => p.locator('.jobs button', { hasText: text }), sale = () => p.locator('#ask h1', { hasText: 'Send your link' }).waitFor();
    // People at home, added once it's out: when it ends and what it costs are asked first, and nothing's saved until they're there.
    const add = async () => {
      await still(); await frame.locator('[data-go="who"]').first().click(); await press('[data-pick="kind:both"]'); await press('#go');
      ok(`${at}, people at home added: when it ends`, (await h1()) === 'When and where?' && await p.locator('#go').isDisabled(), await h1()); await p.locator('[data-k="ends"]').click(); await type('11pm'); await p.keyboard.press('Tab'); await press('#go');
      ok(`${at}, people at home added: then its price`, (await h1()) === 'Set watch online price', await h1()); ok(`${at}, people at home added: not saved yet`, (await saved()).show.stream.mode === 'off');
      await press('[data-pick="pay:paid"]'); await type('5'); await press('#go'); await sale();
      const { show, draft } = await saved(); ok(`${at}, people at home added: on sale with it`, !draft && [show.stream.mode, show.online.fiat, show.ticket.fiat, show.lastOrders].join() === 'ticket,5,60,23:00', [draft, show.stream, show.online]);
    };
    // Somebody has each ticket (the server's own rules: test/ticket-prices.test.js): what stays can't be pressed, and it says why.
    const held = async () => {
      await p.route('**/api/admin/sold', (r) => r.fulfill({ json: { room: 34, home: 3, came: 0, closed: false, over: false, holds: { any: true, room: true, whole: true, minutes: false } } }));
      await p.reload(); await p.locator('#ask h1', { hasText: '34 tickets sold' }).waitFor(); await see('held');
      ok(`${at}, held: both counts`, /3 more will watch online\./.test(await words()), await words());
      await jobs('Watch online price').click(); ok(`${at}, held: no Free, and the whole show and Watch again stay`, !(await p.locator('[data-pick^="pay:"]').count()) && await p.locator('[data-pick="tick:whole"]').isDisabled() && await p.locator('[data-pick="tick:again"]').isDisabled() && await p.locator('[data-pick="tick:minutes"]').isEnabled());
      ok(`${at}, held: said`, /The 3 tickets sold keep the price they paid\./.test(await words()) && /They include the whole show and Watch again, so those two stay on\./.test(await words()), await words()); await see('held-home'); await p.locator('#ask .plain', { hasText: 'Back' }).click();
      await jobs('rice and refunds').click(); ok(`${at}, held: the price is the next ticket’s`, /The 34 tickets sold keep the price they paid\./.test(await words()), await words());
      await p.locator('summary', { hasText: 'Refunds' }).click(); await press('[data-pick="refunds:2"]'); await press('#go'); await p.locator('#ask h1', { hasText: '34 tickets sold' }).waitFor(); await jobs('rice and refunds').click(); await p.locator('summary', { hasText: 'Refunds' }).click();
      ok(`${at}, held: refunds only kinder`, (await p.locator('[data-pick^="refunds:"]').allTextContents()).join() === '2 days before,1 day before' && /only get kinder/.test(await words()), await words()); await see('held-room'); await p.locator('#ask .plain', { hasText: 'Back' }).click();
      await still(); await frame.locator('[data-go="who"]').first().click(); ok(`${at}, held: who it’s for stays`, await p.locator('[data-pick="kind:room"]').isDisabled() && await p.locator('[data-pick="kind:home"]').isDisabled() && /so this stays/.test(await words()));
    };
    try {
      await p.goto(`${s.origin}/my-ticket`); await p.locator('#ask h1').waitFor(); await press('.next');
      await press(`[data-pick="kind:${night.kind}"]`); await press('#go'); await press('#go');
      if (touch) await p.locator('[data-k="date"]').fill(`${YEAR}-03-11`); else { await type(`11 march ${YEAR}`); await p.keyboard.press('Tab'); }
      if (night.kind !== 'room') { ok(`${at}: Next waits for when it ends`, await p.locator('#go').isDisabled()); if (touch) await p.locator('[data-k="ends"]').fill('23:00'); else { await p.locator('[data-k="ends"]').click(); await type('11pm'); await p.keyboard.press('Tab'); } }
      if (night.kind !== 'home') { await press('[data-k="place"]'); await type('The Fickle Pickle'); }
      await see('when'); await press('#go');
      if (night.kind !== 'home') {
        ok(`${at}: the room’s price is asked first`, (await h1()) === (night.kind === 'both' ? 'Set room price' : 'How much is a ticket?'), await h1());
        ok(`${at}: no Free beside a stream`, (await p.locator('[data-pick="free:true"]').count()) === (night.kind === 'room' ? 1 : 0));
        if (night.kind === 'room') await press('[data-pick="free:false"]'); else await press('[data-k="room"]');
        ok(`${at}: ready to type`, (await p.evaluate(() => document.activeElement.dataset.k)) === 'room');
        ok(`${at}: Next waits for a price`, await p.locator('#go').isDisabled());
        await type('0'); ok(`${at}: £0`, night.kind === 'room' ? /£0 is free\./.test(await words()) && await p.locator('#go').isEnabled() : await p.locator('#go').isDisabled(), await words());
        await p.keyboard.press('Backspace'); await type(night.room);
        ok(`${at}: what comes off`, /The NutPub: 10%\s+Stripe, by card: from 1\.5% \+ 20p\s+During the alpha tests, no NutPub fee on Bitcoin payments\./.test(await words()), await words());
        ok(`${at}: no sum to do`, !/You get/.test(await words()));
        await see('room'); await p.waitForTimeout(900);
        await p.reload(); await p.locator('#ask h1').waitFor(); await p.waitForTimeout(300);
        ok(`${at}: shut before Next, and it’s still there`, (await p.locator('[data-k="room"]').inputValue()) === night.room, await words());
        await press('#go');
      }
      if (night.kind !== 'room') {
        ok(`${at}: then at home`, (await h1()) === 'Set watch online price', await h1());
        if (night.free) { await press('[data-pick="pay:free"]'); await see('home'); } else {
          await press('[data-pick="pay:paid"]'); ok(`${at}: ready to type at home`, (await p.evaluate(() => document.activeElement.dataset.k)) === 'home');
          ok(`${at}: one way always stays on`, await p.locator('[data-pick="tick:whole"]').isDisabled());
          if (night.home) await type(night.home);
          if ('each' in night) { await press('[data-pick="tick:minutes"]'); ok(`${at}: 300 to start`, (await p.locator('[data-k="each"]').inputValue()) === '300'); }
          if (!night.home) { await press('[data-pick="tick:whole"]'); await press('[data-k="each"]'); await p.keyboard.press('ControlOrMeta+a'); await type(night.each); }
          if (night.again) { await press('[data-pick="tick:again"]'); ok(`${at}: Watch again says for how long, and its price`, night.home ? new RegExp(`For 7 days\\. Free with a ticket, £${night.home} without\\.`).test(await words()) : /For 7 days, 45,000 sats\./.test(await words()), await words()); }
          if (night.home && 'each' in night) ok(`${at}: when the minutes have paid for it`, /With pay by minute, after .* they’ve paid for the whole show and pay no more\./.test((await words()).replace(/\u00a0/g, ' ')), await words());
          ok(`${at}: the fees are said once`, /The NutPub: 10%/.test(await words()) === (night.kind === 'home') && /Stripe/.test(await words()) === (night.kind === 'home' && !!night.home), await words());
          ok(`${at}: no free minutes`, !/free minutes|minutes free/i.test(await words()));
          await see('home');
        }
        await press('#go');
      }
      await p.locator('#ask .plain', { hasText: 'Later' }).click(); await p.locator('#open').waitFor(); await see('made');
      const costs = (await p.locator('.cost b').allTextContents()).join();
      ok(`${at}: its prices, big`, costs === { room: '£50', both: '£12.50,£10', home: '£7', minutes: '250', 'free-at-home': '£20,Free' }[night.name], costs);
      ok(`${at}: Put it on sale`, (await p.locator('#open').textContent()) === 'Put it on sale');
      ok(`${at}: nothing sold yet`, (await saved()).draft === true);
      if (night.refunds) {
        await press('.cost'); await p.locator('summary', { hasText: 'Refunds' }).click(); await press(`[data-pick="refunds:${night.refunds}"]`); await see('refunds'); await press('#go'); await p.locator('#open').waitFor(); await still();
        ok(`${at}: the refund line on the ticket`, /Refunds until Mon 8 Mar|Refunds until/.test(await frame.locator('#tp-refund').innerText()), await frame.locator('#tp-refund').innerText());
      }
      await press('#open'); await p.locator('h1', { hasText: 'Send your link' }).waitFor(); await see('sale');
      const now = await saved(), want = { room: [50, null, 'off'], both: [12.5, 10, 'pay'], home: [null, 7, 'ticket'], minutes: [null, null, 'pay'], 'free-at-home': [20, null, 'free'] }[night.name];
      ok(`${at}: on sale as typed`, now.draft === false && [now.show.ticket.fiat, now.show.online.fiat, now.show.stream.mode].join() === want.join(), [now.draft, now.show.ticket, now.show.online, now.show.stream]);
      ok(`${at}: no free minutes saved`, now.show.stream.freeMinutes === null);
      ok(`${at}: only at home has no door`, (await p.locator('#door-job').count()) === (night.kind === 'home' ? 0 : 1));
      // A price, pressed from the list: changed, and Back leaves it.
      if (night.room) {
        await p.locator('.jobs button', { hasText: 'rice and refunds' }).click(); await press('[data-k="room"]'); await type('60'); await p.waitForTimeout(150);
        ok(`${at}: 60 typed over the price is 60`, (await p.locator('[data-k="room"]').inputValue()) === '60', await p.locator('[data-k="room"]').inputValue()); await see('change');
        await p.locator('#ask .plain', { hasText: 'Back' }).click(); ok(`${at}: Back leaves it`, (await saved()).show.ticket.fiat === Number(night.room));
        await p.locator('.jobs button', { hasText: 'rice and refunds' }).click(); await press('[data-k="room"]'); await type('60'); await press('#go'); await p.locator('#ask h1', { hasText: 'Send your link' }).waitFor();
        ok(`${at}: Done saves it`, (await saved()).show.ticket.fiat === 60);
      }
      if (where === 'laptop' && night.name === 'home') { // the stream's own card in Cellar, open and in sight, until its screen is here
        await jobs('Your live stream').click(); await p.waitForURL(/\/cellar#stream-card$/); const card = p.locator('#stream-card'); await p.locator('#live-server').waitFor({ timeout: 8000 }).catch(() => {});
        ok(`${at}: Your live stream opens its card`, await card.isVisible() && !(await card.evaluate((c) => c.classList.contains('shut'))) && await card.evaluate((c) => { const r = c.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; }));
      }
      if (where === 'laptop' && night.name === 'room') await add(); if (where === 'laptop' && night.name === 'both') await held();
    } catch (e) { ok(`${at}: it gets to the end`, false, `${String(e.message).split('\n')[0]} · ${await h1().catch(() => '')}`); await look(p, `${at.replace(', ', '-')}-stuck`).catch(() => {}); }
    await ctx.close();
  };
  try {
    const all = [...NIGHTS.map((n) => [n, sizes.LAPTOP, 'laptop']), [NIGHTS[1], sizes.WINDOW, 'window'], ...[0, 1, 3].map((i) => [NIGHTS[i], sizes.PHONE, 'phone']), [NIGHTS[1], sizes.SMALL, 'small']];
    while (all.length) await Promise.all(all.splice(0, 3).map((x) => one(...x)));
  } finally { await browser.close(); }
  return [`${engine}: ${NIGHTS.length} priced nights, at four sizes`];
}
