// How the gig page is laid out (viewer.js): the tabs on a phone, one wallet card, the Tip card, and the gig's pictures.
import { show, colours, showPhoto, showPhotos, showShelf, photoRoles, pictures, bare } from '../viewer.js';
import { WATCH, $, AS, TICKET_VIEW } from './base.js';
import { watchStart } from './watch.js';
import { shotOf } from '../ticketview.js';
import { todoPlace } from './judge-box.js';
import { playing, unlockAudio } from './player.js';
import { intoView } from './tips.js';
import { cardBox } from './card.js';

const body = document.body;
// The tabs (phones): Chat, Tip, Ticket, Wallet. The first render picks one: Ticket while the venue's page needs its
// ticket or its door QR, Chat otherwise.
let tab = null;
function showTab(t) {
  tab = t;
  body.dataset.tab = t;
  for (const b of $('tabs').querySelectorAll('[data-tab]')) b.setAttribute('aria-pressed', b.dataset.tab === t);
  if (t === 'ticket') $('tabs').querySelector('.nudge')?.classList.remove('nudge');
  todoPlace();
}
// The Tip card: the stretch goal and the tip button. On a phone it's the Tip tab; on a laptop a card in the row under
// the picture, after the ticket's cards (Rajesh 15 Nov: with no tip button there, tipping hid in the comment box).
const PHONE = matchMedia('(max-width: 899px)');
const bottomSpot = document.createComment('bottom');
function phoneMoves() {
  // A laptop: the wallet card sits over the stretch goals (Rajesh 15 Nov: what I have, the goal, then the tip buttons).
  if (PHONE.matches) bottomSpot.after(document.querySelector('.bottom')); else $('tab-ticket').append(document.querySelector('.bottom'));
  $('tab-tip').prepend($('goal'));
  $('tip-btns').prepend($('tip'));
  $('tip-btns').append($('card-tip'));
  if (PHONE.matches) $('tab-ticket').before($('tab-tip'));
  else $('tab-ticket').append($('tab-tip'));
}
let cover;
export function layoutStart1() {
  body.dataset.as = 'home'; // one look for both (15 Nov): the page's styles follow watching at home's
  body.classList.add('one');
  body.classList.toggle('poster-view', TICKET_VIEW); // Plan gig's phone: the tall photo, no player
}
export function layoutStart2() {
  if (WATCH) { body.classList.add('wallet-card'); return watchStart(); } // the new show page sets itself out
  // One wallet card holding all the money buttons, the stretch goal over it: the venue's page and watching at home
  // alike, since one screen (15 Nov).
  {
    body.classList.add('wallet-card');
    // Session 63b (Rajesh 26 Nov): on a laptop the chat ends at the first screen's bottom, so its comment box sits beside
    // the whole player, as on a video site; scrolled, it stays in view (sticky). Measured from where the columns start
    // (under the Judges strip), never from the chat itself, which moves once it sticks.
    const main = document.querySelector('main');
    const fitChat = () => {
      if (!main) return;
      const top = main.getBoundingClientRect().top + scrollY + parseFloat(getComputedStyle(main).paddingTop);
      body.style.setProperty('--chat-h', `${Math.max(380, Math.round(innerHeight - top - 16))}px`);
    };
    fitChat();
    addEventListener('resize', fitChat);
    if (window.ResizeObserver) new ResizeObserver(fitChat).observe(document.body); // the Judges strip changing height
    // The wallet card: the wallet, what this costs, what just happened, the stretch goal.
    document.querySelector('.purse').append($('goal'));
    // The show's line under the picture, as on a video site: the artist and the date.
    const line = Object.assign(document.createElement('div'), { className: 'show-line' });
    $('player').after(line);
    // What just happened ("Stopped. Nothing more is charged.") on the same line, from the right.
    line.append(document.querySelector('.masthead'), $('when'), $('status'));
    // The balance is a figure, not a link; the buttons say what they do.
    const sum = $('wallet-link');
    sum.removeAttribute('href');
    sum.firstElementChild.textContent = 'Wallet balance';
    sum.lastElementChild.hidden = true;
    $('wallet-page').textContent = 'My browser wallet';
    $('topup').textContent = 'Add test sats';
    // The Ticket tab (a card of its own on a laptop): the venue's ticket box and the night's door and drink, or how this
    // page watches online: the Watch online ticket (a flat fee), the price a minute and the limit.
    $('whole').classList.add('primary', 'wide');
    $('tab-ticket').prepend($('door'), $('at-home'), $('inside'));
    $('at-home').append($('door-home'));
    $('tt-online').insertBefore($('whole'), $('tt-meter'));
    $('tt-online').insertBefore($('whole-card'), $('tt-meter')); // session 81: Pay by card goes after it, so it moves too
    $('tt-meter').append($('price-box'), $('budget-box'));
    $('door-home').textContent = 'Watch online instead';
    $('door-show').textContent = 'Full screen for the door';
    // The picture, the gig's line, then the tabs.
    line.after($('tabs'));
    // All the goals met: a ₿ button by them goes to the sats in the comment box.
    $('goal-more').onclick = () => { unlockAudio(); cardBox?.close(); intoView($('say')); $('say-sats').focus({ preventScroll: true }); };
  }
  document.querySelector('.bottom').before(bottomSpot);
  phoneMoves();
  PHONE.addEventListener('change', phoneMoves);
}
export function layoutStart3() {
  // Your amount (Rajesh 15 Nov, late): the comment box's sats field is a tip of any amount; this puts the cursor there.
  $('tip-own').onclick = () => {
    unlockAudio();
    cardBox?.close();
    if (PHONE.matches) body.dataset.tab = 'tip'; // the Tip tab keeps the comment box under it
    intoView($('say-sats'));
    $('say-sats').focus({ preventScroll: true });
  };
  if (AS === 'home') for (const a of document.querySelectorAll('a[href="/wallet.html"]')) a.href = '/wallet.html?as=home'; // its own wallet
  // The gig's pictures (tp09): the phone's fills this page before the show and Cheers after it, the laptop's is the player's
  // cover, like a video's. A logo is shown whole on its own ground, never cropped. An example gig may have a Cheers photo of
  // its own (the old strip's).
  const INFO = { shelf: showShelf, photos: showPhotos, photo: showPhoto, pictures, bare };
  const [PHONE_SHOT, WIDE_SHOT] = [shotOf(show, INFO, 'phone'), shotOf(show, INFO, 'laptop')];
  if (colours?.ground) document.documentElement.style.setProperty('--ground', colours.ground);
  const putShot = (el, s) => { el.hidden = !s.url; if (s.url) el.src = s.url; el.style.objectPosition = s.focus; el.classList.toggle('logo', s.logo); };
  putShot($('welcome-photo'), PHONE_SHOT);
  const cheers = showShelf.find((p) => p.id === photoRoles.cheers);
  if (cheers) $('closing-photo').src = cheers.url; else putShot($('closing-photo'), PHONE_SHOT);
  const setCover = () => {
    cover = WIDE_SHOT.url;
    $('player').style.background = !cover ? 'var(--front, #0c1322)' : WIDE_SHOT.logo ? `${colours?.ground || '#000'} center / contain no-repeat url("${cover}")` : `#000 ${WIDE_SHOT.focus} / cover no-repeat url("${cover}")`;
    if (playing) $('player').style.backgroundImage = 'none';
  };
  setCover();
}

export { body, tab, showTab, cover };
