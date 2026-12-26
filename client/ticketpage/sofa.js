// A demo by the minute (Frankie's, dg01f) has no ticket to sell ahead, so its page, in the phone on the last screen, has the offer
// itself where the others have their prices: a paper ticket for the sofa, the same paper as the blank one that's next (Rajesh,
// 26 Dec: a line in a box looked like an afterthought, with nothing of the NutPub in it). Only to look at.
// Words: client/demo.js. Looks: public/try.css, public/paper.css. A real gig's page never loads this file (sp01).
import { DEMO_WORDS as W } from '../demo.js';
import { el, paper, admit } from '../paper.js';

export function sofa(box, stream) {
  const [what, unit, free, how, stub] = W.sofa;
  const paid = stream.mode === 'pay';
  const sign = el('span', { className: 'pt-sign' }, 'THE NUTPU', el('i', { textContent: '₿', ariaHidden: 'true' }), el('span', { className: 'sr', textContent: 'B' }));
  const words = el('span', {}, el('span', { className: 'pt-day', textContent: what }),
    el('span', { className: `pt-rate${paid && stream.perMinute > 99 ? ' pt-three' : ''}` }, el('b', { textContent: paid ? stream.perMinute : free }), paid ? el('span', {}, ...unit.flatMap((t) => [t, ' ', el('br')])) : null),
    paid ? el('span', { className: 'pt-how', textContent: how }) : null);
  box.replaceChildren(el('div', { className: 'pt-pile' }, el('div', { className: 'pt-deck' }, paper({ look: 'sofa', face: [words], stub: [admit(stub), sign] }))));
  document.body.classList.add('tp-sofa');
}
