# The NutPub

**Tickets for gigs and meetups, in the room and online: paid by card or in Bitcoin, straight to the artist. No name, no email, no app.**

<img src="docs/img/ticket.jpg" alt="Longy at The Fickle Pickle on a phone: In the room £60, Watch online £10, each by Bitcoin or card" width="270" align="right">

Nobody has to say who they are to come in. The ticket is a QR that changes every 10 seconds, so a screenshot won't get in. A friend scans it at the door with any phone, and you see how many came.

The same night can go out live: one price for the whole show, or pay by the minute and stop when you like.

Every price is an HTTP 402. A browser pays it from the wallet in the page, or by card through Stripe; an AI agent pays the 402 itself, with no checkout page.

- **No list of guests.** A room ticket is signed blind: the door knows it's real and used once, never who bought it. Never asked for: a name, email, phone number or address.
- **The artist is paid directly.** Card money goes to the artist's own Stripe account; Bitcoin goes to them as ecash locked to their key. The NutPub never holds it.
- **Nothing to install.** Guests, the door, the bar and the artist all use a browser.

<br clear="right">

## Try it

Test sats and a demo card throughout. Nothing is charged, and nothing you type leaves the page.

| Demo | What you do |
|---|---|
| **[Longy at The Fickle Pickle](https://thenutpub.com/try/ficklepickle)** | Buy a ticket for the room or to watch online, show it at the door, then make your own ticket |
| **[Frankie Peroni, by the minute](https://thenutpub.com/try/frankie)** | 60 sats a minute, each 10 seconds its own payment. Press Stop and the paying stops; the sats left over are yours to move out |
| **[Free meetups](https://thenutpub.com/meetups)** | From the link to how many came, on four phones, then a demo to try |

**A free meetup, start to finish:**

![Free meetups: you send a link, they get a ticket, a friend scans it, see how many came](docs/img/meetups.jpg)

**Watching by the minute:** the wallet, the tip goal and the chat beside the show.

![Frankie Peroni's show page: the live picture, the tip goal, the fan's wallet and the live chat](docs/img/show.jpg)

To be the artist as well as the fan, start one of the three practice gigs on [the front page](https://thenutpub.com): each opens a stage of its own, with a line on every page that says what to press next.

I'm one person, building this most days with Claude as a coding agent. It started at the btc++ Berlin hackathon (October 2026) and was entered for [NutNovember](https://nutnovember.org) 2026. Everything built, with its specs: [the Kitchen](https://thenutpub.com/kitchen).

---

## How it runs

On Cloudflare. One Worker serves every page, API and 402, on `thenutpub.com` and on each artist's own stage at `<id>.thenutpub.com`.

| Piece | Used for |
|---|---|
| **Workers** | Every page and API, and the 402 gate in front of every price; a daily Cron Trigger closes old nights and practice stages |
| **Durable Objects** (SQLite) | One per artist's stage: its gigs, tickets, door and bar lists, chat |
| **D1** | The main site's own stage and the list of stages |
| **KV** | Photos as uploaded, full size |
| **Images** | Two sharp copies of each photo (2,560 and 1,080 px), made once and cropped round the face the artist taps |
| **Stream** | Live video from OBS and the replay, each 10-second piece behind the 402 |
| **Static Assets** | The pages, scripts and fonts |

Each night's details are deleted 7 days after it ends, except one line of totals (a postponed gig's tickets are kept up to 90 days, a cancelled one's 30). Request logs are off.

---

## What's built

- **Your ticket:** an invited artist answers five questions on the ticket itself and sends the link. Beside it is the guest's own page in a phone, filling in as they type. Who's on the door, a new date, postpone, cancel and the next one are all on that page.
- **Tickets:** for the room, to watch online, or free for a meetup (one press, nothing asked, the room's limit kept). Sold out is said before anyone pays. A gig that moves keeps its tickets.
- **Paying:** by card (Stripe, with Apple Pay and Google Pay) or in Bitcoin (any Lightning or Cashu wallet, or the wallet in the page). One payment, one ticket, even if the tab closes or the signal drops halfway.
- **The door:** the QR is signed again every 10 seconds, and each ticket gets in once. Helpers open the door phone from a link, with no app. With no signal the phone checks each ticket itself, and sends it once it can. A call for help reaches the organiser, and there's a practice where nothing counts.
- **The bar:** a drink on the artist in the ticket's price, poured once from the same QR.
- **Keeping the ticket:** saved with a passkey, it opens on the guest's other phones. A reminder goes in Apple Wallet, Google Wallet or an open-source wallet app.
- **The show page:** the picture, the chat, a tip goal and the fan's wallet on one page, on a laptop or a phone, full screen both ways up. Free with tips, one price, or by the minute. Add sats without leaving the show; what's left goes back to the fan's own wallet. A replay for whoever paid, or for a price.
- **The chat:** tips by card or in sats, with a comment. Moderators by invite, with an Undo. Slurs and the artist's own list are kept out, and comments need a tip while no moderator is on.
- **The artist's side:** signed in with a passkey, with 12 words to win the gig back after a lost phone. Producers and moderators never see the takings. The night's money moves out in one press.
- **Agents:** an AI agent can buy a ticket with no checkout page (below).
- **[Support](https://thenutpub.com/support)** and **[Privacy](https://thenutpub.com/privacy)**, in plain words.

### Next

- A rehearsal with somebody else on the door
- An Online Safety Act risk assessment for the chat
- A new front page

---

## An agent buys a ticket

The gig names its price with an HTTP 402, the agent pays in ecash, and it's in: no browser, no account. This one buys gig 1's Watch online ticket with test ecash. Start gig 1 on [the front page](https://thenutpub.com), then give the script your stage's address. Needs Node.js 22 or later.

```bash
git clone https://github.com/rajesh-taylor/nutpub && cd nutpub && npm install
npm run agent -- https://<your stage>.thenutpub.com
```

A run, 21 Nov 2026:

```
The NutPub · an agent buys a ticket · test sats, no account

1  A place in the show      POST /api/pass                → pass f1d5…27
2  Ask for the ticket       GET  /api/door/ticket?as=home  → 402 Payment Required
   Longy, Watch online (£20): 43,370 sats · mint testnut.cashu.space
   X-Cashu carries the bill (NUT-18), to be locked to the artist's key 02bb…4e (NUT-11)
3  Test sats from the mint  NUT-04: a quote, paid by the test mint → 43,402 sats
4  Lock them to the artist  NUT-03 swap into P2PK coins · mint fee 1 sat
5  Pay                      GET  again, X-Cashu: cashuB…   → 200 {"in":true}

✓ Bought: Longy, Watch online (£20), in 4.6 s. Nothing kept on this computer.
  On your stage, after End night: Your takings counts it under Tickets. (31 sats of test change left behind.)
```

The script: [`scripts/agent.js`](scripts/agent.js).

---

## How it works, for Bitcoin and Cashu developers

Every price is an HTTP 402 (NUT-24). The browser wallet pays with ecash locked to whoever is owed (NUT-11), and every coin is checked for the mint's signature (NUT-12) before it counts. The server checks each payment and can't spend it; the artist's keys are made in the artist's own browser.

| Spec | Used for |
|---|---|
| NUT-00 to 04 | Ecash; test sats; the blind-signed venue ticket |
| NUT-05 | Send to my Lightning wallet |
| NUT-07 | Whether a coin is spent |
| NUT-10 · NUT-11 | Locking each payment to its owner |
| NUT-12 | Every coin checked for the mint's signature; the gig's proof that it signed the ticket |
| NUT-18 | Payment requests |
| NUT-24 | HTTP 402: tickets, each 10 seconds of video, tips, replays |
| NIP-07 · 46 · 44 · 98 | Nostr sign-in, from an extension or a signer app |
| NIP-61 | Nutzaps |
| NIP-51 | The artist's Nostr mute list, kept out of the chat |
| NIP-53 | The gig listed live on Nostr |
| BIP-340 | The door QR, signed again every 10 seconds; Nostr events |
| WebAuthn · Signal API | Passkeys: the artist, producers, moderators and a ticket |
| WebAuthn PRF · HKDF-SHA256 · AES-GCM | A venue ticket sealed to its passkey; a spare of the takings key |
| BIP-39 · BIP-32 | The artist's 12 words |
| Ed25519 · HKDF-SHA256 | The 12 words win a gig back after a lost or stolen device |
| Stripe Connect *(test mode)* | Card tickets and tips as direct charges on the artist's own Stripe account; a signed webhook; Apple Pay and Google Pay |

Built on [Coco](https://github.com/cashubtc/coco) and [cashu-ts](https://github.com/cashubtc/cashu-ts).

```
client/    browser code: the ticket page, the fan's page, Show Time, wallets
public/    pages, styles, fonts
server/    the Worker: tickets, the door, the bar, the 402 gate, card payments, photos, takings, stages
scripts/   the agent that buys a ticket, the browser checks, the live check, set-up helpers
test/      node:test suites, 1,017 tests (including the NUT-00, NUT-12, NUT-16, BIP-39, BIP-340 and NIP-44 vectors)
vendor/    cashu-ts's NUT-16 encoder (from its pull request #1309), unchanged and tested, on no page today
```

---

## Run it yourself

Needs Node.js 22 or later, a Cloudflare account, and a recent Wrangler (the Worker's compatibility date is 2026-09-01).

```bash
npm install
npx wrangler d1 execute nutpub --remote --file schema.sql   # after creating the D1 database and KV namespace (ids in wrangler.jsonc)
npm test
npm start                                                     # http://localhost:8787
npm run deploy
npm run live-check                                            # the live site, both mints, the relays, a paid minute, an agent's ticket
```

- **Media:** the clips and photos aren't in the repo. `scripts/cut-set.sh <video> [name]` cuts a video into 10-second pieces; photos go in `public/img/`.
- **Secrets:** `npx wrangler secret put <NAME>`; the names are in `wrangler.jsonc`.
- **Every page in both engines:** `npm run pages` opens and presses through the pages in Chromium and WebKit against the local server; `npm run loads` times how long each one takes to come.

The btc++ Berlin hackathon build (October 2026): [rajesh-taylor/nutpub-btcppberlin26](https://github.com/rajesh-taylor/nutpub-btcppberlin26).

---

## What the server can and can't do

**It can:**
- answer each price with a 402, check that the payment is locked to the right key, signed by the mint and unspent, and record it
- make a card payment on the artist's own Stripe account, and ask Stripe whether it was paid before giving the ticket
- sign a venue ticket blind, and tell at the door that it's tonight's, fresh and used once
- postpone a free gig, tickets and all, or cancel it, and the ticket page says so
- delete everything from a night 7 days after it ends, except one line of totals
- let a door phone check tickets with no signal, and count each one once when its scans arrive
- keep slurs and words the artist lists out of the chat before anyone sees them
- change a gig's settings, as its artist can: it keeps each stage's setup key, which a passkey or the 12 words hand to the artist's browser

**It can't:**
- spend a payment: it never holds the artist's or the bar's private key
- hold card money: it goes straight to the artist's own Stripe account
- tell which purchase a ticket at the door came from, or who came in: no name, email or address is asked for
- see the artist's 12 words, or bring them back: they never leave the artist's browser
- let anyone else in as the artist: that takes one of their passkeys or the gig's 12 words; a new device needs a one-time code from one with a passkey, good for 5 minutes

---

## The honest list (as of 30 Dec 2026)

**What's real today:** free tickets for the room, on an invited artist's stage. A price, a live stream and tips are there to try, each marked Demo, with test sats and Stripe's test mode. No paid night has run on it yet.

**Limits:**
- Ecash is a claim on its mint. The NutPub never holds the sats, but if a mint fails, sats not yet moved go with it.
- A card ticket means Stripe knows the card holder. Paying in Bitcoin is the private way.
- The web host sees each visitor's internet address, as with any site; the NutPub keeps no record of it.
- A ticket that wasn't saved can't be found again. There's no name to look it up by.
- Google Pay hasn't been tried on a real phone yet.
- Locally, the practice stages (`<id>.localhost`) need Wrangler to pass the request's own host through; the newest Wrangler rewrites it to the route's.

**What went wrong on the way:**
- **Move to my phone** (21 Nov) was built and deployed before I timed it: a phone wallet took 15 to 25 seconds to read the animated QR. It came out the same day.
- **Stripe's script loaded as a paid ticket page opened** (8 to 20 Dec), so Stripe saw fans who then paid in Bitcoin. It now loads only when Card is pressed.
- **A gig moved after its date had passed lost its tickets** (found 19 Dec). Plan gig now asks whether it went ahead, and a gig that moved keeps every ticket.
- **A paid gig whose stream hadn't come in would have played a film and charged for it** (found 30 Dec). Now nothing plays, sells or is charged until the artist's own stream is there.

Each was found before any real night.

---

## Licence

[Apache-2.0](LICENSE). Fonts: Bebas Neue and IBM Plex Sans, SIL Open Font License (`public/fonts/README.txt`).
