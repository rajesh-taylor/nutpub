// A demo's last steps, on a demo's stage only (dg01a; the last screens dg01c to dg01e2). After Get my ticket, one press shows it at
// the door; after Watch online that press is Watch now instead: the show itself. A ticket for the room then has a screen of its
// own: how it works. Until then they're the fan. Then the demo's own night opens in phones, as whoever runs it has it: the page
// people get and a ticket to it, which are this real ticket page, its show if it's online too, and its door. That's the end, and
// there's nothing to fill in (Rajesh, 26 Dec: the blank ticket stood in the way twice). Make your own ticket goes on to a blank
// one: their night's name and place, its prices where the demo has two, a picture of theirs or one that's lent, and one press has
// the same phones with their words on them.
// Nothing they write or add leaves the browser (yours.js). A real gig's page never loads this file.
// Words: client/demo.js. Looks: public/try.css, public/paper.css.
import { DEMO_WORDS as W, SHOW_STILL, SHOW_WIDE, MOD_STILL, PIN_YOURS } from '../demo.js';
import { answersFor, answerOf, sayFor, statesFor } from '../door-words.js';
import { proofAt } from '../ticket.js';
import { stepAt } from '../../server/totp.js';
import { dayShort, clock } from '../ticketview.js';
import { el, paper, night, admit, nameSize } from '../paper.js';
import { glass, pint, WHISTLE } from '../viewer/pints.js';
import { keepYours, written, pound, MOST, keepPic, forget, picHere, lend } from './yours.js';
import { $, body, PHONE, info, show, skew, post, myDoor, door, setDoor, forgetDemo, FREE, BOTH, MINUTE, SHOW_AT, kind, path, YOURS } from './base.js';
import { render } from '../ticketpage.js';

const site = () => `${location.protocol}//${location.host.split('.').slice(1).join('.') || location.host}`; // thenutpub.com, whose stage this is

const HOME = kind === 'home'; // Watch online: the show, not the door (dg01e2)
const go = el('button', { type: 'button', className: 'tp-go', textContent: HOME ? W.watch : W.door });
const said = el('p', { className: 'tp-small', textContent: HOME ? '' : W.asIf(show.date) });
said.setAttribute('role', 'status');
const before = el('div', { className: 'try-before' }, go, said);
const place = el('section', { className: 'try', id: 'try' }, before);
// On a laptop it's on the ticket itself, beside the QR, always in sight (Rajesh's window cut it off below, 25 Dec); a phone, under it.
// Watch now is on the stub, where a room ticket has its QR and a real gig has it on the night (26 Dec).
const seat = () => (HOME ? document.querySelector('.tk-say') : PHONE.matches ? $('tp-keep') : document.querySelector('.tk-top')).append(place);
seat();
PHONE.addEventListener('change', seat);

let end = null; // the last screen, once it's there
export function drawTry() {
  before.hidden = MINUTE || (HOME ? watchedHere() : !!door.night?.inAt);
  if (before.hidden && !end) finish();
  if (HOME && !before.hidden) ready();
}

