// A demo's show (dg01e2): the show page as it is, in a frame over the ticket page once Watch online is bought there
// (ticketpage/try.js). The gig is weeks away; here it's on. It plays the clip once. Stopped or over, the sats come first and then
// the demo's own phones (wayon.js); what a visitor writes in the chat is drawn here and never sent. A real gig's page never loads
// this file. Looks: public/watch.css.
import { DEMO_WORDS as W, DEMO_WATCHED } from '../demo.js';
import { wayOn } from './wayon.js';

// Over a ticket page (Longy's), or on its own: by the minute there's no ticket (dg01f), so the last screens are a page of their own.
const tell = (what) => {
  if (top !== self) return parent.postMessage({ nutpub: what }, location.origin);
  if (what === 'over') { try { sessionStorage.setItem(DEMO_WATCHED, '1'); } catch {} location.replace('/ticket?as=home'); }
};
export const cut = () => tell('cut');
export const { stopped, playing, moved, during, pressed } = wayOn({ go: () => tell('over'), busy: () => held() || !!document.querySelector('dialog[open], .cardbox, .nostr-in.connecting, .w-count form:not([hidden])') });
export const now = () => tell('over'); // the way on, pressed
for (const e of ['pointerdown', 'keydown']) addEventListener(e, pressed, { capture: true, passive: true });
let sayBox; let draw; let held = () => false; // given by viewer.js: it waits for this file, so nothing here may import from it
// A comment of theirs: drawn here, at once.
export function wrote(text) {
  draw({ who: W.you, text, mine: true });
  sayBox.clear();
}
// The words that go with a tip: kept here while it's paid (the server only hears how much), then drawn beside it when it comes
// back in the chat.
let words = '';
export const keep = (text) => { words = text; };
export const kept = () => { const w = words; words = ''; return w; };
// play: from the start, called inside the ticket page's own press, or a browser keeps it silent.
export function start({ play, box, mine, waits }) {
  sayBox = box; draw = mine; held = waits; // waits: sats on their way out, not there yet (watch.js)
  window.nutpubPlay = play;
  tell('ready');
}
