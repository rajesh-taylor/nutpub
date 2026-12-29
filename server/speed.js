// Session 73: page speed, measured on localhost only (never on thenutpub.com). Every local page reports, 15 s after it
// loads, when it first painted, when its next press was ready, when the browser's wallet opened and the bytes it
// loaded, by kind (a stage's own address is new to the browser, so nothing to turn on first). The local server prints
// one line per page in its Terminal tab (and in wrangler's own log file). `?speed` also shows a small box with the same
// figures on that address's pages (a tap hides it); `?speed=0` turns it all off there, `?speed=1` back on.
const local = (url) => /(^|\.)localhost$/.test(url.hostname) || url.hostname === '127.0.0.1';

// Plain script at the top of <head>, so it sees the page's first button come alive and the wallet's own log line.
const TAG = `<script>(() => {
  const q = location.search;
  try {
    if (/[?&]speed=0/.test(q)) localStorage.setItem('nutpub-speed', '0'); else if (/[?&]speed/.test(q)) localStorage.setItem('nutpub-speed', '1');
    if (localStorage.getItem('nutpub-speed') === '0') return;
  } catch {}
  let boxOn = false;
  try { boxOn = localStorage.getItem('nutpub-speed') === '1'; } catch {}
  if (performance.setResourceTimingBufferSize) performance.setResourceTimingBufferSize(3000);
  const ms = (x) => (x == null ? null : Math.round(x));
  const S = { page: location.host + location.pathname, paint: {}, wallet: [] };
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) S.paint[e.name] = ms(e.startTime); }).observe({ type: 'paint', buffered: true }); } catch {}
  try { new PerformanceObserver((l) => { const e = l.getEntries().at(-1); if (e) S.lcp = ms(e.startTime); }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch {}
  const info = console.info.bind(console);
  console.info = (...a) => { const m = /^\\[wallet\\] (\\S+) opened in (\\d+) ms/.exec(String(a[0])); if (m) { S.wallet.push(m[1] + ':' + m[2] + '@' + ms(performance.now())); if (S.sent) send(); } info(...a); };
  // The next press: the fan page's Play, else the first amber button on show; a page with none counts its scripts' end.
  const live = (b) => b && !b.disabled && !b.hidden && b.offsetParent !== null;
  const look = () => {
    if (S.press != null) return;
    const play = document.getElementById('play');
    const b = play || [...document.querySelectorAll('.btn.primary')].find(live);
    if (live(b)) { S.press = ms(performance.now()); S.pressOn = b.id || b.textContent.trim().slice(0, 24); return; }
    if (performance.now() < 30000) requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
  const kind = (u) => {
    const p = new URL(u, location.href);
    if (p.host !== location.host) return /cashu|mint/.test(p.host) ? 'mint' : 'x:' + p.host;
    const x = p.pathname;
    return x.startsWith('/js/') || x.endsWith('.js') ? 'js' : x.endsWith('.css') ? 'css' : x.startsWith('/fonts/') ? 'font'
      : x.startsWith('/set-media/') ? 'media' : /\\.(jpe?g|png|webp|svg|ico|gif)$/.test(x) || x.startsWith('/api/photo') ? 'img'
      : x.startsWith('/api/') ? 'api' : 'other';
  };
  const kb = (n) => (n >= 1e6 ? (n / 1e6).toFixed(2) + 'MB' : Math.round(n / 1e3) + 'K');
  function send() {
    const nav = performance.getEntriesByType('navigation')[0] || {};
    const res = performance.getEntriesByType('resource');
    const g = {}, api = {};
    for (const r of res) {
      const k = kind(r.name);
      const t = g[k] ||= { n: 0, wire: 0, body: 0, raw: 0, cached: 0 };
      t.n += 1; t.wire += r.transferSize || 0; t.body += r.encodedBodySize || 0; t.raw += r.decodedBodySize || 0;
      if (r.encodedBodySize > 0 && r.transferSize === 0) t.cached += 1;
      if (k === 'api' || k === 'mint') {
        const p = (k === 'mint' ? 'mint' : '') + new URL(r.name).pathname.replace(/\\/[0-9a-f]{16,}/g, '/…');
        const a = api[p] ||= { n: 0, sum: 0, max: 0 };
        const d = r.responseEnd - r.startTime; a.n += 1; a.sum += d; a.max = Math.max(a.max, d);
      }
    }
    const big = res.filter((r) => kind(r.name) !== 'api').sort((a, b) => (b.encodedBodySize || b.decodedBodySize) - (a.encodedBodySize || a.decodedBodySize)).slice(0, 4)
      .map((r) => new URL(r.name).pathname.split('/').pop() + ':' + kb(r.encodedBodySize || r.decodedBodySize));
    const out = {
      page: S.page, w: innerWidth, ua: navigator.userAgent, type: nav.type, ttfb: ms(nav.responseStart), html: kb(nav.encodedBodySize || 0),
      fcp: S.paint['first-contentful-paint'] ?? null, lcp: S.lcp ?? null, dcl: ms(nav.domContentLoadedEventEnd), load: ms(nav.loadEventEnd),
      press: S.press ?? null, pressOn: S.pressOn || null, wallet: S.wallet,
      marks: Object.fromEntries(performance.getEntriesByType('mark').map((m) => [m.name, ms(m.startTime)])),
      bytes: Object.fromEntries(Object.entries(g).map(([k, t]) => [k, t.n + ' ' + kb(t.wire) + ' wire ' + kb(t.body) + ' body ' + kb(t.raw) + ' raw' + (t.cached ? ' ' + t.cached + ' cached' : '')])),
      api: Object.fromEntries(Object.entries(api).map(([p, a]) => [p, a.n + 'x avg ' + ms(a.sum / a.n) + ' max ' + ms(a.max)])), big,
    };
    S.sent = true;
    navigator.sendBeacon('/api/speed', new Blob([JSON.stringify(out)], { type: 'text/plain' }));
    if (!boxOn) return;
    let box = document.getElementById('speed-box');
    if (!box) { box = document.createElement('div'); box.id = 'speed-box'; box.onclick = () => box.remove(); document.body.append(box); }
    box.style.cssText = 'position:fixed;left:6px;bottom:6px;z-index:99999;background:#000c;color:#9f9;font:11px/1.3 ui-monospace,monospace;padding:6px 8px;border-radius:6px;max-width:92vw;white-space:pre-wrap';
    box.textContent = 'paint ' + out.fcp + ' ms · press ' + (out.press ?? out.dcl) + ' ms' + (S.wallet.length ? ' · wallet ' + S.wallet.join(' ') : '') + '\\n' + Object.entries(out.bytes).map(([k, v]) => k + ' ' + v.split(' wire')[0].replace(/^\\d+ /, (n) => n + 'x ')).join(' · ');
  }
  addEventListener('load', () => setTimeout(send, 15000));
  addEventListener('pagehide', () => { if (!S.sent) send(); }); // left before then
})();</script>`;