// ---- Watch online (dg01e2): the show's own page in a frame over this one (client/viewer/try.js), loaded while they look at
// their ticket, so the one press here starts it, sound and all. It says when it's over, or stopped: then the last screen.
const WATCHED = 'nutpub-watched'; // base.js forgetDemo clears it
const watchedHere = () => { try { return !!sessionStorage.getItem(WATCHED); } catch { return false; } };
let frame = null; let loaded = false;
function ready() {
  if (frame) return;
  loaded = false;
  frame = el('iframe', { className: 'try-show', ariaLabel: W.show[0], src: `${path}?live&as=home`, allow: 'autoplay; fullscreen', inert: true });
  body.append(frame);
}
function leave() {
  frame.remove(); frame = null;
  body.classList.remove('tp-watching');
}
addEventListener('message', (e) => {
  if (e.origin !== location.origin || !frame || e.source !== frame.contentWindow) return;
  if (e.data?.nutpub === 'ready') { loaded = true; if (go.disabled) watch(); }
  if (e.data?.nutpub === 'over') {
    try { sessionStorage.setItem(WATCHED, '1'); } catch {}
    leave();
    finish();
  }
  if (e.data?.nutpub === 'cut') { leave(); said.textContent = W.noSignal; ready(); } // it stopped by itself: back on the ticket, to press again
});
// Pressed before the show has loaded: it opens as soon as it's there. A browser starts sound, and Safari a second video, only from
// a press, so this one is used for both now (viewer/player.js); too early even for that, it opens with Play waiting in its ring.
let early = null;
function warm() {
  const vids = frame.contentDocument?.querySelectorAll('#player video') || [];
  for (const v of vids) { v.play().catch(() => {}); v.pause(); }
  if (!vids.length) return false;
  try {
    const sound = new (window.AudioContext || window.webkitAudioContext)();
    sound.resume().catch(() => {});
    frame.contentWindow.nutpubSound = sound;
  } catch { return false; }
  return true;
}
function watch() {
  go.disabled = !loaded;
  if (!loaded) { early ??= warm(); return; }
  frame.inert = false;
  body.classList.add('tp-watching');
  if (early !== false) frame.contentWindow.nutpubPlay();
  early = null;
  frame.focus();
}
go.onclick = async () => {
  if (HOME) return watch();
  go.disabled = true;
  try {
    const out = await post('/api/door/try', { proof: proofAt(door.mine, stepAt(Date.now() + skew)) });
    if (!out.ok) throw new Error('down');
    if (answerOf(out.result) !== 'in' && out.result !== 'already') { said.textContent = answersFor(FREE, !!show.meetup)[answerOf(out.result)].line || W.noSignal; return; }
    finish();
    myDoor().then((d) => { setDoor(d); render(); }).catch(() => {}); // the ticket underneath: let in, so a reload comes back here
  } catch { said.textContent = W.noSignal; } finally { go.disabled = false; }
};

