// The show: what the account holder (artist or venue) sets on /setup before going live. One current show,
// plus named templates to start the next one from. Both live in D1.
import { one, all, run, sql, batch, kv, stageDb } from './db.js';
import { keepGigLine } from './closing.js';
import { PRICING, UPFRONT, FEE_PERCENT } from './config.js';
import { getRate } from './rate.js';
import { endReplay, minutesKept } from './replay.js';
import { endPasses } from './crew.js';
import { giftsBack, giftsWait } from './gifts.js';
import { settlePlaces } from './places.js';
import { demoGig } from './onsale.js';
import { dearer, pricesOf } from './rules.js';
import { sellsWhole, sellsMinutes } from '../client/ways.js';
import { waysOut, stillNobody } from './whole.js';
import { followSave } from './follow.js';
import { EXPECT_MAX, expectOf, nightIsOver, ukTime } from '../client/ticketview.js';

export const LANGUAGES = ['en', 'de', 'es', 'fr', 'pt'];

// A page address: "Longy" -> longy, "Bitfest '26" -> bitfest-26. Names the site's own folders use are left out.
const TAKEN = ['api', 'img', 'js', 'fonts', 'gig', 'mod', 'ticket', // gig: a stage's gig with no page name yet (below); mod: the Mod page; ticket: the ticket page (session 85)
  'my-ticket', 'setup', 'cellar', 'keys', 'show', 'doors', 'takings', 'last-orders', 'practice', 'crew', 'demo', 'judge', 'join', 'menu', 'kitchen', 'privacy', 'support', 'agents', 'board', 'noticeboard', 'badges', 'logos', 'sign', 'set-media']; // the rest of the site's own (or01b: the address follows a name as it's typed)
