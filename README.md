# The NutPub

**Tickets and live streams for artists, creators and show producers: paid by card or in Bitcoin, straight to the artist. No name, no email, no app.**

<img src="docs/img/doormans-list.jpg" alt="The Doorman's List on a phone: Let the Nutter in, 1 in of 1 sold" width="240" align="right">

Every price is an HTTP 402: a ticket for the room, a ticket to watch online, each 10 seconds of a live stream, a tip, a replay. A fan's browser pays it in Bitcoin from the wallet in the page, or by card through Stripe; an AI agent pays the 402 itself, with no checkout page.

In the room, the ticket is a QR that changes every 10 seconds, so a screenshot won't get in, and it can carry a drink, poured once at the bar from the same QR. Online, the same night streams live: one ticket for the whole show, or pay as you watch and stop when you like.

- **No list of fans.** At the NutPub, nobody has to say who they are to come in. A venue ticket is signed blind, so the door knows it's real and used once. Never asked for: a name, email, phone number, address or card number. Nothing is sold, and nothing is shared for adverts.
- **The artist is paid directly.** Card money goes to the artist's own Stripe account; Bitcoin goes to the artist as ecash locked to their key. The NutPub never holds it.
- **Nothing to install.** It runs in the browser. Keep the ticket with a passkey; add a reminder to Apple Wallet or Google Wallet.
- **Not tied to a room's size.** Testing starts with pub nights. Each artist's stage runs on its own, and the door and the bar are any phones with a link.

<br clear="right">

## Try it

