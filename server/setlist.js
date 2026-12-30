// The setlist (agreed Sat 14 Nov): every new stage starts with its own copies of two example gigs, then the artist's
// own. 1. Longy: venue tickets and a flat-fee Watch online ticket, his clip. 2. Frankie Peroni: venue tickets and the
// stream at 60 sats a minute, his first song from The Fickle Pickle. 3. Your gig. One gig at a time is the stage's
// current show; Finish gig on Takings ticks it off and opens the next. They're examples: nothing is sold until the
// artist, as a fan in another tab, buys it. Longy's own stage (thenutpub.com) has no setlist.
// A stage made by a gig card on /judge (Rajesh 14 Nov) holds one gig only: { at, done, only: true }, no next gig.
import { endReplay } from './replay.js';
import { kv, run, one, stageDb } from './db.js';
import { blank, clean, currentShow, clearGig } from './shows.js';
import { usePhotos } from './photo.js';
import { getRate } from './rate.js';
import { satsFrom } from './money.js';
import { seedMods } from './mods.js';
import { addMessage, demoTipped } from './messages.js';
import { randomHex } from './http.js';
import { demoDay, DEMO_POUND } from '../client/demo.js';
import { nobodysKey } from './blind.js';
import { mintTest } from './mint.js';

const ukDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const ukTime = () => new Date().toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' });