export const pageName = (name) => {
  const s = String(name || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return TAKEN.includes(s) ? '' : s;
};

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
// The gig's pictures' focus points, whole tenths of a percent: the laptop's (x, y) and the phone's (tx, ty; tp09). photo:
// the wide pick of a gig saved before tp09 (an id on the old strip; 1 or 2 before tp03 part 3).
const pct = (v, d) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.round(Math.min(100, Math.max(0, Number(v))) * 10) / 10 : d);
export function posterOf(p = {}) {
  const photo = typeof p?.photo === 'string' && /^[a-z0-9]{1,12}$/.test(p.photo) ? p.photo : p?.wide === 2 ? 'wide2' : p?.wide === 1 ? 'wide1' : '';
  return { photo, x: pct(p?.x, 50), y: pct(p?.y, 24), tx: pct(p?.tx, 50), ty: pct(p?.ty, 24) };
}
export const FREE_MAX = 100; // a free stream's most viewers at once, for now (agreed 17 Nov)
export const SPARE_HOURS = 1; // a free stream is paid for an hour past its end: an overrun (and nobody is cut off)
export const WATCH_TIMES = 2; // the replay's watching limit: twice through
const LN_ADDRESS = /^[a-z0-9._+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i; // name@wallet.example

// A new show. Prices are left for the account holder: what a pint or a coffee costs depends on the town.
// The show as every viewer may see it: the artist's Lightning address and the stream's details stay with the host.
export const publicShow = (show) => {
  const open = structuredClone(show);
  delete open.lightning; delete open.live; delete open.splits; // the picture's link comes with a token, from /api/live/token
  open.description = expectOf(show);
  return open;
};

export const NUTZAP_EMOJI = ['⚡', '🥜', '🍺', '🎸', '🎤', '🔥', '❤️', '🙌'];
// Going out and back in (wn14 Part B), set once in Plan gig, as the venue already does it: a hand stamp, a wristband or
// no re-entry. Always the door helper's call, never a press on the fan's phone (Rajesh, 17 Dec).
export const REENTRY = ['stamp', 'wrist', 'none'];
export const blank = () => ({
  title: '',                            // optional: the artist may leave it blank
  description: '',                      // optional: What to expect, on a free ticket's card (tp09)
  set: '',                              // the recorded clip that plays when nobody's live: '' the default, or a name under media/sets/ (frankie-1)
  artist: '',                           // not on the tag line; the buttons use it ("Tip Longy")
  support: '',                          // dg01b: the support act, a line of its own under the times on the ticket page; no box in Plan gig yet
  venue: '',
  town: '',                             // session 85: the venue's town, its own line on the ticket page (the venue's name once only)
  postcode: '',                         // session 85 (Rajesh): the full address for fans going, as the ticket page may be all they get
  capacity: null,                       // Max. capacity: how many venue tickets there are; blank: no limit
  meetup: false,                        // mo36a (Rajesh 21 Dec): a meetup, not a gig: its own welcome once in, comments off when it's ticked
  age: null,                            // tp07 (Rajesh 8 Dec): 18 for an 18+ night, the ticket page's 18+ chip; null: all ages
  date: '',                             // YYYY-MM-DD, UK time
  doors: '',                            // HH:MM, session 85: doors open (the door and the bar); before Starts
  streams: '',                          // HH:MM, the one start time: the stream opens to the public then
  starts: '',                           // HH:MM, the show's start: gone from setup 10 Nov (one start time), kept for old shows
  lastOrders: '',                       // HH:MM: an unpoured drink's lock opens for the artist then (NUT-11 locktime)
  page: '',                             // the show page's address (/longy): set once, kept when the artist is renamed
  lightning: '',                        // the artist's Lightning address: where the takings page pays out
  splits: [],                           // more people's shares: { name, percent, lightning }. Saved, not paid out yet
  comments: true,                       // the live chat's words: on unless the artist turns them off (tips still come, without words); always off with no stream (tp09)
  // tipWords (session 55c): comments need a tip (21 sats or more), mods or not (tp04). Not stored until the artist saves:
  // clean() makes it true for a free stream, false otherwise.
  chatRows: 5,                          // over the picture, the newest 3, 5 or 10 lines of the chat (Rajesh 14 Nov; 5 from 19 Nov: at 3, lines went by while typing)
  // A new gig starts as Room only (tp09, Rajesh 23 Dec).
  stream: { mode: 'off', perMinute: null, freeMinutes: null, whole: false }, // whole (ww01): by the minute, and the whole show at one price as well (online.price). freeMinutes: Pay as you watch only, the first minutes free (10 Nov). Watching from home: 'ticket' (a Watch online ticket), 'pay' (sats a minute), 'free' (tips only) or 'off' (no stream)
  replay: { mode: 'off', price: null, fiat: null, locked: false }, // after End night the gig page plays the recording (sessions 34-35): 'off' or 'on', one price for the whole replay (sats; fiat: £, which fills the sats unless locked), never below the minimum for the show's length
  free: { viewers: null },              // a free stream (tips only): the most viewers at once, which the artist pays for up front (session 35)
  online: { price: null, fiat: null, locked: false }, // the Watch online ticket, in sats; fiat: £ by card, which fills the sats unless locked
  tip: { label: '', price: null },      // always on
  cardTip: [null, null],                // the two one-tap card tip amounts, whole pounds, £2 to £100 (session 82); empty: £5 and £10
  goal: { on: false, amount: null, minutes: 30 }, // all or nothing; refunds itself if missed
  // free (wn15): a room ticket at no price, by the artist's switch only (an empty price is never free), on a room only night
  // with a max. capacity. The same blind-signed ticket and door; no mint, no card, no Stripe.
  ticket: { on: true, free: false, price: null, fiat: null, locked: false }, // the venue ticket in sats; fiat: £, the card price, which fills the sats unless locked
  // How fans pay (tp04, Rajesh 9 Dec): set once, not per gig: Bitcoin always, card once Stripe is connected in Cellar.
  // Gigs saved with cardTickets or bitcoin off (sessions 80-85) take both now; the old fields are ignored.
  poster: { photo: '', x: 50, y: 24, tx: 50, ty: 24 }, // the pictures' focus points, % across and down: the laptop's, then the phone's (tp09; the pictures: photo.js)
  door: { on: false, reentry: 'none' }, // door check: the ticket page's QR (new every 10 s) is scanned once at the door (off by default); reentry: what the venue does for people going out and back (REENTRY), No re-entry on a new gig (tp09); a gig saved before the choice has the stamp
  drink: { mode: 'off', reveal: 'door', until: '' }, // Bar collab (session 85c): 'artist' puts a drink at the bar in the ticket; its phone line shows at the door or when the artist says, until a time or Ends
  goals: [{ label: '', at: null }, { label: '', at: null }], // up to 2 stretch goals, fed by tips (Rajesh 13 Nov: two at most)
  nutzaps: [{ sats: 21, emoji: '⚡' }, { sats: 210, emoji: '⚡' }, { sats: 2100, emoji: '⚡' }], // up to 3 one-tap Nutzaps under the comment box; no amount: no button
  goalsThanks: '',                      // the artist's message once the last goal is met (written before the night)
  live: { server: '', key: '', playback: '' }, // OBS: where to stream, its key (host only), the link it plays at
  wallet: { on: true },                 // the wallet in the browser, with Take sats home
  retry: { on: true },                  // safe retry: paid once, retried safely
  languages: ['en'],
  language: 'en',                       // the one the viewer page opens in
});

// Clean whatever the setup page sent into a valid show. Returns { show, problems }: problems are the fields
// still to fill in before the show can go live (saving is allowed either way, so nobody loses their typing).
export function clean(input = {}) {
  const b = blank();
  const text = (v, max) => String(v ?? '').trim().slice(0, max);
  const sats = (v) => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) && n >= 1 && n <= 1_000_000 ? n : null;
  };
  const price = (v) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= 1 && n <= 10_000_000 ? n : null; }; // a £500 ticket is over a million sats once a bitcoin is under £50,000
  const on = (v) => v === true;
  const pounds = (v) => { // £0.01 to £100,000, to the penny
    const p = Math.round(Number(v) * 100);
    return v !== null && v !== '' && Number.isFinite(p) && p >= 1 && p <= 10_000_000 ? p / 100 : null;
  };

  // Typed on Your ticket (or01c): its sats follow the pounds (follow.js). Said only where they do, so a gig from Plan gig reads as it always has.
  const follows = (from, p) => (on(from?.follows) && !p.locked && p.fiat ? { ...p, follows: true } : p);

  // A free ticket (wn15): room only, so it never opens a paid stream; no price left behind, the door on, no Bar collab.
  const free = on(input.ticket?.on) && on(input.ticket?.free) && input.stream?.mode === 'off';

  const show = {
    title: text(input.title, 80),
    description: text(String(input.description ?? '').replace(/\s+/g, ' '), EXPECT_MAX), // one line, whatever was pasted
    set: /^[a-z0-9-]{1,40}$/.test(input.set) ? input.set : '',
    artist: text(input.artist, 60),
    support: text(input.support, 60),
    // Empty: taken from the artist's name, once. After that it stays put, so links and posters keep working.
    page: pageName(input.page) || pageName(input.artist),
    lightning: LN_ADDRESS.test(text(input.lightning, 120)) ? text(input.lightning, 120).toLowerCase() : '',
    // The artist gets what's left after the NutPub's fee (FEE_PERCENT, 10%), at least 1%; the fee is fixed, so it isn't stored.
    splits: (Array.isArray(input.splits) ? input.splits : []).slice(0, 8).reduce((list, s) => {
      const used = list.reduce((sum, x) => sum + (x.percent || 0), 0);
      const n = Math.floor(Number(s?.percent));
      const lightning = text(s?.lightning, 120).toLowerCase();
      return [...list, { name: text(s?.name, 40), percent: n >= 1 && used < 99 - FEE_PERCENT ? Math.min(n, 99 - FEE_PERCENT - used) : null, lightning: LN_ADDRESS.test(lightning) ? lightning : '' }];
    }, []),
    comments: input.comments !== false && input.stream?.mode !== 'off', // no stream, no chat to comment in (tp09)
    tipWords: typeof input.tipWords === 'boolean' ? input.tipWords : input.stream?.mode === 'free',
    // nostrLive (session 55d): listed live on Nostr (NIP-53) while it's on. null until the artist saves: on, but off on a
    // judge's practice gig (nostrlive.js).
    nostrLive: typeof input.nostrLive === 'boolean' ? input.nostrLive : null,
    chatRows: [5, 10].includes(Number(input.chatRows)) ? Number(input.chatRows) : 3,
    stream: {
      mode: ['ticket', 'pay', 'free', 'off'].includes(input.stream?.mode) ? input.stream.mode : 'pay',
      perMinute: sats(input.stream?.perMinute) ?? sats(input.stream?.price * 6), // `price`: per 10 s, in shows saved before 3 Nov
      freeMinutes: Number.isInteger(Number(input.stream?.freeMinutes)) && Number(input.stream.freeMinutes) >= 1 ? Math.min(30, Number(input.stream.freeMinutes)) : null, // 30 at most: it's on our Stream bill
      whole: input.stream?.mode === 'pay' && on(input.stream?.whole), // both ways at once (client/ways.js)
    },
    // A paid stream only: a free stream with tips has no replay. Shows saved by session 34 ('25', '50', 'own': a price
    // a minute) come back as 'on' at the minimum.
    replay: {
      mode: ['ticket', 'pay'].includes(input.stream?.mode) && ['on', '25', '50', 'own'].includes(input.replay?.mode) ? 'on' : 'off',
      price: input.replay?.perMinute == null ? price(input.replay?.price) : null,
      fiat: input.replay?.perMinute == null ? pounds(input.replay?.fiat) : null,
      locked: on(input.replay?.locked),
    },
    free: { viewers: (() => { const n = Math.floor(Number(input.free?.viewers)); return n >= 1 && n <= FREE_MAX ? n : null; })() },
    online: follows(input.online, { price: price(input.online?.price), fiat: pounds(input.online?.fiat), locked: on(input.online?.locked) }),
    tip: { label: text(input.tip?.label, 40), price: sats(input.tip?.price) },
    cardTip: [0, 1].map((i) => { const n = Number(input.cardTip?.[i]); return Number.isInteger(n) && n >= 2 && n <= 100 ? n : null; }),
    goal: {
      on: on(input.goal?.on),
      amount: sats(input.goal?.amount),
      minutes: Math.min(Math.max(Math.floor(Number(input.goal?.minutes)) || b.goal.minutes, 1), 600),
    },
    venue: text(input.venue, 120),
    town: text(input.town, 60),
    postcode: text(input.postcode, 12).toUpperCase(),
    capacity: (() => { const n = Math.floor(Number(input.capacity)); return input.capacity !== '' && input.capacity != null && n >= 1 && n <= 100_000 ? n : null; })(),
    meetup: on(input.meetup),
    age: input.age === true || Number(input.age) === 18 ? 18 : null,
    date: /^\d{4}-\d{2}-\d{2}$/.test(input.date) ? input.date : '',
    doors: TIME.test(input.doors) ? input.doors : '',
    streams: TIME.test(input.streams) ? input.streams : '',
    starts: TIME.test(input.starts) ? input.starts : '',
    lastOrders: TIME.test(input.lastOrders) ? input.lastOrders : '',
    ticket: follows(input.ticket, { on: on(input.ticket?.on), free, price: free ? null : price(input.ticket?.price), fiat: free ? null : pounds(input.ticket?.fiat), locked: !free && on(input.ticket?.locked) }),
    // Bar collab pours on the door QR, so a ticket with it always scans at the door (8 Dec: the switch could be left off).
    door: { on: free || on(input.door?.on) || (['artist', 'venue'].includes(input.drink?.mode) && on(input.ticket?.on)), reentry: REENTRY.includes(input.door?.reentry) ? input.door.reentry : 'stamp' },
    poster: posterOf(input.poster),
    // Bar collab (session 85c, board dk01): a drink at the bar in the ticket's one price, agreed with the venue. No drink
    // price and no coin: the bar scans the ticket's own door QR and pours once (bar.js). reveal: when the fan's phone
    // says so, 'door' (as soon as the door lets them in) or 'stage' (when the artist tells the room, from Show Time).
    // until: the time the drink runs out (the last song, say); '' is Ends. Older shows' drink price and QR time go.
    drink: { mode: !free && ['artist', 'venue'].includes(input.drink?.mode) ? 'artist' : 'off', reveal: input.drink?.reveal === 'stage' ? 'stage' : 'door', until: TIME.test(input.drink?.until) ? input.drink.until : '' }, // 'venue': before 29 Oct
    goalsThanks: text(input.goalsThanks, 140),
    goals: [0, 1].map((i) => ({ label: text(input.goals?.[i]?.label, 60), at: sats(input.goals?.[i]?.at) })),
    // Shows saved before 13 Nov have none: the three defaults. 21 sats or more each (as a tip), an emoji from the list.
    nutzaps: Array.isArray(input.nutzaps) ? [0, 1, 2].map((i) => { const n = sats(input.nutzaps[i]?.sats); return { sats: n >= 21 ? n : null, emoji: NUTZAP_EMOJI.includes(input.nutzaps[i]?.emoji) ? input.nutzaps[i].emoji : '⚡' }; }) : b.nutzaps,
    live: {
      server: /^rtmps?:\/\/\S+$|^srt:\/\/\S+$/i.test(text(input.live?.server, 300)) ? text(input.live?.server, 300) : '',
      key: text(input.live?.key, 300),
      playback: /^https:\/\/\S+$/i.test(text(input.live?.playback, 300)) ? text(input.live?.playback, 300) : '',
    },
    wallet: { on: (input.wallet ?? input.pocket)?.on !== false }, // `pocket`: its name in shows saved before 6 Oct
    retry: { on: input.retry?.on !== false },
    languages: LANGUAGES.filter((l) => (input.languages || []).includes(l)),
    language: LANGUAGES.includes(input.language) ? input.language : 'en',
  };
  if (show.replay.mode === 'on' && on(input.replay?.follows) && !show.replay.locked) show.replay.follows = true; // Watch again costs what the show does
  if (!show.languages.length) show.languages = ['en'];
  if (!show.languages.includes(show.language)) show.language = show.languages[0];

  const problems = [];
  if (!show.artist) problems.push('artist');
  if (!show.venue) problems.push('venue');
  if (!show.date) problems.push('date');
  else if (show.date < ukDate()) problems.push('date.past');
  if (show.stream.mode === 'pay' && !show.stream.perMinute) problems.push('stream.perMinute');
  // Any streamed gig needs its length (session 35): the replay's lowest price and a free stream's cost count hours.
  if (show.stream.mode !== 'off' && !(show.streams && show.lastOrders && showMinutes(show))) problems.push('streamEnds');
  if (UPFRONT && show.stream.mode === 'free' && !show.free.viewers) problems.push('free.viewers');
  if (show.goal.on && !show.goal.amount) problems.push('goal.amount');
  if (show.ticket.on && !show.ticket.free && !show.ticket.price) problems.push('ticket.price');
  if (show.ticket.free && !show.capacity) problems.push('capacity');
  if (sellsWhole(show) && !show.online.price) problems.push('online.price');
  // A Bar collab's drink is good from Doors (or the start) until its own time or Ends: the bar needs both (85c).
  if (show.drink.mode === 'artist' && show.ticket.on && !(show.date && (show.doors || show.streams) && (show.drink.until || show.lastOrders))) problems.push('drink.times');
  if (show.doors && show.streams && show.doors > show.streams && !(show.doors >= '18:00' && show.streams < '06:00')) problems.push('doors.late');
  return { show, problems };
}

