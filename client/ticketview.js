// The ticket page's words and choices (session 85, board tp01), kept apart from the page so the tests can run them:
// what kind of ticket the page sells, what this browser sees (buy, bought, sold out, not on sale yet), and how the
// gig's date, times and place read. No DOM, no fetch.
import { sellsWhole, sellsBoth } from './ways.js';

// The venue's name once only (session 84): "The Fickle Pickle, 7 West Road" + town "Westcliff-on-Sea". A gig saved
// before session 85 has no town: the last part of the address is the town then ("The Bell, 1 High Street, Bath").
// Session 85 (Rajesh): the address in full for fans going to the gig, as this page may be all they get from the artist
// (no email): the postcode on its own box in Plan gig. full: "7 West Road, Westcliff-on-Sea SS0 7AA".
export function placeOf(show) {
  const parts = String(show?.venue || '').split(',').map((p) => p.trim()).filter(Boolean);
  const name = parts[0] || '';
  let rest = parts.slice(1);
  let town = String(show?.town || '').trim();
  const postcode = String(show?.postcode || '').trim().toUpperCase();
  if (postcode) rest = rest.filter((p) => p.toUpperCase() !== postcode);
  if (town) rest = rest.filter((p) => p.toLowerCase() !== town.toLowerCase());
  else if (rest.length) town = rest.pop();
  const street = rest.join(', ');
  return { name, street, town, postcode, full: [street, [town, postcode].filter(Boolean).join(' ')].filter(Boolean).join(', ') };
}

// The address as a map link (Rajesh, session 85): an iPhone opens Apple Maps; Android the fan's own map app (geo:, so
// Organic Maps on GrapheneOS as well as Google's); a laptop OpenStreetMap. Nothing leaves the page until the fan taps.
export function mapLink(place, userAgent = '') {
  if (!place?.full) return '';
  const q = encodeURIComponent([place.name, place.full].filter(Boolean).join(', '));
  if (/iPhone|iPad|iPod/.test(userAgent)) return `https://maps.apple.com/?q=${q}`;
  if (/Android/.test(userAgent)) return `geo:0,0?q=${q}`;
  return `https://www.openstreetmap.org/search?query=${encodeURIComponent(place.full)}`;
}

// The time as people say it (Rajesh, session 85): "19:30" → "7:30pm", "20:00" → "8pm", "00:00" → "12am".
export function clock(hhmm) {
  const m = /^(\d\d):(\d\d)$/.exec(hhmm || '');
  if (!m) return '';
  const h = Number(m[1]);
  return `${h % 12 || 12}${m[2] === '00' ? '' : `:${m[2]}`}${h < 12 ? 'am' : 'pm'}`;
}
// And back, as an artist types it in Plan gig (tp09): "7:30pm", "7.30", "1930", "8" → "HH:MM"; '' if it isn't a time. With
// no am or pm it's the evening ("8" → 8pm), unless it follows an earlier time closely: "12" or "1" after an 8pm start is
// that night, "11" after 10am the same morning. A 0 in front is the morning (07:30).
export function timeFrom(text, after = '') {
  const m = /^(\d{1,2})[:.]?(\d\d)?([ap])?m?$/.exec(String(text ?? '').toLowerCase().replace(/\s+/g, ''));
  if (!m) return '';
  let h = Number(m[1]);
  const min = Number(m[2] || 0);
  if (h > 23 || min > 59 || (m[3] === 'a' && h > 12) || (m[3] && h === 0)) return '';
  if (m[3]) h = h > 12 ? h : (h % 12) + (m[3] === 'p' ? 12 : 0);
  else if (h >= 1 && h <= 12 && m[1][0] !== '0') {
    const from = /^\d\d:\d\d$/.test(after) ? Number(after.slice(0, 2)) * 60 + Number(after.slice(3)) : null;
    const wait = from === null ? Infinity : ((h % 12) * 60 + min - from + 1440) % 1440; // to the am reading
    h = (h % 12) + (wait <= 480 ? 0 : 12);
  }
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}
// A date as it's typed, day first: "21", "2101", "21/1" or "21/01/2027" → "YYYY-MM-DD", the next one from today until a
// whole year is in; '' until there's a day.
export function dateFrom(text, today = ukTime().slice(0, 10)) {
  const t = String(text ?? '').trim();
  const parts = /\D/.test(t) ? t.split(/\D+/).filter(Boolean) : [t.slice(0, 2), t.slice(2, 4), t.slice(4, 8)].filter(Boolean);
  const [d, m, y] = parts.map(Number);
  if (!(d >= 1 && d <= 31)) return '';
  const on = (yy, mm) => { const x = new Date(Date.UTC(yy, mm - 1, d)); return x.getUTCMonth() === mm - 1 ? x.toISOString().slice(0, 10) : ''; };
  const [ty, tm] = today.split('-').map(Number);
  if (m >= 1 && m <= 12) {
    if (parts[2]?.length === 4) return on(y, m);
    for (let yy = ty; yy < ty + 5; yy++) { const x = on(yy, m); if (x && x >= today) return x; } // 29 Feb waits for its year
    return '';
  }
  for (let i = 0; i < 12; i++) { const x = on(ty + Math.floor((tm - 1 + i) / 12), ((tm - 1 + i) % 12) + 1); if (x && x >= today) return x; }
  return '';
}
// UK time, for fans watching from abroad: the flag (shown as "GB" where a computer has no flags).
export const UK = '\u{1F1EC}\u{1F1E7}';