// The door's phone, twice: the camera on a ticket, then its answer. The door page's own look (public/door.css) and words
// (client/door-words.js), in a frame.
const safe = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
function doorFrame(title, inside) {
  const frame = el('iframe', { title, tabIndex: -1, inert: true, className: 'here', srcdoc: `<!doctype html><html lang="en"><link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/door.css"><style>*{animation:none!important}.dkf{--edge:transparent}.cam{background:radial-gradient(90% 70% at 50% 44%,#4a3d31,#17120d)}.seen{position:absolute;left:50%;top:44%;width:236px;padding:12px;box-sizing:border-box;border-radius:14px;background:#efe3c8;transform:translate(-50%,-50%) rotate(-3deg);box-shadow:0 18px 40px rgb(0 0 0/.5)}.seen img{display:block;width:100%}</style><body class="dp">${inside}` });
  return el('div', { className: 'try-phone try-page' }, frame);
}
function scanPhone(name) {
  const s = sayFor(true, !!show.meetup);
  return doorFrame(W.scanning, `<div class="dkf"><div class="top"><div class="r1"><p class="sign">THE NUTPU<span class="nb">₿</span></p><b class="${name.length > 14 ? 'two' : ''}">${safe(name)}</b><span class="menu">☰</span></div><div class="r2"><span class="st doors"><i></i>${safe(statesFor(!!show.meetup).doors())}</span></div></div><div class="cam"><div class="seen"><img src="/api/show/qr.svg" alt=""></div><div class="frame"><i></i><i></i><i></i><i></i></div><div class="aim"><p>${safe(s.aim)}</p></div></div><div><div class="cnt"><div><b>41</b><small>${safe(s.inside)}</small></div><div><b>59</b><small>${safe(s.room)}</small></div></div><div class="tools"><div class="pair"><button>OUT</button><button>IN</button></div></div></div></div>`);
}
function inPhone(name) {
  const a = answersFor(true, !!show.meetup).in;
  return doorFrame(W.doorSees[0], `<div class="dkf ans ${a.colour}"><p class="gigtop">${safe(name)}</p><div class="body"><div class="ring">${a.mark}</div><p class="poster word">${safe(a.word.toUpperCase())}</p><p class="poster warm">${safe(a.warm.toUpperCase())}</p></div></div>`);
}
// The show (dg01e2, dg01e4): a still of one under way, in the show page's own full screen on a phone held upright (public/watch.css):
// one of Rajesh's own photos of Longy, on theirs too (Rajesh, 26 Dec), the comments up its right side, the two goals on one line.
function showPhone(name) {
  const s = SHOW_STILL;
  const line = ([who, text, tip, kind = '']) => `<li><p class="${kind === 'btc' ? 'n' : ''}"><span>${safe(who)}</span>${tip ? `<b class="${kind}">${safe(tip)}</b>` : ''}</p>${safe(text)}</li>`;
  const icon = (d) => `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`;
  const beer = (part) => `--off:${part ? Math.round((1 - part) * 206) : 262}px`; // as level() in client/viewer/pints.js
  return doorFrame(W.show[0], `<style>
    body.dp{margin:0;background:#000}.ys{position:relative;height:100vh;overflow:hidden;color:#f2e5ca;font:400 15.5px/1.28 var(--body);text-align:left;background:linear-gradient(rgb(3 6 12/.72),transparent 14%),linear-gradient(transparent 60%,rgb(3 6 12/.9) 86%),linear-gradient(90deg,transparent 40%,rgb(3 6 12/.5) 82%),#000 url(/img/longy-red-mic.jpg) 74% 30%/auto 104%}
    .ys p,.ys ul{margin:0;padding:0}.yt{position:absolute;left:16px;right:10px;top:8px;height:44px;display:flex;align-items:center;gap:10px}.yt strong{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:400 30px/1.1 var(--poster);letter-spacing:.05em}.yt em{flex:none;padding:6px 9px;border-radius:4px;background:#e2603f;font:600 14px/1 var(--body);color:#fff}.yt span{flex:none;margin-left:auto;display:flex}.yt svg{width:24px;height:24px;margin:10px;fill:none;stroke:#f2e5ca;stroke-width:2}
    .yc{position:absolute;right:14px;top:15%;bottom:170px;width:41%;display:flex;flex-direction:column;justify-content:flex-end;gap:12px;overflow:hidden;list-style:none;color:#fff8ea;text-shadow:0 1px 3px #000;mask:linear-gradient(transparent 3%,rgb(0 0 0/.72) 15%,#000 27%)}.yc p{display:flex;align-items:center;gap:8px;min-height:18px;font:500 13.5px/1.2 var(--body);color:#d6cdbd}.yc .n{color:#cdb8f6}.yc span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.yc b{flex:none;font-weight:600;color:#86cbb0}.yc b.btc{color:#ffa53b}
    .yg{position:absolute;left:16px;right:16px;bottom:82px;text-shadow:0 1px 3px #000}.yg p{display:flex;justify-content:space-between;margin-bottom:3px;font:400 22px/1.1 var(--poster);letter-spacing:.04em}.yg div{position:relative;height:34px}.yg .gls{position:absolute;bottom:0;overflow:visible}.yg .beer{transform:translateY(var(--off))}.yg :is(.cap,.bub,.dome,.dr,.pud){opacity:0}.yg .p2{left:var(--x);height:42px;transform:translate(-50%,3.4%) scaleX(.86)}.yg b{position:absolute;left:50%;top:-3px;bottom:-3px;width:2px;margin-left:-1px;background:var(--cream)}.yg u{position:relative;display:block;height:10px;border-radius:5px;background:#04070e;box-shadow:inset 0 0 0 1px rgb(242 229 202/.12)}.yg i{display:block;width:var(--x);height:100%;border-radius:5px;background:linear-gradient(rgb(255 240 200/.3),transparent 50%),linear-gradient(90deg,#a8691b,#e3ab47)}
    .yb{position:absolute;left:16px;right:16px;bottom:20px;display:flex;gap:8px}.yb span{flex:1;height:48px;padding:0 18px;box-sizing:border-box;border:1px solid rgb(242 229 202/.4);border-radius:24px;background:rgb(4 7 14/.5);font:400 16px/46px var(--body);color:#d6cdbd}.yb span+span{flex:none;font-weight:600;color:#f2e5ca}.yb i{font:400 1.32em/.8 var(--poster);position:relative;top:1.5px;color:#f7931a}
    </style><div class="ys"><div class="yt"><strong>${safe(name)}</strong><em>${s.live}</em><span>${icon('M4 5h16v11H10l-5 4v-4H4z')}${icon('M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5')}</span></div>
    <ul class="yc">${s.chat.map(line).join('')}</ul>
    <div class="yg" style="--x:calc(${s.part / 2} * (100% - 15px) + 8px)"><p><span>${s.goal}</span><span>${s.far}</span></p><div>${pint('p2').replace('<svg ', `<svg style="${beer(s.part / 2)}" `)}</div><u><i></i><b></b></u></div>
    <div class="yb"><span>${s.box}</span><span><i>₿</i> ${s.tip}</span></div></div>`);
}
// A wide film's (Frankie's, dg01f): the picture at the top, the name, the tabs with the goal and the wallet, the chat under them.
const pinned = (pin) => safe(pin).replace(/https:\S+/, '<u>$&</u>'); // a link, as the chat shows it
function wideShow(name, pin) {
  const s = SHOW_WIDE;
  const place = safe(YOURS || show.artist !== name ? '' : String(show.venue).split(',')[0]);
  const face = (who, kind) => (kind === 'mod' ? `<i class="mm">${WHISTLE}</i>` : kind === 'btc' ? `<i class="nn">${safe(who[0].toUpperCase())}</i>` : '<i><svg viewBox="0 0 24 24"><path d="M6 4h12l-1.5 16h-9z"/></svg></i>');
  const line = ([who, text, tip, kind = '']) => `<li>${face(who, kind)}<div><p class="${{ btc: 'n', mod: 'm' }[kind] || ''}"><span>${safe(who)}${kind === 'mod' ? ` <em>${MOD_STILL.tag}</em>` : ''}</span>${tip ? `<b class="${kind}">${safe(tip)}</b>` : ''}</p>${safe(text)}</div></li>`;
  return doorFrame(W.show[0], `<style>
    body.dp{margin:0;padding:0;max-width:none;background:#080d19}.yw{height:100vh;display:flex;flex-direction:column;color:#f2e5ca;font:400 16px/1.3 var(--body);text-align:left}.yw p,.yw ul{margin:0;padding:0}
    .wp{position:relative;flex:none;aspect-ratio:16/9;background:linear-gradient(transparent 62%,rgb(3 6 12/.55)),url(${s.photo}) 50% 34%/cover}.wp em{position:absolute;left:28px;top:26px;padding:7px 10px;border-radius:4px;background:#e2603f;font:600 14px/1 var(--body);color:#fff}.wp b{position:absolute;right:28px;top:31px;font:400 18px/1 var(--poster);letter-spacing:.08em}.wp b u{color:#f7931a;text-decoration:none}
    .yw .wn{flex:none;display:flex;align-items:baseline;gap:9px;margin:12px 16px 13px;white-space:nowrap;overflow:hidden}.wn strong{font:400 32px/1.05 var(--poster);letter-spacing:.04em}.wn span{font-size:15px;color:#cfc6b4}
    .wt{flex:none;display:grid;grid-template-columns:78px 1fr 1.16fr 54px;height:50px;border:solid rgb(242 229 202/.14);border-width:1px 0;background:#0c1322;font:600 15.5px/1 var(--body);color:#a9a294}.wt span{position:relative;display:flex;align-items:center;justify-content:center;gap:7px}.wt span+span::before{content:"";position:absolute;left:0;top:13px;bottom:11px;width:1px;background:rgb(242 229 202/.3)}.wt span:first-child{color:#f2e5ca;box-shadow:inset 0 -2px #f2e5ca}.wt b{font-weight:600;color:#ffa53b}.wt svg{height:28px;overflow:visible}.wt .beer{transform:translateY(${Math.round((1 - s.part) * 206)}px)}.wt :is(.cap,.bub,.dome,.dr,.pud){opacity:0}
    .yw .wi{flex:none;display:flex;align-items:center;gap:10px;padding:10px 16px;border-bottom:1px solid rgb(242 229 202/.14);background:#131a29;font:500 14.5px/1.35 var(--body)}
    .wc{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:flex-end;gap:12px;padding:12px 16px!important;list-style:none;color:#fbf3e2;overflow:hidden;background:#0c1322}.wc li{display:grid;grid-template-columns:26px minmax(0,1fr);gap:10px}.wc i{display:grid;place-items:center;width:26px;height:26px;margin-top:3px;border-radius:50%;background:#33415f}.wc i.nn{background:#3a2d5c;color:#cdb8f6;font:600 13px/1 var(--body);box-shadow:0 0 0 1.5px #8d73c9}.wc i.mm{background:#25405f;color:#a5c3ef}.wc i svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:2;stroke-linejoin:round}.wc p{display:flex;justify-content:space-between;gap:10px;font:500 13.5px/1.35 var(--body);color:#a9a294}.wc p.n{color:#cdb8f6}.wc p.m{color:#a5c3ef}.wc em{display:inline-block;margin-left:3px;padding:.25em .42em;border-radius:3px;background:#7db9ff;font:600 .84em/1 var(--body);color:#050914}.wc p b{font-weight:600;font-size:14.5px;color:#86cbb0}.wc p b.btc{color:#ffa53b}
    .wb{flex:none;display:grid;gap:10px;padding:12px 16px 16px;border-top:1px solid rgb(242 229 202/.14);background:#0c1322}.wb>span{height:60px;padding:11px 13px;box-sizing:border-box;border:1px solid rgb(242 229 202/.28);border-radius:14px;background:#060b16;color:#9b9484}.wb div{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.wb div span{display:grid;place-items:center;height:38px;border:1px solid rgb(242 229 202/.3);border-radius:19px;font:600 15px/1 var(--body)}
    </style><div class="yw"><div class="wp"><em>${s.live}</em><b>THE NUTPU<u>₿</u></b></div><p class="wn"><strong>${safe(name)}</strong><span>${place}</span></p>
    <div class="wt"><span>Chat</span><span>${glass('mini')}${s.goal}</span><span>Wallet <b>${s.wallet}</b></span><span>•••</span></div>
    <p class="wi">📌<span>${pinned(pin)}</span></p><ul class="wc">${s.chat.map(line).join('')}</ul><div class="wb"><span>${s.box}</span><div>${s.taps.map((t) => `<span>${t}</span>`).join('')}</div></div></div>`);
}
// The mod's (Frankie's, dg01f): the Mod page's chat as a phone has it (public/mod.html), the pinned message over it and what a mod
// can press beside each line.
function modPhone(pin) {
  const s = MOD_STILL;
  const line = ([who, text, tip, kind = '']) => `<li class="${kind}"><p><span class="${kind === 'btc' ? 'n' : ''}">${safe(who)}</span>${kind === 'mod' ? `<em>${s.tag}</em>` : ''}${tip ? `<b class="${kind}">${safe(tip)}</b>` : ''}</p><div><span>${safe(text)}</span>${kind === 'mod' ? '' : `<i>${s.quiet}</i>`}<i>×</i></div></li>`;
  return doorFrame(W.mod[0], `<style>
    body.dp{margin:0;padding:0;max-width:none;background:#050914}.ym{height:100vh;display:flex;flex-direction:column;color:#efe3c8;font:400 17px/1.35 var(--body);text-align:left}.ym p,.ym ul{margin:0;padding:0}
    .ym .mh{flex:none;display:flex;align-items:center;gap:13px;padding:20px 18px 14px;border-bottom:1px solid rgb(239 227 200/.14);font:400 27px/1 var(--poster);letter-spacing:.07em}.mh u{color:#f7931a;text-decoration:none}.mh b{padding-left:13px;border-left:1px solid rgb(239 227 200/.25);font-weight:400}.mh span{margin-left:auto;padding:6px 9px;border:1px solid rgb(125 185 255/.45);border-radius:4px;font:600 14px/1.2 var(--body);letter-spacing:0;color:#7db9ff;white-space:nowrap}
    .ym .mp{flex:none;display:flex;align-items:center;gap:10px;margin:14px 16px 0;padding:13px 14px;border:1px solid rgb(239 227 200/.24);border-radius:8px;background:#0f1a30;font-weight:600}.mp span{flex:1;min-width:0;font-size:16px}.mp u{font-weight:500;text-underline-offset:3px}.mp b{align-self:flex-start;font-weight:400;font-size:15px;text-decoration:underline;text-underline-offset:3px;color:#b8b0a1}
    .ym .ml{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:flex-end;margin:12px 16px 0;overflow:hidden;list-style:none;border:1px solid rgb(239 227 200/.14);border-radius:8px;background:#0b1426}.ml li{padding:10px 12px 11px;border-top:1px solid rgb(239 227 200/.1)}.ml p{display:flex;align-items:center;gap:8px;font-size:14.5px;color:#a9a294}.ml p .n{color:#b98cff}.ml p b{margin-left:auto;font-weight:600;color:#86cbb0}.ml p b.btc{color:#ffa53b}.ml em{padding:3px 5px;border-radius:3px;background:#7db9ff;font:600 11.5px/1 var(--body);color:#050914}
    .ml div{display:flex;align-items:center;gap:7px;margin-top:2px}.ml div span{flex:1;min-width:0}.ml i{flex:none;padding:5px 9px;border:1px solid rgb(239 227 200/.26);border-radius:5px;font:500 14px/1.2 var(--body);color:#cfc6b4}.ml .mod{background:rgb(90 169 255/.1)}.ml .mod p span{color:#efe3c8;font-weight:600}.ml .quiet div span{color:#8d8779}.ml .quiet i:first-of-type{background:#efe3c8;border-color:#efe3c8;font-weight:600;color:#050914}
    .ym .mb{flex:none;display:flex;gap:9px;padding:14px 16px 24px}.mb span{flex:1;padding:13px 14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border:1px solid rgb(239 227 200/.28);border-radius:8px;background:#060b16;color:#9b9484}.mb b{padding:13px 18px;border:1px solid rgb(239 227 200/.45);border-radius:8px;font-weight:600}
    </style><div class="ym"><p class="mh">THE NUTPU<u style="margin-left:-13px">₿</u><b>${s.page}</b><span>${safe(s.who)}</span></p>
    <p class="mp">📌<span>${pinned(pin)}</span><b>${s.change}</b></p>
    <ul class="ml">${s.chat.map(line).join('')}</ul><p class="mb"><span>${s.box}</span><b>${s.send}</b></p></div>`);
}
// The page, on a phone: this same ticket page, with their words or the demo's own (?own), in a frame, for looking at only (as
// Plan gig's phone is).
function pagePhone(own, saved = false) {
  const frame = el('iframe', { src: `${location.pathname}${own || saved ? '?' : ''}${[own && 'own', saved && 'saved'].filter(Boolean).join('&')}`, title: (saved ? W.ticket : W.page)[0], tabIndex: -1, inert: true });
  frame.onload = () => { frame.className = 'here'; };
  return el('div', { className: 'try-phone try-page' }, frame);
}

