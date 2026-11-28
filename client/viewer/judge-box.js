// The judges' to-do box on a judge's stage: what to try on this gig, ticked off as it's done.
import { judge, MOD, pass, tab, showTab, body, tippedHere, show, door, stage, free, playAgainIn, todoReady, fanStrip, words } from '../viewer.js';
import { KEEP, $, ONE, sats, AS } from './base.js';
import { playing, next } from './player.js';
import { tip } from './tips.js';
import { split, PASSKEYS, keepSkipped, drinkReady } from './ticket.js';

let IN_SHOW; // set in judgeBoxStart1()
let TODO; // set in judgeBoxStart1()
let TODO_KEY; // set in judgeBoxStart1()
let todo; // set in judgeBoxStart1()
function todoMark(key) {
  if (!TODO || todo[key]) return;
  todo = { ...todo, pass, [key]: true };
  try { localStorage.setItem(TODO_KEY, JSON.stringify(todo)); } catch {}
  todoDraw();
}
// A tip went through: in full screen or out of it (Longy's list asks for one of each).
function todoTip(n) {
  const key = document.body.classList.contains('full') ? 'tipFull' : 'tipDesk';
  if (TODO && !todo[key]) todo[`${key}Sats`] = n;
  todoMark(key);
  todoDraw();
}
// The judges' box (Rajesh 18 Nov): at the bottom of the Tip tab too, and in the Chat tab, so the tip step needs no trip back to Ticket.
function todoPlace() {
  const card = $('tt-todo');
  if (!card) return;
  const phone = matchMedia('(max-width: 899px)').matches;
  if (tab === 'tip' && phone) { if (card.parentElement !== $('tab-tip')) $('tab-tip').append(card); }
  // And in the Chat tab, under the pinned message (Rajesh 18 Nov): say hello without a trip back to Ticket.
  else if (tab === 'chat' && phone) { if (card.parentElement !== $('chat')) $('chat').querySelector('.chat-top').after(card); }
  else if (card.parentElement !== $('tab-ticket')) $('tab-ticket').prepend(card);
}
// The judge's list for this page: by what the gig sells, not by its name. { done, text, did }; `now` is the line on the
// picture in full screen, for the steps that can be done there (the rest wait for "leave full screen").
const FULL_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.6" role="img" aria-label="the full screen button"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
function todoItems() {
  const s = split();
  // `short`: the words in the laptop's one row; `tip`: the step is a tip (full screen's tip box glows for it).
  const full = { done: !!todo.full, html: `Go full screen ${FULL_ICON} (bottom right of the video): comments land over the picture`, did: 'Went full screen', short: `Full screen ${FULL_ICON}` };
  const tip = { done: tippedHere > 0, text: 'Tip with a comment', did: `Tipped ${sats(tippedHere)}`, now: 'Now tip with a comment: the tip box below', short: 'Tip with a comment', tip: true };
  const hello = { done: !!todo.hello, text: 'Say hello in the chat', did: 'Said hello in the chat', now: 'Say hello: the comment box below', short: 'Say hello in the chat' };
  if (AS === 'room') { // the venue's page, when the venue ticket brings the door or a drink
    if (!show.ticket.on || !(show.door?.on || s.drink)) return [];
    return [{ done: !!door.ticket, text: 'Scroll down to buy the venue ticket', did: 'Bought the venue ticket', short: 'Buy the venue ticket' },
      // Gig 3's passkey (Rajesh 20 Nov: the list skipped it and went straight to the door): optional, Not now counts.
      PASSKEYS && { done: !!door.passkey || keepSkipped || !!door.checkedAt, text: 'Save your ticket as a passkey, below, or press Not now', did: door.passkey ? 'Saved the ticket as a passkey' : 'Passkey: not now', short: 'Passkey, or Not now' },
      show.door?.on && { done: !!door.checkedAt, text: IN_SHOW ? 'Get let in: the doormen’s phone scans your QR, or show a door word and press Let in, on the left' : 'Get let in: the doormen’s phone scans your QR, or show a door word for Let in on Show Time', did: 'Let in at the door', short: 'Get let in at the door' },
      // Rajesh 18 Nov: a comment first, so Longy's clip plays a while (his clip, kindly lent for the demo).
      // A hello in Show Time's desktop view counts too: either way the clip plays on (Rajesh 18 Nov).
      // Rajesh 20 Nov: the phone's player has no play button until the show starts: say where Start show is.
      s.drink && { done: stage === 'on' || stage === 'closed', text: IN_SHOW ? 'Press Start show, on the left: the set starts here' : 'On the laptop’s Show Time, press Start show: the set starts here', did: 'The show is on', short: 'Start show' },
      // Session 58 (Rajesh 23 Nov): a free stream's chat goes with a tip (55c), so on gig 3 hello and the tip are one step.
      ...(s.drink && free ? [{ ...tip, done: tippedHere > 0 || (IN_SHOW && homeHello()), text: `Press play, then go to the Chat tab. Say hello and tip ${sats(show.tip?.price || 2100)}`, did: tippedHere > 0 ? `Said hello with ${sats(tippedHere)}` : 'Said hello with a tip', short: 'Play, hello with a tip' }]
        : [s.drink && { ...hello, done: !!todo.hello || (IN_SHOW && homeHello()), text: 'Press play, then say hello in the Chat tab', short: 'Play, say hello in Chat' },
          free ? { ...tip, text: `Tip ${show.artist || 'the artist'} ${sats(show.tip?.price || 2100)} in the Tip tab`, short: 'Tip: the stream is free' } : tip]),
      // Rajesh 20 Nov (session 40): the drink after the music, hello and tip: a breather before the bar.
      // Rajesh 18 Nov: say exactly where to go. Pour by hand on the laptop stands in for the bar scanning the glass.
      s.drink && { done: !!door.drink?.poured, text: show.drinkCoin && !drinkReady() ? (IN_SHOW ? 'Your drink arrives here when you press Start show, on the left' : 'Keep this page open. On the laptop’s Show Time, press Start show: your drink arrives here') : (IN_SHOW ? 'Your drink is below. Press Pour by hand in the Judges line on the left: that’s the bar taking it' : 'Get your drink: on the laptop, press Pour by hand on Show Time (that’s the bar scanning this QR)'), did: 'Drink poured', short: 'Get your drink poured' }].filter(Boolean);
  }
  // Longy's, gig 1 (Rajesh 21 Nov, session 47): one count for the whole gig, whole numbers, 9 steps. 1 the 12 words, 2 on to
  // Plan gig, 3 Plan gig, 4 Start show; here 5 the ticket, 6 one big tip in full screen (both goals), 7 Pub TV; 8, 9.
  // One tip, not several: the test mint stumbled on quick ones, and 50,000 passes both goals at once.
  if (show.stream.mode === 'ticket') {
    const tv = `${location.pathname.replace(/\/$/, '')}/screen`;
    const list = [{ done: !!door.ticket, text: 'Buy the ticket: press Watch online, below the video', did: 'Bought the ticket', short: 'Buy the ticket',
        story: 'One 402 buys the ticket, paid from the wallet in this browser. Nostr users can sign in at the top of the chat.' },
      { done: !!todo.tipFull, story: 'Tips fill Longy’s stretch goals: an encore, then the debut of his latest song.',
        html: `Go full screen ${FULL_ICON} (bottom right of the video), type Yes! in the comment box, put 50,000 in the sats box beside it, then press the yellow ➤ button`,
        text: 'Go full screen, type Yes! in the comment box, put 50,000 in the sats box beside it, then press the yellow ➤ button',
        now: 'Type Yes!, put 50,000 in the sats box beside it, then press the yellow ➤ button',
        did: 'Tipped 50,000: both stretch goals met', short: 'Full screen: Yes!, 50,000', tip: true },
      { done: !!todo.tv2, story: 'Tips and the chat go up on Pub TV too: your Yes! is there.',
        text: 'Press Open Pub TV: it opens in a new tab. Have a look, then come back here and press Seen it',
        html: `Press Open Pub TV: it opens in a new tab. Have a look, then come back here and press Seen it. <a class="btn quiet" data-todo="tv" href="${tv}" target="_blank" rel="noopener">Open Pub TV ↗</a> <button type="button" class="btn primary" data-todo="tv2">Seen it</button>`,
        now: 'Now leave full screen: the button, bottom right', did: 'Saw Pub TV', short: 'Pub TV' }];
    return Object.assign(list, { base: 4, total: 9 });
  }
  // Gig 2 (Rajesh 20 Nov): one thing a step. Play and stop; play again once the countdown's done; the Network tab a step
  // of its own (it proves the 402 and the paid 200), ticked by Seen it or by going on to full screen.
  if (show.stream.mode === 'pay') return [
    { done: !!todo.stopped || !!todo.again, story: `Each 10-second piece answers 402 until your wallet pays ${sats(Math.ceil(show.stream.perMinute / 6))} for it.`, text: 'Press play, watch about 5 seconds, then stop', did: 'Played, then stopped', now: 'Watch about 5 seconds, then stop: bottom left', short: 'Play 5 seconds, then stop', shortDid: 'Played, stopped' },
    { done: !!todo.again, story: 'Stopped, and the payments stop.', text: playAgainIn() > 0 ? `Play again in ${playAgainIn()} ${playAgainIn() === 1 ? 'second' : 'seconds'}` : 'Now press play again: you pay only for what you watch', did: 'Played again: paid only for what you watched', now: 'Press play again: bottom left', short: 'Play again', shortDid: 'Played again' },
    { done: !!todo.net || !!todo.full, story: 'Every piece is a 402: the server asks, the wallet in this browser pays, the piece arrives with a 200.', text: 'Open developer tools (⌥⌘I) on the Network tab, type “audio” in its filter box, then press play: each piece shows a 402, then the paid 200. Then close developer tools (⌥⌘I again) and press Seen it',
      html: 'Open developer tools (⌥⌘I) on the Network tab, type “audio” in its filter box, then press play: each piece shows a 402, then the paid 200. Then close developer tools (⌥⌘I again). <button type="button" class="btn primary" data-todo="net">Seen it</button>',
      did: 'Saw the 402s and the 200s', short: 'The Network tab: 402, then 200', shortDid: 'Saw the 402s' },
    // Rajesh 20 Nov: the video's playing for the tip and until End night.
    { ...full, story: 'Full screen, then a tip, as at Longy’s.', ...(playing ? {} : { html: `Press play, then go full screen ${FULL_ICON} (bottom right of the video): comments land over the picture` }) },
    // Rajesh 20 Nov: a big tip, so Takings shows a real night's tips (the chat's scripted tips are words only).
    { ...tip, done: !!todo.tipFull || tippedHere >= 50000, story: 'A tip is another 402, with your words beside it.', text: 'In full screen, type a comment, put 50,000 in the sats box beside it, then press the yellow ➤ button on the right',
      now: 'Type a comment, put 50,000 in the sats box beside it, then press the yellow ➤ button', short: 'Tip 50,000 in full screen', shortDid: 'Tipped in full screen' }];
  return [];
}
// The desktop view's fan (Show Time's other frame) said hello: its list, kept beside this one.
// Only tonight's: the list's pass is the desktop view's pass now (an earlier gig's hello on this stage doesn't count).
const homeHello = () => { try { const t = JSON.parse(localStorage.getItem('nutpub-todo-home') || 'null'); return !!t?.hello && t.pass === localStorage.getItem('nutpub-pass-home'); } catch { return false; } };
function todoDraw() {
  if (!TODO || !todoReady) return;
  const items = stage === 'closed' ? [] : todoItems();
  fanStrip(items);
  const box = $('todo');
  if (AS === 'room' && !$('tt-todo')) { // the venue's page has no Watching online box: a card of its own, first on the tab
    const card = Object.assign(document.createElement('div'), { className: 'card tt-card tt-todo', id: 'tt-todo' });
    card.append(box);
    $('tab-ticket').prepend(card);
    todoPlace();
  }
  box.hidden = !items.length;
  if ($('tt-todo')) $('tt-todo').hidden = box.hidden;
  $('todo-now').hidden = box.hidden;
  if (box.hidden) return;
  const n = items.filter((i) => i.done).length;
  const all = n === items.length;
  // In full screen: the next step that can be done there; none left, the way out (the rest is on the page).
  $('todo-now-k').textContent = all ? 'Judges · all done' : `Judges · ${(items.base || 0) + n + 1} of ${items.total || items.length}`;
  $('todo-now-text').textContent = items.find((i) => !i.done && i.now)?.now || 'Now leave full screen: the button, bottom right';
  box.classList.toggle('done', all);
  $('todo-k').textContent = all ? 'Judges: all done' : `Judges: try this · ${(items.base || 0) + n + 1} of ${items.total || items.length}`;
  const next = items.find((i) => !i.done);
  // Full screen's tip box glows while the next step is a tip.
  document.body.classList.toggle('todo-tip', !!next?.tip);
  $('todo-list').replaceChildren(...items.map((i) => {
    const li = Object.assign(document.createElement('li'), { className: i.done ? 'done' : i === next ? 'now' : '' });
    // Two wordings, CSS shows one: the full words on a phone's Ticket tab, the short ones in a laptop's row.
    const words = Object.assign(document.createElement('span'), { className: 'long' });
    const brief = Object.assign(document.createElement('span'), { className: 'short' });
    if (i.done || !i.html) words.textContent = i.done ? i.did : i.text; else words.innerHTML = i.html; // our own words and icon only
    if (i.done) brief.textContent = i.shortDid || i.did; else brief.innerHTML = i.short || i.text; // ours too
    li.append(words, brief);
    return li;
  }));
  $('todo-next').hidden = !all;
  if (IN_SHOW) $('todo-next').textContent = 'Now press End night, on the left.';
  if (all) todoMark('all'); // Show Time's line reads it (judge-line.js): End night comes next
}

