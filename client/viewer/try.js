// A demo's show (dg01e2): the show page as it is, in a frame over the ticket page once Watch online is bought there
// (ticketpage/try.js). The gig is weeks away; here it's on. It plays the clip once and says when it's over or stopped; what a
// visitor writes in the chat is drawn here and never sent. A real gig's page never loads this file. Looks: public/watch.css.
import { DEMO_WORDS as W } from '../demo.js';

export const PIECES = 9; // ten seconds each: all of the clip, once
const tell = (what) => { if (top !== self) parent.postMessage({ nutpub: what }, location.origin); else if (what === 'over') location.replace('/ticket?as=home'); };
export const over = () => tell('over');
export const cut = () => tell('cut');
let sayBox; let draw; // given by viewer.js: it waits for this file, so nothing here may import from it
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
export function start({ play, box, mine }) {
  sayBox = box; draw = mine;
  window.nutpubPlay = play;
  tell('ready');
}