// ---- The last screens. They take the page's place.
const day = () => night(dayShort(show.date), clock(show.streams));
const quiet = (text, press) => el('button', { type: 'button', className: 'tp-link', textContent: text, onclick: press });
const pile = (cls, ...kids) => el('section', { className: `pt-pile ${cls}` }, ...kids);
const deck = (ticket) => el('div', { className: 'pt-deck' }, ticket);
// This page again, from its top: a new ticket for the demo's night, their words gone.
function afresh() {
  forget(); forgetDemo();
  try { history.scrollRestoration = 'manual'; } catch {}
  location.replace(MINUTE ? `${SHOW_AT}#new` : location.pathname);
}
let refit = null; // the name again as big as it goes, when the window's width changes
const again = () => quiet(W.again, afresh);

// What's on the blank ticket: nothing yet but the demo's prices, to write over. Kept from one screen to the next.
let mine = YOURS || { name: '', place: '', room: String(show.ticket?.fiat || ''), home: String((MINUTE ? show.stream.perMinute : show.online?.fiat) || '') };

function finish() {
  if (!end) {
    end = el('div', { className: 'try-end' });
    document.querySelector('.tp-foot').before(end); // the quiet footer stays, as on every page
    body.classList.add('tp-ended');
  }
  if (YOURS || HOME || MINUTE) phones(YOURS); else works(); // a reload comes back to theirs, once they've made one; Watch online has no QR to tell about
}
// How the ticket works: the ticket itself, saved, in a phone, its line going round; beside it what each part does for them.
function works() {
  const phone = pagePhone(true, true);
  const told = el('ul', {}, ...W.works.map(([what, why]) => el('li', {}, el('b', { textContent: what }), el('small', { textContent: why }))));
  put(W.how, [el('div', { className: 'try-how' }, phone, el('div', { className: 'try-told' }, told, el('button', { type: 'button', className: 'tp-go try-on', textContent: W.on, onclick: () => phones(null) })))], 'try-works');
  refit = null; // it goes by the window's height too, so it watches itself
  new ResizeObserver(() => { if (phone.clientWidth) phone.style.setProperty('--k', phone.clientWidth / 412); }).observe(phone);
}
function put(title, kids, look = '') {
  const h1 = el('h1', { className: 'bb', tabIndex: -1 }, ...(Array.isArray(title) ? title.flatMap((t) => [el('span', { textContent: t }), ' ']) : [title]));
  end.replaceChildren(
    el('header', {}, el('a', { className: 'try-mark-top', href: `${site()}/` }, 'THE NUTPU', el('span', { className: 'nb', textContent: '₿', ariaHidden: 'true' }), el('span', { className: 'sr', textContent: 'B' })),
      el('a', { className: 'try-invite', href: `${site()}/join`, textContent: W.code })),
    el('main', { className: look }, h1, ...kids));
  scrollTo(0, 0);
  h1.focus({ preventScroll: true });
}
// A name as big as its ticket holds. Important: app.css holds every text box on a phone to 16px, so the page doesn't zoom.
const sized = (e, text, room) => e.style.setProperty('font-size', `${nameSize(text, room, PHONE.matches ? { one: 56, two: 42 } : innerWidth <= 1100 ? { one: 56, two: BOTH ? 32 : 38 } : { one: 72, two: BOTH ? 40 : 48 })}px`, 'important');

