// The goal on the new show page (dg01e3; one glass since sp01, Rajesh's idea, drawn in design/sp01). One line from nothing to the last
// goal, and one pint on it: empty at the left, it moves right and fills as tips come, and it's full at the end. A mark on the line is
// the first of two. Over the line both goals and what they come to, a tick by one that's met; under it, what's in so far (his idea too:
// one line of words that changes). In full screen there's room for one line, the next goal's. At the last the pint runs over and stays.
import { inFiat, cash, turnOver } from './money.js';
import { glass, pint, level } from './pints.js';
import { CHEERS, cardTitle, costs, goalStep, outOf, raised, soFar } from './goalstep.js';

const CHEER_MS = 4000;
const plain = (n) => Number(n).toLocaleString('en-GB');
const pounds = (n) => cash(n).replace(/\.00$/, ''); // £20, not £20.00; '' while there's no rate
const read = (n) => (inFiat() ? pounds(n) : plain(n));
const of = (a, b, money) => (money ? pounds(b) && `${pounds(a)} of ${pounds(b)}` : outOf(a, b));

let card = null; let tab = null; // the card, and the phone's Goal tab, set in goalStart()
let added = 0; let addedAt = 0; // what this fan has just added, beside the sum
let key = ''; let state = null; let cheering = null; let timer = 0; let last = null;
const $$ = (s) => card.querySelector(s);

export function goalStart(section, button) {
  card = section; tab = button;
}

function build(list) {
  const two = list.length > 1;
  card.innerHTML = `<h2 class="g-title">${cardTitle(list.length)}</h2><div class="g-list">${list.map(() => '<div><span><span></span><b hidden role="img" aria-label="Met">&nbsp;✓</b></span><span></span></div>').join('')}</div><div class="g-top"><span class="g-name"></span><button type="button" class="g-sum"></button></div><div class="g-stand">${pint('p2')}</div>`
    + `<div class="g-line"><i></i>${two ? '<b class="g-tick"></b>' : ''}</div><p class="g-foot"></p><p class="g-thanks" hidden></p>`;
  if (two) card.style.setProperty('--first', list[0].at / list[1].at);
  card.classList.toggle('two', two);
  [...$$('.g-list').children].forEach((e, i) => { e.querySelector('span span').textContent = list[i].label; }); // an artist's words are only ever words
  $$('.g-sum').onclick = turnOver; // in full screen the goal's amount is a switch too: sats or £, all over the page
  $$('.g-sum').title = 'Sats or £';
  tab.querySelector('.gls')?.remove();
  tab.insertAdjacentHTML('afterbegin', glass('mini'));
}

// This fan's own, for a few seconds: the line alone would hardly show it (as01b).
export function goalPlus(n) {
  added = n; clearTimeout(addedAt);
  addedAt = setTimeout(() => { added = 0; plusOn(); }, 6000);
  if (last && card.firstElementChild) plusOn();
}
function plusOn() { for (const e of card.querySelectorAll('.g-plus')) e.remove(); if (added) for (const e of card.querySelectorAll('.g-sum, .g-foot')) e.append(Object.assign(document.createElement('span'), { className: 'g-plus', textContent: `+${read(added)}` })); }

// Draws it, and gives back the goals met just now that have more to come: each gets its own line in the chat (chat.js).
export function goalCard(tipped, goals, thanks) {
  const s = goalStep(state, tipped, goals);
  card.hidden = tab.hidden = !s.list.length;
  document.body.classList.toggle('no-goal', !s.list.length);
  last = [tipped, goals, thanks];
  if (!s.list.length) return [];
  const is = s.list.map((g) => `${g.at}·${g.label}`).join('|');
  if (is !== key) { key = is; build(s.list); }
  const pintIs = $$('.p2');
  if (s.now.length) {
    clearTimeout(timer);
    cheering = s.last ? null : s.now.at(-1);
    if (s.last) { pintIs.classList.add('now'); timer = setTimeout(() => pintIs.classList.remove('now'), CHEER_MS + 600); } else timer = setTimeout(() => { cheering = null; goalCard(...last); }, CHEER_MS);
  }
  state = s.met;
  const money = inFiat();
  card.style.setProperty('--along', s.along); // where the glass stands, and the gold under it (watch.css)
  card.classList.toggle('none', !s.along); card.classList.toggle('all', s.last);
  level(pintIs, s.along);
  pintIs.classList.toggle('over', s.last);
  $$('.g-name').textContent = s.last || cheering ? CHEERS : s.next.label;
  $$('.g-sum').textContent = s.last || cheering ? read(s.last ? tipped : cheering.at) + (money ? '' : ' sats') : of(tipped, s.next.at, money);
  [...$$('.g-list').children].forEach((e, i) => { e.lastElementChild.textContent = costs(s.list[i].at, pounds(s.list[i].at)); e.querySelector('b').hidden = i >= s.met; });
  $$('.g-foot').textContent = soFar(s, raised(tipped, pounds(tipped)), !!cheering);
  $$('.g-foot').hidden = s.last && !!thanks; // the artist's own line takes its place
  plusOn();
  $$('.g-thanks').textContent = thanks || '';
  $$('.g-thanks').hidden = !(s.last && thanks);
  level(tab.querySelector('.mini'), s.along);
  tab.querySelector('span').textContent = `Goal ${money ? pounds(tipped) : tipped < 1000 ? tipped : tipped < 1e6 ? `${+(tipped / 1000).toFixed(tipped < 1e4 ? 1 : 0)}k` : `${+(tipped / 1e6).toFixed(1)}M`}`;
  return s.now.filter((g) => g !== s.list.at(-1));
}