const now = () => new Date().toISOString();
export const ukDate = (at = Date.now()) => new Date(at).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });

export async function currentShow() {
  const id = stageDb()?.id;
  const [row, c, making] = await Promise.all([one("SELECT settings, updated FROM shows WHERE id = 'current'"), kv.get('called', null), id ? kv.get('making', null) : null]);
  // Nothing saved yet: the name an invite was made for is on the ticket already (or01b, ar29).
  const { show, problems: all_ } = clean(row ? JSON.parse(row.settings) : { ...blank(), artist: stageDb()?.who || '' });
  const problems = making ? all_.filter((p) => p !== 'capacity' && !(p === 'venue' && !show.ticket.on)) : all_; // Your ticket: no number of places is no limit, and nobody's asked for the venue of a night only at home
  // No page name yet: on Longy's site the home page; on a stage (whose / is the setlist) /gig, so Plan gig's phone and
  // the fan's tab show the ticket, not the setlist (Rajesh 15 Nov).
  return { show, problems, called: c, making, updated: row?.updated ?? null, path: show.page ? `/${show.page}` : id ? '/gig' : '/' };
}

// Made on Your ticket and not opened yet (myticket.js): no ticket is given, whatever its boxes say.
export const notOpen = (settled) => !!settled.making && !settled.making.open;