const GIGS = {
  longy: {
    photos: { tall1: '/img/longy-tall.jpg', wide2: '/img/longy-wide.jpg' },
    colours: { edge: '#5643db', eye: '#3d26d9' }, // read from the photo as Plan gig does (client/colour.js); each gig's below too
    poster: { x: 53, y: 30, tx: 32, ty: 35 }, // his face in each picture
    show: {
      artist: 'Longy', page: 'longy', venue: 'Peggy Sue’s Music Bar', capacity: 100,
      // Online only (Rajesh 15 Nov, late): one Watch online ticket at £20, no venue tickets. His clip is under a minute:
      // a flat fee, never by the minute. Comments, tips and a stretch goal.
      ticket: { on: false, price: null, fiat: null, locked: false },
      stream: { mode: 'ticket', perMinute: null, freeMinutes: null },
      online: { price: null, fiat: 20, locked: false }, hours: 2, // the show's length: every streamed gig has one (session 35)
      // Two short goals, far apart on the track (Rajesh 21 Nov, session 45): the judge's 30,000 tip passes the encore,
      // two or three 2,100 tips after it reach the song.
      goals: [{ label: 'Encore', at: 15000 }, { label: 'Debut latest song', at: 35000 }],
      tip: { label: 'Tip Longy', price: 2100 }, lightning: 'longy@fountain.fm', // his own address, under the TV page's QR (session 45)
      nutzaps: [{ sats: 21, emoji: '⚡' }, { sats: 210, emoji: '🎸' }, { sats: 2100, emoji: '🎤' }],
      languages: ['en', 'de', 'es', 'fr', 'pt'],
    },
    // Rajesh 14 Nov: a pinned message per gig, Aaron of Essex as Longy's mod, and his question 5 s into the clip.
    pin: 'Longy’s album: https://fountain.fm/album/NDsFdfoGddTW1qx8Mfds', // Rajesh 19 Nov: his album's link only
    mods: [{ name: 'Aaron of Essex' }],
    cues: [{ after: 5, mod: { name: 'Aaron of Essex' }, text: 'Where\u2019s everyone watching from tonight?' },
      // The answers, one at a time over the next ten seconds, each from a different guest (Rajesh 14 Nov).
      { after: 8, text: 'London 🇬🇧' }, { after: 10.5, text: 'Texas 🇺🇸' }, { after: 13, text: 'Berlin 🇩🇪' }, // flags (Rajesh 19 Nov)
      // Rajesh 18 Nov: a big Nutzap from a Nostr name, a nod to who made it all possible.
      { after: 16, text: 'I approve', sats: 210000, nostr: 'Satoshi 💎🙌', nutzap: true },
      // Rajesh 19 Nov: a fuller chat, four more places and a cheer from a Rod (not that one).
      // Inside his 30-second clip, so they all come the first time through.
      { after: 18, text: 'Dublin 🇮🇪' }, { after: 20.5, text: 'Lisbon 🇵🇹', nostr: 'satsback_sara' },
      { after: 23, text: 'Tokyo 🇯🇵' }, { after: 25.5, text: 'São Paulo 🇧🇷' },
      { after: 26.5, text: 'Big up the A13 Massive! 🛣️' }, // Rajesh 22 Nov (session 51): a local, the road to Westcliff
      { after: 28, text: 'Go on Longy! 🎸🎤', nostr: 'Rod Stuart (not that one)' }], // Rajesh 21 Nov: his full name
  },
  frankie: {
    photos: { tall1: '/img/frankie-tall.jpg', wide1: '/img/yours-wide.jpg' }, // Rajesh 23 Nov: the home poster's picture for wide screens
    colours: { edge: '#db437b', eye: '#a91e51' },
    poster: { tx: 53, ty: 27 },
    show: {
      artist: 'Frankie Peroni', page: 'frankie-peroni', venue: 'The Fickle Pickle, 228 London Road', town: 'Westcliff-on-Sea', postcode: 'SS0 7JG',
      description: 'The Devils Train, filmed at The Fickle Pickle. Russ Strutter, bass · Levent Basharan, lead guitar solo · Emma Jane Beaumont, backing vocals. Frankie’s Lightning address: frankieperoni@fountain.fm',
      set: 'frankie-3',
      // Pay as you watch (Rajesh 15 Nov, late): 60 sats a minute online, the only way judges pay here. A £30 venue
      // ticket is on sale, with no door check and no drink: those are gig 3's.
      ticket: { on: true, price: null, fiat: 30, locked: false },
      stream: { mode: 'pay', perMinute: 60, freeMinutes: null },
      // Rajesh 20 Nov: no replay for judges (the card shows Off; the Pub Menu's technical page tells it).
      replay: { mode: 'off', price: null, fiat: null, locked: false }, hours: 2,
      tip: { label: 'Tip Frankie', price: 2100 }, lightning: 'frankieperoni@fountain.fm',
    },
    // Rajesh 20 Nov: the pin starts empty; the judge pastes Frankie's album's link on podcasting 2.0 (gig 2's first step, judge-line.js).
    pin: '',
    // A guest's line half a minute in: a quiet nod to the btc++ Berlin talk on federated mints.
    // Rajesh 18 Nov: a big tip half a minute in, then two Nutzaps from Nostr names, 2 s and 5 s after it.
    // Rajesh 20 Nov: a busy chat, a line every 2 then 3 seconds from 5 s to 75 s, guests and Nutzaps. Scripted tips are
    // words in the chat only: Takings counts real coins (the judge's own 50,000 tip).
    cues: [{ after: 5, text: 'Evening from Leigh-on-Sea 🌊' },
      { after: 7, text: 'Love this one', sats: 21, nostr: 'essex_ecash', nutzap: true },
      { after: 10, text: 'The Devils Train! 🚂' },
      { after: 12, text: 'Southend in the house 🎡', sats: 500 },
      { after: 15, text: 'That bass line 🔥', sats: 210, nostr: 'bassface_ben', nutzap: true },
      { after: 17, text: 'Watching from Manchester 🐝' },
      { after: 20, text: 'Turn it up!' },
      { after: 22, text: '😈🚂', sats: 2100, nostr: 'pier_kim', nutzap: true },
      { after: 25, text: 'Hello from Amsterdam 🇳🇱' },
      { after: 27, text: 'First time paying by the minute. Love it', sats: 1000 },
      { after: 30, text: 'Real music, real singer songwriters 🇬🇧', sats: 50000 },
      { after: 32, text: 'What a voice ⚡', sats: 21, nostr: 'southend_sam', nutzap: true },
      { after: 35, text: 'Glasgow says hello 🏴󠁧󠁢󠁳󠁣󠁴󠁿' },
      { after: 37, text: 'Encore! 🎸', sats: 2100, nostr: 'westcliff_jo', nutzap: true },
      { after: 40, text: 'Here comes the solo 🎸' },
      { after: 42, text: 'That guitar!!! 🔥', sats: 5000, nostr: 'satstacker_lu', nutzap: true },
      { after: 45, text: 'Berlin 🇩🇪 wish I was there' },
      { after: 47, text: 'Pint in hand at home 🍺', sats: 2100 },
      { after: 50, text: 'Proper Essex rock’n’roll', sats: 210, nostr: 'canvey_cash', nutzap: true },
      { after: 52, text: 'Austin, Texas 🇺🇸' },
      { after: 55, text: 'Big up the bass player 🙌', sats: 5000 },
      { after: 57, text: 'Next gig when?' },
      { after: 60, text: 'One for the band 🍻', sats: 10000, nostr: 'hadleigh_h', nutzap: true },
      { after: 62, text: 'Sounds great on my phone' },
      { after: 65, text: 'Cape Town 🇿🇦 tuning in' },
      { after: 67, text: 'Bravo Frankie 👏', sats: 2100 },
      { after: 70, text: 'Shoebury massive', sats: 2100, nostr: 'shoebury_sats', nutzap: true },
      { after: 72, text: 'Lisbon 🇵🇹' },
      { after: 75, text: 'One more!', sats: 21000 }],
  },
  // Gig 3, Longy at The Fickle Pickle: the fan's night (agreed 16 Nov). Bought weeks ahead on the fan's phone from the
  // gig poster's QR: a £35 venue ticket with a pint on Longy in it (Bar collab, session 85c: the bar scans the door QR). The stream is free with tips (the venue ticket plays it too). The judge types Longy's two
  // stretch goals on Plan gig, so they start empty. His 1080p clip from the night (media/sets/longy-2).
  // Its photos: the black shirt night (Rajesh, 26 Dec); the red T-shirt ones went to his demo, below. One picture, one gig.
  pickle: { photos: { tall1: '/img/longy-room-face.jpg', wide1: '/img/longy-room-wide.jpg', wide2: '/img/longy-room-wide.jpg' },
    colours: { edge: '#4f43db', eye: '#3526d9' },
    poster: { x: 59, y: 24, tx: 50, ty: 24 },
    show: {
      artist: 'Longy', page: 'longy', venue: 'The Fickle Pickle, 228 London Road', town: 'Westcliff-on-Sea', postcode: 'SS0 7JG', capacity: 120,
      // Gigs 3 and 4 folded into one (Rajesh 19 Nov): the night at the venue. The judge types the ticket's price, exactly
      // £35, with a pint (£5 at the venue) included in it. The door is on with the Bar collab (8 Dec).
      ticket: { on: true, price: null, fiat: null, locked: false }, door: { on: true },
      drink: { mode: 'artist', reveal: 'door' }, // Bar collab (session 85c): the pint is on the door QR, revealed at the door
      set: 'longy-2', stream: { mode: 'free', perMinute: null, freeMinutes: null },
      free: { viewers: 30 }, hours: 3, // free to watch, paid up front by Longy: a step of its own for judges (session 35)
      goals: [{ label: '', at: null }, { label: '', at: null }],
      tip: { label: 'Tip Longy', price: 2100 }, lightning: 'longy@fountain.fm', // his own address, under the TV page's QR (session 45)
      nutzaps: [{ sats: 21, emoji: '⚡' }, { sats: 210, emoji: '🎸' }, { sats: 2100, emoji: '🎤' }],
    },
    pin: 'Live at The Fickle Pickle tonight. Cheers for coming!', // 85c: no word of the drink before the door (a surprise)
    // Rajesh 20 Nov (session 40): judges watch about 5 seconds, so the chat is busy from the first second: Nostr names,
    // a few one-off Nutzaps, guests and a whale. Scripted tips are words in the chat only (Takings counts real coins).
    cues: [{ after: 1, text: 'Go on Longy! 🎸' },
      { after: 2, text: 'Front row at the Pickle 🥒', nostr: 'westcliff_jo' },
      { after: 3, text: 'Yes!' },
      { after: 4, text: 'This riff 🔥', sats: 210, nostr: 'essex_ecash', nutzap: true },
      { after: 5, text: 'Watching from Leigh-on-Sea 🌊' },
      { after: 6, text: 'Whale in the building 🐋', sats: 210000, nostr: 'deep_cold_storage' },
      { after: 7, text: 'Go on Longy!' },
      { after: 8, text: 'Pint on Longy, cheers 🍺', nostr: 'pier_kim' },
      { after: 9, text: 'Yes! Yes! Yes!', sats: 2100 },
      { after: 10, text: 'Hello from Berlin 🇩🇪', nostr: 'satsback_sara' },
      { after: 11.5, text: 'Turn it up!' },
      { after: 13, text: 'Proper rock’n’roll', sats: 21, nostr: 'canvey_cash', nutzap: true },
      { after: 14.5, text: 'Amsterdam tuning in 🇳🇱' },
      { after: 16, text: 'Go on Longy! 🎤', nostr: 'shoebury_sats' },
      { after: 17.5, text: 'Yes!', sats: 500 },
      { after: 19, text: 'One for the bar staff 🍻', sats: 2100, nostr: 'hadleigh_h', nutzap: true },
      { after: 21, text: 'Austin, Texas 🇺🇸' },
      { after: 23, text: 'Encore! 🎸', sats: 5000, nostr: 'bassface_ben' },
      { after: 25, text: 'Best night out this year' },
      { after: 27, text: 'Go on Longy!', sats: 1000 },
      { after: 29, text: 'See you at the bar 🍺', nostr: 'southend_sam' }] },
  // Gig 4 (was gig 3; to be reshaped as the staff's night, agreed 16 Nov). At the venue (Rajesh 15 Nov, late; the step
  // keeps its old name, 'yours'): Frankie's second night at The
  // Fickle Pickle, ready-made, the stream free with tips: how most artists, Longy and Frankie among them, work today,
  // so not everything here is a 402. Ticketing with the venue: £30 at the door with the first drink in it, £25 to
  // Frankie and £5 locked to the bar's key until last orders, then Frankie's if it's not poured; the door scans the
  // ticket's QR. Sats from today's rate.
  yours: { photos: { tall1: '/img/yours-tall.jpg', wide1: '/img/yours-wide.jpg' },
    colours: { edge: '#db5643', eye: '#a52f1d' },
    poster: { tx: 44, ty: 22 },
    show: {
      artist: 'Frankie Peroni', page: 'frankie-peroni', venue: 'The Fickle Pickle, 228 London Road', town: 'Westcliff-on-Sea', postcode: 'SS0 7JG', capacity: 120,
      ticket: { on: true, price: null, fiat: 25, locked: false }, door: { on: true },
      drink: { mode: 'artist', reveal: 'door' },
      set: 'frankie-2', stream: { mode: 'free', perMinute: null, freeMinutes: null },
      free: { viewers: 30 }, hours: 3,
      tip: { label: 'Tip Frankie', price: 2100 }, lightning: 'frankieperoni@fountain.fm',
    },
    pin: 'At The Fickle Pickle: show your ticket at the door, your first drink is on Frankie.' },
};
// The home page offers three gigs (Rajesh 19 Nov: gig 4 folded into gig 3; stages.js JUDGE_GIGS). `yours` stays last on
// an artist's own setlist (Put on a gig, parked until after 27 Nov).
// bt01, Buy a ticket (Rajesh 9 Dec): gig 3's card opens a fresh stage of its own straight on /ticket, so a visitor
// buys as a fan does: £35, Pay by Card on the demo account, then the ticket and its door QR. Gig 3's night, without the
// drink or the Judges' list: one story for a fan. Not on the setlist: only a card on the home page makes it.
GIGS.buy = { ...GIGS.pickle, show: { ...GIGS.pickle.show, ticket: { on: true, price: null, fiat: 35, locked: false }, drink: { mode: 'off' } } };
// bt02, Check tickets at the door (wn14a): gig 3's night with the door on, opened on the laptop's practice page
// (/practice): a practice ticket there, and the visitor's phone made the door phone by the page's QR. No takings.
GIGS.door = { ...GIGS.pickle, show: { ...GIGS.pickle.show, ticket: { on: true, price: null, fiat: 35, locked: false }, door: { ...GIGS.pickle.show.door, on: true }, drink: { mode: 'off' } } };
// dg01a, Pudding Lane Bakers (fp01): a free event, its logo and no photo, room only. A made-up group in a made-up place. day:
// a Thursday, a few weeks ahead (client/demo.js demoDay), so it's never past while its stage is open.
GIGS.bakers = { photos: { logo: '/logos/pudding-lane-bakers.png' },
  colours: { edge: '#7a2f1a', eye: '#9c381c', ground: '#7a2f1a' },
  day: 4,
  show: {
    artist: 'Pudding Lane Bakers', page: 'pudding-lane-bakers', meetup: true, venue: 'The Burnt Crust, Pudding Lane', town: 'London', capacity: 40,
    description: 'Bring a loaf. Take home somebody else’s.', streams: '19:00', lastOrders: '21:30',
    ticket: { on: true, free: true }, stream: { mode: 'off', perMinute: null, freeMinutes: null },
  } };