// The blank ticket, in the order it's filled in: the name, the place, the prices, a picture; then the one press, under it all.
function blank() {
  const words = mine;
  const nm = el('textarea', { className: 'pt-name', rows: 2, maxLength: MOST, placeholder: W.name(show.meetup), value: words.name === W.name(show.meetup) ? '' : words.name, autocomplete: 'off', spellcheck: false, enterKeyHint: 'next', ariaLabel: W.name(show.meetup) });
  const pl = el('textarea', { className: 'pt-place', rows: 1, maxLength: MOST, placeholder: W.place, value: words.place, autocomplete: 'off', spellcheck: false, enterKeyHint: BOTH || MINUTE ? 'next' : 'go', ariaLabel: W.place });
  // Two prices where the demo has two (dg01e2): the room's, and watching online. None for online: a night in a room only.
  const price = (label, value) => el('input', { className: 'pt-pound', inputMode: 'numeric', maxLength: 3, value, autocomplete: 'off', enterKeyHint: label === W.home ? 'go' : 'next', ariaLabel: MINUTE ? `${label}, ${W.byMinute[1]}` : `${label}, in pounds` });
  const room = BOTH ? price(W.room, words.room) : null; const home = BOTH || MINUTE ? price(W.home, words.home) : null; // Frankie's has the one: sats a minute (dg01f)
  const caret = el('span', { className: 'pt-caret' });
  const no = el('span', { className: 'pt-no', textContent: 'N° 001', ariaHidden: 'true' });
  const form = paper({ tag: 'form', face: [caret, nm, el('span', { className: 'pt-bits' }, ...day(), pl, BOTH
    ? el('span', { className: 'pt-prices' }, ...[[W.room, room], [W.home, home]].map(([name, box]) => el('label', {}, el('small', { textContent: name }), el('span', {}, '£', box))))
    : MINUTE ? el('span', { className: 'pt-prices pt-minute' }, el('label', {}, el('small', { textContent: W.home }), el('span', {}, home, el('small', { textContent: W.byMinute[1] }))))
    : el('span', { className: 'pt-big', textContent: 'Free' }))], stub: [admit(MINUTE ? 'Admit sofa' : undefined), no] });
  form.classList.toggle('pt-two', BOTH);
  // Their picture, on the paper as Longy's is on his; a square one is a logo, printed at the right as the Bakers' is.
  const face = form.querySelector('.pt-b');
  const file = el('input', { type: 'file', accept: 'image/*', hidden: true });
  const add = el('button', { type: 'button', className: 'try-pic', onclick: () => file.click() });
  const borrow = el('button', { type: 'button', className: 'try-pic try-lend', textContent: W.lend, onclick: () => { lend(info.demo); dress(); } });
  const pics = el('p', { className: 'try-under' }, file, add, borrow);
  const logo = el('img', { className: 'pt-art', alt: '', hidden: true });
  face.firstElementChild.append(logo);
  function dress() {
    const p = picHere();
    for (const [name, on] of [['gig', p && !p.logo], ['pt-logo', p?.logo], ['pt-tall', p?.tall], ['pt-mask', p?.look === 'pt-mask']]) form.classList.toggle(name, !!on);
    if (p && !p.logo) face.style.setProperty('--photo', `url("${p.url}")`); else face.style.removeProperty('--photo');
    face.style.setProperty('--wide', p?.ratio || 0.7);
    logo.hidden = !p?.logo; if (p?.logo) logo.src = p.url;
    add.textContent = p && !p.lent ? W.another : W.addPic; borrow.hidden = !!p;
    fit();
  }
  file.onchange = async () => {
    if (!file.files[0]) return;
    try { await keepPic(file.files[0]); dress(); } catch { add.textContent = W.notPic; }
    file.value = '';
  };
  const sale = el('button', { type: 'button', className: 'tp-go try-on', textContent: MINUTE ? W.byMinute[2] : W.sale, onclick: () => form.requestSubmit() });
  const fit = () => {
    const w = written(nm.value, pl.value, room?.value, home?.value);
    sized(nm, w.name || nm.placeholder, nm.clientWidth);
    // The address on one line, or two; a long one a little smaller, so it never reaches the date or the price.
    for (let size = 16; size >= 12; size -= 1) {
      pl.style.setProperty('font-size', `${size}px`, 'important'); pl.style.lineHeight = `${size + 2}px`; pl.style.height = '0';
      const high = pl.scrollHeight; pl.style.height = `${high}px`;
      if (high <= size * 2 + 9) break;
    }
    caret.hidden = !!nm.value;
    mine = w;
    return w;
  };
  nm.oninput = pl.oninput = fit;
  for (const box of [room, home]) if (box) { box.oninput = () => { box.value = pound(box.value); fit(); }; let first = false; box.onfocus = () => { first = true; box.select(); }; box.onmouseup = (e) => { if (first) e.preventDefault(); first = false; }; } // typed over, never beside; in Safari letting go of the mouse drops what focus picked (dg01f: 90 typed there made 609)
  // Enter goes on: the name, the place, the two prices, then their phones. The press works with nothing written too: it's
  // "Your night" then.
  const boxes = [nm, pl, room, home].filter(Boolean);
  boxes.forEach((box, i) => { box.onkeydown = (e) => { if (e.key !== 'Enter' || e.isComposing) return; e.preventDefault(); if (boxes[i + 1]) boxes[i + 1].focus(); else form.requestSubmit(); }; });
  form.onclick = (e) => { if (!e.target.closest('textarea, input, button')) nm.focus(); }; // anywhere on the paper
  form.onsubmit = (e) => { e.preventDefault(); const w = fit(); w.name ||= nm.placeholder; if (BOTH && w.home && !w.room) return room.focus(); keepYours(w); phones(w); }; // home alone isn't one of the two: the room's price first
  put(W.turn, [el('div', { className: 'pt-pair pt-one' }, pile('pt-write', deck(form), pics)), sale, el('p', { className: 'try-links' }, quiet(W.back, () => phones(null)))], 'try-turn');
  document.fonts.load('400 60px "Bebas Neue"').catch(() => {}).then(fit);
  dress();
  refit = fit;
  // A laptop's cursor waits on the blank ticket; a phone's keyboard stays down until it's tapped.
  if (words.name || matchMedia('(pointer: fine) and (min-width: 761px)').matches) nm.focus({ preventScroll: true });
}