// Postponed or cancelled (plans.js): nobody new gets a ticket and the door doesn't scan.
export const calledOff = (settled) => (['postponed', 'cancelled'].includes(settled.called?.state) ? settled.called.state : '');
// The gig has been: the host ended the night, it's 6am the morning after (never midnight: a gig may run past it, kp01), or it
// was cancelled. A postponed one hasn't.
export const gigOver = async (settled, at = Date.now()) => (calledOff(settled) ? calledOff(settled) === 'cancelled' : nightIsOver(settled.show, await kv.get('stage'), ukTime(at)));

// Past gigs' keys (wn14, item 5), 31 days: a ticket from another night then says which night it's for, not just Sorry. The
// key signs nothing any more (gigKey() makes the next gig its own): it only checks, and only the server's half of a
// blind-signed ticket can (blind.js checkProof), so the private half is what's kept, here, and never leaves the server.
export const OLD_KEY_DAYS = 31;
const recent = (list, at = Date.now()) => list.filter((g) => Date.parse(`${g.date}T12:00:00Z`) > at - OLD_KEY_DAYS * 86_400_000);
export async function keepOldKey() {
  const [key, { show }] = [await kv.get('gigKey'), await currentShow()];
  const old = recent(await kv.get('oldGigs', []));
  if (key?.priv && (show.date || key.demo)) old.push({ priv: key.priv, id: key.id, date: show.date || ukDate(), ...(key.demo ? { demo: true } : {}) });
  await kv.set('oldGigs', old);
}
export const oldGigs = async () => recent(await kv.get('oldGigs', []));
export async function dropOldKeys(at) { // the nightly clean-up (closing.js)
  const had = await kv.get('oldGigs', []);
  if (had.length && recent(had, at).length < had.length) await kv.set('oldGigs', recent(had, at));
}

