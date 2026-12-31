// The gig page's live chat: the stretch goal, links, the mod bar, the pinned line, the messages and sending one.
import { ask } from '../ask.js';
import { TRY, demoCard, cardTipsOn, tipped, HOUSE, MOD, show, opened, stage, modH, free, tippedHere, tick, pass } from '../viewer.js';
import { paidFetch, refusal, trouble, balance } from './wallet.js';
import { body } from './layout.js';
import { byCard } from './card.js';
import { WATCH, $, STAGE_ID, say, AS, T } from './base.js';
import { inFiat, fiat } from './money.js';
import { IN_SHOW, homeHello, todoMark } from './judge-box.js';
import { next, unlockAudio } from './player.js';
import { thank, satsIn, paidTip } from './tips.js';
import { el } from './nostr-sign-in.js';
import { wordsBox } from './words-box.js';
import { goalCard } from './goal.js';
import { cheerFor } from './goalstep.js';
import { line, cheerLine } from './lines.js';
import { feedBox, comments, glint } from './watch.js';
import { tipRowStart, note, tipFirst } from './tiprow.js';
import { modRow, modLine, undone } from './modtools.js';
import { giftIs, gifted, wordsWithIt } from './gift.js';
import { pick } from '../badges.js';

let feed; // set in chatStart1()
let sayBox = null; // the comment and its tip (words-box.js), set in chatStart1()
let lastMsg = 0;
// Short amounts for the goals: 25k, 4.2k, 1.5M.
const short = (n) => (n < 1000 ? String(n) : n < 1e6 ? `${+(n / 1000).toFixed(n < 1e4 ? 1 : 0)}k` : `${+(n / 1e6).toFixed(1)}M`);
// Stretch goals: one track from 0 to the last goal, a small notch at each, gold filling along it. Every goal on one line.
let notchesFor = '';
let lastGoal = null; // redrawn when ₿ / £ / $ changes
const MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z"/></svg>';
let WIDE_CARD; // set in chatStart1()
function goal(tipped, goals, thanks) {
  // Desktop has the room for whole figures (25,000 sats); a phone gets 25k.
  lastGoal = [tipped, goals, thanks];
  if (WATCH) { const met = goalCard(tipped, goals, thanks); if (met.length) comments.later(met.map((g) => cheerLine(cheerFor(g.label)))); return; }
  const fiatOn = inFiat();
  const fig = fiatOn ? fiat : WIDE_CARD.matches ? (n) => Number(n).toLocaleString('en-GB') : short;
  const word = fiatOn ? '' : ' sats';
  const list = [...goals].sort((a, b) => a.at - b.at).slice(0, 3);
  const top = list[list.length - 1];
  $('goal').hidden = $('ov-goal').hidden = !top;
  const spot = top ? $('goal') : $('wallet-link'); // the switch sits by the goal figure, or by the balance on a gig with no goals
  if ($('unit') && $('unit').parentNode !== spot) spot.append($('unit'));
  if (!top) return;
  const next = list.find((x) => tipped < x.at) || top;
  const allMet = tipped >= top.at;
  $('goal-sum').textContent = allMet
    ? `${fig(tipped)}${word} · all goal${list.length > 1 ? 's' : ''} met`
    : `${fig(tipped)} / ${fig(next.at)}${WIDE_CARD.matches ? word : ''}`;
  $('goal-more-row').hidden = !allMet; // the goals are done, the tips needn't be
  $('goal-label').hidden = allMet; // and the list of what they were folds away
  // Every goal met and the artist wrote a thank-you: the message instead of the bar.
  const done = tipped >= top.at && !!thanks;
  $('goal-thanks').hidden = !done;
  $('goal-thanks').textContent = thanks || '';
  $('goal-track').hidden = $('goal-sum').hidden = done;
  $('goal-bar').style.width = `${Math.min(100, (tipped / top.at) * 100)}%`;
  const key = list.map((g) => g.at).join();
  if (key !== notchesFor) { // redrawn only when the goals change
    notchesFor = key;
    $('goal-track').querySelectorAll('.notch').forEach((x) => x.remove());
    for (const g of list) {
      const mic = Object.assign(document.createElement('s'), { className: 'notch mic', title: g.label });
      mic.style.left = `${(g.at / top.at) * 100}%`;
      mic.dataset.at = g.at;
      mic.innerHTML = MIC; // our own fixed icon, never the artist's text
      $('goal-track').append(mic);
    }
  }
  $('goal-track').querySelectorAll('.mic').forEach((m) => m.classList.toggle('met', tipped >= Number(m.dataset.at)));
  $('goal-label').replaceChildren(...list.flatMap((g, i) => {
    const el = Object.assign(document.createElement('span'), { className: tipped >= g.at ? 'met' : '', textContent: `${tipped >= g.at ? '✓ ' : ''}${g.label} ${fig(g.at)}` });
    return i ? [' · ', el] : [el];
  }));
  const ov = fiatOn ? fiat : short;
  $('ov-goal').textContent = allMet ? `All goals met · ${ov(tipped)}` : `${next.label} · ${ov(tipped)} / ${ov(next.at)}`;
}
// A mod's links: http(s) only, opened in a new tab, the rest of the words as text.
const LINKS = /\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|co|uk|me|app|xyz|link|ly|gg|tv|fm|shop|store|info|biz|music|band|live|events?)\b(?:\/\S*)?/gi;
function withLinks(text) {
  const out = [];
  let at = 0;
  for (const m of text.matchAll(LINKS)) {
    const url = m[0].replace(/[.,!?;:)\]]+$/, '');
    out.push(text.slice(at, m.index));
    const a = Object.assign(document.createElement('a'), { href: /^https?:\/\//i.test(url) ? url : `https://${url}`, textContent: url, target: '_blank', rel: 'noopener noreferrer nofollow ugc' });
    out.push(a);
    at = m.index + url.length;
  }
  out.push(text.slice(at));
  return out.filter((x) => x !== '');
}
// The mod's strip over the chat (their name, slow mode), and the line guests see while slow mode is on. busy: a busy
// chat turned it on by itself (session 55c).
function modBar(slow, busy = false) {
  if (WATCH) { // the new show page: its own row (modtools.js), and a guest reads it in the comment box
    $('im-mod').hidden = !!MOD || !STAGE_ID || (top !== self && !TRY) || show.comments === false;
    if (MOD) modRow(slow); else if (SLOW !== !!slow) { SLOW = !!slow; textHint(); }
    return;
  }
  $('slow-note').hidden = !slow || !!MOD;
  $('slow-note').textContent = busy ? 'Busy chat: one message every 30 seconds.' : 'Slow mode: one message every 30 seconds.';
  $('mod-bar').hidden = !MOD;
  $('im-mod').hidden = !!MOD || !STAGE_ID || (top !== self && !TRY) || show.comments === false; // fans: "I'm a mod" (session 55b); a demo's show is always in a frame
  if (!MOD) return;
  $('mod-who').replaceChildren(`${MOD.name} `, Object.assign(document.createElement('span'), { className: 'mod-tag', textContent: 'Mod' })); // session 56: the chat's own Mod tag
  $('pin-btn').hidden = !MOD.main;
  $('mod-out').hidden = MOD.via !== 'passkey'; // a Nostr mod signs out of Nostr; a link stays the mod's own
  $('mod-page').hidden = false; // the Mod page (session 55e): the chat and the player, a page of its own
  $('slow-btn').textContent = `Slow mode · ${slow ? 'on' : 'off'}${busy ? ' · busy' : ''}`;
  $('slow-btn').setAttribute('aria-pressed', !!slow);
  $('mod-say').textContent = !opened && stage !== 'closed' ? 'Viewers see the countdown: you see the stream already.' : '';
}
// The pinned message, beside "Live chat": the artist's (Plan gig) or the main mod's. Links work in it.
let pinNow = null;
function pin(text = '') {
  if (text === pinNow) return;
  pinNow = text;
  $('pin').hidden = !text;
  $('pin-text').replaceChildren(...withLinks(text));
  $('pin').title = text;
}
// Session 55c: comments need a tip (the artist's With a tip on Plan gig, mods or not since tp04; on for a free
// stream). The note over the chat says so, and ➤ with words and no sats asks for the tip instead of sending.
let TIP_ONLY = null;
let SLOW = false;
function tipWords(on) {
  on = !!on && !MOD;
  if (on === TIP_ONLY) return;
  TIP_ONLY = on;
  $('tip-note').hidden = !on;
  textHint();
}
// Full screen has no room for the note over the chat: there the box itself says a comment needs a tip.
// The new show page has no note over the chat at all: the box says it, and slow mode where there's room.
function textHint(full = body.classList.contains('full')) { $('say-text').placeholder = gifted() ? 'Say something with it' : TIP_ONLY && (full || WATCH) ? 'Your comment, with a tip' : SLOW && !full ? 'Your comment, one every 30 seconds' : 'Your comment'; }
const TIP_FIRST = 'Add a tip to send it: 21 sats or more.';
// Session 58 (Rajesh 23 Nov): gig 3's phone on Show Time holds its chat still until the fan's hello with a tip has gone:
// nothing new comes in while they read and type. Held lines aren't lost: the next tick after asks from the same place.
const holdChat = () => IN_SHOW && AS === 'room' && free && show.drink?.mode === 'artist' && !(tippedHere > 0 || homeHello());
let firstTime = true;
const ownLine = (m) => comments.mine(line(m, [m.text])); // a demo visitor's comment, drawn here (try.js)
// The new show page (dg01e3): the visitor's own line at once, everybody else's one by one (glide.js).
function watchChat(r) {
  const draw = (m, text = m.text) => {
    const li = line(m, m.mod ? withLinks(text) : [text]); // only a mod's links are links
    li.dataset.id = m.id;
    if (MOD || HOUSE) modLine(li, m);
    return li;
  };
  const others = [];
  for (const m of r.messages) {
    if (m.id <= lastMsg) { // drawn already, or brought back by an Undo: older than the last, so in its place
      if (m.back && !feed.querySelector(`[data-id="${m.id}"]`)) { undone(m.id); comments.back(draw(m)); }
      continue;
    }
    lastMsg = Math.max(lastMsg, m.id);
    const own = !!m.mine && !firstTime; // at once; a page just opened has them where they were
    const li = draw(m, TRY && m.mine ? TRY.kept() || m.text : m.text);
    if (m.sats && !firstTime) glint();
    if (own) comments.mine(li); else others.push(li);
  }
  if (firstTime || document.body.classList.contains('after')) comments.first(others); // a night that's over: all of them at once (again.js)
  else if (others.length) comments.later(others);
  firstTime = false;
  for (const id of r.deleted) { feed.querySelector(`[data-id="${id}"]`)?.remove(); comments.drop(id); }
  modBar(r.slow, r.busy);
  tipWords(r.tipOnly);
  pin(r.pin);
  goal(r.tipped, r.goals, r.thanks);
  giftIs(r.gift);
}
function chat(r) {
  if (WATCH) return watchChat(r);
  if (holdChat()) r = { ...r, messages: r.messages.filter((m) => m.id <= lastMsg) }; // Undo's lines back still show
  for (const m of r.messages) {
    // Two ticks crossing: already shown. A line back after Undo (session 56) is older: shown again, in its place.
    if (m.id <= lastMsg && !(m.back && !feed.querySelector(`[data-id="${m.id}"]`))) continue;
    const li = document.createElement('li');
    li.dataset.id = m.id;
    const who = document.createElement('span');
    who.className = m.nostr ? 'from nostr' : 'from';
    who.textContent = m.who;
    li.append(who, ' ');
    if (m.mod && m.who === show.artist) li.prepend(pick(), ' '); // the artist's own line: their plectrum
    else if (m.mod) li.append(Object.assign(document.createElement('span'), { className: 'mod-tag', textContent: 'Mod' }), ' '); // the name first, then the Mod tag
    if (m.nutzap) li.append(Object.assign(document.createElement('span'), { className: 'nutzap-tag', textContent: 'Nutzap', title: 'A tip with their Nostr name, in public' }), ' ');
    if (m.sats) { // the name first, then what they tipped, in gold
      li.className = 'tipped';
      const amt = document.createElement('b');
      amt.className = 'amt';
      amt.dataset.sats = m.sats;
      amt.textContent = inFiat() ? fiat(m.sats) : m.sats.toLocaleString('en-GB');
      li.append(amt, ' ');
      if (m.gift) li.append(Object.assign(document.createElement('span'), { className: 'gv-on', textContent: `on ${m.gift}` }), ' '); // one left for the chat (as01c)
    } else if (m.pence) { // a card tip (session 62b): its pounds, never turned into sats
      li.className = 'tipped';
      li.append(Object.assign(document.createElement('b'), { className: 'by-card', textContent: `£${m.pence % 100 ? (m.pence / 100).toFixed(2) : m.pence / 100}` }), ' ');
    }
    if (m.mod) li.classList.add('mod');
    if (m.text) li.append(...(m.mod ? withLinks(m.text) : [m.text])); // only a mod's links are links
    if (MOD) {
      const del = Object.assign(document.createElement('button'), { type: 'button', className: 'del', textContent: '×', title: 'Delete this message' });
      del.setAttribute('aria-label', 'Delete this message');
      del.onclick = async () => {
        const r = await fetch(`/api/mod/messages/${m.id}`, { method: 'DELETE', headers: modH() });
        if (r.ok) li.remove(); else say('Not deleted: are you still a mod on this gig?');
      };
      li.append(del);
      if (!m.mod && !m.cue) { // Quiet (session 55c): that phone's words stay out of the chat tonight; the artist can undo it
        const hush = Object.assign(document.createElement('button'), { type: 'button', className: 'del hush', textContent: '🔇', title: 'Quiet this phone tonight' });
        hush.setAttribute('aria-label', 'Quiet this phone tonight');
        hush.onclick = async () => {
          const r = await fetch('/api/mod/quiet', { method: 'POST', headers: { ...modH(), 'Content-Type': 'application/json' }, body: JSON.stringify({ message: m.id }) });
          if (r.ok) li.remove(); else say((await r.json().catch(() => ({}))).detail || 'Not quietened: are you still a mod on this gig?');
        };
        li.append(hush);
      }
    }
    if (m.id < lastMsg) feed.insertBefore(li, [...feed.children].find((x) => Number(x.dataset.id) > m.id) || null);
    else feed.append(li);
    lastMsg = Math.max(lastMsg, m.id);
  }
  for (const id of r.deleted) feed.querySelector(`[data-id="${id}"]`)?.remove();
  modBar(r.slow, r.busy);
  tipWords(r.tipOnly);
  pin(r.pin);
  while (feed.children.length > 60) feed.firstElementChild.remove();
  // Session 58 (Rajesh 23 Nov): while a fan types, the chat holds still (new lines wait below); it catches up once they've sent.
  if (!document.activeElement?.closest?.('#say') || feedCatchUp) { feed.scrollTop = feed.scrollHeight; feedCatchUp = false; }
  goal(r.tipped, r.goals, r.thanks);
  giftIs(r.gift);
}
let vv; // set in chatStart1()
function tipAboveKeyboard() {
  const typing = body.classList.contains('full') && document.activeElement === $('own-sats') && matchMedia('(pointer: coarse)').matches;
  body.classList.toggle('tip-typing', typing);
  $('own-form').style.top = typing ? `${(vv?.offsetTop || 0) + 8}px` : '';
}
// What the message box says goes with the next tip (highlighted), or on its own with Send.
// The words stay in the box until the tip has gone through, so a failed tip loses nothing.
function said() {
  const text = $('say-text').value.trim();
  if (TRY) return {}; // a demo: what a visitor writes is never sent (viewer/try.js draws it)
  return text ? { 'X-Message': encodeURIComponent(text) } : {};
}
var feedCatchUp = false; // var: the chat can draw before this line runs. Set by a send: the chat scrolls to the newest line once, even with the box still focused
function sent() {
  feedCatchUp = true;
  if ($('say-text').value.trim()) todoMark('hello');
  sayBox.clear();
  // At once (session 73): the server has the line before it answers the tip. The 300 ms was left from 2 Nov, when
  // this ran as the tip was sent rather than after.
  tick().catch(() => {});
}

