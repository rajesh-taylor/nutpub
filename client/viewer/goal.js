// The goal on the new show page (dg01e3, drawn in dg01e picture 4). Two goals are one line from nothing to the last, with a glass
// standing on it at each: a half at the first, a pint at the second. One goal is one pint at the end of its card. The words over
// the line are the next goal's. A goal met says Cheers! once; the last one's pint runs over and stays that way.
import { inFiat, cash, turnOver } from './money.js';
import { glass, pint, level } from './pints.js';
import { CHEERS, goalStep } from './goalstep.js';

const CHEER_MS = 4000;
const plain = (n) => Number(n).toLocaleString('en-GB');
const pounds = (n) => cash(n).replace(/\.00$/, ''); // £20, not £20.00; '' while there's no rate
const read = (n) => (inFiat() ? pounds(n) : plain(n));
const of = (a, b, money) => (money ? pounds(b) && `${pounds(a)} of ${pounds(b)}` : `${plain(a)} of ${plain(b)} sats`);

let card = null; let tab = null; // the card, and the phone's Goal tab, set in goalStart()
let added = 0; let addedAt = 0; // what this fan has just added, beside the sum
let key = ''; let state = null; let cheering = null; let timer = 0; let last = null;
const $$ = (s) => card.querySelector(s);

export function goalStart(section, button) { card = section; tab = button; }

function build(list) {
  const one = list.length === 1;
  card.classList.toggle('one', one);
  card.innerHTML = one
    ? `<div class="g-one"><div><h2 class="g-name"></h2><div class="g-line"><i></i></div><p class="g-sums"><button type="button" class="g-sum"></button><span class="g-other"></span></p><p class="g-thanks" hidden></p></div>${pint('p2')}</div>`
    : `<div class="g-top"><h2 class="g-name"></h2><button type="button" class="g-sum"></button></div><div class="g-two"><div class="g-stand">${glass('p1')}${pint('p2')}</div><div class="g-line"><i></i></div><p class="g-foot"><span class="g-other"></span><b class="g-mid"></b><b class="g-end"></b></p></div><p class="g-thanks" hidden></p>`;
  if (!one) card.style.setProperty('--first', `${(list[0].at / list[1].at) * 100}%`);
  $$('.g-sum').onclick = turnOver; // the goal's amount is a switch too: sats or £, all over the page
  $$('.g-sum').title = 'Sats or £';
  tab.querySelector('.gls')?.remove();
  tab.insertAdjacentHTML('afterbegin', glass('mini'));
}

// This fan's own, for a few seconds: the line alone would hardly show it (as01b).
export function goalPlus(n) {
  added = n; clearTimeout(addedAt);
  addedAt = setTimeout(() => { added = 0; card.querySelector('.g-plus')?.remove(); }, 6000);
  if (last && card.firstElementChild) plusOn();
}
function plusOn() { $$('.g-plus')?.remove(); if (added) $$('.g-sum').append(Object.assign(document.createElement('span'), { className: 'g-plus', textContent: `+${read(added)}` })); }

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
  const glasses = [...card.querySelectorAll('.gls')];
  glasses.forEach((g, i) => level(g, s.parts[i]));
  pintIs.classList.toggle('over', s.last);
  card.classList.toggle('wait', s.list.length > 1 && !s.met);
  $$('.g-line i').style.width = `${s.along * 100}%`;
  $$('.g-name').textContent = s.last || cheering ? CHEERS : s.next.label;
  if (s.list.length === 1) {
    $$('.g-sum').textContent = s.last ? read(tipped) + (money ? '' : ' sats') : of(tipped, s.next.at, money);
    $$('.g-other').textContent = s.last ? (money ? `${plain(tipped)} sats` : pounds(tipped)) : of(tipped, s.next.at, !money);
  } else {
    $$('.g-sum').textContent = s.last ? '' : cheering ? read(cheering.at) + (money ? '' : ' sats') : of(tipped, s.next.at, money);
    $$('.g-other').textContent = money ? `${plain(tipped)} sats` : pounds(tipped);
    $$('.g-mid').textContent = read(s.list[0].at);
    $$('.g-end').textContent = read(s.list[1].at);
    $$('.g-foot').hidden = s.last && !!thanks; // the artist's own line takes its place
  }
  plusOn();
  $$('.g-thanks').textContent = thanks || '';
  $$('.g-thanks').hidden = !(s.last && thanks);
  level(tab.querySelector('.mini'), s.last ? 1 : s.part);
  tab.querySelector('span').textContent = `Goal ${money ? pounds(tipped) : tipped < 1000 ? tipped : `${+(tipped / 1000).toFixed(tipped < 1e4 ? 1 : 0)}k`}`;
  return s.now.filter((g) => g !== s.list.at(-1));
}
