// The gig page's settings from its address, every line it says, and its number formats. Nothing here waits for the server.


const $ = (id) => document.getElementById(id);
// ?as=home: someone watching at home (the desktop view), with a pass and wallet of their own, apart from the
// phone in the room, even when both are open in one browser (the demo page).
const AS = new URLSearchParams(location.search).get('as') === 'home' ? 'home' : 'room';
// ?view=ticket: the setup page's picture of the ticket page, whatever this browser already holds and whatever the night.
const TICKET_VIEW = new URLSearchParams(location.search).get('view') === 'ticket';
const CLOSING_VIEW = new URLSearchParams(location.search).get('view') === 'closing'; // Takings' picture of the end of the night
// ?view=player: the Mod page's player (session 55e, <stage>/mod). This page in the Mod page's frame, the picture only,
// signed in as the mod there (a mod watches free, from before the start time). Fans never see it.
const PLAYER = new URLSearchParams(location.search).get('view') === 'player' && top !== self
  && (() => { try { return top.location.pathname === '/mod'; } catch { return false; } })();
if (PLAYER) document.documentElement.classList.add('player-view');
// The new show page (dg01e3): the server says which look this page has (server/app.js page()). A demo's only, until sp01.
const WATCH = document.body.classList.contains('watch');
const KEEP = AS === 'home' ? '-home' : '';
// One screen for every fan (15 Nov, design B): the gig page on its own looks the same with a venue ticket and watching
// online (the four tabs on a phone; the picture, the chat beside it and the cards under it on a laptop). Only the
// Ticket tab differs. AS still says which ticket and wallet this page holds (the venue's, or watching online's).
// Inside a host page too (Show Time's two previews, Plan gig's phone), since 15 Nov: the artist sees exactly what fans
// see. The old room and home views were cleared out in session 74.
const BUY_AHEAD = 3; // seconds before a piece starts that it's bought
const PIECE = 10;
const TOP_UP = 150_000; // test sats in every wallet: a ticket, a drink and plenty of tips
// A Nostr mod (session 55b) is a mod through this page's pass, signed in with their npub: no key of their own.
const NOSTR_MOD = 'nutpub-mod-nostr';
// An artist's stage (<id>.thenutpub.com), where mods come by invite; thenutpub.com, where their passkeys live.
const STAGE_ID = /^(?![\d.]+$)[a-z0-9-]+\.(?:localhost|[^.]+\.[^.]+)$/.test(location.hostname) ? location.hostname.split('.')[0] : null;
const FRONT = `${location.protocol}//${location.host.split('.').slice(1).join('.')}`;
// Every line this page says, in one place (the EN/DE table comes on the languages evening).
const T = {
  play: 'Play', stop: 'Stop',
  perMinute: (n) => (n == null ? 'Not set yet' : `${n} sat${n === 1 ? '' : 's'} a minute`), // a stage with no gig planned yet (session 70)
  freeFirst: (m, n) => `First ${m} minute${m === 1 ? '' : 's'} free, then ${n} sats a minute`,
  freeLeft: (m, n) => `Free for ${m} more minute${m === 1 ? '' : 's'}, then ${n} sats a minute`,
  full: 'Full screen', exitFull: 'Leave full screen',
  spent: (n) => `${Number(n).toLocaleString('en-GB')} sat${n === 1 ? '' : 's'}`,
  stopped: 'Stopped. Nothing more is charged.', stopping: 'Stopping…',
  paused: 'Paused. Nothing more is charged. Press play to rejoin the show, live.',
  budget: (n) => `You’ve reached your limit: ${n} sats tonight. Raise it to keep watching.`,
  liveEnded: 'The stream has stopped.', liveLost: 'The picture stopped. Press play to rejoin.',
  noSound: 'No sound came through: press play again.',
  empty: 'Your wallet’s empty. Top it up to keep playing.',
  ownTip: 'Tip', ownPay: (n) => `Tip ${n} sat${n === 1 ? '' : 's'}`, thanks: 'Thank you!',
  retrying: 'Lost the reply. Asking again with the same payment…',
  retried: 'Same payment, same 10 seconds. Charged once.',
  notReady: 'The show isn’t ready yet.',
  tapVideo: 'Tap the picture to start it.',
  noLive: 'Live video needs a newer browser (on iPhone, iOS 17.1 or later).',
  refused: {
    reused: 'That payment was already used.', wrong_mint: 'Wrong mint.', too_little: 'Not enough.',
    no_dleq: 'The payment carried no signature proof.', bad_dleq: 'The payment’s signature didn’t check out.',
    mint_unreachable: 'The mint isn’t answering.', mint_refused: 'The mint refused the payment.',
    not_locked: 'The payment wasn’t locked to the artist.', wrong_lock: 'The payment was locked to the wrong key.',
    has_refund: 'The payment could come back to you, so it isn’t a payment.', too_small: 'Tips are 21 sats or more.',
  },
};
// What just happened. On the home page it fades after 10 s: read once, it needn't stay.
let sayTimer = null;
// `shine`: good news about sats: Bitcoin orange, a shimmer, and it stays 30 s so it gets seen.
// se24 (session 75): the page's first questions are asked again when the Wi-Fi drops (pub Wi-Fi, a lift), after 1, 2,
// 4 and 8 seconds, then every 15, with "No signal · trying again" on screen until they're answered. Any answer under
// 500 is an answer (a 403 included: only a real 403 makes a new pass); no answer, or a 5xx, is asked again.
const WAITS = [1, 2, 4, 8];
let missing = 0; // questions still waiting on a second try
const signal = () => { const n = document.getElementById('no-signal'); if (n) n.hidden = !missing; };
// What the server put in the page itself (server/standing.js), each used once. Not from a page the browser kept: Back can open an old one.
let given = {};
const navigated = performance.getEntriesByType?.('navigation')[0];
try { if (navigated && navigated.type !== 'back_forward') given = JSON.parse(document.getElementById('w-first')?.textContent || '{}'); } catch {}
async function ask(url, opts) {
  if (given[url]) {
    const it = given[url]; delete given[url];
    return Response.json(it.now ? { ...it, now: it.now + Math.round(performance.now() - navigated.responseStart) } : it); // its clock went on while the page came
  }
  let missed = false;
  for (let i = 0; ; i += 1) {
    let r = null;
    try { r = await fetch(url, opts); } catch {}
    if (r && r.status < 500) { if (missed) { missing -= 1; signal(); } return r; }
    if (!missed) { missed = true; missing += 1; signal(); }
    await new Promise((ok) => setTimeout(ok, (WAITS[i] ?? 15) * 1000));
  }
}
const say = (text, shine = false, ms = 0) => { // ms: how long it stays (session 51: a thank-you, 8 s, not a shine's 30); Infinity: until the next one
  clearTimeout(sayTimer);
  $('status').classList.remove('fade');
  $('status').classList.toggle('shine', shine);
  $('status').textContent = text || '';
  if (text && ms !== Infinity && document.body.classList.contains('wallet-card')) {
    sayTimer = setTimeout(() => {
      $('status').classList.add('fade');
      sayTimer = setTimeout(() => { $('status').textContent = ''; $('status').classList.remove('fade', 'shine'); }, 800);
    }, ms || (shine ? 30_000 : 10_000));
  }
};
const sats = (n) => `${Number(n).toLocaleString('en-GB')} sat${n === 1 ? '' : 's'}`;

export { WATCH, ask, PLAYER, $, AS, TICKET_VIEW, T, sats, KEEP, NOSTR_MOD, TOP_UP, say, CLOSING_VIEW, BUY_AHEAD, PIECE, STAGE_ID, FRONT };