// A night, finished: its page, a ticket to it as it's kept, its show if that's sold too, and its door. Only to look at. words: what
// they wrote; none: the demo's own, with the way on to theirs under it.
function phones(words) {
  const name = words ? words.name : show.artist;
  const called = (w) => (!words && W.its[w]) || W[w][0];
  const shown = BOTH && (!words || (!!words.room && !!words.home));
  const all = MINUTE ? [['page', pagePhone(!words)], ['show', wideShow(name, words ? PIN_YOURS : SHOW_WIDE.pin)], ['mod', modPhone(words ? PIN_YOURS : MOD_STILL.pin)]] : [['page', pagePhone(!words)], ['ticket', pagePhone(!words, true)], ...(shown ? [['show', showPhone(name)]] : []), ['doorSees', el('div', { className: 'try-two' }, scanPhone(name), inPhone(name))]];
  const row = el('div', { className: `try-phones${shown ? ' four' : MINUTE ? ' trio' : ''}` }, ...all.map(([w, phone]) => el('figure', {}, el('figcaption', {}, el('b', { textContent: called(w) }), el('small', { textContent: MINUTE && w === 'show' && (!words || Number(words.home)) ? W.byMinute[0] : W[w][1] })), phone)));
  // A phone shows one at a time, big enough to read, picked by its name.
  const tabs = el('div', { className: 'try-tabs' });
  const figs = [...row.children];
  const pick = (n) => { figs.forEach((f, i) => f.classList.toggle('on', i === n)); [...tabs.children].forEach((b, i) => b.setAttribute('aria-pressed', String(i === n))); };
  all.forEach(([w], n) => tabs.append(el('button', { type: 'button', textContent: called(w), onclick: () => { pick(n); refit?.(); } })));
  pick(0);
  put(words ? W.yours(show.meetup) : W.side, [tabs, row, ...(words
    ? [el('p', { className: 'try-links' }, quiet(W.back, blank))]
    : [el('button', { type: 'button', className: 'tp-go try-on', textContent: W.make, onclick: blank }), el('p', { className: 'try-links' }, again())])], words ? 'try-three' : 'try-three try-side');
  refit = () => { for (const box of row.querySelectorAll('.try-page')) if (box.clientWidth) box.style.setProperty('--k', box.clientWidth / 412); };
  refit(); requestAnimationFrame(refit);
}
let width = innerWidth;
addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; refit?.(); } }); // the width only: a phone's keyboard changes the height