// Late Night Ravens (fp01; £15 until fm01, 29 Dec): a free meetup with a logo and no photo, the room only, from 11pm to 3am. A
// made-up group in a made-up place. The Free meetups page shows it with the Bakers.
GIGS.ravens = { photos: { logo: '/logos/late-night-ravens.png' },
  colours: { edge: '#435adb', eye: '#2642d9', ground: '#262a40' },
  day: 6,
  show: {
    artist: 'Late Night Ravens', page: 'late-night-ravens', meetup: true, venue: 'The Last Perch, Tower Hill', town: 'London', capacity: 60,
    streams: '23:00', lastOrders: '03:00',
    ticket: { on: true, free: true }, stream: { mode: 'off', perMinute: null, freeMinutes: null },
  } };
// Two spares (Rajesh, 29 Dec), linked from nowhere: for a demo day or a pitch, by their own addresses. One ticket each, for the
// room, nothing online: there's no film of the black shirt night. His to swap: the photos (their colours, and where his face is,
// go with them) and the place. All of it is here.
const BLACK_SHIRT = { photos: { tall1: '/img/longy-room-face.jpg', wide1: '/img/longy-room-wide.jpg' }, colours: { edge: '#4f43db', eye: '#3526d9' } };
const BLACK_SHIRT_FACE = { x: 59, y: 24, tx: 50, ty: 24 };
const PICKLE = { venue: 'The Fickle Pickle, 228 London Road', town: 'Westcliff-on-Sea', postcode: 'SS0 7JG', capacity: 120 };
const ROOM_ONLY = { door: { on: true }, stream: { mode: 'off', perMinute: null, freeMinutes: null } };
// /try/room: a plain paid night, £50 or 130,000 sats (£50, not £15: "I need to get people to price themselves properly").
GIGS.room = { ...BLACK_SHIRT, day: 6, show: {
  artist: 'Longy', page: 'longy', ...PICKLE, streams: '20:00', lastOrders: '23:00',
  ticket: { on: true, price: 130000, fiat: 50, locked: true }, ...ROOM_ONLY, poster: BLACK_SHIRT_FACE,
} };
// /try/vip: a conference's after party. The conference pays for the places, and whoever has its VIP pass gets a ticket.
GIGS.vip = { ...BLACK_SHIRT, day: 5, show: {
  artist: 'Longy', page: 'longy', ...PICKLE, streams: '22:00', lastOrders: '01:00', description: 'The VIP after party. £50, included with your VIP pass.',
  ticket: { on: true, free: true }, ...ROOM_ONLY, poster: BLACK_SHIRT_FACE,
} };
// dg01b, Longy at The Fickle Pickle (fp01): £60 or 156,000 sats, with the photos of 24 Dec. `longy` is gig 1's name above, so
// its address is /try/ficklepickle. dg01e2: Watch online too, £10 or 26,000 sats (a pound is 2,600 sats on every demo): the 90
// seconds of his own set that gig 1 plays, and a chat that comes in as it goes.
// Rajesh, 26 Dec: his red T-shirt photos, from the night his 90 seconds were filmed: upright on a phone, singing on a laptop.
GIGS.ficklepickle = { photos: { tall1: '/img/pickle-tall.jpg', wide1: '/img/longy-red-wide.jpg' },
  colours: { edge: '#db4356', eye: '#ad1f31' },
  day: 5,
  show: {
    artist: 'Longy', page: 'longy', venue: 'The Fickle Pickle, 228 London Road', town: 'Westcliff-on-Sea', postcode: 'SS0 7JG', capacity: 120,
    streams: '20:00', lastOrders: '23:00',
    ticket: { on: true, price: 156000, fiat: 60, locked: true }, door: { on: true },
    stream: { mode: 'ticket', perMinute: null, freeMinutes: null }, online: { price: 26000, fiat: 10, locked: true }, set: 'longy-2',
    // dg01e3: two goals on one line, a half and a pint: £20 and £40 at the demo's 2,600 sats a pound. A tip starts at £5's sats:
    // what's left of the first once the crowd has been (cues). thanks: Longy's own line goes in goalsThanks when he sends one.
    goals: [{ label: 'One more song', at: 52000 }, { label: 'His new song', at: 104000 }],
    tip: { label: 'Tip Longy', price: 13000 },
    nutzaps: [{ sats: 21, emoji: '⚡' }, { sats: 210, emoji: '🎸' }, { sats: 2100, emoji: '🎤' }],
    poster: { x: 51, y: 26, tx: 48, ty: 33 }, // his face in each picture
  },
  pin: 'Live at The Fickle Pickle tonight. Cheers for coming!',
  // The crowd (dg01e3): its tips fill the glasses, unlike every other gig's scripted ones. to: tips whatever is missing up to
  // that many sats, or only says its words when a visitor's tip has got there already. £15 in the first 20 seconds, then it
  // waits for the visitor; with no tip by 45 seconds it meets the first goal itself; £35 by 70, and the last one ends it.
  cues: [{ after: 2, mod: { name: 'Aaron of Essex' }, text: 'Where’s everyone watching from?' },
    { after: 5, text: 'Evening from Leigh-on-Sea 🌊' },
    { after: 8, text: 'First one’s on me', sats: 13000 },
    { after: 11, text: 'Lisbon 🇵🇹', sats: 210, nostr: 'satsback_sara', nutzap: true },
    { after: 14, text: 'Glasgow says hello' },
    { after: 16.5, text: 'Worth staying in for', pence: 500 },
    { after: 20, text: 'This riff 🔥', to: 39000 },
    { after: 25, text: 'Watching with my mum' },
    { after: 31, text: 'Turn it up!' },
    { after: 38, text: 'That red guitar 😍', nostr: 'pier_kim' },
    { after: 45, text: 'One more song!', to: 52000 },
    { after: 51, text: 'Get in!' },
    { after: 56, text: 'Go on Longy! 🎸', card: true, to: 65000 },
    { after: 62, text: 'Riff of the night', to: 78000, nostr: 'pier_kim', nutzap: true },
    { after: 69, text: 'For the new one 🎤', to: 91000 },
    { after: 76, text: 'Best seat in the house, my sofa' },
    { after: 83, text: 'Go on then, let’s hear it', card: true, to: 104000 },
    { after: 87, text: '👏👏👏' }] };