// Run by the main file where this code was, so everything happens in the same order as before.
export function chatStart1() {
  // ---- The live chat. Every message is set as text, never as HTML.
  feed = $('feed');
  sayBox = wordsBox({ form: $('say'), text: $('say-text'), count: $('say-count'), amount: $('say-sats'), word: $('say-word'), send: $('say-send'), feed: WATCH ? feedBox : feed, withIt: wordsWithIt });
  WIDE_CARD = matchMedia('(min-width: 900px)');
  $('pin-btn').onclick = async () => {
    const text = await ask({ title: 'Pin a message', text: 'It sits over the chat for everyone. 140 characters; links work. Empty it to take it down.', field: { value: pinNow || '', maxLength: 140, label: 'The pinned message' }, yes: 'Pin it', no: 'Cancel' });
    if (text === null) return;
    const r = await fetch('/api/mod/pin', { method: 'POST', headers: { ...modH(), 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
    if (r.ok) pin((await r.json()).pin); else say((await r.json().catch(() => ({}))).detail || 'Not pinned.');
  };
  $('mod-out').onclick = async () => { // this browser only: "I'm a mod" brings them back
    await fetch('/api/mod/me', { method: 'DELETE', headers: modH() }).catch(() => {});
    try { localStorage.removeItem('nutpub-mod'); } catch {}
    location.reload();
  };
  $('slow-btn').onclick = async () => {
    const on = $('slow-btn').getAttribute('aria-pressed') !== 'true';
    const r = await fetch('/api/mod/slow', { method: 'POST', headers: { ...modH(), 'Content-Type': 'application/json' }, body: JSON.stringify({ on }) });
    if (r.ok) { const o = await r.json(); modBar(o.slow, o.busy); } else say('Slow mode not changed: are you still a mod on this gig?');
  };
  // Full screen on a phone: the keyboard covers the tip box (sideways it leaves only a strip), so while typing the box
  // goes to the top of the part still visible, and the bars get out of its way.
  vv = window.visualViewport;
  $('own-sats').addEventListener('focus', () => { tipAboveKeyboard(); setTimeout(tipAboveKeyboard, 350); });
  $('own-sats').addEventListener('blur', tipAboveKeyboard);
  vv?.addEventListener('resize', tipAboveKeyboard);
  vv?.addEventListener('scroll', tipAboveKeyboard);
}

// A tip in sats, with the box's words. True once it's paid. The words stay in the box until then.
export async function tipSats(n) {
  let paid = false;
  try {
    const words = said();
    const text = $('say-text').value.trim();
    TRY?.keep(text);
    const res = await paidFetch({ what: 'tip', url: `/api/tip/${n}`, most: n, keep: words });
    if (res.ok) { sent(); tipped(res); paidTip(n, !!text); paid = true; } else {
      const why = await res.clone().json().catch(() => ({})); // a word on the list: said under the box, where the words are (session 56)
      (WATCH ? note : why.error === 'not_welcome' ? thank : say)(await refusal(res));
    }
  } catch (err) { trouble(err); }
  if (!paid) TRY?.keep('');
  balance();
  return paid;
}
// A comment on its own, free.
export async function comment(text) {
  if (TRY) return TRY.wrote(text);
  const box = $('say-sats');
  if (TIP_ONLY) { if (WATCH) return tipFirst(); thank(TIP_FIRST); box.focus(); return; } // nothing sent, nothing paid
  const r = await fetch('/api/message', { method: 'POST', headers: { 'X-Pass': pass, ...modH(), 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) }).catch((e) => { if (WATCH) return null; throw e; });
  if (!r) return note('No signal. Press again.');
  if (r.ok) { sayBox.clear(); todoMark('hello'); tick().catch(() => {}); return; }
  const why = await r.json().catch(() => ({}));
  if (WATCH) { if (why.error !== 'tip_words') return note(why.detail || 'That didn’t send. Press again.'); tipWords(true); return tipFirst(); }
  if (why.error === 'tip_words') { tipWords(true); thank(TIP_FIRST); box.focus(); } else if (why.error === 'not_welcome') thank(why.detail); else say(why.detail || 'Not sent.');
}

// Run by the main file where this code was, so everything happens in the same order as before.
export function chatStart2() {
  if (WATCH) return tipRowStart({ takesCard: demoCard || !!cardTipsOn });
  // The comment box: words, sats or both. Enter (or Send) sends them together; no sats is a free comment.
  $('say').onsubmit = async (e) => {
    e.preventDefault();
    unlockAudio();
    if (byCard?.on()) { const why = byCard.send(); if (why) thank(why); return; } // £ card: Stripe's box, above
    const box = $('say-sats');
    const n = satsIn(box);
    if (box.value.trim() && !n) { thank(T.refused.too_small); box.focus(); return; }
    if (n) {
      $('say-send').disabled = $('say-free').disabled = true;
      $('say-send').textContent = '…'; // session 51: the mint can take a few seconds; the button says it's on its way
      if (await tipSats(n)) { box.value = ''; sayBox.amountIs(); }
      $('say-send').disabled = $('say-free').disabled = false;
      $('say-send').textContent = '➤';
      return;
    }
    const text = $('say-text').value.trim();
    if (!text) { if (show.comments === false) box.focus(); return; }
    await comment(text);
  };
}

export { ownLine, sent, lastMsg, chat, lastGoal, goal, feed, sayBox, said, textHint, pin, pinNow, modBar };