// A finished gig clears itself when the artist gives the next one a date, or presses Finish gig on Takings: tickets,
// chat and stage. Its one-line totals are kept first (Past gigs). Payments stay to collect.
export async function clearGig() {
  await settlePlaces({ all: true }); // a ticket paid for and never heard of is this gig's (places.js)
  const { called } = await currentShow();
  await giftsBack(); // tips for the chat nobody took: the artist's again, on this gig's line (as01c)
  await keepGigLine((await kv.get('endedAt')) || undefined);
  await keepOldKey();
  const at = now();
  await batch([...(await minutesKept()), kv.setSql('nightStart', at), sql('DELETE FROM tickets'), sql('DELETE FROM gift_takers'), sql('DELETE FROM places WHERE coins IS NULL'), sql('DELETE FROM card_tickets'), sql('DELETE FROM card_tips'), sql('DELETE FROM blinded'), sql('DELETE FROM door_in'), sql('DELETE FROM door_words'), sql('DELETE FROM door_log'), sql('DELETE FROM pours'), sql('DELETE FROM passkeys'), sql('DELETE FROM nostr'), sql('DELETE FROM nutzaps'), sql('DELETE FROM drinks'), sql('DELETE FROM live_paid'), sql('DELETE FROM watchers'), sql("DELETE FROM kv WHERE key IN ('freePaid', 'freeFrom', 'liveFrom', 'onAirFrom', 'endedAt', 'stageTimes', 'reachedAt', 'moved', 'gigKey', 'quiet', 'houseQuiet', 'slowAuto', 'slowHeld', 'modSeen', 'cardTips', 'drinkSaid', 'doorFrom', 'called', 'pricesOn', 'making')"), sql("UPDATE kv SET value = json_remove(value, '$.sold', '$.floor') WHERE key = 'refunds'"), sql("DELETE FROM kv WHERE key LIKE 'seal:%'"), sql("DELETE FROM kv WHERE key LIKE 'pourHold:%'"), sql("DELETE FROM kv WHERE key LIKE 'seats:%'"), sql("DELETE FROM kv WHERE key LIKE 'minute:%'"), sql("DELETE FROM kv WHERE key LIKE 'cardSaid:%'"), sql("DELETE FROM kv WHERE key LIKE 'cardTicket:%'"), sql('UPDATE messages SET deleted = 1, house = 0'), ...endPasses()]); // nightStart: Takings counts this gig from here
  if (calledOff({ called }) === 'cancelled' && called.was >= ukDate()) await kv.set('called', { state: 'next', was: called.was, line: '', at }); // whoever had a ticket still reads that the night is off
  await kv.set('stage', 'doors');
  await kv.set('stageAt', at);
}

// A gig called off on its night and moved: its tickets stand (the same gig key signed them). Whoever was scanned in before
// it was called off comes in again on the new night; a door phone that had no signal then and sends its scans now is late
// for a night that didn't happen (doorFrom, server/door-late.js).
async function moveGig() {
  await kv.set('doorFrom', now());
  await batch([giftsWait(), sql('DELETE FROM door_in'), sql('DELETE FROM door_words'), sql('DELETE FROM door_log'), sql("DELETE FROM kv WHERE key LIKE 'seats:%'"), sql("DELETE FROM kv WHERE key IN ('endedAt', 'drinkSaid')"), ...endPasses()]); // the drink is announced again, on the night
  await kv.set('stage', 'doors');
  await kv.set('stageAt', now());
}

// What the ticket page says after a move: "Was Fri 18 Dec". Plan gig saves while a date is typed, so within the hour the
// first date stays the one it was; back on that date, there's nothing to say.
async function movedFrom({ show, called }, to = '') {
  const typing = called?.state === 'moved' && Date.now() - Date.parse(called.at) < 3_600_000;
  const was = called?.state === 'postponed' || typing ? called.was : show.date;
  if (!was) return;
  if (was === to) await run("DELETE FROM kv WHERE key = 'called'");
  else await kv.set('called', { state: 'moved', was, line: '', at: typing ? called.at : now() });
}

// Finish gig (Takings, once a gig is over; it was Next gig on Plan gig): one tap clears it, as a new date would, and keeps every setting. A date
// that has gone becomes today, so the page is ready to use at once. Refused while a gig is still on: it would cancel
// tickets people hold.
export async function nextGig({ here = false } = {}) { // here: pressed on Your ticket (myticket.js), whatever page the last one was made on
  const was = await currentShow();
  if (!(await gigOver(was))) throw new Error('This gig isn\u2019t over yet.');
  await clearGig();
  // One from Your ticket: the same ticket with no date, and not open until it's pressed again.
  const mine = here || !!was.making;
  if (mine) await kv.set('making', { said: ['who', 'name', 'price', ...(was.show.stream.mode === 'off' ? [] : ['home']), 'pic'] });
  if (mine || calledOff(was) || was.problems.includes('date.past')) { // after a cancelled one: no date until the artist gives it
    const show = { ...was.show, date: mine || calledOff(was) ? '' : ukDate() };
    await run("UPDATE shows SET settings = ?, updated = ? WHERE id = 'current'", JSON.stringify(show), now());
  }
  return currentShow();
}