// dg01d, Longy at Peggy Sue's: a free night in a pub, room only. What anybody invited can run first.
GIGS.peggysues = { photos: { tall1: '/img/longy-peggy-tall.jpg', wide1: '/img/longy-peggy-wide.jpg' },
  colours: { edge: '#5643db', eye: '#3d26d9' },
  day: 4,
  show: {
    artist: 'Longy', page: 'longy', venue: 'Peggy Sue’s Music Bar, 1063A London Road', town: 'Leigh-on-Sea', postcode: 'SS9 3JP', capacity: 100,
    streams: '20:00', lastOrders: '22:30',
    ticket: { on: true, free: true }, stream: { mode: 'off', perMinute: null, freeMinutes: null },
    poster: { x: 53, y: 16, tx: 45, ty: 30 }, // as high as he goes on a laptop with the bar's sign whole
    description: 'Longy, a red guitar and two sets. Come early for a stool.',
  } };
// dg01f, Frankie by the minute: the show page and nothing before it, 60 sats a minute from the visitor's own wallet. `frankie` is gig 2's
// name above, so this one's is byminute and its address /try/frankie. One goal, one pint: £20 at the demo's 2,600 sats a pound.
// Its set is gig 2's song with the soft opening evened out (media/sets/frankie-3; gig 2's too since sp01). Its photo is on no other gig.
GIGS.byminute = { photos: { wide1: '/img/frankie-wide.jpg' },
  colours: { edge: '#db4396', eye: '#a81c69' },
  day: 6,
  show: {
    artist: 'Frankie Peroni', page: 'frankie-peroni', venue: 'The Fickle Pickle, 228 London Road', town: 'Westcliff-on-Sea', postcode: 'SS0 7JG',
    streams: '21:00', lastOrders: '23:30',
    ticket: { on: false, price: null, fiat: null, locked: false },
    stream: { mode: 'pay', perMinute: 60, freeMinutes: null }, set: 'frankie-3',
    goals: [{ label: 'One for the band', at: 52000 }],
    tip: { label: 'Tip Frankie', price: 2100 },
    nutzaps: [{ sats: 21, emoji: '⚡' }, { sats: 210, emoji: '🎸' }, { sats: 2100, emoji: '🎤' }],
    poster: { x: 40, y: 24, tx: 40, ty: 24 }, // one picture for both: him in it, on a phone too
  },
  pin: 'Buy Frankie’s latest album here: https://frankieperoni.bandcamp.com', // as on his phones (client/demo.js)
  // What the line fills by, each time a visitor has paid for a whole minute: theirs and everyone else's, 40 people at 60 sats.
  minute: 2400,
  // The crowd: £14 in the first 45 seconds, then it waits for the visitor and the minutes; with no tip by three minutes it goes on
  // by itself, and the pint runs over before the song ends.
  cues: [{ after: 3, text: 'Evening from Leigh-on-Sea 🌊' },
    { after: 9, mod: { name: 'Aaron of Essex' }, text: 'Where’s everyone watching from?' },
    { after: 13, text: 'Southend in the house 🎡', sats: 5200 },
    { after: 17, text: 'Here we go' },
    { after: 20, text: 'The Devils Train! 🚂', sats: 210, nostr: 'essex_ecash', nutzap: true },
    { after: 24, text: 'Watching from Manchester 🐝' },
    { after: 28, text: 'That bass line 🔥', to: 18000 },
    { after: 33, text: 'Hello from Amsterdam 🇳🇱' },
    { after: 38, text: 'What a voice', to: 28000, nostr: 'pier_kim', nutzap: true },
    { after: 45, text: 'Pint in hand at home 🍺', card: true, to: 36400 },
    { after: 53, text: 'Go on Emma! 🎻' },
    { after: 64, text: 'Turn it up!' },
    { after: 76, text: 'Glasgow says hello' },
    { after: 90, text: 'Big up the bass player 🙌' },
    { after: 104, text: 'Sounds great on my phone' },
    { after: 118, text: 'Proper Essex rock’n’roll', sats: 210, nostr: 'canvey_cash', nutzap: true },
    { after: 134, text: 'Lisbon 🇵🇹', nostr: 'satsback_sara' },
    { after: 150, text: 'My mum’s dancing' },
    { after: 166, text: 'That guitar!' },
    { after: 184, text: 'One for the band 🍻', to: 47000 },
    { after: 205, text: 'Shoebury’s here' },
    { after: 226, text: 'Bravo Frankie 👏', card: true, to: 52000 },
    { after: 246, text: 'Get in!' },
    { after: 270, text: 'Best seat in the house, my sofa' },
    { after: 296, text: 'One more after this?' },
    { after: 318, text: '👏👏👏' }] };
