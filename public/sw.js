// A page kept for when there's no signal (session wn14e): the door phone's page, and a fan's own ticket. Only those two
// register this, each for its own address (client/keep-page.js saves the copy); everything else on the site never meets it.
// The site is always asked first, so a deploy shows at the next open; the kept copy answers when the site can't be reached,
// answers with an error, or takes longer than 4 seconds. Nothing under /api is ever kept, but the gig's own photo.
const WAIT = 4000;
const FIXED = /[?&]v=\w|^\/js\/chunks\/|^\/fonts\//; // a file whose address changes when it does: the kept one is the same one
addEventListener('install', () => skipWaiting());
addEventListener('activate', (e) => e.waitUntil(clients.claim()));

async function keptCopy(url, page) {
  const names = (await caches.keys()).filter((n) => n.startsWith('np-')).sort().reverse();
  for (const n of names) {
    const r = await (await caches.open(n)).match(page ? url.pathname : url.href);
    if (r) return r;
  }
  return null;
}
async function answer(request, url, page) {
  const kept = await keptCopy(url, page).catch(() => null);
  if (!kept) return fetch(request);
  if (!page && FIXED.test(url.pathname + url.search)) return kept;
  const site = fetch(request).then((r) => (r.status >= 500 || r.status === 429 ? kept : r), () => kept);
  return Promise.race([site, new Promise((ok) => setTimeout(() => ok(kept), WAIT))]);
}
addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || (url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/show/photo/'))) return;
  const page = e.request.mode === 'navigate';
  if (page ? /[?&](view|live|as|look)\b/.test(url.search) : !['script', 'style', 'font', 'image'].includes(e.request.destination)) return;
  e.respondWith(answer(e.request, url, page));
});
