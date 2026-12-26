// Payment received (session 82, vw24): one moment for every fan payment. A strip pinned to the screen, so it's always in
// view: on a phone at the bottom; on a laptop and in full screen top right (the tip buttons, the comment box, the
// controls and the exit button stay free). It says what was
// paid, how much and to whom. Tips go after 8 seconds (a second tip takes the first one's place); tickets and refunds
// stay until Done. The tip itself still shows in the chat; this is the payer's alone. Mistakes stay by the button.
// No signal comes here too (Rajesh's check, 25 Dec: it was by the artist's name, far from the button, gone in 10 seconds,
// with the balance down and no word why), and stays until the payment is settled. The line under the picture is the video's.
// No imports from the viewer: cardtip.js (its own chunk) shows it too.

const HEAD = { paid: 'Payment received', back: 'Refunded', cut: 'No signal', unpaid: 'Nothing was paid' };
const whose = (name) => `${name}${/s$/i.test(name) ? '’' : '’s'}`; // The Pickles’ gig, Frankie Peroni’s gig
const satsWords = (n) => `${Number(n).toLocaleString('en-GB')} sat${n === 1 ? '' : 's'}`;
const pounds = (p) => `£${p % 100 ? (p / 100).toFixed(2) : p / 100}`;

// The words, one function per payment (test/received.test.js counts them: 15 at most, heading included).
const W = {
  tip: (amount, artist, words = false) => `${amount} sent${words ? ' with your words' : ''}. Thanks for supporting ${whose(artist || 'the artist')} gig.`,
  nutzap: (amount, emoji = '⚡') => `${emoji} ${amount} sent, in the chat with your name.`,
  plainZap: (amount) => `${amount} sent as a plain tip: not signed, so without your name.`,
  zapRefused: (amount) => `${amount} sent as a plain tip, without your name. The Nutzap failed.`,
  // Session 83 (Rajesh 4 Dec): the drink is the artist's offer in the one price, never a split.
  venue: (amount, drink = false, artist = '') => drink ? `Venue ticket, ${amount}, with a drink on ${artist || 'the artist'}. Both are below.` : `Venue ticket, ${amount}. Your ticket is below.`,
  drink: (amount) => `Your drink, ${amount}. It’s on your ticket below.`,
  online: (amount) => `Watch online, ${amount}. The whole show plays here.`,
  replay: (amount, until) => `Replay, ${amount}. Watch it twice through${until ? `, until ${until}` : ''}.`,
  laterTicket: (amount, kind, drink = false) => `Your ${amount} ${kind === 'home' ? 'Watch online' : 'venue'} ticket${drink ? ' and drink' : ''} came through after you left.`,
  laterReplay: (amount) => `Your ${amount} replay came through after you left. Press play.`,
  late: (amount, artist) => `Your ${amount} reached ${artist || 'the artist'} too late to play. Nothing more is charged.`,
  laterTip: (amount, artist) => `Your ${amount} tip reached ${artist || 'the artist'} after you left.`,
  refund: (amount, drink = false) => `${amount} is going back to your card. This ticket${drink ? ' and drink' : ''} no longer work${drink ? '' : 's'}.`,
  unpaid: 'The signal went too soon: nothing was paid. Press again.', // the page had said it was kept, and the mint never got it
  tooSoon: 'The signal went too soon. Press again.', // the same, under its own heading
  safe: 'Your payment is safe, and gets checked when you’re back.',
  none: 'Nothing was paid. Press again when you’re back.',
  dearer: (amount) => `The price is now ${amount}. Press again.`,
  fee: (n) => `The mint took ${satsWords(n)} as its fee.`,
};

let timer = 0;
function strip() {
  let box = document.getElementById('received');
  if (box) return box;
  box = document.createElement('div');
  box.id = 'received';
  box.className = 'received';
  box.setAttribute('role', 'status');
  box.setAttribute('aria-live', 'polite');
  box.hidden = true;
  return box;
}
const close = () => { clearTimeout(timer); const b = document.getElementById('received'); if (b) b.hidden = true; };

// received({ line, small, stay, back, done }): line is one of W's; stay keeps it until Done; back is a refund (no tick).
// head: HEAD.cut or HEAD.unpaid, for no signal (no tick either).
// done: false (a ticket, Rajesh 8 Dec): no Done button, so the only press is Save ticket with a passkey.
function received({ line, small = '', stay = false, back = false, done: withDone = true, head = back ? HEAD.back : HEAD.paid }) {
  const box = strip();
  const over = document.querySelector('.full .w-over'); // the new show page in full screen (dg01e4): over the comment row, on the film
  if (box.parentElement !== (over || document.body)) (over || document.body).append(box);
  clearTimeout(timer);
  const tick = document.createElement('span');
  tick.className = 'received-tick';
  tick.setAttribute('aria-hidden', 'true');
  if (!back) tick.innerHTML = '<svg viewBox="0 0 16 16"><path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const words = document.createElement('span');
  words.className = 'received-words';
  const b = document.createElement('b');
  b.textContent = head;
  const t = document.createElement('span');
  t.textContent = line;
  words.append(b, t);
  if (small) { const s = document.createElement('small'); s.textContent = small; words.append(s); }
  const done = document.createElement('button');
  done.type = 'button';
  done.className = 'btn quiet';
  done.textContent = 'Done';
  done.onclick = close;
  const plain = head === HEAD.cut || head === HEAD.unpaid;
  box.classList.toggle('back', back || plain);
  box.replaceChildren(...(plain ? [] : [tick]), words, ...(withDone ? [done] : []));
  box.hidden = false;
  if (over) document.body.style.setProperty('--thanks', `${box.offsetHeight}px`); // the comments make room for it
  const quick = !!over && !stay && !plain; // a thank-you on the film: short, and gone by itself
  box.classList.toggle('quick', quick);
  if (!stay) timer = setTimeout(close, quick ? 4000 : 8000);
}

export { received, close, W, whose, satsWords, pounds, HEAD };