export const ONLY = ['longy', 'frankie', 'pickle', 'buy', 'door', 'bakers', 'ravens', 'ficklepickle', 'peggysues', 'byminute', 'room', 'vip']; // a stage holding just one gig (stages.js)
// The demos that open on a page for a fan or the door: no artist's side, no sign-in code, no Judges' list.
export const FAN_DEMOS = { buy: '/ticket', door: '/practice', bakers: '/ticket', ravens: '/ticket', ficklepickle: '/ticket', peggysues: '/ticket', room: '/ticket', vip: '/ticket', byminute: '/frankie-peroni?live&as=home' };
// Those a stranger finishes alone (dg01a), opened at /try/<name>: which one this stage is, or null. Never an artist's own stage.
export const TRY = ['bakers', 'ravens', 'ficklepickle', 'peggysues', 'byminute', 'room', 'vip'];
export const TRY_AT = { frankie: 'byminute' }; // an address that isn't its gig's own name (public/try.html has the same)
export const tryAt = (name) => TRY_AT[name] || (TRY.includes(name) && !Object.values(TRY_AT).includes(name) ? name : null);
export async function tryNow() {
  const list = stageDb()?.id && !stageDb().kept ? await kv.get('setlist', null) : null;
  return list?.only && TRY.includes(list.at) ? list.at : null;
}
// The three practice gigs the front page opens, artist's side and all, with the Judges' list. They keep the show page before sp01's,
// as Show Time's line there sends people to its strip, until the new front page takes their place (fd01). Never an invited artist's.
export const judged = (list) => !!list?.only && !FAN_DEMOS[list.at];
export const judgedNow = async () => (stageDb()?.id && !stageDb().kept ? judged(await kv.get('setlist', null)) : false);

