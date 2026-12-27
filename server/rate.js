// What a bitcoin costs in £, $ and €: CoinGecko's free price API (or mempool.space's), asked at most every 30 minutes, the answer kept in D1.
// CoinGecko down or refusing: the last answer we had, however old (and the page is told it's old). Never had one:
// a fixed rough figure, said plainly, so setup still works.
import { kv, stageDb } from './db.js';
import { json } from './http.js';

const FRESH_FOR = 30 * 60 * 1000; // 30 min: bitcoin seldom moves 0.5% in that time, and fewer asks means fewer refusals
const URL_ = 'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=gbp,usd,eur';
export const FALLBACK = { gbp: 57_000, usd: 76_000, eur: 65_000, at: null, source: 'fixed' }; // rough, 2 Nov 2026

let asking = null; // one question to CoinGecko at a time per Worker
let failedAt = 0;  // after a refusal, wait a minute before asking again

// Two free sources, no key: CoinGecko first (as agreed), then mempool.space, which answers when CoinGecko turns away
// Cloudflare's shared addresses (it does: 429).
const SOURCES = [
  ['coingecko', URL_, (d) => [d?.bitcoin?.gbp, d?.bitcoin?.usd, d?.bitcoin?.eur]],
  ['mempool.space', 'https://mempool.space/api/v1/prices', (d) => [d?.GBP, d?.USD, d?.EUR]],
];
async function ask() {
  const errors = [];
  for (const [source, url, read] of SOURCES) {
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'thenutpub.com (rate, every 30 min)' }, signal: AbortSignal.timeout(4000), cf: { cacheTtl: 1800 } });
      if (!res.ok) throw new Error(`${res.status}`);
      const [gbp, usd, eur] = read(await res.json()).map(Number);
      if (!(gbp > 1000 && usd > 1000)) throw new Error('no price');
      return { gbp, usd, ...(eur > 1000 ? { eur } : {}), at: Date.now(), source }; // € only for display (Takings, 13 Nov)
    } catch (e) { errors.push(`${source} ${String(e.message || e)}`); }
  }
  throw new Error(errors.join(', '));
}

// wn14a: a new stage starts with the site's own rate (kept 30 min on thenutpub.com), so making a demo stage doesn't ask
// CoinGecko again (half a second of every Buy a ticket). Only a fresh one is kept; else the stage asks as before.
export async function seedRate(rate) {
  if (!(Number(rate?.gbp) > 1000 && Number(rate?.usd) > 1000 && Date.now() - Number(rate.at) < FRESH_FOR) || rate.stale) return;
  const { gbp, usd, eur, at, source } = rate;
  await kv.set('rate', { gbp, usd, ...(eur > 1000 ? { eur } : {}), at, source });
}

export async function getRate() {
  const saved = await kv.get('rate');
  if (saved && Date.now() - saved.at < FRESH_FOR) return { ...saved, stale: false };
  if (Date.now() - failedAt < 60_000) return { ...(saved || FALLBACK), stale: true };
  try {
    const rate = await (asking ??= ask().finally(() => { asking = null; }));
    if ((await kv.get('rate'))?.at !== rate.at) await kv.set('rate', rate); // every stage that waited keeps it, not only the one that asked (kp01)
    return { ...rate, stale: false };
  } catch (e) {
    failedAt = Date.now();
    console.log(`rate: ${String(e.message || e)}; using ${saved ? 'the last one' : 'the fixed one'}`);
    return { ...(saved || FALLBACK), stale: true };
  }
}

// The price for a payment being written down (kp01): the last one this stage kept, with the time it was read, or null.
// Never waited for, and never the fixed one. Over 30 minutes old: a new one is asked for behind the payment, for the next.
export async function rateKept() {
  try {
    const saved = await kv.get('rate');
    if (!(Date.now() - saved?.at < FRESH_FOR)) { const asked = getRate().catch(() => {}); stageDb()?.later?.(asked); }
    return saved?.at && saved.source !== 'fixed' ? { gbp: saved.gbp, at: saved.at } : null;
  } catch (e) {
    console.log(`rate: ${String(e.message || e).slice(0, 120)}`);
    return null;
  }
}

export function mountRate(route) {
  route('GET', '/api/rate', async () => json(await getRate(), 200, { 'Cache-Control': 'public, max-age=60' }));
}
