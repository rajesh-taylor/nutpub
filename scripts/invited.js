// An invited artist's stage for the checks (or01b): an invite made in the local server's own Cellar and joined on /join with
// a passkey, in Chrome's engine (Safari's test browser has none). { id, origin, key, landed }: landed is where the invite
// opened, and passkey the test one made there, so another page of theirs can press it (passkeyIn). A local server takes 10 (server/join.js MAX_ARTISTS): past that, start it again on a new folder.
import { randomBytes, createHash, createPrivateKey, sign } from 'node:crypto';

export async function invited(browser, SITE, admin, name = 'Pudding Lane Bakers', size = { width: 1280, height: 800 }) {
  const ctx = await browser.newContext({ viewport: size, locale: 'en-GB' });
  try {
    const p = await ctx.newPage();
    p.setDefaultTimeout(15_000);
    const cdp = await ctx.newCDPSession(p);
    await cdp.send('WebAuthn.enable');
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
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
    return { id, origin: new URL(p.url()).origin, key: await p.evaluate(() => localStorage.getItem('nutpub-admin')), landed: new URL(p.url()).pathname, passkey: (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials[0] };
  } finally { await ctx.close(); }
}

// That passkey, on a page of the same artist's: every press of it is signed as theirs, in either engine (Safari's test browser
// has no passkeys of its own). A test one, made for a local server and gone with it. asked: how many times.
export async function passkeyIn(ctx, artist) {
  const { passkey } = artist;
  const b64u = (b) => Buffer.from(b).toString('base64url');
  const at = { asked: 0, closed: false };
  await ctx.exposeFunction('pressPasskey', ({ challenge, origin, rpId }) => {
    at.asked += 1;
    artist.count = (artist.count || 0) + 1; // over all their pages
    if (at.closed) return null;
    const client = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge, origin, crossOrigin: false }));
    const auth = Buffer.concat([createHash('sha256').update(rpId).digest(), Buffer.from([5, 0, 0, 1, artist.count])]); // present, and sure who; the count goes up each time, or the site says it's a copy
    const key = createPrivateKey({ key: Buffer.from(passkey.privateKey, 'base64'), format: 'der', type: 'pkcs8' });
    return { id: b64u(Buffer.from(passkey.credentialId, 'base64')), clientDataJSON: b64u(client), authenticatorData: b64u(auth), signature: b64u(sign('sha256', Buffer.concat([auth, createHash('sha256').update(client).digest()]), key)) };
  });
  await ctx.addInitScript(() => {
    const un = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)).buffer;
    const to = (b) => btoa(String.fromCharCode(...new Uint8Array(b.buffer ?? b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const get = async ({ publicKey: k }) => {
      const r = await window.pressPasskey({ challenge: to(k.challenge), origin: location.origin, rpId: k.rpId });
      if (!r) throw new DOMException('closed', 'NotAllowedError');
      return { id: r.id, getClientExtensionResults: () => ({}), response: { clientDataJSON: un(r.clientDataJSON), authenticatorData: un(r.authenticatorData), signature: un(r.signature) } };
    };
    Object.defineProperty(navigator, 'credentials', { configurable: true, value: { get } });
  });
  return at;
}