export const STEPS = ['longy', 'frankie', 'pickle', 'yours'];

// Puts a gig on the stage as its current show: today's date, the stream open from now, its own photos.
// Your gig comes back as the artist left it (kept aside while an example is done again).
async function open(step, env) {
  await endReplay(); // another gig on the stage: the last one's replay ends
  const kept = step === 'yours' ? await kv.get('yourGig', null) : null;
  const gig = structuredClone(kept || GIGS[step].show);
  // The examples' prices are in pounds: their sats come from today's rate when the gig opens.
  const { gbp } = await getRate();
  for (const p of [gig.ticket, gig.online]) if (p && p.fiat && !p.locked) p.price = satsFrom(p.fiat, gbp);
  (gig.goalsFiat || []).forEach((f, i) => { if (gig.goals?.[i] && f) gig.goals[i].at = satsFrom(f, gbp); });
  // The end (last orders: an unpoured drink goes to the artist then): the gig's hours from now, by midnight at the latest.
  // Every streamed gig needs one (session 35): the replay's lowest price and a free stream's cost count hours.
  const lastOrders = gig.lastOrders || (gig.drink?.mode === 'artist' || gig.stream?.mode !== 'off' ? lastOrdersIn(gig.hours || 3) : '');
  const { show } = clean({ ...blank(), ...gig, date: ukDay(), streams: ukTime(), ...(GIGS[step].day == null ? {} : { date: demoDay(GIGS[step].day), streams: gig.streams }), ...(lastOrders ? { lastOrders } : {}) });
  await run(`INSERT INTO shows (id, settings, updated) VALUES ('current', ?, ?)
             ON CONFLICT(id) DO UPDATE SET settings = excluded.settings, updated = excluded.updated`, JSON.stringify(show), new Date().toISOString());
  await usePhotos(env, GIGS[step].photos, GIGS[step].colours);
  if (TRY.includes(step) && (show.ticket.price || show.stream.mode === 'pay') && mintTest()) await kv.set('artistKey', nobodysKey()); // Pay in Bitcoin on a demo (dg01b), and by the minute (dg01f): nobody opens Cellar there to make one
  // The gig's chat: its pinned message and named mods, and the lines that come in by themselves as the set plays.
  if (!kept) { await kv.set('pin', GIGS[step].pin || ''); await seedMods(GIGS[step].mods); }
  await kv.set('cues', GIGS[step].cues || []);
  if (GIGS[step].minute) await kv.set('minute', { sats: GIGS[step].minute, from: 0 }); // a demo by the minute: its goal (messages.js demoTipped)
  await kv.set('cued', []);
  await kv.set('cuedIds', []); // the scripted lines' message ids: the TV page lets them go first (session 45)
  const list = await kv.get('setlist', { done: [] });
  await kv.set('setlist', { ...list, at: step, done: list.done || [] });
}