// While the show is on, no price goes up (rules.js dearer), whoever saves it and however: Plan gig, a saved gig, a producer.
// Plan gig saves as it's typed, so 45 is 4 for a moment: for two minutes after a price first comes down, it may go back to
// what it was. The fan's own browser never pays more than the price it shows, whatever is saved here.
const TYPING_MS = 2 * 60_000;
// The prices a save is held to while it's on: null before, after, and for one that isn't on sale yet (Your ticket), whose start may go by
// while it's being typed.
async function pricesHeld(settled) {
  const { show } = settled, stage = await stageNow(show);
  if (notOpen(settled) || !['open', 'on'].includes(stage) || nightIsOver(show, stage, ukTime())) return null;
  const typed = await kv.get('pricesOn', null), typing = !!typed && Date.now() - typed.at < TYPING_MS;
  return { typing, before: typing ? typed.prices : pricesOf(show) };
}
async function neverDearer({ typing, before }, show) {
  const up = dearer(before, show);
  const off = (up === 'stream.mode' && before.stream.mode !== 'free') || up === 'stream.whole'; // a way to watch taken off sale (ww01)
  if (up) throw Object.assign(new Error(off ? 'it stays on sale while the show is on.' : 'prices can’t go up while the show is on.'), { extra: { dearer: up } });
  if (!typing && dearer(show, before)) await kv.set('pricesOn', { at: Date.now(), prices: before });
}

// Tickets people hold for this gig: they fix its name and its price or none, and its date is moved with care. A Demo's hold
// nothing (onsale.js): whoever is trying it out may change it all.
export const ticketsOut = async (show) => (demoGig(show) ? 0 : (await one('SELECT COUNT(*) AS n FROM tickets')).n);
const roomOut = async (show) => !demoGig(show) && !!(await one("SELECT 1 AS x FROM tickets WHERE kind = 'room' LIMIT 1"));

// keep (session 55): a show producer's save. The artist's own fields stay as stored, whatever the page sent: the name
// and page address (Cellar's You), the Lightning address and the splits (who gets paid).
// here: from Your ticket (myticket.js), which keeps its own word on whether it's open.
export async function saveShow(input, { keep = false, here = false } = {}) {
  const asked = input;
  const was = await currentShow();
  if (keep) input = { ...input, artist: was.show.artist, page: was.show.page, lightning: was.show.lightning, splits: was.show.splits };
  // Called off (plans.js): the date moves only from the card's Set a new date (newDate: that postponement's own time), so
  // an old Plan gig tab or a saved gig can't put the old one back. A cancelled gig's never does: Undo, or the next gig.
  const off = calledOff(was);
  if (off && !(off === 'postponed' && input.newDate && input.newDate === was.called.at && input.date)) input = { ...input, date: was.show.date };
  // A meetup ticked: comments start off (Rajesh 21 Dec); the organiser may turn them on after.
  if (input.meetup === true && !was.show.meetup) input = { ...input, comments: false };
  let { show, problems } = clean(input);
  let fresh = false; // the last gig was cleared for this one
  // A new date on a gig that hasn't happened is a postponement: its tickets stand. Its date gone with tickets sold and
  // End night never pressed, only the artist knows (called off on the night, or done and forgotten): Plan gig asks, and
  // nothing is saved until they say (happened: 'yes' clears it for the next gig, 'no' moves it, tickets and all).
  if (show.date && show.date !== was.show.date) {
    const past = problems.includes('date.past');
    const sold = await ticketsOut(was.show);
    const closed = (await kv.get('stage')) === 'closed';
    // Plan gig saves while a date is typed: a year half typed (0002) would make the gig look over.
    if (past && (sold || off) && !closed) throw new Error('That date has passed.');
    // Between midnight and 6am the gig isn't over (gigOver), but its date has gone: still ask, never move its tickets by itself.
    if (!past && ((await gigOver(was)) || (!off && was.problems.includes('date.past')))) {
      if (closed || !sold || input.happened === 'yes') { await clearGig(); fresh = true; }
      else if (input.happened === 'no') { await moveGig(); await movedFrom(was); }
      else throw Object.assign(new Error('Not saved yet: did the last gig happen? Change the date on Plan gig to say.'), { extra: { happened: { was: was.show.date, sold } } });
    } else if (!past && (off || sold)) {
      // Called off with people already in (tonight's date, moved this evening): they come in again on the new night.
      if (off || (was.show.date === ukDate() && (await one('SELECT 1 AS x FROM door_in LIMIT 1')))) await moveGig();
      await movedFrom(was, show.date);
    }
  }
  // A new date ends the last gig's replay: the page is the next gig's now (Finish gig alone keeps it, session 34).
  if (show.date && show.date !== was.show.date && (await kv.get('replay', null))) await endReplay();
  // Neither way to watch online comes off sale once somebody has it (ww01): what's missing is put back. The other may be added.
  const out = await waysOut(was.show);
  const keeps = { whole: out.whole && sellsWhole(was.show), minutes: out.minutes && sellsMinutes(was.show) };
  if ((keeps.whole && !sellsWhole(show)) || (keeps.minutes && !sellsMinutes(show))) {
    const minutes = keeps.minutes || sellsMinutes(show), whole = keeps.whole || sellsWhole(show);
    input = { ...input, stream: { ...input.stream, mode: minutes ? 'pay' : 'ticket', whole: minutes && whole } };
    ({ show, problems } = clean(input));
  }
  // Nor does watching from home, which a room ticket has too, nor Watch again: both are part of what anybody with a ticket was told (or01c).
  if (out.any && was.show.stream.mode !== 'off' && show.stream.mode === 'off') { input = { ...input, stream: was.show.stream, online: was.show.online }; ({ show, problems } = clean(input)); }
  if ((out.any || out.minutes) && was.show.replay.mode === 'on' && show.replay.mode !== 'on') {
    input = { ...input, ...(['ticket', 'pay'].includes(show.stream.mode) ? {} : { stream: was.show.stream, online: was.show.online }), replay: was.show.replay }; // it needs a stream that's paid for
    ({ show, problems } = clean(input));
  }
  // Once a ticket has sold the name and the address are fixed until New night: posters and saved links depend on them.
  const fixed = off || !!(await ticketsOut(was.show));
  if (fixed || out.any) {
    const before = (await currentShow()).show;
    // Free or paid is fixed too (wn15): nobody who paid sees it turn free, and a free ticket never turns into a paid night's.
    // And the room stays, while anybody holds a ticket for it (or01b): Live stream only would leave them at a shut door.
    if (show.ticket.free !== before.ticket.free || (before.ticket.on && !show.ticket.on && (out.room || (await roomOut(before))))) ({ show, problems } = clean({ ...input, ticket: before.ticket, ...(before.ticket.free ? { stream: before.stream } : {}) }));
    if (fixed) { show.artist = before.artist; show.page = before.page; }
  }
  const held = fresh ? null : await pricesHeld(was);
  await followSave(show, held ? held.before : was.show, { live: !!held });
  if (held) await neverDearer(held, show); // from midnight to 6am the last gig still counts as on: the next one's prices are its own (dr01)
  // Taking the room away, or changing free to paid: only if still nobody has a ticket as it's written. Somebody took one
  // since we looked: asked again from the start, and now it's fixed. (The other way round: tickets.js, door/free.)
  const flips = show.ticket.free !== was.show.ticket.free, shuts = was.show.ticket.on && !show.ticket.on;
  const anyway = !(flips || shuts) || demoGig(was.show);
  // The same for a way to watch online: only if still nobody has it.
  const demo = demoGig(was.show);
  const noAgain = !demo && was.show.replay.mode === 'on' && show.replay.mode !== 'on';
  const nobody = await stillNobody({ whole: !demo && sellsWhole(was.show) && !sellsWhole(show), minutes: !demo && ((sellsMinutes(was.show) && !sellsMinutes(show)) || noAgain),
    any: !demo && (flips || noAgain || (was.show.stream.mode !== 'off' && show.stream.mode === 'off')), room: !demo && shuts });
  const { meta } = await run(`INSERT INTO shows (id, settings, updated) SELECT 'current', ?, ? WHERE (? OR NOT EXISTS (SELECT 1 FROM tickets WHERE kind = 'room' OR ?)) AND ${nobody.text}
             ON CONFLICT(id) DO UPDATE SET settings = excluded.settings, updated = excluded.updated`, JSON.stringify(show), now(), anyway ? 1 : 0, flips ? 1 : 0, ...nobody.values);
  if (!meta.changes) return saveShow(asked, { keep, here });
  return currentShow();
}

