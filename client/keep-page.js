// Keeps this page on the phone so it opens with no signal (session wn14e): the door's page once the door is open, a fan's
// ticket page once they have a ticket for the room. One whole set at a time, all from the same deploy: the page, its CSS,
// fonts, scripts (followed from one to the next) and photo. An older set goes only when the new one is complete.
// public/sw.js answers with it when the site can't. Nothing in here is anybody's: the page as the site gives it to anyone.
const able = () => 'serviceWorker' in navigator && 'caches' in window && top === self;
const versionOf = (html) => String(html).match(/\/js\/[a-z-]+\.js\?v=([\w.-]+)/)?.[1] || '';
const get = async (url, cache = 'default') => {
  const r = await fetch(url, { cache, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r;
};
// The other files a file asks for, by its own words.
export const asks = (text, type, base) => {
  const find = { html: /(?:href|src)="(\/[^"]+\.(?:css|js)(?:\?[^"]*)?)"/g, css: /url\(\s*["']?([^"')]+)["']?\s*\)/g, js: /["'](\.{1,2}\/[\w./-]+\.js)["']/g }[type];
  return [...new Set([...text.matchAll(find)].map((m) => m[1]).filter((u) => /^\.{0,2}\//.test(u)).map((u) => new URL(u, base).href))];
};
const NOT = /door-look|\/wallet-|\/judge/; // drawings, and what a page with no signal can't use

const scopeOf = (path) => path.replace(/\.html$/, '');
let keeping = null;
// path: the page; paths: every address it opens at; also: pictures. Once a page; true when it's kept.
export const keepPage = (name, { path, paths = [path], also = [] }) => (keeping ??= able() ? keep(name, path, paths, also).catch(() => { keeping = null; return false; }) : Promise.resolve(false));
async function keep(name, path, paths, also) {
  const html = await (await get(path, 'no-cache')).text();
  const v = versionOf(html);
  if (!v) return false;
  const id = `np-${name}-${v}`;
  const cache = await caches.open(id);
  const todo = [...asks(html, 'html', location.href), ...also.map((u) => new URL(u, location.href).href)];
  const seen = new Set();
  while (todo.length) {
    await Promise.all(todo.splice(0, 6).map(async (u) => {
      if (seen.has(u) || NOT.test(u) || new URL(u).origin !== location.origin) return;
      seen.add(u);
      let r = await cache.match(u);
      const type = /\.(css|js)(\?|$)/.exec(u)?.[1];
      if (!r) { try { r = await get(u); } catch (e) { if (type) throw e; return; } await cache.put(u, r.clone()); } // a picture or a font short: still a page
      if (type) todo.push(...asks(await r.text(), type, u));
    }));
  }
  if (versionOf(await (await get(path, 'no-cache')).text()) !== v) { await caches.delete(id); return false; } // a deploy meanwhile: the next visit keeps the new one
  const marked = html.replace('<html', '<html data-kept');
  for (const p of new Set(paths)) await cache.put(new URL(p, location.href).href, new Response(marked, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
  for (const n of await caches.keys()) if (n.startsWith(`np-${name}-`) && n !== id) await caches.delete(n);
  for (const p of new Set(paths)) await navigator.serviceWorker.register('/sw.js', { scope: scopeOf(p) });
  return true;
}
// Forgotten: the kept page and its worker go.
export async function dropPage(name, paths = ['/door.html']) {
  if (!able()) return;
  try { await keeping; } catch {}
  keeping = null;
  try { sessionStorage.removeItem(AGAIN); } catch {}
  try {
    for (const n of await caches.keys()) if (n.startsWith(`np-${name}-`)) await caches.delete(n);
    for (const r of await navigator.serviceWorker.getRegistrations()) if (paths.some((p) => new URL(r.scope).pathname === scopeOf(p))) await r.unregister();
  } catch {}
}
// Opened from the kept copy, and the site answers again: the new page, if there's been a deploy since (always: in any
// case, for a page whose words come inside it).
export const wasKept = () => 'kept' in document.documentElement.dataset;
// Once in 5 minutes at most: on a slow site the new open would be the kept copy again, and again.
const AGAIN = 'nutpub-fresh';
export function mayReload(store, now) {
  try { if (now - Number(store.getItem(AGAIN) || 0) < 5 * 60_000) return false; store.setItem(AGAIN, String(now)); return true; } catch { return false; }
}
const session = () => { try { return sessionStorage; } catch { return null; } };
let looking = false;
export async function freshen(always = false) {
  if (!wasKept() || looking) return;
  looking = true;
  try {
    const now = versionOf(await (await get(location.pathname, 'no-cache')).text());
    if (now && (always || now !== versionOf(document.querySelector('script[type="module"][src]')?.getAttribute('src')))) { if (mayReload(session(), Date.now())) { location.reload(); return; } } else if (now) delete document.documentElement.dataset.kept;
  } catch {}
  looking = false;
}
