// An invited artist's stage for the checks (or01b): an invite made in the local server's own Cellar and joined on /join with
// a passkey, in Chrome's engine (Safari's test browser has none). { id, origin, key, landed }: landed is where the invite
// opened. A local server takes 10 (server/join.js MAX_ARTISTS): past that, start it again on a new folder.
import { randomBytes } from 'node:crypto';

export async function invited(browser, SITE, admin, name = 'Pudding Lane Bakers', size = { width: 1280, height: 800 }) {
  const ctx = await browser.newContext({ viewport: size, locale: 'en-GB' });
  try {
    const p = await ctx.newPage();
    p.setDefaultTimeout(15_000);
    const cdp = await ctx.newCDPSession(p);
    await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    await p.goto(new URL('/join', SITE).href);
    const inv = await p.evaluate(async ([k, n]) => (await fetch('/api/admin/artists', { method: 'POST', headers: { 'X-Admin': k, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: n }) })).json(), [admin, name]);
    if (!inv.code) throw new Error(inv.error === 'too_many' ? 'this local server has its 10 artists: start it again on a new folder' : `no invite: ${JSON.stringify(inv)}`);
    const id = `t${randomBytes(4).toString('hex')}`;
    await p.goto(new URL(`/join?again#i=${inv.code}`, SITE).href);
    await p.locator('#addr').click();
    await p.keyboard.press('ControlOrMeta+a');
    await p.keyboard.type(id);
    await p.locator('#inv-make:not([disabled])').click();
    await p.waitForURL((u) => u.hostname.startsWith(`${id}.`));
    await p.waitForURL(/my-ticket/, { timeout: 8000 }).catch(() => {});
    await p.waitForLoadState('load');
    return { id, origin: new URL(p.url()).origin, key: await p.evaluate(() => localStorage.getItem('nutpub-admin')), landed: new URL(p.url()).pathname };
  } finally { await ctx.close(); }
}