const lastOrdersIn = (hours) => {
  const [h, m] = ukTime().split(':').map(Number);
  const at = Math.min(h * 60 + m + hours * 60, 23 * 60 + 59);
  return `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`;
};

// A line of the example gig's chat (cues, above), posted once when a viewer's set reaches its second: the fan's page
// asks (POST /api/cue). Only the second it's due at goes to the page; the words come from here. Nothing with comments off.
// to: what the crowd gives so the demo's total gets there, in round figures: whole pounds by card, hundreds of sats from a wallet.
export function topUp({ to, card }, tipped) {
  const short = Math.max(0, to - tipped);
  return card ? { pence: Math.ceil(short / DEMO_POUND) * 100 } : { sats: Math.ceil(short / 100) * 100 };
}
export const cueTimes = async () => (await kv.get('cues', [])).map((c) => c.after);
export async function cue(n) {
  const c = (await kv.get('cues', []))[n];
  const done = await kv.get('cued', []);
  if (!c || done.includes(n) || !(await currentShow()).show.comments) return false;
  await kv.set('cued', [...done, n]);
  // A pass of its own: in the chat as a mod, a Nostr name or 'guest 3f9a'. A scripted tip shows in the chat only:
  // no coins move, so it never reaches Takings or the stretch goal (both count locked coins). A demo's goal counts it (messages.js).
  const { sats, pence } = c.to ? topUp(c, await demoTipped()) : c;
  const id = await addMessage(randomHex(16), c.text, sats || 0, c.mod || null, c.nostr || null, pence || 0);
  if (id) await kv.set('cuedIds', [...(await kv.get('cuedIds', [])), id].slice(-60));
  // Its Nutzap tag: a row keyed by minus the message's id, so it never meets a real coin's (Takings joins on those).
  if (id && c.nutzap && sats) await run('INSERT INTO nutzaps (locked, message, pubkey, name, event, at) VALUES (?, ?, ?, ?, ?, ?)', -id, id, '', c.nostr || null, '{}', new Date().toISOString());
  return true;
}