export const speedTag = (url) => (local(url) ? TAG : '');

// One line per page in the local server's Terminal tab. Nothing kept; thenutpub.com answers 404.
const browser = (ua = '') => (/Electron|Claude/.test(ua) ? 'Built-in' : /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Other');
export async function speedLog(c) {
  if (!local(c.url)) return null;
  let s;
  try { s = JSON.parse(await c.req.text()); } catch { return new Response(null, { status: 400 }); }
  const bytes = Object.entries(s.bytes || {}).map(([k, v]) => `${k}=${v}`).join(' | ');
  const api = Object.entries(s.api || {}).map(([k, v]) => `${k} ${v}`).join(' | ');
  console.log(`SPEED ${browser(s.ua)} w${s.w} ${s.page} ${s.type} ttfb=${s.ttfb} fcp=${s.fcp} lcp=${s.lcp} dcl=${s.dcl} load=${s.load} press=${s.press}(${s.pressOn}) wallet=${(s.wallet || []).join(',') || '-'}${Object.entries(s.marks || {}).map(([k, v]) => ` ${k}=${v}`).join('')} html=${s.html}\n  bytes: ${bytes}\n  api: ${api || '-'}\n  big: ${(s.big || []).join(' ')}`);
  return new Response(null, { status: 204 });
}