Open **[thenutpub.com](https://thenutpub.com)** on a laptop, in Chrome or Safari, and start one of the three demo gigs. Each one opens a practice stage of its own (`<id>.thenutpub.com`) where you're the artist and one of their fans, in two tabs. A line at the top of each page says what to press next. A phone is optional.

Test mode throughout: test sats from a public test mint, and Stripe in test mode. Nothing is charged.

| | Demo gig | You'll see |
|---|---|---|
| 1 | **Longy, online** | A £20 Watch online ticket; tips with a comment, in sats or by card; stretch goals; the artist's 12 words |
| 2 | **Frankie Peroni, pay as you watch** | 60 sats a minute, each 10 seconds a separate payment; stop and the paying stops; the fan's leftover sats go home |
| 3 | **Longy at The Fickle Pickle** | A venue ticket with a drink in it, by card, Apple Pay or Bitcoin; the door QR; a phone as the door scanner and another as the bar's |

**Check tickets at the door** (on the same page) opens a practice door: your phone scans tickets made on the laptop, nothing charged.

Every gig ends on **Your takings**: the night's money moves out in one press, then **Finish gig**.

**Gig 1:** the fan's page after a 50,000-sat tip, both goals met.
![Gig 1: Longy's fan page, the live chat and a 50,000-sat tip](docs/img/gig-1.jpg)

**Gig 3:** Show Time, with the fan's phone holding its door QR.
![Gig 3: Show Time with the fan's phone showing its door QR](docs/img/gig-3.jpg)

I'm one person, building this with Claude as a coding agent. It started at the btc++ Berlin hackathon (October 2026) and was entered for [NutNovember](https://nutnovember.org) 2026. Everything built, with its specs: [the Kitchen](https://thenutpub.com/kitchen).

---

## How it runs

On Cloudflare. One Worker serves every page, API and 402, on `thenutpub.com` and each artist's own stage at `<id>.thenutpub.com`.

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

- **Tickets:** a venue ticket and a Watch online ticket per gig; free tickets for meetups (one press, nothing asked, the room's limit kept); sold out said before anyone pays; no refunds unless the gig is cancelled or moved, or the artist refunds in Stripe.
- **Paying:** Pay by Card (Stripe's card form, Apple Pay and Google Pay) and Pay in Bitcoin (any Cashu or Lightning wallet, or the wallet in the page). One payment, one ticket. A card payment from a closed tab still lands: Stripe tells the NutPub itself.
- **The door:** the QR is signed again every 10 seconds; each ticket gets in once. Door helpers are invited by the artist and open the door phone with their own passkey, or a Door pass for today by QR. The camera reads tickets in the page; a count of who's inside, with Out and In for smokers. With no signal or the site down, the phone checks each ticket itself and sends it once it can; the door page and a fan's room ticket open with no signal. A printable card for whoever runs the door.
- **The bar:** a drink on the artist in the ticket's price, a surprise until the door scan or the stage; the bar's phone scans the same QR and pours once.
- **Keeping the ticket:** saved with a passkey it opens on the fan's other devices; a card for Apple Wallet and Google Wallet as a reminder; a card for open-source wallet apps.
- **The artist:** Plan gig in four plain steps, for a gig or a meetup, with a picture for phones, one for laptops and a logo; Cellar for what's set once (Stripe, the stream key, the door helpers); Show Time on the night; Takings after. Signed in with a passkey; the 12 words win the gig back after a lost device. Producers and moderators by invite, who never see the takings.
- **The stream:** live from OBS; a Watch online ticket, or pay as you watch, 10 seconds at a time; a replay; a chat with tips and stretch goals beside it, kept safer (slurs and the artist's own list kept out; comments need a tip while no moderator is on); listed live on Nostr.
- **Agents:** an AI agent can buy a ticket with no checkout page (below).
- **A real mint per stage**, by invite, and Send to my Lightning wallet from Takings.
- **A moved gig keeps its tickets.** A [Privacy page](https://thenutpub.com/privacy) in plain words.

### Next, before the first free meetup

- Postpone and Cancel, with a real Support page
- Plan gig, tidied up
- A rehearsal at home, someone else on the door with the card alone
- An Online Safety Act risk assessment for the chat (Thu 21 Jan)

---

## An agent buys a ticket

The gig names its price with an HTTP 402, the agent pays in ecash, and it's in: no browser, no account. This one buys gig 1's Watch online ticket with test ecash. Start gig 1 on thenutpub.com, then give the script your stage's address. Needs Node.js 22 or later.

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
| NUT-16 *(proposed)* | Animated QR codes |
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

Built on [Coco](https://github.com/cashubtc/coco) and [cashu-ts](https://github.com/cashubtc/cashu-ts). The NUT-16 encoder is cashu-ts's own, from pull request [#1309](https://github.com/cashubtc/cashu-ts/pull/1309), unchanged in `vendor/cashu-ts-nut16`, with the spec's test vectors as tests.

```
client/    browser code: the ticket page, the fan's page, Show Time, wallets
public/    pages, styles, fonts
server/    the Worker: tickets, the door, the bar, the 402 gate, card payments, photos, takings, stages
scripts/   the agent that buys a ticket, the page check, the live check, set-up helpers
test/      node:test suites (including the NUT-00, NUT-12, NUT-16, BIP-39, BIP-340 and NIP-44 vectors)
vendor/    cashu-ts's NUT-16 encoder, unchanged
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
- **Every page in both engines:** `npm run pages` opens each page in Chromium and WebKit against the local server and fails on any script error or failed request.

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

## The honest list (as of 20 Dec 2026)

The NutPub is a working concept in test mode, not a production service yet.

**Limits:**
- Test sats and Stripe's test mode on the demo gigs. A real mint per stage is by invite.
- Ecash is a claim on its mint. The NutPub never holds the sats, but if a mint fails, sats not yet moved go with it.
- A card ticket means Stripe knows the card holder. Paying in Bitcoin is the private way.
- The web host sees each visitor's internet address, as with any site; the NutPub keeps no record of it.
- Google Pay hasn't been tried on a real device yet.
- Locally, the practice stages (`<id>.localhost`) need Wrangler to pass the request's own host through; the newest Wrangler rewrites it to the route's.

**What went wrong on the way:**
- **Move to my phone** (21 Nov) was built and deployed before I timed it: a phone wallet took 15 to 25 seconds to read the animated QR. It came out the same day.
- **Two Nostr NIPs were listed before they were built** (21 Nov). Built and planned now sit apart on the Kitchen.
- **Undo didn't bring a line back** on fans' chats (23 Nov). Lines that come back are now sent again.
- **Cellar sent an artist through Stripe's pages twice** (26 Nov): it read Stripe's minute of checking as unfinished. It now waits.
- **The door switch could sit off under a drink on the artist** (8 Dec), so the bar had no QR to scan. A ticket with a drink now always has the door on.
- **A £1 test ticket's Apple Pay sheet said £5** (8 Dec): the sheet only took tip amounts. It now shows the ticket's own price.
- **A gig moved after its date had passed lost its tickets** (found 19 Dec, before any real night). Plan gig now asks whether it went ahead; *No, it moved* keeps every ticket.
- **Stripe's script loaded as a paid ticket page opened** (8 to 20 Dec), so Stripe saw fans who then paid in Bitcoin. It was there to make Pay by Card open at once. It now loads only when Pay by Card is pressed.

---

## Licence

[Apache-2.0](LICENSE). Fonts: Bebas Neue and IBM Plex Sans, SIL Open Font License (`public/fonts/README.txt`).