// A demo's show from its first second each time it's opened (dg01e2): a few people in already, and nobody else's words.
export async function showAfresh() {
  if (!(await tryNow())) return false;
  await run('DELETE FROM messages');
  const minute = await kv.get('minute', null);
  if (minute) await kv.set('minute', { ...minute, from: (await one('SELECT COUNT(*) AS n FROM paid')).n }); // its goal too: only the minutes from here
  await kv.set('cued', []);
  await kv.set('cuedIds', []);
  for (const text of ['Is this on?', 'Evening all', 'Got my tea, ready']) await addMessage(randomHex(16), text);
  return true;
}

// The stage's setlist: { at, done }. A stage made before the setlist (14 Nov) gets it on first look. An example left
// untouched past its day (nothing sold) is put back on today, so it's ready whenever the artist comes back.
// only: the one gig a stage made on /judge holds (on its first look only).
export async function setlist(env, only = null) {
  if (!stageDb()?.id || stageDb().kept) return null; // an invited artist's stage (session 70) has no example gigs
  let list = await kv.get('setlist', null);
  if (!list) {
    if (ONLY.includes(only)) await kv.set('setlist', { at: only, done: [], only: true });
    await open(only || 'longy', env);
    return kv.get('setlist');
  }
  if (list.at !== 'yours' && !list.done.includes(list.at)) {
    const { problems } = await currentShow();
    const since = await kv.get('nightStart', '');
    const sold = await one('SELECT (SELECT COUNT(*) FROM tickets) + (SELECT COUNT(*) FROM locked WHERE at >= ?) AS n', since);
    if (problems.includes('date.past') && !sold.n) { await open(list.at, env); list = await kv.get('setlist'); }
  }
  return list;
}

// Finish gig: the gig on now is ticked off, and the next one opens.
export async function finished(env) {
  const list = await kv.get('setlist', null);
  if (!stageDb()?.id || !list) return null;
  const done = list.done.includes(list.at) ? list.done : [...list.done, list.at];
  await kv.set('setlist', { ...list, done });
  if (list.only) return kv.get('setlist'); // one gig: done, and back to /judge
  const next = STEPS.find((s) => !done.includes(s)); // the first not done yet (after a gig done again, it skips ahead)
  if (next) await open(next, env);
  return kv.get('setlist');
}

// Do a gig again (Rajesh 15 Nov: judges go back before moving on): tap a crossed-off line on the setlist. The gig on
// now is cleared as Finish gig clears it (sats waiting on Takings stay there: they're listed until moved); Your gig's
// settings are kept aside for when it comes back. The gig opens fresh and loses its tick until it's finished again.
export async function again(step, env) {
  const list = await kv.get('setlist', null);
  if (!stageDb()?.id || !list || list.only || !STEPS.includes(step)) return null;
  if (list.at === 'yours') await kv.set('yourGig', (await currentShow()).show);
  await clearGig();
  await kv.set('setlist', { ...list, done: list.done.filter((s) => s !== step) });
  await open(step, env);
  return kv.get('setlist');
}
export const GIGS_FOR_TEST = GIGS; // tests (bt01)