export const listTemplates = () => all('SELECT name, updated FROM templates ORDER BY updated DESC');

export async function saveTemplate(name, input) {
  const n = String(name ?? '').trim().slice(0, 60);
  if (!n) throw new Error('A template needs a name.');
  const { show } = clean(input);
  await run(`INSERT INTO templates (name, settings, updated) VALUES (?, ?, ?)
             ON CONFLICT(name) DO UPDATE SET settings = excluded.settings, updated = excluded.updated`, n, JSON.stringify(show), now());
  return listTemplates();
}

// Start the current show from a template (the template itself stays as it was).
export async function loadTemplate(name, opts = {}) {
  const row = await one('SELECT settings FROM templates WHERE name = ?', String(name ?? ''));
  if (!row) throw new Error('No template by that name.');
  const show = JSON.parse(row.settings);
  const { show: now_ } = await currentShow();
  if (await ticketsOut(now_)) show.date = now_.date; // tickets sold: their date stays
  return saveShow(show, opts);
}

export async function deleteTemplate(name) {
  await run('DELETE FROM templates WHERE name = ?', String(name ?? ''));
  return listTemplates();
}

// A 10-second piece of the recorded set, at the show's rate a minute.
export const piecePrice = (show) => Math.ceil(show.stream.perMinute / 6);

// The show's length in minutes, from the stream's start to its end (past midnight counts). 0: not set.
export function showMinutes(show) {
  if (!TIME.test(show.streams) || !TIME.test(show.lastOrders)) return 0;
  const m = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  return (m(show.lastOrders) - m(show.streams) + 1440) % 1440;
}
const satsOf = (pence, gbp) => (pence > 0 && gbp > 0 ? Math.ceil((pence / 100) * (1e8 / gbp)) : 0);

// The replay's lowest price in pence, by the show's length to the minute, rounded up (PRICING, a Worker secret).
export const replayMinPence = (show, p = PRICING) => {
  const mins = showMinutes(show);
  return p.replayHour || p.replayMin ? Math.max(p.replayMin, Math.ceil((p.replayHour * mins) / 60)) : 0;
};
// The replay's one price, in sats (0: no replay): the artist's, or the minimum if that's more, at today's rate. `pence`
// is what the fan's page shows in pounds: the artist's £ if it's at least the minimum, else the minimum.
export function replayPriceAt(show, gbp, p = PRICING) {
  const r = show.replay;
  if (r?.mode !== 'on' || !['ticket', 'pay'].includes(show.stream.mode)) return { sats: 0, pence: 0, minPence: 0, minSats: 0 };
  const minPence = replayMinPence(show, p);
  const minSats = satsOf(minPence, gbp);
  const own = r.price || 0;
  const sats = Math.max(own, minSats);
  const fiatPence = r.fiat ? Math.round(r.fiat * 100) : 0;
  const pence = sats === own && fiatPence >= minPence && !r.locked ? fiatPence : sats === minSats ? minPence : Math.round((sats * gbp) / 1e6);
  return { sats, pence, minPence, minSats };
}
export async function replayPrice(show) {
  return replayPriceAt(show, (await getRate()).gbp);
}

