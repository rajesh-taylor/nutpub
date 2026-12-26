// A demo's show (dg01e2): the show page as it is, in a frame over the ticket page once Watch online is bought there
// (ticketpage/try.js). The gig is weeks away; here it's on. It plays the clip once and says when it's over or stopped; what a
// visitor writes in the chat is drawn here and never sent. A real gig's page never loads this file. Looks: public/showtry.css.
import { DEMO_WORDS as W } from '../demo.js';

export const PIECES = 9; // ten seconds each: all of the clip, once
const tell = (what) => { if (top !== self) parent.postMessage({ nutpub: what }, location.origin); else if (what === 'over') location.replace('/ticket?as=home'); };
export const over = () => tell('over');
export const cut = () => tell('cut');
let feed; let sayBox;
export function says(text) {
  if (!text) return;
  const who = Object.assign(document.createElement('span'), { className: 'from', textContent: W.you });
  const li = document.createElement('li');
  li.append(who, ' ', text); // as text: a visitor's own words
  feed.append(li);
  feed.scrollTop = feed.scrollHeight;
}
export function wrote(text) { says(text); sayBox.clear(); }
// play: from the start, called inside the ticket page's own press, or a browser keeps it silent.
export function start({ play, chat, box }) {
  feed = chat; sayBox = box;
  window.nutpubPlay = play;
  tell('ready');
}
