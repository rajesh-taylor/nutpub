// An artist's own address (session 70): <address>.thenutpub.com, picked on thenutpub.com/join from what's free. 3 to 20
// letters, numbers or dashes, a dash only between two of the others. The site's own words are never an artist's, nor
// anything with the NutPub's or Refueler's name in it, so nobody can squat on them or pass as the NutPub. An address held
// for an invite (join.js) is kept for that invite alone. The random six-character ids of practice stages (stages.js)
// are addresses too; a practice stage closes after 7 days, an invited artist's doesn't.
export const ADDRESS = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){2,19}$/;

// Names under thenutpub.com that are, or may be, the site's own: pages, services (mint.thenutpub.com is a tunnel of its
// own), the example gigs' artists and the words a person might take for the NutPub speaking.
const WORDS = new Set(`
  www api app apps admin administrator root system sysadmin owner staff team official
  mail email smtp imap pop pop3 ftp sftp ssh ns ns1 ns2 ns3 dns mx vpn proxy gateway
  cdn static assets media img images files upload uploads download downloads
  stream streams streaming video videos live tv pub-tv pubtv radio replay replays events listen watch
  mint mints relay relays nostr lightning ln lnurl lnd zap zaps pay payment payments wallet wallets cashu ecash
  bitcoin btc sats sat stripe card cards
  auth login logout signin sign-in signup sign-up register join invite invites account accounts passkey passkeys
  help support status docs doc blog news shop store about contact legal privacy terms security abuse
  postmaster hostmaster webmaster noreply no-reply
  demo test tests testing staging stage stages dev preview beta alpha sandbox local localhost null undefined
  landlord landlady judge judges crew cellar setup plan show showtime show-time takings door bar kitchen menu board agents
  noticeboard mod mods moderator producer producers artist artists gig gigs fan fans punters ticket tickets
  longy frankie pickle frankie-peroni fickle-pickle peggy-sue peggy-sues
  pass share legend pos ref-stream refstream toothache
`.split(/\s+/).filter(Boolean));

// Not an artist's to take: a site word, or a name with the NutPub's or Refueler's in it.
export const reservedWord = (address) => WORDS.has(address) || /nut-?pub|refueler/.test(address);
// The shape alone (the server checks the rest: taken, held, reserved).
export const addressShape = (text) => ADDRESS.test(String(text || ''));