const at = (date) => (date ? new Date(`${date}T12:00:00Z`) : null);
const fmt = (date, opts) => (date ? at(date).toLocaleDateString('en-GB', { ...opts, timeZone: 'Europe/London' }) : '');
export const dayLong = (date) => fmt(date, { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', ''); // Friday 11 December
export const dayShort = (date) => fmt(date, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', ''); // Fri 11 Dec
// The day before the gig (the player page's door QR first shows then, server/totp.js qrFrom): "Thu 10 Dec".
export const dayBefore = (date) => {
  if (!date) return '';
  const d = at(date);
  d.setUTCDate(d.getUTCDate() - 1);
  return dayShort(d.toISOString().slice(0, 10));
};

// Doors 7:30pm · Starts 8pm · Ends 11pm 🇬🇧, with what's set: the flag says UK time, here too (Rajesh, session 85).
export const withUK = (line) => (line ? `${line} ${UK}` : '');
export const timesLine = (show) => withUK([show.doors && `Doors ${clock(show.doors)}`, show.streams && `Starts ${clock(show.streams)}`, show.lastOrders && `Ends ${clock(show.lastOrders)}`].filter(Boolean).join(' · '));
// The support act, under the times (dg01b, Rajesh 25 Dec): "Support act: Ceremony of the Keys"; none, no line.
export const supportLine = (show) => (show?.support ? `Support act: ${show.support}` : '');
// The phone's first line: "Fri 11 Dec · Doors 7:30pm" (Starts when there are no doors).
export const whenShort = (show) => [dayShort(show.date), show.doors ? `Doors ${clock(show.doors)}` : show.streams ? `Starts ${clock(show.streams)}` : ''].filter(Boolean).join(' · ');

// Which ticket the page sells: the room's, or Watch online on a stream-only night with a ticket. ?as=home asks for
// Watch online where both are sold. null: nothing to buy (a free stream, pay as you watch).
export function kindOf(show, asked = 'room') {
  const room = !!show?.ticket?.on;
  const home = sellsWhole(show); // by the minute as well, or not (ww01)
  if (asked === 'home' && home) return 'home';
  if (room) return 'room';
  return home ? 'home' : null;
}

// A free ticket (session wn15): the artist's switch (server/shows.js clean), never an empty price. Its words are its own:
// nothing about money anywhere a fan or the door sees (test/free-ticket.test.js).
export const isFree = (show) => !!show?.ticket?.on && show.ticket.free === true;
// What to expect (tp09, Rajesh 23 Dec): the organiser's own few words on a free ticket's card, 120 letters at most so the
// card keeps its shape. Free tickets only: a paid page has its QR there. Typed, then made paid: kept, but no fan sees it.
export const EXPECT_MAX = 120;
export const expectOf = (show) => (isFree(show) ? show.description || '' : '');
export const FREE_WORDS = {
  price: 'Free',
  get: 'Get my ticket',
  after: 'Your ticket shows here. No email, no account.',
  find: 'Got one already? Find my ticket',
  // A laptop (tp09, Rajesh 23 Dec): a button first and no QR. Pressed, one QR, and what it does; the ticket opens on the
  // phone that scans it. The last two: whoever has no phone by them keeps it on this computer.
  bare: 'No email, no account.',
  expect: 'What to expect',
  scan: 'Not your ticket yet', // rh01, 29 Dec: shown at the door as if it were one
  opens: 'Scan this QR with your phone. Your ticket opens there.',
  noPhone: 'Don’t have your phone to hand?',
  here: 'Save it here for later',
  full: 'All tickets taken',
  more: 'More tickets are out.',
  notyet: 'Tickets aren\u2019t out yet.',
  over: 'Ended', // one word, no sentence (Rajesh, 19 Dec): it keeps the page's shape
  cheers: 'Thanks for coming', // whoever the door let in
  noSignal: 'No signal. Press again.',
  changed: 'This gig has changed. Reload the page.',
};
// Under Get my ticket: on a phone the ticket opens right there; a laptop's press shows the QR first.
export const freeAfter = (phone) => (phone ? FREE_WORDS.after : FREE_WORDS.bare);
// A ticket for the room, opened with no signal (wn14e): the door QR is made on this phone.
export const NO_SIGNAL_TICKET = 'No signal · your ticket still works';
// The night is over for a free ticket: End night pressed, or 6am the morning after (a late night runs past midnight).
// now: UK "YYYY-MM-DDTHH:MM".
export const nightIsOver = (show, stage, now) => stage === 'closed' || (!!show?.date && now >= `${nextDay(show.date)}T06:00`);
export const ukTime = (ms = Date.now()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
};

// If plans change (mo36a, Rajesh 21 Dec; server/plans.js): the notice at the top of the ticket page, in words only. The
// artist's own line first, then what it means for the ticket. Nothing about money: these are free gigs, and a new date.
// ticket: this browser has one. today: UK "YYYY-MM-DD". 'next': the page is the next gig's, and the cancelled night hasn't
// passed yet, so whoever had a ticket for it still reads that it's off.
const NO_EMAIL = 'No email is taken. Check this page before you set off.';
export function calledNotice(show, called, { ticket = true, today = '' } = {}) {
  const was = called?.was ? dayShort(called.was) : '';
  const quote = called?.line || '';
  if (called?.state === 'cancelled') return { title: 'Cancelled', quote, line: '', small: '' }; // the word and the artist's own line say it (Rajesh, 23 Dec)
  if (called?.state === 'postponed') return { title: 'Postponed', quote, line: `New date to follow.${ticket ? ' Keep your ticket: it will still work.' : ''}`, small: NO_EMAIL };
  if (called?.state === 'moved' && show?.date) return { title: `New date · ${dayShort(show.date).replace(/ /g, '\u00a0')}`, quote: '', line: `Was ${was}.${ticket ? ' Your ticket still works.' : ''}`, small: NO_EMAIL };
  if (called?.state === 'next' && today <= called.was) return { title: '', quote: '', line: `${was} isn’t happening.`, small: '' };
  return null;
}
// Share the news (Plan gig): what the artist sends their own people.
export function newsText(show, called, url) {
  const n = calledNotice(show, called, { ticket: true });
  const what = called.state === 'moved' ? `new date, ${dayShort(show.date)}` : called.state;
  return [`${show.artist || 'The gig'}, ${dayShort(called.was)}: ${what}.`, n.quote, called.state === 'postponed' ? 'New date to follow. Tickets will still work.' : called.state === 'moved' ? 'Tickets still work.' : '', url].filter(Boolean).join('\n');
}
// The day itself: a meetup is as often in the daytime (tp09).
export const todayWord = (show) => (show?.meetup ? 'Today' : 'Tonight');
// Let in: the big words that fill the ticket. A meetup's are warmer (Rajesh 21 Dec).
export const insideWords = (show) => (show?.meetup ? { big: 'Welcome in.', small: '' } : { big: 'Enjoy the\u00a0night.', small: '' });

// The ticket's price: pence (the £ the artist set, for the card and the words) and sats.
export function priceOf(show, kind) {
  const p = kind === 'home' ? show?.online : show?.ticket;
  const pence = p?.fiat ? Math.round(Number(p.fiat) * 100) : 0;
  return { pence, sats: p?.price || 0 };
}
export const pounds = (p) => `£${p % 100 ? (p / 100).toFixed(2) : p / 100}`;
export const satsText = (n) => `${Number(n).toLocaleString('en-GB')} sats`;

// What's in the ticket, ticked: Watch online, the whole show. A room ticket says nothing (Rajesh, session 85: entry
// goes without saying, and a Bar collab's drink is a surprise at the gig).
export function inTicket(show, kind) {
  return kind === 'home' ? ['The whole show, live'] : [];
}

// The line under the box when the night streams too (only when it does), in Rajesh's words (session 85): "Or watch
// online from 8pm 🇬🇧 with this QR." where: 'qr' (a laptop, the page's QR beside the box), 'page' (a phone), or
// 'bought' (a room ticket bought: "Can't come?"). A Watch online ticket is its own page (the page links "watch online").
// soldOut (session 85b): no room left, so watching online isn't an "or", it's the way in: "Watch online from 8pm …".
// tp04 (Rajesh 9 Dec): no "Or watch online" beside a room ticket that's still on sale: on a free-stream night it told a
// fan about to buy that the gig was free to watch, and cost room sales. The ONLINE chip still says it streams.
export function homeLine(show, kind, where = 'page', soldOut = false) {
  if (kind !== 'room' || !show?.stream || show.stream.mode === 'off') return '';
  if (where !== 'bought' && !soldOut) return '';
  const from = show.streams ? ` from ${clock(show.streams)} ${UK}` : '';
  // Bought (Rajesh, tp04): on the ticket with its facts, as something it includes, not a parting "Can't come?".
  if (where === 'bought') return 'Includes watching online, on this page.';
  const start = soldOut ? 'Watch online' : 'Or watch online';
  if (sellsWhole(show)) return `${start}${from}.`;
  const how = show.stream.mode === 'pay' ? ' by the minute,' : '';
  return `${start}${from}${how} ${where === 'qr' ? 'with this QR' : 'on this page'}.`;
}

// What this browser sees. door: /api/door/me's answer (or {} with no pass yet); preview: Plan gig's phone, which
// always shows what a new fan sees.
// draft: made on Your ticket and not opened yet; anyNumber: no number of places was typed there, so no limit (server/myticket.js).
// payable: Cellar has been opened, so a Bitcoin payment has an owner to lock to; before that the press could only fail.
export function viewOf({ show, door = {}, kind, cardOk = false, payable = true, preview = false, over = false, called = null, draft = false, anyNumber = false }) {
  if (!kind) return 'none';
  const off = ['postponed', 'cancelled'].includes(called?.state);
  if (off) return !preview && door.ticket ? 'bought' : 'called';
  if (draft && !preview) return 'notyet';
  const free = kind === 'room' && isFree(show);
  if (free && over && !preview) return 'over'; // the gig's link stays here all night and after (wn15)
  if (!preview && door.ticket && (kind === 'home' ? door.ticketKind === 'home' : door.ticketKind === 'room')) return 'bought';
  if (over && !preview) return 'over'; // nobody pays for a night that has been (fx04): the server says no too
  const { pence, sats } = priceOf(show, kind);
  const btc = sats > 0 && payable;
  const card = cardOk && pence > 0;
  if (!show.date || (free ? !show.capacity && !anyNumber : !btc && !card)) return 'notyet'; // no date, no tickets (server/tickets.js)
  if (kind === 'room' && door.soldOut && !preview) return 'soldout';
  return 'buy';
}

// The ways to pay this browser is offered: Bitcoin always (tp04); card where Stripe is connected in Cellar, and this
// browser's card ticket wasn't refunded (it couldn't be kept: cardticket.js).
export function waysOf({ show, kind, cardOk = false, payable = true, door = {} }) {
  const { pence, sats } = priceOf(show, kind);
  return { bitcoin: sats > 0 && payable, card: cardOk && pence > 0 && !door.refunded };
}

// The passkey's name in the password manager: "Longy · The Fickle Pickle · ticket · 11 Dec" (as the player page's).
export function passkeyName(show, kind) {
  const day = show.date ? fmt(show.date, { day: 'numeric', month: 'short' }) : '';
  return (kind === 'room' ? [show.artist, placeOf(show).name, 'ticket', day] : ['NutPub ticket', show.artist, dayShort(show.date)]).filter(Boolean).join(' · ');
}

// The wallet buttons a device shows (session 84): an iPhone Apple's only, Android Google's only, a laptop both.
export function walletsFor(userAgent = '') {
  if (/iPhone|iPad|iPod/.test(userAgent)) return ['apple'];
  if (/Android/.test(userAgent)) return ['google'];
  return ['apple', 'google'];
}

// Pay in Bitcoin's words (session 85b). The amount said whole: the price, and the few sats the mint may take on top
// (the invoice is for both): "88,900 for the ticket, up to 8 for the mint."
export const feeLine = (sats, extra) => (extra > 0 ? `${Number(sats).toLocaleString('en-GB')} for the ticket, up to ${extra} for the mint.` : '');
// The server's no, in a fan's words: sold out (with any sats they sent kept in this browser), a gig not ready to sell
// (its own words are for the artist), not enough paid; anything else as the server says it.
export function btcRefusal(e = {}, { kept = false } = {}) {
  const text = String(e.message || '');
  if (e.code === 'sold_out') return kept ? 'Sold out just now. Any sats you sent stay in this browser’s wallet.' : 'Sold out just now.';
  if (e.code === 'not_ready' && /takings/i.test(text)) return 'Tickets can’t be bought just yet. Try again later.';
  if (/insufficient|not enough|balance/i.test(text)) return 'Not enough came through. Try again.';
  return text || 'That didn’t work. Try again.';
}
// The words in the door QR's own frame, beside THE NUTPU₿ (tp09, Rajesh 23 Dec: no lines under the QR any more, so the
// code is as big as the ticket allows). The bar: once in, with a Bar collab's drink waiting.
export const SHOW_AT = { door: 'Show at the door', bar: 'Show at the bar' };

// A room ticket's way to the chat and the tips (sp01): once its holder is in, or from the doors where nobody checks tickets. ''
// for none: before that, after the night, and a free place's night, which has neither. now: UK "YYYY-MM-DDTHH:MM".
export function chatPress({ show = {}, stage = '', now = '', inside = false }) {
  if (isFree(show) || nightIsOver(show, stage, now)) return '';
  const opens = `${show.date}T${show.doors || show.streams || '00:00'}`;
  if (!(show.door?.on ? inside : !!show.date && now >= opens)) return '';
  return show.comments === false ? `Tip ${show.artist || 'the artist'}` : 'Chat and tip';
}
// What a bought ticket says to do next (Rajesh, tp03 part 2). A room ticket with the door check: its door QR from the
// moment of buying, with the QR's own lines (no QR read as "wait for an email"; it was the day before, session 75).
// A Watch online ticket: when and where it plays; once it has started, Watch now. now: UK "YYYY-MM-DDTHH:MM".
// sealed: a ticket saved with a passkey on another device, not opened in this browser yet.
// saved: kept with a passkey. With no door check, nothing says bring the page (Rajesh 8 Dec: fans screenshot it).
// With its QR showing, nothing: the frame says where to show it (tp09).
export function ticketSteps({ show = {}, kind = 'room', now = '', sealed = false, saved = false }) {
  const today = now.slice(0, 10);
  if (kind !== 'room') {
    const when = show.streams ? ` ${clock(show.streams)} ${UK}` : '';
    if (show.date === today && show.streams && now.slice(11) >= show.streams) return { lines: ['It’s on now.'], watch: true };
    if (show.date === today) return { lines: ['You’re in.', `The show starts on this page${when ? ` at${when}` : ''} today.`] };
    return { lines: ['You’re in.', `The whole show plays on this page${when ? ` from${when}` : ''}${show.date ? ` on ${dayShort(show.date)}` : ''}.`] };
  }
  if (!show.door?.on) return { lines: [saved ? 'Your ticket is saved in your passkey.' : 'Save your ticket with a passkey.'] };
  if (sealed) return { lines: ['Open it with your passkey to show your door QR.'] };
  return { lines: [] };
}

// ---- The night (session 85c, board dk01): one QR for the door and the bar. A Bar collab's drink is a surprise until
// the door lets the fan in; then, as the artist chose, at once ('door') or once they've told the room ('stage', Show
// Time's Tell fans now). It's good until its own time (the last song, say) or Ends; after that, not a word of it.
// short: this ticket's short fingerprint (blind.js shortY); door: /api/door/me's answer (inside, bar); now: UK
// "YYYY-MM-DDTHH:MM" (the page's ukNow). Gives the night's lines: { inAt, drink: null | { poured, by } }.
export function nightOf({ show, door = {}, short, now }) {
  const find = (list) => (short ? (list || []).find(([y]) => y === short)?.[1] ?? null : null);
  const inAt = find(door.inside);
  const bar = door.bar;
  if (!inAt || !bar || show?.drink?.mode !== 'artist') return { inAt, drink: null };
  const poured = find(bar.poured);
  if (poured) return { inAt, drink: { poured, by: '' } };
  if (show.drink.reveal === 'stage' && !bar.said) return { inAt, drink: null };
  const by = show.drink.until || show.lastOrders || '';
  if (by && show.date) {
    const opens = show.doors || show.streams || '00:00';
    const day = by <= opens ? nextDay(show.date) : show.date; // an end past midnight
    if (now >= `${day}T${by}`) return { inAt, drink: null };
  }
  return { inAt, drink: { poured: null, by } };
}
const nextDay = (date) => { const t = new Date(`${date}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10); };
// "7:42pm" from the server's ISO time, in London.
// The gig's own night: from its day's first minute to 6am the next day.
export const isNight = (date, at = Date.now()) => !!date && ukTime(at).slice(0, 10) >= date && at < Date.parse(`${date}T12:00:00Z`) + 18 * 3_600_000;
export const atClock = (iso) => (iso ? clock(new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })) : '');
// The night's words under the QR (84's spec, Rajesh's call 5 Dec): the reveal, then the pour.
export const nightWords = (show, night) => {
  const artist = show.artist || 'the artist';
  if (!night.drink) return null;
  if (night.drink.poured) return { title: `Cheers from ${artist.split(' ')[0]}!`, line: `Poured ${atClock(night.drink.poured)}.` };
  return { title: `A drink on ${artist}.`, line: `Show this QR at the bar${night.drink.by ? ` by ${clock(night.drink.by)}` : ''}.` };
};

// The gig's pictures (tp09, Rajesh 23 Dec): a tall photo for phones, a wide one for laptops and the poster, and a logo;
// one is enough (Plan gig, server/photo.js pictures). Each photo is cropped round its own point, the face tapped in Plan
// gig (show.poster: x, y for the laptop's, tx, ty for the phone's): the same place in every frame (CSS object-position),
// so nothing waits for the photo to load. A gig saved before tp03 part 3 keeps the old fixed point, 50% 24%.
// No picture yet: Longy at Peggy Sue's, wide for a laptop, tall for a phone, each round his face (Rajesh, 23 Dec).
export const DEFAULT_PHOTO = '/img/longy-wide.jpg';
export const DEFAULT_TALL = '/img/longy-tall.jpg';
const pctOf = (v, d) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(100, Math.max(0, Number(v))) : d);
export const focusOf = (show = {}) => `${pctOf(show.poster?.x, 50)}% ${pctOf(show.poster?.y, 24)}%`;
export const phoneFocusOf = (show = {}) => `${pctOf(show.poster?.tx, 50)}% ${pctOf(show.poster?.ty, 24)}%`;
// What a screen shows, 'phone' or 'laptop': { url, small, id, focus, logo }. A phone: its own photo, else the laptop's,
// else the logo. A laptop: its own, else the logo; a tall photo stretched that wide is soft, so it comes last.
export function shotOf(show = {}, info = {}, where = 'laptop') {
  const set = info.pictures;
  const own = { phone: phoneFocusOf(show), laptop: focusOf(show), logo: '50% 50%' };
  if (set) {
    const name = (where === 'phone' ? ['phone', 'laptop', 'logo'] : ['laptop', 'logo', 'phone']).find((k) => set[k]);
    if (!name && info.bare) return { url: '', small: '', id: '', focus: '50% 50%', logo: false, bare: true }; // made on Your ticket, no picture: none, never Longy's
    if (!name) { const url = where === 'phone' ? DEFAULT_TALL : DEFAULT_PHOTO; return { url, small: url, id: '', focus: where === 'phone' ? '32% 35%' : '53% 30%', logo: false }; }
    const p = set[name];
    return { url: p.url, small: p.small || p.url, id: p.id, focus: own[name], logo: name === 'logo' };
  }
  return { ...gigPhoto(show, info), focus: own.laptop, logo: false }; // an answer kept from before tp09
}
// The laptop's: also the A4 poster, the gig's picture on Nostr. { url, small, id }.
export function gigPhoto(show = {}, info = {}) {
  if (info.pictures) { const { url, small, id } = shotOf(show, info); return { url, small, id }; }
  const shelf = info.shelf || [];
  const photos = info.photos || {};
  const pick = shelf.find((p) => p.id === show.poster?.photo)
    || shelf.find((p) => p.id === (show.poster?.wide === 2 ? 'wide2' : 'wide1'))
    || shelf.find((p) => p.w && p.h && p.w >= p.h) || shelf.find((p) => p.id.startsWith('wide'));
  if (pick) return { url: pick.url, small: pick.small || pick.url, id: pick.id };
  const url = posterPhoto(show, photos, info.photo || '') ;
  const first = shelf[0];
  return url === DEFAULT_PHOTO && first ? { url: first.url, small: first.small || first.url, id: first.id } : { url, small: url, id: '' };
}
// Before part 3 (and the tests): the wide pick, then the other wide, then a tall one.
export function posterPhoto(show = {}, photos = {}, photo = '') {
  const n = show.poster?.wide === 2 ? 2 : show.poster?.photo === 'wide2' ? 2 : 1;
  return photos[`wide${n}`] || photos[`wide${3 - n}`] || photo || photos.tall1 || photos.tall2 || DEFAULT_PHOTO;
}
// Pay in Bitcoin's one amount (tp03: "your" wallet, as the button's "Cashu or Lightning wallet" dropped "Any").
export const btcLine = (n) => `Pay ${satsText(n)} from your Cashu or Lightning wallet.`;

// ---- tp07 (Rajesh's call b, 8 Dec; ds03 §2–5): a Room + Watch online gig asks which ticket first, then how to pay.
// Only when both are sold: a room ticket and one price for the whole stream (by the minute alone is paid on the gig page).
export const bothKinds = (show = {}) => !!show.ticket?.on && sellsWhole(show);
// The tickets the page draws side by side, each with its own presses: the two, or Watch online alone when it has two prices (ww01).
export const cardsOf = (show = {}) => (bothKinds(show) ? ['room', 'home'] : sellsBoth(show) ? ['home'] : []);
// The hairline chips under the photo, never on it: what fans need to know before buying, four at most.
// Not Room and Online where the tickets are drawn: they say their own names (Rajesh, 31 Dec).
export function chipsOf(show = {}) {
  const named = cardsOf(show).length > 0;
  return [!named && show.ticket?.on && 'Room', !named && show.stream?.mode && show.stream.mode !== 'off' && 'Online', show.age === 18 && '18+',
    show.replay?.mode === 'on' && 'Replay 7 days'].filter(Boolean);
}
// Add to calendar: the night as a small .ics file the fan's own calendar opens. Times are UK times (TZID), the place
// the venue for a room ticket, the page for Watch online.
export function icsOf({ show = {}, kind = 'room', url = '', stamp = new Date() }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(show.date || '')) return '';
  const at = (hhmm, day = show.date) => `${day.replaceAll('-', '')}T${hhmm.replace(':', '')}00`;
  const from = show.doors || show.streams || '';
  const place = placeOf(show);
  const esc = (s) => String(s).replace(/[\;,]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
  const room = kind === 'room';
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//The NutPub//Ticket//EN', 'BEGIN:VEVENT',
    `UID:${show.date}-${String(url).replace(/^https?:\/\//, '').replace(/[^\w.-]/g, '-')}@thenutpub.com`,
    `DTSTAMP:${stamp.toISOString().replace(/[-:]|\.\d+/g, '')}`,
    from ? `DTSTART;TZID=Europe/London:${at(from)}` : `DTSTART;VALUE=DATE:${show.date.replaceAll('-', '')}`,
    from && show.lastOrders && show.lastOrders !== from && `DTEND;TZID=Europe/London:${at(show.lastOrders, show.lastOrders > from ? show.date : nextDay(show.date))}`, // an end past midnight is the next day's (dg01b)
    `SUMMARY:${esc(`${show.artist || 'Gig'}${room ? (place.name ? ` at ${place.name}` : '') : ' · Watch online'}`)}`,
    `LOCATION:${esc(room ? [place.name, place.full].filter(Boolean).join(', ') : url)}`,
    room && show.door?.on && url && `DESCRIPTION:${esc(`Your ticket: tap here at the door.\n${url}`)}`, // tp04: the event carries the ticket's page
    url && `URL:${url}`, 'END:VEVENT', 'END:VCALENDAR'].filter(Boolean).join('\r\n');
}
