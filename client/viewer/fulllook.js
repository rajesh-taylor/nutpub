// How the new show page's full screen is set out (dg01e4): the sums alone, so the tests can check them. full.js does the moving.
export const FOOT = 118; // a laptop's strip along the foot: the name, the goal, the comment row
const PHONE = 759; // as watch.css: narrower than this is a phone held upright
const LOW = 540; // and lower than this, on its side, is a phone too

// w, h: the window. ratio: the film's own shape. A laptop has the film with a strip under it (clear: there's black enough under
// the film for all of it; else it lies over the film's foot). A phone on its side has everything over the film. A phone held
// upright: a film shot upright fills it; a wide one is turned on its side with the page on it, never small between two black
// bands, and the fan turns the phone.
export function fullLook({ w, h, ratio }) {
  if (w > h && h <= LOW) return { look: 'side', turned: false, clear: false };
  if (w > PHONE) return { look: 'lap', turned: false, clear: h - w / ratio >= FOOT };
  return ratio < 1 ? { look: 'up', turned: false, clear: false } : { look: 'side', turned: true, clear: false };
}
