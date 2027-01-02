// The NutPub's pages and API, for one stage at a time: index.js (the Worker) picks the stage and its database, then
// hands the request here (straight away for Longy's on D1, through the stage's Durable Object for the others).
// Static files (CSS, JS, fonts, photos) are served by Cloudflare straight from the assets; this answers the pages
// (to add fresh ?v= links), the show's own address (/longy) and /api/*.
import { qrArt } from '../client/qr-art.js';
import { configure, VERSION, ASSETS, PASS_KEY, PASS_CERT, GWALLET_KEY, FEE_PERCENT } from './config.js';
import { speedTag, speedLog } from './speed.js';
import { mintUrl, mintTest } from './mint.js';
import { kv, stageDb, adminKey, siteUrl } from './db.js';
import { json, chain, body, same } from './http.js';
import { mountSet } from './set.js';
import { mountDoor } from './door.js';
import { mountTakings, artistKey } from './takings.js';
import { mountRecover } from './recover.js';
import { mountTakingsSeal } from './takings-seal.js';
import { mountPlans, plansFor, calledForAll } from './plans.js';
import { mountPhoto, photoInfo } from './photo.js';
import { mountMyTicket } from './myticket.js';
import { shotOf, isFree } from '../client/ticketview.js';
import { mountLive, useStream, filmPlays } from './live.js';
import { mountReplay } from './replay.js';
import { mountUpfront } from './upfront.js';
import { mountGifts } from './gifts.js';
import { mountRate } from './rate.js';
import { mountMods } from './mods.js';
import { mountChat } from './chat.js';
import { mountLandlord } from './landlord.js';
import { mountWallet } from './wallet.js';
import { mountGoogleWallet } from './gwallet.js';
import { mountPasskeys } from './passkey.js';
import { mountHandoff } from './handoff.js';
import { landsOn, FIRST } from './landing.js';
import { mountNostr } from './nostr.js';
import { mountNutzaps, nutzapInfo } from './nutzap.js';
import { mountNostrLive, practiceGig } from './nostrlive.js';
import { mountStageDoor, closesAt } from './stages.js';
import { mountJoin } from './join.js';
import { mountCrew, producerOf } from './crew.js';
import { mountStripe, cardTipsInfo } from './stripe.js';
import { mountCardTickets, cardTicketsInfo, demoCard } from './cardticket.js';
import { roomFull } from './places.js';
import { mountRefunds, refundsInfo } from './refunds.js';
import { mountDemoTip } from './demotip.js';
import { filled } from './standing.js';
import { setlist, finished, again, cue, cueTimes, tryNow, judged, judgedNow, showAfresh, FAN_DEMOS, tryAt } from './setlist.js';
import { keepMoved } from './closing.js';
import { holdFree, demoGig, held } from './onsale.js';
import { pricesNow } from './follow.js';
import { current, stageNow, notOpen, publicShow, replayPrice, replayMinPence, freeStatus, saveShow, nextGig, listTemplates, saveTemplate, loadTemplate, deleteTemplate } from './shows.js';

const routes = [];
// route(method, '/exact/path' or /regex with (?<named>) groups/, ...steps)
const route = (method, path, ...steps) => routes.push({ method, path, run: chain(...steps) });
const redirect = (to) => (c) => Response.redirect(new URL(to, c.url), 301);

