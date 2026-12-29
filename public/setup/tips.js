// Plan gig, under the tip buttons: tips for the chat (session as01c). Set aside here, weeks ahead or on the night, and taken back until
// they're left; they're left from Show Time, never from here. The bar itself: client/gifts.js, the artist's wallet: client/asides.js.
import { giver } from '/js/gifts.js';
import { api, $, key } from './main.js';

let gv = null; let purse = null; let gbp = null;
const asides = () => (purse ||= import('/js/asides.js').then((m) => m.asides({ key, set: (g) => gv.set(g), progress: (p) => gv.progress(p), say: (t) => gv.say(t) })).catch((e) => { purse = null; throw e; }));
export async function drawTips(eye) {
  if (!gv) {
    gv = giver({ artist: true, plan: true, eye, gbp: () => gbp, asides, back: () => api('POST', '/api/admin/gifts/back') });
    $('chat-tips').append(gv.box);
    fetch('/api/rate').then((r) => r.json()).then((r) => { gbp = r.gbp; again(); }).catch(() => {});
    document.addEventListener('visibilitychange', again);
    let left = null; try { left = localStorage.getItem('nutpub-asides'); } catch {}
    if (left) asides().then((a) => a.goOn()).catch(() => {}); // the page was closed half way
  }
  await again();
}
const again = async () => { if (!document.hidden) gv.set(await api('GET', '/api/admin/gifts').catch(() => null)); };
