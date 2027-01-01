// Sats left in this browser from an earlier night (session ty01b): the show page marks them, and the next gig's ticket page says so in one
// line, with no wallet opened for it. The mark is there at once, so the page is drawn whole; then the coins themselves are counted, by
// reading Coco's own list (@cashu/coco-indexeddb), and a mark that's no longer true goes. Two wallets a browser, the room's and watching
// online's, and each can have a note on its way out too (viewer/moveout.js). Rules: test/left.test.js.
export const KEEPS = ['-home', '']; // watching online's first: that's where most are left
const MARK = (keep) => `nutpub-left${keep}`;
export const NOTE = (keep) => `nutpub-note${keep}`;
const read = (store, key) => { try { return JSON.parse(store.getItem(key) || 'null'); } catch { return null; } };
const bare = (url) => String(url || '').replace(/\/+$/, '');
// Which night a mark is about.
export const nightKey = (show) => `${show?.date || ''} ${show?.artist || ''}`.trim();

// The show page's: sats in this wallet, the night they were first there, and their mint. Gone with the last of them. A later night never
// takes over an earlier one's, nor a gig on another mint: its wallet says 0 of these.
export function markLeft(keep, sats, night, mint = '', store = globalThis.localStorage) {
  try {
    const was = read(store, MARK(keep));
    if (was?.mint && bare(was.mint) !== bare(mint)) return;
    if (!sats) store.removeItem(MARK(keep));
    else if (!was?.night) store.setItem(MARK(keep), JSON.stringify({ night: night || '?', mint: bare(mint) }));
  } catch {}
}
export const noteLeft = (keep, store = globalThis.localStorage) => { const n = read(store, NOTE(keep)); return n?.token && n.amount > 0 ? n : null; };
export const mintLeft = (keep, store = globalThis.localStorage) => read(store, MARK(keep))?.mint || '';
// The wallets with sats from another night, [] with none. night: the gig on this page.
export const leftFrom = (night, store = globalThis.localStorage) => KEEPS.filter((keep) => {
  if (noteLeft(keep, store)) return true;
  const mark = read(store, MARK(keep));
  return !!mark?.night && mark.night !== night;
});
// This browser watched tonight, on this side.
const SAW = (keep) => `nutpub-saw${keep}`;
export function markSaw(keep, night, store = globalThis.localStorage) { try { store.setItem(SAW(keep), night); } catch {} }
export const sawOn = (keep, night, store = globalThis.localStorage) => { try { return store.getItem(SAW(keep)) === night; } catch { return false; } };
// Which side somebody watched from (viewer/who.js whereTo, once the night's over): 2, sats are left there; 1, they watched; 0, neither.
export const stakeIn = (keep, night, store = globalThis.localStorage) => (noteLeft(keep, store) || read(store, MARK(keep))?.night ? 2 : sawOn(keep, night, store) ? 1 : 0);
export const walletAt = (keep) => `/wallet.html?${keep ? 'as=home&' : ''}left`;

// The sats in one wallet, or null: nobody can say. It's only looked at: a list that isn't there is never made, and it's shut at once, so
// the wallet itself never waits for it.
export function countLeft(keep, mint = '', idb = globalThis.indexedDB) {
  return new Promise((ok) => {
    let req;
    try { req = idb.open(`nutpub${keep}`); } catch { ok(null); return; }
    let none = false;
    req.onupgradeneeded = () => { none = true; req.transaction.abort(); };
    req.onerror = (e) => { e.preventDefault?.(); ok(none ? 0 : null); };
    req.onblocked = () => ok(null);
    req.onsuccess = () => {
      const db = req.result;
      const done = (n) => { db.close(); ok(n); };
      try {
        const all = db.transaction('coco_cashu_proofs', 'readonly').objectStore('coco_cashu_proofs').index('state').getAll('ready');
        all.onsuccess = () => done(all.result.reduce((t, p) => t + (!mint || bare(p.mintUrl) === bare(mint) ? Number(p.amount) || 0 : 0), 0));
        all.onerror = () => done(null);
      } catch { done(null); }
    };
  });
}
// Counted: marks that are no longer true go.
export async function sureLeft(night, { store = globalThis.localStorage, count = countLeft } = {}) {
  for (const keep of leftFrom(night, store)) {
    if (noteLeft(keep, store)) continue;
    const mint = mintLeft(keep, store);
    if ((await count(keep, mint)) === 0) markLeft(keep, 0, '', mint, store);
  }
  return leftFrom(night, store);
}
