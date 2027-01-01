// The way back (session ty01b): the same link, the same browser, and the next gig is on sale. Sats are still here from last time, so one line
// over its ticket says so, and Show them opens the wallet page. Read from small marks (client/left.js): no wallet is opened for it. It's drawn
// before the page measures itself, so a phone keeps both ways to pay on its first screen. Looks: public/ticket.css (.ty-left).
import { PREVIEW, DEMO, LOOK, show } from './base.js';
import { nightKey, leftFrom, sureLeft, walletAt } from '../left.js';

let line = null;
export function leftStart(fit) {
  if (PREVIEW || DEMO || LOOK) return;
  const night = nightKey(show);
  const draw = (keeps) => {
    if (!!keeps.length === !!line) return;
    if (line) { line.remove(); line = null; } else {
      line = Object.assign(document.createElement('p'), { className: 'ty-left' });
      const words = Object.assign(document.createElement('span'), { textContent: 'You have sats left from last time.' });
      const press = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Show them', onclick: () => { location.href = walletAt(leftFrom(night)[0] ?? ''); } });
      line.append(words, press);
      document.body.prepend(line);
    }
    fit();
  };
  const look = () => { draw(leftFrom(night)); if (line) sureLeft(night).then(draw).catch(() => {}); };
  look();
  addEventListener('storage', look); // moved in another tab
  addEventListener('pageshow', (e) => { if (e.persisted) look(); }); // back from the wallet page
}
