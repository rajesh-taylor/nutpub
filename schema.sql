-- The NutPub's tables, in D1. Applied with: wrangler d1 execute nutpub --remote --file schema.sql
-- "Added: x-migration.sql" below: the one-off file that added it to the live database; deleted in session 67 (27 Nov),
-- in git history. The two the tests still read are in test/fixtures/.
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS shows (id TEXT PRIMARY KEY, settings TEXT NOT NULL, updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS templates (name TEXT PRIMARY KEY, settings TEXT NOT NULL, updated TEXT NOT NULL);
-- Secrets the gate has accepted, so a replay gets `reused` without a mint call.
CREATE TABLE IF NOT EXISTS seen (secret TEXT PRIMARY KEY, at TEXT NOT NULL);
-- Each accepted payment, as the token itself: a sealed envelope only its owner's key opens.
CREATE TABLE IF NOT EXISTS locked (
  id           INTEGER PRIMARY KEY,
  token        TEXT NOT NULL,
  sats         INTEGER NOT NULL,
  kind         TEXT NOT NULL,     -- 'piece' | 'tip' | 'ticket' | 'drink'
  pubkey       TEXT NOT NULL,     -- the key it's locked to: it collects only where that key is
  at           TEXT NOT NULL,
  collected_at TEXT,
  collected_by TEXT,              -- 'artist' | 'bar'
  -- Session kp01: what a receipt needs a year on, written with the payment (server/gate.js, kept). Each may be empty: a paid
  -- payment is never refused for one. Older rows have none.
  pence        REAL,              -- its worth in pence when it was paid, finer than a thousandth of a penny, so small ones add up
  price        REAL,              -- the £ price of a bitcoin used; never the fixed one in rate.js
  price_at     TEXT,              -- when that price was read (up to 30 minutes before, or older); a day alone: filled in later, that day's price
  place        TEXT,              -- 'room' | 'home': where it was for
  gift         TEXT,              -- whose gift a tip was: 'artist' | 'nutpub'; empty: the fan's own (as01c)
  gig          TEXT,              -- the gig key's id (tickets.js gigKey): Watch again sells for a week while the next gig sells too
  -- Session as01c, tips for the chat (server/gifts.js): kind is 'aside', then 'left', then 'tip' or 'back'.
  fee          INTEGER,           -- what the mint charged the artist to set it aside, in sats
  round        TEXT               -- which time it was left in the chat
);
-- Who has had one, each time some are left: one a fan a time. Deleted with the night's records.
CREATE TABLE IF NOT EXISTS gift_takers (round TEXT NOT NULL, pass TEXT NOT NULL, locked INTEGER NOT NULL UNIQUE, at TEXT NOT NULL, PRIMARY KEY (round, pass)) WITHOUT ROWID;
-- Session kp01: each time the artist's sats landed in a wallet of their own, as it happens (server/takings.js): never where they went.
CREATE TABLE IF NOT EXISTS moves (id TEXT PRIMARY KEY, at TEXT NOT NULL, sats INTEGER NOT NULL, fee INTEGER NOT NULL DEFAULT 0, gig TEXT) WITHOUT ROWID;
-- Session ms01a: sats on their way to the artist's own wallet (server/moving.js): one row at most, one move at a time. Never the
-- address (finger: a fingerprint of it), a coin or a key. parts: the mint's number for each payment, gone once they've landed.
CREATE TABLE IF NOT EXISTS moving (one INTEGER PRIMARY KEY CHECK (one = 1), id TEXT NOT NULL, at INTEGER NOT NULL, gig TEXT, sats INTEGER NOT NULL, fee INTEGER NOT NULL, finger TEXT NOT NULL, parts TEXT);
CREATE TABLE IF NOT EXISTS passes (id TEXT PRIMARY KEY, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS paid (pass TEXT NOT NULL, piece INTEGER NOT NULL, sats INTEGER NOT NULL, at TEXT NOT NULL, PRIMARY KEY (pass, piece));
-- The live picture: how long this pass's token lasts, and what it has paid tonight. One row per pass, however long it watches.
CREATE TABLE IF NOT EXISTS live_paid (pass TEXT PRIMARY KEY, until INTEGER NOT NULL, sats INTEGER NOT NULL) WITHOUT ROWID;
-- Replays (server/replay.js, sessions 34-35): after End night the gig page plays the recording (or a judge's clip)
-- until it's deleted, 7 days on. replay_free: the passes that held a ticket at End night (they watch free).
-- replay_bought: who has bought it (sats 0: a ticket's free way in), with the seconds of recording handed out so far
-- (twice through at most) and when the current token runs out; replay_pieces: a clip's 10-second pieces played.
-- replay_minutes (ty01b): what a pass paid by the minute that night, once Finish gig has cleared the night's own rows, and the whole
-- price it was last asked (asked): never more for it after that. Deleted with the replay. Added: replay-migration.sql, server/db.js
CREATE TABLE IF NOT EXISTS replay_free (pass TEXT PRIMARY KEY) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS replay_bought (pass TEXT PRIMARY KEY, sats INTEGER NOT NULL, watched INTEGER NOT NULL, until INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS replay_pieces (pass TEXT NOT NULL, piece INTEGER NOT NULL, sats INTEGER NOT NULL, at TEXT NOT NULL, PRIMARY KEY (pass, piece));
CREATE TABLE IF NOT EXISTS replay_minutes (pass TEXT PRIMARY KEY, sats INTEGER NOT NULL, asked INTEGER) WITHOUT ROWID;
-- Who is watching the live picture right now: one row per pass, and which screen holds it. The viewer limit counts these.
CREATE TABLE IF NOT EXISTS watchers (pass TEXT PRIMARY KEY, screen TEXT NOT NULL, until INTEGER NOT NULL) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS watchers_until ON watchers (until);
CREATE TABLE IF NOT EXISTS tips (pass TEXT, sats INTEGER NOT NULL, at TEXT NOT NULL);
-- kind: 'room' (the room ticket) or 'home' (the Online ticket). Added 7 Nov: ALTER TABLE tickets ADD COLUMN kind TEXT NOT NULL DEFAULT 'room';
-- code: the door's code for a room ticket (its QR), never the pass; checked_at: when the door scanned it. Added 10 Nov:
-- ALTER TABLE tickets ADD COLUMN code TEXT; ALTER TABLE tickets ADD COLUMN checked_at TEXT; (door-migration.sql)
-- secret: unused since session 57 (it held the old RFC 6238 time code's secret; the door QR is BIP-340 now). Added 11 Nov: totp-migration.sql
CREATE TABLE IF NOT EXISTS tickets (pass TEXT PRIMARY KEY, sats INTEGER NOT NULL, at TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'room', code TEXT, checked_at TEXT, secret TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS tickets_code ON tickets (code);
-- fx04: a place kept while a ticket is paid for in Bitcoin (server/places.js). until: ms. coins: the ones the phone is having
-- made, locked to the artist (JSON), so the mint can say whether it paid. gig: the gig's key id. Gone once the ticket is made.
CREATE TABLE IF NOT EXISTS places (pass TEXT PRIMARY KEY, kind TEXT NOT NULL, sats INTEGER NOT NULL, until INTEGER NOT NULL,
  blind TEXT, gig TEXT NOT NULL, coins TEXT, told INTEGER, pounds REAL, since INTEGER) WITHOUT ROWID; -- told, pounds, since: the price it was told, in sats and pounds, and when first (or01c)
-- Tickets bought by card (session 80, server/cardticket.js): one row per Stripe payment, so one payment makes one ticket
-- (pi: Stripe's payment id) and a browser holds one ticket (pass). The ticket itself is the row in tickets (sats 0);
-- this keeps its pounds, the NutPub's 5% and Stripe's own figures for Takings. Cleared with the night's tickets.
-- Session 81: refunded, the pence the artist gave back in Stripe (Stripe's note, webhook.js); fee_back, the NutPub's 5%
-- given back with it. A ticket refunded in full stops (its row in tickets goes); this row stays for Takings.
CREATE TABLE IF NOT EXISTS card_tickets (pi TEXT PRIMARY KEY, pass TEXT UNIQUE NOT NULL, kind TEXT NOT NULL, pence INTEGER NOT NULL,
  fee INTEGER NOT NULL, stripe_fee INTEGER, net INTEGER, at TEXT NOT NULL, refunded INTEGER NOT NULL DEFAULT 0,
  fee_back INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID;
-- Card tips (session 81; a list in kv before): one row per Stripe payment, so a tip seen by the fan's page and by
-- Stripe's note is kept once. No pass: who tipped isn't kept. Cleared with the night's tickets.
CREATE TABLE IF NOT EXISTS card_tips (pi TEXT PRIMARY KEY, pence INTEGER NOT NULL, fee INTEGER NOT NULL, stripe_fee INTEGER,
  net INTEGER, refunded INTEGER NOT NULL DEFAULT 0, fee_back INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL,
  price REAL) WITHOUT ROWID; -- price: a bitcoin's, in pounds, when it was paid (the goal counts sats; sp01, addColumns)
-- Blind-signed venue tickets (server/blind.js, session 39). blinded: the blinded ticket (B_) a phone sent with its 402
-- and tonight's gig key's signature on it, with its DLEQ proof (JSON): neither says what the ticket is. door_in: the
-- fingerprint (Y) of each ticket let in, so none gets in twice; it can't be matched to a purchase. door_words: the
-- words a ticket showed instead of its QR (No scanner?), ten minutes each. All three go at New night, with the gig key.
-- Added 20 Nov: blind-migration.sql
CREATE TABLE IF NOT EXISTS blinded (pass TEXT PRIMARY KEY, blind TEXT NOT NULL, signed TEXT NOT NULL) WITHOUT ROWID;
-- wn14 Part B: scan, the door phone's own id for the scan, so one sent twice (no signal) counts once.
CREATE TABLE IF NOT EXISTS door_in (y TEXT PRIMARY KEY, at TEXT NOT NULL, scan TEXT) WITHOUT ROWID;
-- wn14 Part B: the door's log. kind: 'out' (one out, a count only: never whose ticket), 'back' (one back in), 'undo' (an
-- Out taken back, then 'undone'), 'out-none', 'back-none' and 'out-kept' (changed nothing: server/door.js), 'forged' and
-- 'twice' (a scan sent late that didn't check out), 'after' and 'after-shut' (one let in by a phone taken off the door, or
-- once the door had closed), 'msg-full' | 'msg-help' | 'msg-queue' (to Show Time), 'open' and 'shut' (dr01: the door opened
-- and closed; server/door-open.js). id: the door phone's own, so each counts once; who: the door helper's name, or the
-- producer's; seen: somebody pressed I'm on it (or Got it), seen_by: who, '' for the artist. Goes with the night.
-- Longy's D1 gets it from addColumns (server/db.js).
CREATE TABLE IF NOT EXISTS door_log (id TEXT PRIMARY KEY, kind TEXT NOT NULL, at TEXT NOT NULL, who TEXT, seen INTEGER NOT NULL DEFAULT 0, seen_by TEXT) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS door_words (word TEXT PRIMARY KEY, y TEXT NOT NULL, at INTEGER NOT NULL) WITHOUT ROWID;
-- A Bar collab's drink poured (session 85c): the ticket's fingerprint (Y, as door_in), once each; goes at New night.
-- Longy's D1 needs this file run once at the merge (stages get it when they wake).
CREATE TABLE IF NOT EXISTS pours (y TEXT PRIMARY KEY, at TEXT NOT NULL) WITHOUT ROWID;
-- Before session 85c: a card drink (session 83, locked = 0) or a sats drink's coin; no longer written, kept for old rows.
CREATE TABLE IF NOT EXISTS drinks (id INTEGER PRIMARY KEY, pass TEXT UNIQUE NOT NULL, locked INTEGER NOT NULL, at TEXT NOT NULL,
  pence INTEGER NOT NULL DEFAULT 0, poured_at TEXT);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY, at TEXT NOT NULL, pass TEXT, sats INTEGER NOT NULL DEFAULT 0, text TEXT NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  mod TEXT,                        -- a moderator's name; null for a guest. Added 10 Nov: ALTER TABLE messages ADD COLUMN mod TEXT;
  mod_icon TEXT,                   -- their icon then. Added 10 Nov: ALTER TABLE messages ADD COLUMN mod_icon TEXT;
  nostr TEXT,                      -- a guest's Nostr name then, if signed in. Added 12 Nov: nostr-migration.sql
  pence INTEGER NOT NULL DEFAULT 0 -- a card tip's pounds, in pence (session 62b). Added 25 Nov by db.js addColumns, on first use
  , house INTEGER NOT NULL DEFAULT 0 -- 1: taken down by the NutPub (np01, landlord.js); nobody else can put it back
  , gift TEXT                      -- a gifted tip, or the line that says some were left: whose name they're on (as01c, addColumns)
);
-- Nostr sign-in for the chat (server/nostr.js): the phone's pass, its Nostr public key and profile name, for the night.
CREATE TABLE IF NOT EXISTS nostr (pass TEXT PRIMARY KEY, pubkey TEXT NOT NULL, name TEXT, at TEXT NOT NULL);
-- Nutzaps (server/nutzap.js, 13 Nov): which tip (locked) and chat message was a Nutzap, the fan's key and name, and the
-- signed public note. Deleted with the night's records (closing.js). Added: nutzap-migration.sql
CREATE TABLE IF NOT EXISTS nutzaps (locked INTEGER PRIMARY KEY, message INTEGER, pubkey TEXT NOT NULL, name TEXT, event TEXT NOT NULL, at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS nutzaps_message ON nutzaps (message);
-- Moderators: a name and the SHA-256 of their link's key (the key itself is never kept).
-- icon: the artist's pick; main: the one mod who may also change the pinned message. Both added 10 Nov (ALTER TABLE mods ADD COLUMN ...).
CREATE TABLE IF NOT EXISTS mods (id INTEGER PRIMARY KEY, name TEXT NOT NULL, key_hash TEXT UNIQUE NOT NULL, created TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '🎸', main INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS messages_pass ON messages (pass, id);
CREATE INDEX IF NOT EXISTS locked_open ON locked (collected_at, id);
-- The stretch goal's sum, read every tick: only tips, so paying every 10 s neither slows it nor writes to it.
CREATE INDEX IF NOT EXISTS locked_tips ON locked (at) WHERE kind = 'tip';
-- Tips for the chat, asked for every tick (as01c): only those set aside or left.
CREATE INDEX IF NOT EXISTS locked_aside ON locked (id) WHERE kind = 'aside';
CREATE INDEX IF NOT EXISTS locked_left ON locked (id) WHERE kind = 'left';
CREATE INDEX IF NOT EXISTS locked_piece ON locked (id) WHERE kind = 'piece'; -- the goal's paid minutes (sp01)
-- Deleted messages, also read every tick: only those rows, not the whole chat.
CREATE INDEX IF NOT EXISTS messages_gone ON messages (id) WHERE deleted = 1;
-- Passkeys for tickets (server/passkey.js): the public key and which ticket's pass it opens; nothing about the person.
-- count: the passkey's sign count (0 for synced ones); synced: its password manager backs it up. Added 12 Nov:
-- passkey-migration.sql. challenges: WebAuthn challenges already used (kept five minutes, so none is used twice).
CREATE TABLE IF NOT EXISTS passkeys (id TEXT PRIMARY KEY, pass TEXT NOT NULL, pubkey TEXT NOT NULL, alg INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 0, synced INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL, used TEXT);
CREATE INDEX IF NOT EXISTS passkeys_pass ON passkeys (pass);
CREATE TABLE IF NOT EXISTS challenges (value TEXT PRIMARY KEY, at INTEGER NOT NULL);
-- The front door (server/stages.js, 14 Nov), on Longy's D1 only: the list of artists' stages (each a Durable Object of
-- its own at <id>.thenutpub.com) and the passkey that opens each, its public key only. Added: stages-migration.sql
-- kind (session 70): 'demo', a practice stage (a judge's gig card), closed 7 days after it's made; or 'artist', an invited
-- artist's own, at the address they picked, kept. Added 29 Nov by db.js addColumns, on first use.
CREATE TABLE IF NOT EXISTS stages (id TEXT PRIMARY KEY, created TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'demo');
CREATE TABLE IF NOT EXISTS stage_keys (id TEXT PRIMARY KEY, stage TEXT NOT NULL, pubkey TEXT NOT NULL, alg INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 0, synced INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL, used TEXT);
CREATE INDEX IF NOT EXISTS stage_keys_stage ON stage_keys (stage);
-- The artist's passkey (session 53, 22 Nov): one passkey on thenutpub.com opens every stage it starts. stage_keys (one
-- passkey, one stage) was copied into these and nothing reads it now. artist_keys: the passkey's public key and the name
-- the page gave it ("NutPub · Artist · 22 Nov"), nothing about the person. key_stages: which stages it opens, and as what
-- (artist; producer and mod after session 55). artist_links: a link code per browser (its SHA-256), which can only add
-- the stage that browser starts, never open one. stage_claims: a stage started before its passkey was made, and the
-- SHA-256 of the code its browser keeps, so the passkey made later adds it. Added: test/fixtures/artist-keys-migration.sql
CREATE TABLE IF NOT EXISTS artist_keys (id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', pubkey TEXT NOT NULL,
  alg INTEGER NOT NULL, count INTEGER NOT NULL DEFAULT 0, synced INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL, used TEXT,
  artist TEXT);
CREATE TABLE IF NOT EXISTS key_stages (key TEXT NOT NULL, stage TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'artist',
  created TEXT NOT NULL, PRIMARY KEY (key, stage));
CREATE INDEX IF NOT EXISTS key_stages_stage ON key_stages (stage);
CREATE TABLE IF NOT EXISTS artist_links (hash TEXT PRIMARY KEY, key TEXT NOT NULL, created TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS artist_links_key ON artist_links (key);
CREATE TABLE IF NOT EXISTS stage_claims (stage TEXT PRIMARY KEY, hash TEXT NOT NULL);
-- Session 54b (22 Nov): a passkey added from another device. artist_keys.artist: the artist it belongs to (the first
-- passkey's id), which key_stages.key holds, so an artist's passkeys open the same gigs. artist_adds: the SHA-256 of a
-- code a device with the passkey shows for 5 minutes (until, in ms), spent once. Added: test/fixtures/add-device-migration.sql
-- (no index on artist here: stages run this file on tables made before the column).
CREATE TABLE IF NOT EXISTS artist_adds (hash TEXT PRIMARY KEY, artist TEXT NOT NULL, until INTEGER NOT NULL);
-- Session 55 (22 Nov): the artist's crew, invited from Cellar: show producers (and moderators, session 55b). Stages only.
-- invite: the SHA-256 of the one-time link's code while it waits (until: ms, 7 days); who: the passkey's artist on
-- thenutpub.com once they've said yes; code/code_until: a one-time sign-in code (5 minutes) from Back to your gigs.
-- crew_keys: the SHA-256 of the key each of their browsers holds (the newest three each), never the setup key.
CREATE TABLE IF NOT EXISTS crew (id INTEGER PRIMARY KEY, role TEXT NOT NULL, name TEXT NOT NULL, icon TEXT,
  invite TEXT UNIQUE, until INTEGER, who TEXT, npub TEXT, mod INTEGER, code TEXT, code_until INTEGER, created TEXT NOT NULL,
  tonight INTEGER); -- wn14e: a Door pass for tonight (crew.js): ms when it stops, 6am after the gig
CREATE TABLE IF NOT EXISTS crew_keys (hash TEXT PRIMARY KEY, crew INTEGER NOT NULL, created TEXT NOT NULL);
-- Session 70 (29 Nov): artists by invite (server/join.js), on Longy's D1 only. Made in Rajesh's own Cellar: a name, and
-- an address held for them if he likes (hold). invite: the SHA-256 of the one-time link's code while it waits (until: ms,
-- 7 days); checks: addresses looked up with it (a cap, so nobody walks the list of names); stage: the address it made.
CREATE TABLE IF NOT EXISTS artist_invites (id INTEGER PRIMARY KEY, name TEXT NOT NULL, hold TEXT, invite TEXT UNIQUE,
  until INTEGER, checks INTEGER NOT NULL DEFAULT 0, stage TEXT, created TEXT NOT NULL, mint TEXT);
-- The NutPub's own sign-in (np01, server/landlord.js), on thenutpub.com's D1 only (db.js makes them there). landlord_keys: its passkeys,
-- the public key only. landlord_codes: the SHA-256 of each code that has made a first passkey, so it works once. landlord_in: a
-- sign-in's SHA-256, the passkey behind it, which stage it's for ('*': the list), when it ends (ms), and when the passkey was last
-- used. landlord_opens: a way into one gig, once, for a minute. landlord_log: each press: which gig, when, what. Never the comment.
CREATE TABLE IF NOT EXISTS landlord_keys (id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, pubkey TEXT NOT NULL, alg INTEGER NOT NULL, count INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL, used TEXT);
CREATE TABLE IF NOT EXISTS landlord_codes (hash TEXT PRIMARY KEY, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS landlord_in (hash TEXT PRIMARY KEY, key TEXT NOT NULL, stage TEXT NOT NULL, until INTEGER NOT NULL, fresh INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS landlord_opens (hash TEXT PRIMARY KEY, key TEXT NOT NULL, stage TEXT NOT NULL, until INTEGER NOT NULL, ends INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS landlord_log (id INTEGER PRIMARY KEY, at TEXT NOT NULL, stage TEXT NOT NULL, gig TEXT NOT NULL, what TEXT NOT NULL);