// ---- Pages. Every page links its CSS and JS with ?v=<this deploy>, so a new deploy is a new URL and phones fetch
// it at once. No strip across the top since fr01: whatever is a Demo says so itself, beside its price.
// No other site can show a page inside its own (a press there could be a trick); Show Time, Plan gig and the Mod page show ours.
const OURS = { 'Content-Security-Policy': "frame-ancestors 'self'", 'X-Frame-Options': 'SAMEORIGIN' };
// Every piece of script a page starts from, named in its head (scripts/needs.js): asked for at once, not one after another.
let NEEDS;
const needs = () => (NEEDS ??= ASSETS.fetch(new URL('https://site/js/needs.json')).then((r) => (r.ok ? r.json() : {})).catch(() => { NEEDS = null; return {}; }));
const preload = (list = []) => list.map((f) => `<link rel="modulepreload" href="/js/${f}">`).join('');
const page = (file) => async (c) => {
  const res = await ASSETS.fetch(new URL(`/${file}`, c.url));
  if (!res.ok) return null;
  let html = await res.text();
  html = html.replace(/(["'])(\/(?:[a-z-]+\.css|(?:js\/)?[a-z-]+\.js))\1/g, `$1$2?v=${VERSION}$1`);
  const all = await needs();
  const pieces = new Set([...html.matchAll(/<script type="module"[^>]* src="\/js\/([a-z-]+\.js)\?/g), ...html.matchAll(/\bimport [^;'"]+ from '\/js\/([a-z-]+\.js)\?/g)].flatMap((m) => all[m[1]] || []));
  if (file === 'ticket.html' && c.url.searchParams.has('mine')) for (const f of all.look || []) pieces.add(f); // in Your ticket's phone (up01b)
  if (pieces.size) html = html.replace('</head>', () => `${preload([...pieces])}\n</head>`);
  html = html.replace(/<head[^>]*>/, (m) => m + speedTag(c.url)); // session 73: localhost only, with ?speed
  // The new show page (dg01e3): the same page with its own styles, and client/viewer/watch.js lays it out. Every gig's since sp01, but
  // for the front page's practice gigs (setlist.js judged), and those have it with ?new. ?old opens the one before it, until that's deleted.
  const asked = (k) => c.url.searchParams.has(k);
  if (file === 'index.html' && (asked('new') || (await tryNow()) || (!asked('old') && !(await judgedNow())))) html = html.replace('/app.css?', '/watch.css?').replace('<body class="viewer"', '<body class="viewer watch"');
  if (file === 'stage.html' && stageDb().kept) html = html.replace('<html lang="en">', '<html lang="en" class="own">'); // an artist's own stage: straight on, nothing navy on the way
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', ...OURS } });
};
route('GET', '/pocket.html', redirect('/wallet.html')); // its name before 6 Oct
route('GET', '/takings.html', redirect('/takings')); // the artist-only page, before 3 · Takings
// The home page; on an artist's own stage (<id>.thenutpub.com) its setlist, the stage's home.
// thenutpub.com opens on the three demo gigs again (Rajesh 8 Dec), until the new home page is done; the cream home
// page (session 70) stays at /home.html. (15 Nov to 28 Nov it opened on Judge for yourself too.)
route('GET', '/', (c) => page(stageDb().id ? 'stage.html' : 'judge.html')(c));
route('GET', /^\/(?<file>[a-z-]+\.html)$/, (c) => page(c.params.file)(c));
// The night's pages: 1 Show setup, 2 Doors, 3 The show, 4 End night (/takings).
route('GET', '/setup', page('setup.html'));
route('GET', '/cellar', page('setup.html'));
route('GET', '/keys', page('setup.html')); // Your keys (session 77): passkeys, the 12 words, the spare, Lost or stolen device // Cellar (session 46): the same page, showing what an artist sets once
route('GET', '/crew', (c) => (stageDb().id ? Response.redirect(new URL('/', c.url), 302) : page('crew.html')(c))); // producers' and mods' way in (thenutpub.com only, session 55)
// Judge for yourself: the three gig cards (thenutpub.com only), on /demo since session 70; /judge, its address before,
// forwards there (the browser keeps the #… on the way).
route('GET', '/demo', (c) => (stageDb().id ? Response.redirect(new URL('/', c.url), 302) : page('judge.html')(c)));
route('GET', '/judge', (c) => Response.redirect(new URL(stageDb().id ? '/' : '/demo', c.url), 302));
route('GET', '/landlord', (c) => (stageDb().id ? Response.redirect(new URL('/', c.url), 302) : page('landlord.html')(c))); // the NutPub's own list (np01); nothing links to it
route('GET', '/join', (c) => (stageDb().id ? Response.redirect(new URL('/', c.url), 302) : page('join.html')(c))); // an artist's invite (session 70)
route('GET', '/menu', page('menu.html')); // Pub Menu: off every menu since session 45 (the Kitchen says it); kept for old links
route('GET', '/kitchen', page('kitchen.html')); // The Kitchen (session 43): what the NutPub does, a tick chip each, from the Pub Menu
route('GET', '/privacy', page('privacy.html')); // session 85b: from every ticket page's footer; its words come later
route('GET', '/support', page('support.html'));
route('GET', '/meetups', (c) => (stageDb().id ? Response.redirect(new URL('/', c.url), 302) : page('meetups.html')(c))); // Free meetups (fm01)
route('GET', '/agents', page('agents.html')); // The Pub Board (session 43 as The Regulars): AI agents, the 402 today and MCP on refueler.io
route('GET', '/board', page('agents.html')); // the Pub Board (Rajesh 24 Nov, session 60)
route('GET', '/noticeboard', page('agents.html')); // its name from session 45 to 59; kept, like /agents, for old links
route('GET', '/doors', redirect('/show')); // its own page for a day, 9 Nov
route('GET', '/show', page('show.html'));
route('GET', '/practice', (c) => (stageDb().id ? page('practice.html')(c) : Response.redirect(new URL('/', c.url), 302))); // bt02: the door practice (a demo stage)
// dg01a: a demo's own address. The page makes the stage, never the link itself: a chat app looking at a link starts nothing.
route('GET', /^\/try\/(?<demo>[a-z]+)$/, (c) => (stageDb().id ? Response.redirect(new URL('/', c.url), 302) : tryAt(c.params.demo) ? page('try.html')(c) : null));
route('GET', '/mod', page('mod.html')); // the Mod page (session 55e): a gig's moderators, signed in as now (passkey or Nostr)
route('GET', '/takings', page('night-takings.html'));
route('GET', '/my-ticket', (c) => (stageDb().id ? page('my-ticket.html')(c) : Response.redirect(new URL('/', c.url), 302))); // or01b: where an invite opens, the artist's own ticket
route('GET', '/ticket', (c) => ticketPage(c)); // session 85: the gig's ticket page, always here (the gig's link shows it until live)
route('GET', '/last-orders', redirect('/takings')); // its name before 29 Oct

route('POST', '/api/speed', speedLog); // session 73: a page's own timings, printed by the local server only

// Is everything up? The server and the mint.
// Session 73: the mint's name and version kept 5 minutes per mint (every page asks on opening: 130–475 ms each time
// before). Only what /v1/info says about itself; nothing about coins, which are always asked fresh (gate.js).
const mintInfos = new Map();
async function mintInfo(url) {
  const kept = mintInfos.get(url);
  if (kept && Date.now() - kept.at < 300_000) return kept.info;
  const info = await fetch(`${url}/v1/info`, { signal: AbortSignal.timeout(3000), cf: { cacheTtl: 300 } }).then((r) => r.json());
  mintInfos.set(url, { info, at: Date.now() });
  return info;
}
route('GET', '/api/health', async (c) => {
  let mint;
  try {
    const info = await mintInfo(mintUrl());
    mint = { ok: true, url: mintUrl(), name: info.name, description: info.description, version: info.version };
  } catch (e) {
    // A public page: the mint's own error goes to the log, a plain word to the page (session 68).
    console.log(`health: mint ${String(e.message || e).slice(0, 120)}`);
    mint = { ok: false, url: mintUrl(), error: e.name === 'TimeoutError' ? 'timed out' : 'no answer' };
  }
  return json({ ok: mint.ok, firstBoot: await kv.get('firstBoot'), mint: { ...mint, test: mintTest() }, site: siteUrl(c) });
});

// ---- The host's pages (/setup.html#k=<admin key>): the account holder's settings for the show.
const isAdmin = (c) => same(c.req.headers.get('X-Admin'), adminKey()); // in the same time, right or wrong (session 68)
const admin = async (c) => ((await isAdmin(c)) ? null : json({ error: 'forbidden' }, 403));
// The site made to fail on purpose (wn14e), to try the door and a ticket on real phones: a practice stage only (never an
// invited artist's), by its own setup key, for at most 30 minutes. All but the artist's own questions answer 503.
const practice = () => !!(stageDb()?.id && !stageDb().kept && !stageDb().mint);
const testDown = async (url) => practice() && !url.pathname.startsWith('/api/admin/') && Number(await kv.get('testDown', 0)) > Date.now();
route('POST', '/api/admin/test-down', admin, async (c) => {
  if (!practice()) return json({ error: 'forbidden' }, 403);
  const minutes = Math.min(30, Math.max(0, Number((await body(c))?.minutes) || 0));
  await kv.set('testDown', Date.now() + minutes * 60_000);
  return json({ until: Date.now() + minutes * 60_000 });
});
// Session 55: the artist (the setup key) or their show producer (a key of their own, crew.js). Only the routes on the
// producer's list take `crew`; every other admin route stays the artist's alone.
const roleOf = async (c) => ((await isAdmin(c)) ? 'artist' : (await producerOf(c)) ? 'producer' : null);
const crew = async (c) => ((await roleOf(c)) ? null : json({ error: 'forbidden' }, 403));
const keep = async (c) => ((await roleOf(c)) === 'producer' ? { keep: true } : {}); // a producer's save keeps the artist's own fields
const unsplit = (show) => ({ ...show, lightning: '', splits: [] }); // empty, so the page's own code runs as for the artist
// What a save sends back: a producer's copy has no splits or Lightning address in it.
const forRole = async (c, out) => ((await roleOf(c)) === 'producer' ? { ...out, show: unsplit(out.show) } : out);
const attempt = (fn) => async (c) => {
  try { return json(await fn(c)); } catch (e) { return json({ error: String(e.message || e), ...e.extra }, 400); }
};

// What every viewer page reads: the show's settings, the photo and the owners' public keys (every payment is locked
// to one). The artist's Lightning address and the stream's server and key go to the host's pages only.
route('GET', '/api/show', async (c) => {
  await pricesNow(c);
  const now = await current(c);
  const role = await roleOf(c);
  // A producer's pages: the stream's details, never the splits or the artist's Lightning address.
  const shown = role === 'artist' ? now.show : role === 'producer' ? unsplit(now.show) : publicShow(now.show);
  const [{ photo, photos, shelf, roles, pictures, colours }, artist] = await Promise.all([photoInfo(now.show), artistKey()]);
  // judge: a stage made by a gig card on /judge, where nothing asks for a passkey (Rajesh 14 Nov).
  const list = stageDb().id ? await kv.get('setlist', null) : null;
  const judge = judged(list); // a fan's page only (bt01, bt02, dg01a): no Judges' list
  // gig: which judge's gig ('pickle' is gig 3, the night at the venue: its one optional passkey step, session 39).
  // bare: no picture of its own, on Your ticket or an invited artist's stage: none, never Longy's (sp01).
  // draft, anyNumber: a gig from Your ticket, not opened yet; one with no number of places typed (myticket.js).
  return json({ ...now, making: role === 'artist' ? now.making : undefined, draft: notOpen(now), anyNumber: !!now.making && !now.show.capacity, bare: (!!now.making || !!stageDb().kept) && !Object.values(pictures).some(Boolean), called: role ? plansFor(now.called) : calledForAll(now.called), show: shown, photo, photos, shelf, roles, pictures, colours, artistKey: artist, nutzap: await nutzapInfo(artist), judge, gig: judge ? list.at ?? null : null, demo: await tryNow(), asDemo: demoGig(now.show), testMoney: mintTest() && !isFree(now.show), film: filmPlays(), cues: await cueTimes(), cardTips: await cardTipsInfo(), cardTickets: await cardTicketsInfo(now.show), demoCard: await demoCard(), refunds: await refundsInfo(), mint: { url: mintUrl(), test: mintTest() }, walletCards: { apple: !!(PASS_KEY && PASS_CERT), google: !!GWALLET_KEY }, replay: await replayPrice(now.show), fee: FEE_PERCENT, ...(role === 'artist' ? { least: replayMinPence(now.show) } : {}), ...(role ? { free: await freeStatus(now.show), role, freeOnly: held(), practice: (await practiceGig()) || demoGig(now.show) } : {}) });
});
// The show page's link as a QR code (posters, the screen in the room). Public: so is the link. ?to=ticket: the ticket
// page's own (its Or scan to buy on your phone, 8 Dec: after the start time the gig's link opens the night, not the
// ticket), with ?as=home for a Watch online ticket. &get=1, a free gig's ticket page only (tp09): the scan is the asking, so
// the page it opens gets the ticket by itself (client/ticketpage.js). A poster's opens the page: it may only be a look.
route('GET', '/api/show/qr.svg', async (c) => {
  const q = new URL(c.url).searchParams;
  const { show, path } = await current(c);
  const link = q.get('to') === 'ticket' ? `${siteUrl(c)}/ticket${q.get('as') === 'home' ? '?as=home' : ''}${q.get('get') && isFree(show) ? '#get' : ''}` : `${siteUrl(c)}${path}`;
  // tp09: drawn as the ticket's door QR is, the corners in the picture's own colour (client/qr-art.js).
  const { colours } = await photoInfo(show);
  return new Response(qrArt(link, { eye: colours?.eye }), { headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-cache' } });
});
// With the replay's price and the free stream's (session 35): Plan gig's cards follow each save.
route('PUT', '/api/admin/show', crew, attempt(async (c) => {
  const now = await saveShow(await body(c), await keep(c));
  return forRole(c, { ...now, draft: notOpen(now), called: plansFor(now.called), replay: await replayPrice(now.show), free: await freeStatus(now.show) });
}));
// Finish gig. On a stage it also ticks the gig off the setlist and opens the next one (setlist.js).
// The page sends what its Move took out (the amount and the mint's fee), for the gig's receipt; it's only kept on the
// gig's line (closing.js), never checked: the money already left.
route('POST', '/api/admin/next-gig', admin, attempt(async (c) => { await keepMoved((await body(c))?.moved); const out = await nextGig(); const list = await finished(c.env); return list ? { ...(await current({})), setlist: list } : out; }));
route('POST', '/api/admin/setlist/again', admin, attempt(async (c) => {
  const step = String((await body(c))?.step || '');
  const list = await again(step, c.env);
  if (!list) throw new Error('That gig isn\u2019t on this stage\u2019s setlist.');
  return { setlist: list, path: (await current(c)).path };
}));
// Gig 3 on a judge's stage: End night calls last orders first (setlist.js, session 40).
// An example gig's chat line, due now in a viewer's set (setlist.js): posted once, whoever asks first.
route('POST', '/api/try/show', async () => ((await showAfresh()) ? json({ ok: true }) : json({ error: 'not_found' }, 404))); // a demo's show, from the start (dg01e2)
route('POST', '/api/cue', attempt(async (c) => ({ posted: await cue(Number((await body(c))?.n)) })));
// `fan`: the fan's page as the judge should first see it: Longy's and Frankie's online (Rajesh 15 Nov: the venue's page
// put the venue ticket first, so judges bought it to get in); gig 3's at the venue.
route('GET', '/api/admin/setlist', crew, attempt(async (c) => {
  const list = await setlist(c.env);
  const { path } = await current(c);
  // passkey: the artist's passkey that opens this stage (Cellar's row), null if none yet; not on Longy's own stage.
  const passkey = stageDb()?.id ? await kv.get('artist-passkey', null) : undefined;
  // role: which of the artist's pages this browser sees (session 55); crew: the producer's name, for their chip.
  const role = await roleOf(c);
  return { setlist: list, path, fan: ['longy', 'frankie'].includes(list?.at) ? `${path}?as=home` : path, closes: closesAt(stageDb()?.made), passkey: role === 'artist' ? passkey : undefined, role, ...(role === 'artist' && !list ? await landsOn((await current(c)).show) : {}), ...(role === 'producer' ? { crew: (await producerOf(c)).name } : {}) };
}));
mountHandoff(route, admin, async (c, key, first) => {
  if (!stageDb().kept) return {};
  const at = await landsOn((await current(c)).show);
  if (!first || at.to !== '/my-ticket') return at;
  // Your ticket itself is asking: what it starts from comes with the key, in the one answer.
  const ask = (path) => serve(new Request(new URL(path, c.url), { headers: { 'X-Admin': key } }), c.env).then(async (r) => [path, { ok: r.ok, status: r.status, data: await r.json() }]).catch(() => null);
  return { ...at, first: Object.fromEntries((await Promise.all(FIRST.map(ask))).filter(Boolean)) };
}); // Sign in on your phone: a one-time QR on Plan gig
route('GET', '/api/admin/templates', crew, attempt(() => listTemplates()));
// A producer's template keeps the artist's splits in it, so the artist loading it later loses nothing.
route('POST', '/api/admin/templates', crew, attempt(async (c) => {
  const b = await body(c);
  const own = (await keep(c)).keep ? (({ artist, page, lightning, splits }) => ({ artist, page, lightning, splits }))((await current(c)).show) : {};
  return saveTemplate(b?.name, { ...b?.show, ...own });
}));
route('POST', '/api/admin/templates/load', crew, attempt(async (c) => forRole(c, await loadTemplate((await body(c))?.name, await keep(c)))));
route('POST', '/api/admin/templates/delete', crew, attempt(async (c) => deleteTemplate((await body(c))?.name)));

let PHOTOS;
let IMAGES; // Cloudflare's Images: the photos' sized copies (server/photo.js)
const pass = mountSet(route);
mountDoor(route, admin, pass, crew);
mountTakings(route, admin);
mountPhoto(route, admin, () => PHOTOS, () => IMAGES, async () => (await current({})).show);
mountLive(route, admin, pass, crew);
mountReplay(route, pass);
mountUpfront(route, admin, crew);
mountGifts(route, admin, crew, pass); // tips for the chat: set aside, left, taken (as01c)
mountRate(route);
mountMods(route, admin, crew);
mountChat(route, admin, crew); // a safer chat: Quiet, the artist's words, their Nostr mute list (session 55c)
mountLandlord(route); // the NutPub's own sign-in: every gig, and three tools on its page (np01)
mountWallet(route);
mountGoogleWallet(route);
mountPasskeys(route, pass);
mountNostr(route, pass);
mountNutzaps(route, admin, artistKey, crew);
mountNostrLive(route, admin); // the gig listed live on Nostr (NIP-53, session 55d): the artist's browser signs it
mountStageDoor(route); // the artist's passkey, Back to your gigs, the judges' stages (thenutpub.com only)
mountJoin(route, admin); // artists by invite, from Rajesh's own Cellar (thenutpub.com only, session 70)
mountRecover(route, admin); // the 12 words win the gig back (stages only, session 54)
mountMyTicket(route, admin); // Your ticket: made a part at a time, then opened with a press (or01b)
mountPlans(route, admin); // Postpone and Cancel (mo36a)
mountTakingsSeal(route, admin); // the takings key kept with the artist's passkey (stages only, session 76)
mountCrew(route, admin); // show producers by invite (stages only, session 55)
mountStripe(route, admin, pass); // Connect with Stripe in Cellar: card money straight to the artist's own account (session 62)
mountCardTickets(route, pass); // tickets by card, the same ticket as a sats one (session 80)
mountDemoTip(route, pass); // a tip by the demo's own card (dg01e3)
mountRefunds(route, admin); // the artist's refund policy, set once in Cellar, said before paying (session 82)

// Session 85 (board tp01): the gig's one link opens the ticket page until the show is live (doors), the player page from
// then on (open, on, closed) and once its date has gone. ?view=… (Plan gig's and Show Time's frames, the Mod page) and
// ?live (a mod's link, sent on by the ticket page) always open the player page. Demo gigs open live, so judges land there.
export async function ticketFirst(c) {
  if (['view', 'live'].some((k) => c.url.searchParams.has(k))) return false;
  const now = await current(c);
  if (isFree(now.show) || notOpen(now)) return true; // not opened yet: the ticket page says so. Else a free room only night (wn15): nothing to play or tip, so the ticket all night
  if (c.url.searchParams.has('new')) return false; // the checks' way in (sp01), before its time too
  return (await stageNow(now.show)) === 'doors' && !now.problems.includes('date.past');
}

// Tickets back on sale (session 85b): a sold-out ticket page asks every 30 seconds, so when the artist raises Max.
// capacity in Plan gig, Pay comes back without a reload. Only yes or no: no counts.
route('GET', '/api/show/sold-out', async (c) => json({ soldOut: await roomFull((await current(c)).show) }));
// The ticket page arrives filled in (session 85b, Rajesh: no brown wait before the poster): the same public answers
// /api/show and /api/stage give anyone, inside the page, and the photo asked for at once. Sold out is said before a
// fan can pay, pass or not. A fan's own ticket is still asked for by the page (/api/door/me, with their pass).
async function ticketPage(c) {
  const res = await page('ticket.html')(c);
  if (!res) return null;
  const ask = (p) => serve(new Request(new URL(p, c.url)), c.env).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const [info, stage, full] = await Promise.all([ask('/api/show'), ask('/api/stage'), current(c).then((now) => roomFull(now.show))]);
  if (!info?.show) return res;
  const first = JSON.stringify({ info, stage, soldOut: full }).replace(/</g, '\\u003c');
  // The page's picture (tp09): a phone's or a laptop's, whichever this screen shows (client/ticketpage.js).
  const attr = (u) => String(u).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  const mine = c.url.searchParams.has('mine'); // in Your ticket's phone (up01b): no picture yet is none, never the demo's
  const [onPhone, onLaptop] = ['phone', 'laptop'].map((w) => attr(shotOf(info.show, mine ? { ...info, bare: true } : info, w).url));
  const head = !onPhone ? '' : onPhone === onLaptop ? `<link rel="preload" as="image" href="${onPhone}" fetchpriority="high">`
    : `<link rel="preload" as="image" href="${onPhone}" media="(max-width: 760px)" fetchpriority="high">\n<link rel="preload" as="image" href="${onLaptop}" media="(min-width: 761px)" fetchpriority="high">`;
  // A demo's last screen (dg01c): its paper tickets. No other gig's page asks for them.
  const small = mine && onPhone ? `\n<link rel="preload" as="image" href="${attr(shotOf(info.show, { ...info, bare: true }, 'phone').small)}">` : ''; // the ticket's own, asked for with the page
  const paper = info.demo ? ['paper', 'try'].map((f) => `\n<link rel="stylesheet" href="/${f}.css?v=${VERSION}">`).join('') : '';
  const look = mine ? `\n<link rel="stylesheet" href="/look.css?v=${VERSION}">` : '';
  let html = await res.text();
  html = html.replace('</head>', () => `${head}${small}${paper}${look}\n</head>`).replace('<script type="module"', () => `<script type="application/json" id="tp-first">${first}</script>\n  <script type="module"`); // as functions: a $ in the artist's words is only a $
  return new Response(html, { headers: res.headers });
}

// The new show page arrives the same way (sp01): the show, the stage and its picture in it, already drawn (standing.js).
async function showItself(c) {
  const res = await page('index.html')(c); if (!res) return null;
  const html = await res.text(); if (!html.includes('<body class="viewer watch"')) return new Response(html, { headers: res.headers });
  const ask = (p) => serve(new Request(new URL(p, c.url)), c.env).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const [info, stage] = await Promise.all([ask('/api/show'), ask('/api/stage')]);
  const query = c.url.searchParams;
  return new Response(info?.show ? filled(html, { info, stage, as: query.get('as') === 'home' ? 'home' : 'room', query }) : html, { headers: res.headers });
}

// A page per artist: the show page at /<page> (e.g. /longy), the link the artist shares, and its poster.
async function showPage(c) {
  const { path } = await current(c);
  if (c.url.pathname === path) return (await ticketFirst(c)) ? ticketPage(c) : showItself(c);
  if (c.url.pathname === `${path}/poster`) return page('poster.html')(c);
  if (c.url.pathname === `${path}/screen`) return page('screen.html')(c); // the room's tippers screen, for the venue
  return null;
}

const notFound = (c) => (c.url.pathname.startsWith('/api/') ? json({ error: 'not_found' }, 404)
  : new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }));

// One request, on the stage index.js picked (withStage). env: the Worker's settings and bindings.
export async function serve(req, env) {
  configure(env);
  PHOTOS = env.PHOTOS;
  IMAGES = env.IMAGES;
  useStream(env);
  const url = new URL(req.url);
  if (url.protocol === 'http:' && req.headers.get('x-forwarded-proto') === 'http') { // the visitor's own connection; not local dev
    url.protocol = 'https:'; return Response.redirect(url.toString(), 301); }
  const c = { req, url, params: {}, env };
  try {
    await holdFree(); // an invited stage: is its gig a Demo or for real? (onsale.js)
    if (await testDown(url)) return new Response('<!DOCTYPE html><p>Down for a test.</p>', { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    for (const r of routes) {
      if (r.method !== method) continue;
      if (typeof r.path === 'string' ? r.path !== url.pathname : !(c.params = url.pathname.match(r.path)?.groups ?? (r.path.test(url.pathname) ? {} : null))) continue;
      return await r.run(c);
    }
    if (method === 'GET' && /^\/[a-z0-9-]+(\/poster|\/screen)?$/.test(url.pathname)) {
      const res = await showPage(c);
      if (res) return res;
    }
    // The set's files are served only through /api/set/*, to a pass that may play them.
    if (url.pathname.startsWith('/set-media/')) return notFound(c);
    if (method === 'GET') {
      const res = await ASSETS.fetch(req);
      if (res.status !== 404) return res;
    }
    return notFound(c);
  } catch (e) {
    if (e.status === 413) return json({ error: 'too_big' }, 413);
    console.log(`${req.method} ${url.pathname} 500 ${String(e.stack || e).slice(0, 300)}`);
    return json({ error: 'server_error' }, 500);
  }
}