// A free stream's price, paid up front by the artist: one viewer-hour's cost × the most viewers at once × the show's
// hours plus the spare hour, to the minute, rounded up to the penny.
export const freePence = (show, p = PRICING) => (UPFRONT && show.stream.mode === 'free' && show.free.viewers && showMinutes(show)
  ? Math.ceil((p.viewerHour * show.free.viewers * (showMinutes(show) + SPARE_HOURS * 60)) / 60) : 0);
// What's paid so far (kv freePaid, kept until the gig is cleared) and what's still due, in pence and in sats today.
export async function freeStatus(show) {
  const paid = await kv.get('freePaid', null);
  const pence = freePence(show);
  const due = Math.max(0, pence - (paid?.pence || 0));
  return { pence, due, dueSats: satsOf(due, (await getRate()).gbp), paid, covered: show.stream.mode !== 'free' || due === 0, viewers: show.free.viewers, minutes: showMinutes(show), upfront: UPFRONT };
}

// Bar collab (session 85, board dk01): the artist agrees a drink with the venue and puts it in the ticket's one price.
export const barCollab = (show) => show.drink?.mode === 'artist';

// What a ticket costs (Rajesh 19 Nov; one price since session 85c): all of it the artist's. A Bar collab's drink is
// in it, settled with the venue before the night.
export function ticketSplit(show) {
  const total = show.ticket.price || 0;
  return { artist: total, drink: 0, total };
}

// A UK time on the gig's date as Unix seconds. The offset is read for that date, so summer time works too.
function ukAt(date, hhmm) {
  if (!date || !hhmm) return null;
  const guess = new Date(`${date}T${hhmm}:00Z`);
  const tz = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', timeZoneName: 'shortOffset' })
    .formatToParts(guess).find((x) => x.type === 'timeZoneName').value; // "GMT" or "GMT+1"
  const hours = Number(tz.replace('GMT', '') || 0);
  return Math.floor(guess.getTime() / 1000) - hours * 3600;
}
// The gig's own night, for a Door pass for tonight (crew.js): from midnight on its date to 6am the next morning. When it
// ends, in ms, or null outside it.
export function gigNight(show, at = Date.now()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(show?.date || '')) return null;
  const next = new Date(Date.parse(`${show.date}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const ends = ukAt(next, '06:00') * 1000;
  return at >= ukAt(show.date, '00:00') * 1000 && at < ends ? ends : null;
}
// The bar's hours for a Bar collab's drink (session 85c): from Doors (or the start) to the drink's own time (or Ends),
// as Unix seconds; an end at or before the start is past midnight. null where a time isn't set.
export function barHours(show) {
  const opens = ukAt(show.date, show.doors || show.streams);
  let ends = ukAt(show.date, show.drink?.until || show.lastOrders);
  if (opens && ends && ends <= opens) ends += 24 * 3600;
  return { opens, ends, opensAt: show.doors || show.streams || '', endsAt: show.drink?.until || show.lastOrders || '' };
}
// When the doors open, in ms, as set on Plan gig (the start where no doors time is), or null.
export const doorsAt = (show) => (ukAt(show.date, show.doors || show.streams) || 0) * 1000 || null;
// The door's state, in words anyone at a venue gets (wn14b): 'before' (Doors 7:30pm), 'doors' (Doors open), 'live' (Stage
// live), 'ended' (Show ended), 'closed' (Door closed: an hour after Ends, or after End night where no end is set).
export const DOOR_CLOSES_MS = 3_600_000;
export async function doorState(show, at = Date.now()) {
  const stage = await stageNow(show);
  if (stage === 'closed') {
    const { opens, ends } = barHours({ ...show, drink: null });
    const ended = Date.parse((await kv.get('stageTimes', {})).closed || (await kv.get('endedAt', '')) || '') || at;
    const last = Math.max(ends && opens ? ends * 1000 : 0, ended);
    return at >= last + DOOR_CLOSES_MS ? 'closed' : 'ended';
  }
  if (stage === 'on') return 'live';
  const doors = ukAt(show.date, show.doors || show.streams);
  return stage === 'open' || (doors && at / 1000 >= doors) ? 'doors' : 'before';
}
// Last orders: an unpoured drink's lock opens for the artist then.
export const lastOrdersAt = (show) => ukAt(show.date, show.lastOrders);
// The one start time: the stream opens to the public then, by itself, unless the artist opened it early.
export const opensAt = (show) => ukAt(show.date, show.streams);

// The stage: 'doors' (the public waits: a countdown, no picture), 'open' (the stream is public), 'on' (the show has
// started: room phones show the picture), 'closed' (the night is over). Doors turns open by itself at the start time.
export async function stageNow(show) {
  const stage = await kv.get('stage', 'doors');
  const at = opensAt(show);
  return stage === 'doors' && at && Date.now() / 1000 >= at ? 'open' : stage;
}

// How often (in seconds) a page should ask the server. Every 2 s on the gig day (6am to 6am UK time), while the stream
// is on air, and for half an hour after the host presses a stage button (a rehearsal); otherwise once a minute: a tab
// left open for weeks mustn't eat the free plan's 100,000 requests a day.
export function pollEvery({ live, date, stageAt }, at = Date.now()) {
  if (live || (stageAt && at - Date.parse(stageAt) < 30 * 60_000)) return 2;
  return new Date(at - 6 * 3_600_000).toLocaleDateString('en-CA', { timeZone: 'Europe/London' }) === date ? 2 : 60;
}

// The show, read once per request.
export const current = (c) => (c.current ??= currentShow());
export const showOf = async (c) => (await current(c)).show;