// Run by the main file where this code was, so everything happens in the same order as before.
export function judgeBoxStart1() {
  // ---- The judge's to-do box (Rajesh 15 Nov): on a judge's stage, the Ticket tab's box lists what to try on this gig and
  // ticks each off as it's done (easier than remembering), then sends them back to the stage tab for End night. What only
  // this browser knows (went full screen, said hello, played, stopped) is kept here with the pass; tips, the ticket, the
  // door and the drink come from the server. Never on a real gig, never in the artist's previews.
  // Show Time's phone frame is the judges' fan's phone (Rajesh 18 Nov): the judges' box shows there too.
  IN_SHOW = (() => { try { return top !== self && top.location.pathname === '/show'; } catch { return false; } })();
  TODO = judge && (top === self || IN_SHOW) && !MOD;
  TODO_KEY = `nutpub-todo${KEEP}`;
  todo = { pass };
}

// Run by the main file where this code was, so everything happens in the same order as before.
export function judgeBoxStart2() {
  try { const t = JSON.parse(localStorage.getItem(TODO_KEY) || 'null'); if (t?.pass === pass) todo = t; } catch {}
}

// Run by the main file where this code was, so everything happens in the same order as before.
export function judgeBoxStart3() {
  $('tabs').onclick = (e) => { const b = e.target.closest('button[data-tab]'); if (b) { showTab(b.dataset.tab); scrollTo(0, 0); } };
  $('tabs').hidden = !ONE;
  $('tab-tip').hidden = $('tab-ticket').hidden = !ONE;
  if (top !== self) { // inside a host page: it has its own way out, and its own test strip
    $('back-link').remove();
    body.classList.add('in-frame');
    document.querySelector('.test-banner')?.remove();
  }
}

// Run by the main file where this code was, so everything happens in the same order as before.
export function judgeBoxStart4() {
  if (IN_SHOW && !KEEP) addEventListener('storage', (e) => { if (e.key === 'nutpub-todo-home') todoDraw(); });
}

export { todoTip, todoPlace, todoDraw, TODO, todoMark, todo, IN_SHOW, homeHello };
