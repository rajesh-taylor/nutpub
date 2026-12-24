// Cellar's shelf (session 70b): what an artist sets once, each card folded to one line: its name, how it stands
// (✓ Kept, Not yet, None yet), and + on the right to open it, − to close it (Rajesh 28 Nov). Nothing about the cards
// changes inside: their parts move into a body that opens and closes. A new stage (no gig planned yet) opens on
// "Your stage is ready" with one press, Plan my gig, and the gig tabs wait until there's a gig.
// A producer's Cellar is the stream alone, so it isn't folded.
// Plan gig (the night): its four steps open, Extras folded with +.
// Session 74 (Rajesh 30 Nov): an artist's own Cellar opens the one card to do next, the first that's "Not yet", once
// the page knows how each stands; the rest stay folded (a first run in at most three screens). Nothing is remembered:
// as cards are kept, the next one opens on the next visit. Since tp04 (Rajesh 9 Dec) on phones and on a new stage's
// first visit too (most of all then). Card payments is "Optional", never "Not yet", so it never opens by itself: a
// Bitcoin-only artist isn't pushed to Stripe. A judge's stage leaves it to the Judges line, whose card shimmers.
const $ = (id) => document.getElementById(id);
const form = $('form');
const room = document.body.dataset.room;
const crew = () => document.body.dataset.crew === 'producer';
const NIGHT_FOLDED = ['replay-card', 'free-card', 'goals-card', 'tips-card'];
if (form && room === 'cellar') start([...form.querySelectorAll('section.panel[data-room="cellar"]')]);
if (form && room === 'night') start(NIGHT_FOLDED.map($).filter(Boolean));

const KEPT = '✓ Kept';
const val = (sel) => (form.querySelector(sel)?.value || '').trim();
const rows = (id) => $(id)?.children.length || 0;
const some = (n, one, many, none = 'None yet') => (n ? `✓ ${n} ${n === 1 ? one : many}` : none);
// How each Cellar card stands, read from what the page already shows.
const STATE = {
  'you-card': () => (val('[data-path="artist"]') ? KEPT : 'Not yet'),
  'keys-card': () => ($('keys-sum')?.dataset.state === 'kept' ? KEPT : 'Not yet'), // session 77: passkey and 12 words (client/cellar.js)
  'stripe-card': () => ($('stripe-line')?.querySelector('.ok-tick') ? KEPT : 'Optional'),
  'refunds-card': () => (form.querySelector('input[name="refunds"][value="until"]')?.checked ? `Until ${$('refund-days')?.value || 3} days before` : 'No refunds'), // session 82
  // ar28: "Not yet" only for a gig that's streamed; a room only night doesn't need it, so it never opens by itself.
  'stream-card': () => (val('#live-server') && val('#live-key') ? KEPT : (form.querySelector('[data-path="stream.mode"]:checked')?.value || 'off') === 'off' ? 'Optional' : 'Not yet'),
  'artists-card': () => some(rows('artist-rows'), 'artist', 'artists'),
  'crew-card': () => some(rows('crew-rows'), 'producer', 'producers'),
  'door-card': () => some(rows('door-rows'), 'door helper', 'door helpers'), // wn14a
  'mods-card': () => some(rows('mod-rows'), 'moderator', 'moderators'),
  'preroll-card': () => 'Later',
};

function start(list) {
  const cards = [];
  for (const card of list) {
    const h2 = card.querySelector(':scope > h2');
    if (!h2 || !card.id) continue;
    const plain = !h2.nextElementSibling; // ar28: a name and nothing to open (Pre-roll, until it's built)
    const body = Object.assign(document.createElement('div'), { className: 'shelf-body', id: `${card.id}-body` });
    while (h2.nextSibling) body.append(h2.nextSibling);
    card.append(body);
    const head = Object.assign(document.createElement(plain ? 'div' : 'button'), { className: 'shelf-head' });
    if (!plain) { head.type = 'button'; head.setAttribute('aria-controls', body.id); }
    const name = Object.assign(document.createElement('span'), { className: 'shelf-name' });
    name.append(...h2.childNodes);
    const state = Object.assign(document.createElement('span'), { className: 'shelf-state' });
    const pm = Object.assign(document.createElement('span'), { className: 'shelf-pm' });
    pm.setAttribute('aria-hidden', 'true');
    head.append(name, state, pm);
    h2.append(head);
    card.classList.add('shelf');
    if (!plain) head.addEventListener('click', () => fold(card, !card.classList.contains('shut')));
    cards.push({ card, state, pm, head, plain });
    fold(card, true);
  }
  function fold(card, shut) {
    const c = cards.find((x) => x.card === card);
    if (!c) return;
    if (c.plain) return void card.classList.add('shut', 'plain');
    card.classList.toggle('shut', shut);
    c.head.setAttribute('aria-expanded', String(!shut));
    c.pm.textContent = shut ? '+' : '−';
  }
  // From Stripe's pages (#stripe), or a link to a card (#door-card, Plan gig's Set up the door phones): that one open, and
  // brought into sight once, when the cards above it are filled in.
  const opened = location.hash === '#stripe' ? $('stripe-card') : (location.hash.length > 1 && $(location.hash.slice(1))) || null;
  if (opened?.classList.contains('shelf')) fold(opened, false);
  // Come from Plan gig's own link: the page has jumped to Cellar, so the card has a way back, to the step it left (Rajesh, 24 Dec).
  if (opened?.id === 'door-card') {
    const back = Object.assign(document.createElement('p'), { className: 'door-set' });
    back.append(Object.assign(document.createElement('a'), { href: '/setup#door-step', textContent: '← Back to Plan gig' }));
    opened.querySelector('.shelf-body')?.prepend(back);
  }
  let toSee = opened;
  let nextDone = !!opened || room !== 'cellar';
  // Each card's state is known once the passkey's and the words' lines have said (their scripts ask the server).
  const known = () => !!$('keys-sum')?.dataset.state;
  const openNext = () => {
    if (nextDone || form.hidden || !known()) return;
    nextDone = true;
    if (crew() || document.body.dataset.judge || document.querySelector('.judge-line')) return;
    const next = cards.find((c) => !c.card.hidden && c.state.textContent === 'Not yet');
    if (next) fold(next.card, false);
  };

  // The states and the first-run words follow the page as its scripts fill it in.
  let queued = false;
  const refresh = () => {
    queued = false;
    const first = !form.hidden && !val('[data-path="date"]') && !document.body.dataset.called; // no gig planned yet
    if (toSee && !form.hidden && !toSee.hidden && (room !== 'cellar' || known())) { const c = toSee; toSee = null; requestAnimationFrame(() => c.scrollIntoView({ block: 'start' })); }
    if (room === 'night') return;
    for (const c of cards) { const t = STATE[c.card.id]?.() || ''; c.state.textContent = t; c.state.classList.toggle('ok', t.startsWith('✓')); }
    if (crew()) { for (const c of cards) fold(c.card, false); document.body.classList.remove('first-run'); $('cellar-welcome').hidden = true; return; }
    // A new stage: Your stage is ready, and only Cellar's tab.
    $('cellar-welcome').hidden = !first;
    $('welcome-addr').textContent = location.host;
    document.body.classList.toggle('first-run', first);
    openNext();
  };
  const soon = () => { if (!queued) { queued = true; requestAnimationFrame(refresh); } };
  new MutationObserver(soon).observe(form, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'style', 'class'] });
  form.addEventListener('input', soon);
  form.addEventListener('change', soon);
  soon();
  setTimeout(soon, 1500); // values set by script fire no events
}
