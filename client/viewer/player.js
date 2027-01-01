// The gig page's player: the sound and picture bought 10 seconds at a time, live video, stop, volume and full screen.
import { toward, wholeToPay, wholeIsTheirs, wholeYet, TRY, byMinute, liveSpentSoFar, resumeAt, liveOn, film, replaying, free, online, door, seesFree, show, freeUntil, freeLeft, setReplay, replay, render, tick, otherKeep, setFreeUntil, addSpent, meter, cues, clip, spentHere, pass, modH } from '../viewer.js';
import { sellsBoth, nextPrice } from '../ways.js';
import { paidFetch, wallet, refusal, trouble, balance } from './wallet.js';
import { cover, showTab, body } from './layout.js';
import { replayLines } from './replay.js';
import { WATCH, KEEP, $, T, say, AS, BUY_AHEAD, PIECE, PLAYER, sats } from './base.js';
import { received, W } from './received.js';
import { reads } from './money.js';
import { TODO, todo, todoDraw, todoMark } from './judge-box.js';
import { ownForm } from './tips.js';
import { textHint } from './chat.js';
import { el } from './nostr-sign-in.js';
import { stopIs, limitIs, noSats, walletIs, canPay } from './watch.js';
import { fullIs, busyFull } from './full.js';
import { till } from './till.js';
import { kept, oneAtATime, NOTHING } from '../paying.js';
import { limitOf } from '../topping.js';

let agreed = false;   // said yes to paying: tapped Keep watching, or pressed Play once the free part was over
// The mint's fee on live minutes: it leaves the wallet too, so it counts towards the limit. Only this browser knows it.
let liveFees = 0;
// ---- The player. Sound: Web Audio, each piece scheduled back to back on the audio clock, so the joins are seamless.
// Picture: two video elements taking turns, each loaded before its piece starts.
let ctx = null;
let master = null;
let sources = [];
let playing = false;
let run = 0;
let next; // set in playerStart2()
const nextPiece = (n) => { next = n; }; // the replay starts the clip from its own place (tick)
let vids; // set in playerStart2()
// The picture's shape comes from the video itself: however the artist holds the phone, nothing is cropped.
const fit = ({ target: { videoWidth: w, videoHeight: h } }) => {
  if (!w || !h) return;
  const same = document.body.style.getPropertyValue('--ratio') === String(w / h);
  document.body.style.setProperty('--ratio', w / h);
  document.body.dataset.shape = h > w ? 'tall' : 'wide';
  if (WATCH && !same && document.body.classList.contains('full')) fullIs(true);
};
function unlockAudio() {
  // At the very start of a tap, before any await, or iOS stays silent.
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
  ctx ??= window.nutpubSound || new (window.AudioContext || window.webkitAudioContext)(); // nutpubSound: made in a press on the ticket page, before this had loaded (ticketpage/try.js)
  if (ctx.state !== 'running') ctx.resume().catch(() => {}); // Safari also says 'interrupted' (another tab or frame took the sound)
  return ctx;
}
// Session 59 (Rajesh 23 Nov, Safari, gig 3's phone: ■ on, no sound): a set whose sound never starts, or stops on
// its own, stops too, so the button says play again and no piece is bought for silence. The next tap brings it back.
const silent = () => { if (playing && ctx && ctx.state !== 'running' && !document.body.classList.contains('live-video')) stop(T.noSound); };
const watchSound = (ac) => { if (!ac.onstatechange) ac.onstatechange = () => setTimeout(silent, 1500); setTimeout(silent, 2500); };
// The page has no background photo (one screen, since 15 Nov): photos only on the ticket, the poster and the player
// before Play. The old room view's turning backdrop was cleared out in session 74.
// Gig 2's strip counts 10 seconds down after Stop (Rajesh 20 Nov), then asks for play again.
let stoppedAt = 0;
// Session 73 (Rajesh 29 Nov): the set's first piece is paid before its picture starts (0.7–1.2 s). Until then the
// big button stays, pulsing and not pressable, and gig 2's step waits for the picture: a second click in that gap
// used to stop it and mark it played and stopped with nothing seen.
let starting = false;
const startingAs = (on) => { starting = on; document.body.classList.toggle('starting', on); };
// The picture is moving (or its sound is, if the picture can't): Play is done.
const started = (mine) => { if (starting && mine === run) { startingAs(false); todoMark(todo.stopped ? 'again' : 'played'); if (TODO) todoDraw(); } };
function controls(on) {
  if (!on && playing && TODO && !todo.again) {
    stoppedAt = Date.now();
    const t = setInterval(() => { todoDraw(); if (Date.now() - stoppedAt > 10_500) clearInterval(t); }, 1000);
  }
  if (on && !starting) todoMark(todo.stopped ? 'again' : 'played'); else if (!on && playing && !starting) todoMark('stopped');
  if (!on) startingAs(false);
  playing = on;
  if (TODO) todoDraw(); // gig 2's full-screen step asks for play when it's stopped
  if (on) say(''); // playing again: the "Stopped" line goes
  if (on && WATCH) stopIs(null);
  if (on) TRY?.playing();
  // The cover photo is for before Play: once playing, plain black behind the picture.
  $('player').style.backgroundImage = on || (WATCH && vids.some((v) => v.classList.contains('on'))) || !cover ? 'none' : `url("${cover}")`;
  $('play').setAttribute('aria-label', on ? (document.body.classList.contains('live-video') ? 'Pause' : T.stop) : T.play);
  document.body.classList.toggle('playing', on);
}
let Hls = null;
let hls = null;
let liveToken = '';
let liveSpent; // set in playerStart3()
const getHls = () => (Hls ? Promise.resolve() : import('hls.js').then((m) => { Hls = m.default; }).catch(() => {}));
const readyLive = () => { if (liveOn || (replaying() && replay.recorded)) getHls(); }; // a recording too: on a page opened after the night it was paid for, and never played (ty01b)
const withToken = (url) => (replaying()
  ? url.replace(/^(https:\/\/[^/]+\/)[\w-]+\.[\w-]+\.[\w-]+(\/)/, `$1${liveToken}$2`) // the recording: every link carries the token
  : url.replace(/^(https:\/\/[^/]+\/)[^/]+(\/manifest\/)/, `$1${liveToken}$2`));
// The viewer's limit for the night, kept in this browser. Tickets and free shows pay nothing, so have none.
const pays = () => !free && !online && !door.ticket && !seesFree(); // a mod watches free, and so does the NutPub
const budget = () => Number($('budget').value) || 0;
const setBudget = (n) => { $('budget').value = n; $('budget').oninput(); limitIs(n); }; // Change, on the new page's wallet card
// The new page by the minute (dg01f): the limit counts all that has left the wallet to watch, the mint's fee too.
const counted = () => byMinute && pays();
// Both ways on sale (ww01): the minutes stop at the whole show's price by themselves, so there's no other limit until the fan sets a
// lower one. The mint's charge doesn't count towards it: it went to the mint.
const cap = () => (sellsBoth(show) && show.online?.price) || 0;
const limitKey = () => `nutpub-${cap() ? 'most' : 'budget'}${KEEP}`;
const capped = () => !!cap() && budget() >= cap();
const roomFor = (spent) => (capped() ? Infinity : budget() - spent - liveFees);
const BEING_PAID = 'Your ticket is being paid for.'; // in another tab: nothing is charged meanwhile
const buying = () => counted() && owed.busy(); // the balance waits, so it never falls before the count says why (watch.js)
const room = () => roomFor(spentHere);
// Nobody has said where it should stop: once the mint's charge is known, there's room for it (watch.js).
export const limitWith = (charge) => { try { if (!localStorage.getItem(limitKey())) $('budget').value = cap() || limitOf(show.stream.perMinute, charge); } catch {} };
const feeKept = () => { try { localStorage.setItem(`nutpub-fees${KEEP}`, liveFees); } catch {} };
// No signal: the line under the picture says what it means for the video and the sats (Rajesh, 25 Dec). It stays until Play.
const isCut = (e) => e.code === 'waiting' || e.code === 'nothing';
const cutLine = (paying) => `No signal.${paying ? ' Nothing more is charged.' : ''} Press play when you’re back.`;
let SCREEN; // set in playerStart3()
// One token: free for a ticket or a free show, otherwise a 402. Returns its reply, or null with the picture stopped.
async function renew(mine, first, rp = false) {
  if (!rp && pays() && !agreed && freeUntil && freeLeft() <= 0) { freeOver(); return null; } // nobody starts paying without saying so
  if (!rp && pays() && agreed && roomFor(liveSpent) < nextPrice(show, show.stream.perMinute, toward)) { if (counted()) stop('', false, 'limit'); else stop(T.budget(liveSpent + liveFees)); return null; }
  const res = await owed.pay(() => paidFetch({ what: rp ? 'replay' : 'minute', url: rp ? '/api/replay/token' : `/api/live/token${first ? '?start=1' : ''}`, most: rp ? 0 : minutePrice, extra: rp ? {} : { 'X-Screen': SCREEN, ...(pays() && !agreed ? { 'X-Free-Only': '1' } : {}) }, ...(!rp && pays() ? { room: () => roomFor(liveSpent) } : {}) }), async (paid) => {
    liveFees += wallet.lastFee;
    feeKept();
    if (mine !== run && !rp) { const { spent, whole } = await paid.clone().json().catch(() => ({})); if (spent != null) { addSpent(spent - liveSpent); liveSpent = spent; meter(); balance(); } if (whole) wholeIsTheirs(); } // stopped while it was on its way: counted all the same
  });
  if (mine !== run) return null; // paused while it was on its way
  const why = res.status === 409 ? (await res.clone().json()).error : '';
  if (rp && res.status === 410) { // the recording has gone, or the artist deleted it: the page says which
    setReplay({ ...replay, state: (await res.json().catch(() => ({}))).error === 'deleted' ? 'deleted' : 'gone' });
    stop(' '); render(); return null;
  }
  if (why === 'stopped') { stop(T.liveEnded); render(); return null; } // by the NutPub (np01): nothing taken, and Play comes back when it's put back
  if (!rp && why === 'not_live') return { off: true };
  if (why === 'paying') return { paying: true, every: 3 };
  if (why === 'free_over') { setFreeUntil((await res.json()).freeUntil || freeUntil); freeOver(); return null; }
  if (!res.ok) { stop(await refusal(res)); return null; }
  const reply = await res.json();
  if (rp) { if (reply.paid) { addSpent(reply.paid); meter(); balance(); } }
  else {
    if (reply.freeUntil) setFreeUntil(reply.freeUntil);
    if (reply.spent != null) { addSpent(reply.spent - liveSpent); liveSpent = reply.spent; meter(); balance(); }
    if (reply.whole) wholeIsTheirs();
  }
  liveToken = new URL(reply.url).pathname.split('/')[1];
  return reply;
}
// The free minutes are up and this viewer hasn't said yes to paying: the picture stops under one question.
function freeOver() {
  stop(' ');
  $('free-over').dataset.for = 'free';
  $('free-over').querySelector('b').textContent = 'The free part is over';
  $('free-over-price').textContent = T.perMinute(show.stream.perMinute);
  $('keep-watching').textContent = 'Keep watching';
  $('free-over').hidden = false;
}
// A Watch online gig, no ticket yet (Rajesh 15 Nov: Play did nothing, then "No price a minute set yet"): Play asks for
// the ticket on the picture itself, one tap to buy, and the set starts once it's paid.
const needsTicket = () => AS === 'home' && online && !door.ticket && !seesFree();
function askTicket() {
  $('free-over').dataset.for = 'ticket';
  $('free-over').querySelector('b').textContent = `Watch ${show.artist || 'the show'} online`;
  $('free-over-price').textContent = 'One price for the whole show';
  $('keep-watching').textContent = `Watch online · ${reads(show.online?.price || 0)}`;
  $('free-over').hidden = false;
}
let inReplay = false; // what's playing, or played last, is the replay (again.js)
let minutePrice = 0; // the price on the page when Play was pressed: never more, without another press
async function playLive(rp = false, back = false) {
  minutePrice = show.stream.perMinute;
  if (!back && freeLeft() <= 0) agreed = true; // Play with the free part over (or none) is a yes, as before free minutes. Coming back isn't
  $('free-over').hidden = true;
  const v = vids[0];
  v.muted = muted;
  v.volume = volume;
  if (!Hls?.isSupported()) return say(T.noLive);
  const mine = ++run;
  inReplay = rp;
  v.play().catch(() => {}); // in the tap itself, or the sound stays off; the picture comes once it's paid for
  document.body.classList.add('live-video');
  controls(true);
  say('');
  let started = false;
  let off = 0;
  let cut = false; // the last question had no answer: no signal
  let held = false; // the whole show is being paid for, in another tab (ww01)
  const paying = () => !rp && pays();
  while (playing && mine === run) {
    const at = Date.now();
    let reply = null;
    try {
      reply = await renew(mine, !started, rp);
      if (!reply) break;
      if (cut || (held && !reply.paying)) { cut = held = false; say(''); }
      if (reply.paying && !held) { held = true; say(BEING_PAID, false, Infinity); }
      off = reply.off ? off + 1 : 0;
      if (off >= 3) { stop(T.liveEnded, !film); render(); break; } // the artist has stopped: no Play left behind
      if (reply.url && !started) {
        started = true;
        hls = new Hls({ lowLatencyMode: false, xhrSetup: (xhr, url) => xhr.open('GET', withToken(url)) });
        hls.on(Hls.Events.ERROR, (_, e) => { if (e.fatal && mine === run) stop(cut ? cutLine(paying()) : held ? BEING_PAID : T.liveLost, cut || held); });
        hls.loadSource(reply.url);
        hls.attachMedia(v);
        v.onended = rp ? () => { if (mine === run) stop('', false, 'through'); } : null; // the recording's end: the last screen again (ty01b)
        v.play().then(() => v.classList.add('on')).catch((e) => (rp ? say(T.tapVideo) : refused(e, mine)));
      }
    } catch (e) {
      if (/insufficient|not enough|balance/i.test(e.message)) { if (counted()) stop('', false, 'empty'); else stop(T.empty); break; }
      if (e.code === 'dearer') { stop(e.message); break; }
      if (e.code === 'limit') { if (counted()) stop('', false, 'limit'); else stop(T.budget(liveSpent + liveFees)); break; } // the mint's charge would have gone over it
      if (mine === run && isCut(e)) { cut = true; say(`No signal.${paying() ? ' Nothing more is charged.' : ''}`, false, Infinity); } // the token has 20 s of slack, so try again soon
      else if (mine === run) say(T.retrying);
    }
    await new Promise((r) => setTimeout(r, Math.max(0, (reply?.every || 5) * 1000 - (Date.now() - at))));
  }
}
// Back from another page (Mod, then Back): the browser brings this one back as it was left, the film where it stopped. A live stream
// starts again from now (Rajesh, 31 Dec). Nothing was asked for while the page was away, and a minute already paid for still counts.
// A recording goes on from its place.
async function cameBack() {
  if (!playing || !body.classList.contains('live-video') || replaying()) return;
  const mine = run;
  await owed.clear();
  if (mine !== run) return; // stopped meanwhile
  hls?.destroy(); hls = null;
  playLive(false, true);
}
// The replay's one payment (session 35): a 402 for the whole replay, before the first play. A ticket gets in free.
let buyingIt = false; // a second press while it's being paid for does nothing
async function buyReplay() {
  if (replay.bought) return true;
  if (buyingIt) return false;
  buyingIt = true;
  try { return await payReplay(); } finally { buyingIt = false; }
}
// One at a time over both of this browser's sides, as the plain link may be going by the other one's pass (viewer.js, ty01b), and not while
// a payment for it is on its way from over there.
const replayLock = oneAtATime('nutpub-replay');
const onItsWay = () => kept(`nutpub${otherKeep}`).some((e) => e.what === 'replay' && e.pass === pass);
async function payReplay() {
  say('');
  let res;
  try {
    res = await replayLock(() => (onItsWay() ? Promise.reject(Object.assign(new Error(W.safe), { code: 'waiting' })) : paidFetch({ what: 'replay', url: '/api/replay/buy', most: replay.price, note: { of: replay.start } })));
  } catch (e) { trouble(e); return false; }
  if (!res.ok) { say(await refusal(res)); return false; }
  const b = await res.json();
  setReplay({ ...replay, bought: true });
  if (b.paid) { addSpent(b.paid); meter(); balance(); }
  replayLines(true);
  if (b.paid) received({ stay: true, small: 'You agreed it starts now, so it can’t be cancelled.', line: W.replay(sats(b.paid), replay.until ? new Date(replay.until).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '') }); // Payment received (session 82)
  return true;
}
async function play() {
  letGo(); // in the press itself, before anything is waited for: Add sats may come first, and then the film starts by itself
  if (replaying() && replay.recorded) { await getHls(); if (!Hls) return say(NOTHING); if (!Hls.isSupported()) return say(T.noLive); } // before anybody pays for what won't play
  if (replaying() && !(await buyReplay())) return;
  if (replaying() && replay.recorded) return playLive(true);
  if (liveOn && !replaying()) { if (counted() && freeLeft() <= 0 && (await noSats())) return; return playLive(); }
  if (!film && !replaying()) return; // the stream has just gone: nothing in its place (sp01b)
  const ac = unlockAudio();
  if (!replaying() && counted() && (await noSats())) return; // nothing to pay with: the card says so, and Add sats is the next press. The replay is theirs by now (ty01b)
  if (TRY && next >= clip) next = 0; // it had come to its end: from the top
  turn = vids[0].classList.contains('on') ? 1 : 0; // the picture it stopped on stays until the new one moves
  const mine = ++run;
  inReplay = replaying();
  startingAs(true);
  controls(true);
  watchSound(ac);
  say('');
  master = ac.createGain();
  master.gain.value = muted ? 0 : volume;
  master.connect(ac.destination);
  const out = master;
  let startAt = ac.currentTime + 0.4;
  const piecePrice = Math.ceil(show.stream.perMinute / 6); // as minutePrice
  let told = false;
  const from = next;

  while (playing && mine === run) {
    const wait = (startAt - ac.currentTime - BUY_AHEAD) * 1000;
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    if (!playing || mine !== run) break;
    const end = TRY ? next >= clip : inReplay && next > from && next % clip === 0 && 'through'; // a demo's plays once, and a replay once a press
    if (end) { setTimeout(() => { if (mine === run) stop('', false, end); }, Math.max(0, (startAt - ac.currentTime) * 1000)); break; }

    let res;
    try {
      res = await owed.pay(() => paidFetch({ what: 'piece', url: `/api/set/audio/${next}`, most: piecePrice, ...(counted() ? { room } : {}) }), async (paid) => {
        addSpent(paid.sats ?? piecePrice); // the last one costs what's left to the whole show (ww01)
        if (counted()) { liveFees += paid.fee; feeKept(); }
        if (!counted()) { meter(); return void balance(); }
        const have = await wallet.balance(); const most = await wallet.most();
        meter(); walletIs(have, true, most); // both at once
        if (cap() && (paid.sats < piecePrice || !wholeToPay())) await wholeYet().catch(() => {});
      });
    } catch (e) {
      if (counted()) balance().catch(() => {}); // whatever became of it, the card says what's left
      if (mine !== run) break; // stopped already
      if (e.code === 'limit') { if (await raised(mine, startAt)) continue; break; }
      if (counted() && /insufficient|not enough|balance/i.test(e.message)) { if (await refilled(mine, startAt)) continue; break; }
      if (isCut(e)) stop(cutLine(pays()), true); else stop(/insufficient|not enough|balance/i.test(e.message) ? T.empty : e.message);
      break;
    }
    if (res.status === 409 && mine === run && (await res.clone().json().catch(() => ({}))).error === 'paying') { // the whole show, in another tab (ww01)
      say(BEING_PAID, false, Infinity); told = true;
      await new Promise((r) => setTimeout(r, 2000)); continue;
    }
    if (told) { told = false; if (mine === run) say(''); }
    if (!res.ok) { if (mine === run) stop(await refusal(res)); break; }
    if (!inReplay && counted() && cap() && !res.paidWith) await wholeYet().catch(() => {}); // nothing was asked for: it's theirs, or these ten seconds are paid for already
    const buf = await ac.decodeAudioData(await res.arrayBuffer());
    if (!playing || mine !== run) break; // stopped while it was on its way: don't start it
    if (startAt < ac.currentTime) startAt = ac.currentTime + 0.05; // fell behind (slow network): start now
    const src = ac.createBufferSource();
    src.buffer = buf;
    src.connect(out);
    src.start(startAt);
    sources.push(src);
    src.onended = () => (sources = sources.filter((s) => s !== src));
    heard.push({ n: next, at: startAt });
    picture(next, startAt, mine);
    cueAt(next, startAt);
    next += 1;
    startAt += PIECE;
  }
}
// At the limit (dg01f): what's bought plays to its end, and only then does it stop. Changed before that, it goes on with no gap.
async function raised(mine, startAt) {
  const was = budget();
  while (playing && mine === run && budget() <= was) {
    if (startAt - ctx.currentTime < 0.05) { stop('', false, 'limit'); return false; }
    await new Promise((r) => setTimeout(r, 50));
  }
  return playing && mine === run;
}
// Out of sats (as01b): the same, and Add sats comes over the picture. Sats that land before the end of what's bought: no gap either.
async function refilled(mine, startAt) {
  while (playing && mine === run && !canPay()) {
    if (startAt - ctx.currentTime < 0.05) { stop('', false, 'empty'); return false; }
    await new Promise((r) => setTimeout(r, 50));
  }
  return playing && mine === run;
}
// Safari lets a video start by itself only if a press has touched it: once its sats are in, or ten seconds on, when the second one takes
// over. So every press on Play touches both, and the sound. Without it a fan paid, and heard it, with no picture (Rajesh, 1 Jan, Safari).
export function letGo() {
  unlockAudio();
  for (const v of vids) { v.play().catch(() => {}); v.pause(); }
}
// The browser won't start the picture without a press: nobody pays for one they can't see. It stops, and Play is the next press.
const refused = (e, mine) => { if (mine !== run) return; if (pays() && e?.name === 'NotAllowedError') stop(); else say(T.tapVideo); };
// After Add sats, by itself, but only where the browser lets the sound start without a press (an iPhone back from its wallet app may
// not): true if it's on, or Play is the next press (watch.js).
export async function goOn() {
  if (playing) return true;
  const ac = unlockAudio();
  for (let i = 0; i < 16 && ac.state !== 'running'; i += 1) await new Promise((r) => setTimeout(r, 50));
  if (ac.state !== 'running') return false;
  play();
  for (let i = 0; i < 15 && !playing; i += 1) await new Promise((r) => setTimeout(r, 20)); // Stop pressed after that is an answer too: nothing asks for Play again
  return playing;
}
// An example gig's chat line (Aaron of Essex 5 s into Longy's clip, a guest on Frankie's): due in this piece, asked
// for at its second. The server posts each once, for everyone (setlist.js cue()).
function cueAt(n, startAt) {
  cues.forEach((after, i) => {
    if (Math.floor(after / PIECE) !== n) return;
    setTimeout(() => {
      if (playing) fetch('/api/cue', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ n: i }) }).catch(() => {});
    }, Math.max(0, (startAt + (after % PIECE) - ctx.currentTime) * 1000));
  });
}
// The picture for a paid piece, started when its sound starts.
let turn = 0; // which of the two is next
async function picture(n, startAt, mine) {
  try {
    const r = await fetch(`/api/set/video/${n}`, { headers: { 'X-Pass': pass, ...modH() } }); // a mod's picture is free too (session 55e)
    if (!r.ok) { setTimeout(() => started(mine), Math.max(0, (startAt - ctx.currentTime) * 1000)); return; } // the sound alone
    if (WATCH && mine !== run) return; // stopped meanwhile: the picture it stopped on stays
    const v = vids[turn];
    const other = vids[1 - turn];
    turn = 1 - turn;
    const old = v.src;
    v.src = URL.createObjectURL(await r.blob());
    if (old.startsWith('blob:')) URL.revokeObjectURL(old);
    v.load();
    const go = () => {
      if (!playing || mine !== run) return;
      v.currentTime = 0;
      v.play().then(() => {
        v.classList.add('on');
        other.classList.remove('on');
        started(mine);
      }).catch((e) => { refused(e, mine); started(mine); }); // stopped in that very moment: nothing to tap
    };
    const ms = (startAt - ctx.currentTime) * 1000;
    if (ms > 0) setTimeout(go, ms); else go();
  } catch { started(mine); }
}
// Stop paying: the sound fades out now, not at the end of what was already bought.
// ---- Volume and mute: the sound is Web Audio, so the page sets its level (phones also have their own buttons).
let volume = 1;
let muted = false;
function level() {
  if (hls) { vids[0].muted = muted; vids[0].volume = volume; }
  if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.05);
  $('mute').setAttribute('aria-label', muted ? 'Sound on' : 'Mute');
  document.body.classList.toggle('muted', muted);
}
const owed = till(); // ten seconds, or a minute, being paid for now
let heard = []; // the pieces put on the clock in this run, and when each starts
function stop(why, stays = false, ended = false) { // stays: the line is there until Play. ended: it came to its own end (a replay's is 'through'), to the fan's 'limit', or their sats are 'empty'
  run += 1;
  const wasLive = document.body.classList.contains('live-video');
  // Play goes on from the ten seconds they were hearing, not from the next to be bought: a ticket covers them, or they're paid for (server/set.js).
  if (WATCH && !ended && heard.length) next = (heard.filter((p) => p.at <= ctx.currentTime).at(-1) || heard[0]).n;
  heard = [];
  if (master) {
    master.gain.setTargetAtTime(0, ctx.currentTime, 0.12);
    for (const s of sources) { try { s.stop(ctx.currentTime + 0.7); } catch {} }
    sources = [];
    master = null;
  }
  for (const v of vids) { v.pause(); if (!WATCH || wasLive || ended === true || ended === 'through') v.classList.remove('on'); } // the new page dims the picture it stopped on; the film's own end is black, so the photo
  if (hls) { hls.destroy(); hls = null; }
  vids[0].muted = true;
  controls(false);
  document.body.classList.remove('live-video');
  // Rajesh 19 Nov: not with a ticket that covers the show. Never "Nothing more is charged" while ten seconds are still being paid
  // for (dg01e4): that waits for the answer.
  const line = why || (!pays() ? '' : wasLive ? T.paused : T.stopped);
  const at = run;
  const still = pays() && !why && owed.busy();
  const now = (text, how) => { say(WATCH && !why ? '' : text, false, stays || how === 'stopping' ? Infinity : 0); if (WATCH) stopIs(why === T.noSound ? null : how, !pays() || (inReplay && replaying()), inReplay && replaying()); };
  now(still ? T.stopping : line, still ? 'stopping' : ['limit', 'empty', 'through'].includes(ended) ? ended : ended || why ? 'end' : 'stopped');
  if (still) owed.clear().then(() => { if (at === run) now(line, 'stopped'); });
  if (ended === 'through') tick().catch(() => {}); // how many times through: asked now, so the last screen says it at once
  if (why && why !== T.noSound) TRY?.cut();
  else if (!why) TRY?.stopped();
}
// The venue's page with no ticket yet: the video comes with the venue ticket, or with watching online (the other page).
// A free stream plays on the venue's page too, unless the door's checking tickets (session 36): then Play waits for one.
const needsVenue = () => AS === 'room' && !door.ticket && !seesFree() && (!free || !!show.door?.on);
const toggle = () => (playing ? stop() : replaying() ? play() : needsTicket() ? askTicket()
  : needsVenue() ? (showTab('ticket'), say(free ? 'At the venue? Venue ticket first. At home? Watch online instead: free.' : 'A venue ticket plays the show here. Or watch online.')) : play());
let sideways; // set in playerStart3()
let wantFull = false;
let sidewaysOut = false; // a sideways phone starts full screen; the button steps out to the page (comments, wallet) until it's turned again
let ownSpot; // set in playerStart3()
let parked; // set in playerStart3()
function fullMoves(full) {
  $('strip').hidden = !full;
  textHint(full);
  for (const id of ['drink-open', 'tip', 'say']) {
    const el = $(id);
    if (full && !parked.has(id)) { const mark = document.createComment(id); el.before(mark); parked.set(id, mark); $('strip').append(el); }
    if (!full && parked.has(id)) { parked.get(id).replaceWith(el); parked.delete(id); }
  }
}
const layout = () => {
  const full = wantFull || (sideways.matches && !sidewaysOut);
  if (WATCH) fullIs(full); else fullMoves(full);
  if (full) todoMark('full');
  document.body.classList.toggle('full', full);
  document.body.classList.toggle('sideways', sideways.matches);
  $('full').setAttribute('aria-label', full ? T.exitFull : T.full);
  // In full screen ₿ sits in the bottom bar, and the amount opens on the picture above it.
  if (full && $('own-form').parentElement !== $('player')) $('player').append($('own-form'));
  else if (!full && $('own-form').parentElement === $('player')) { ownSpot.after($('own-form')); $('own-form').hidden = true; } // full screen's own: off it, the comment box takes the sats
  wake();
};
// Full screen, playing: the bars fade after 3 seconds without the mouse (or a tap), as on YouTube.
let idle = 0;
const HOVERS = matchMedia('(hover: hover)').matches; // a phone's last tap goes on counting as a hover
function wake() {
  document.body.classList.remove('idle');
  clearTimeout(idle);
  idle = setTimeout(() => {
    const busy = !$('own-form').hidden || (HOVERS && $('player').querySelector('.bar:hover')) || busyFull();
    if (document.body.classList.contains('full') && playing && !busy) document.body.classList.add('idle');
    else if (document.body.classList.contains('full')) wake();
  }, 3000);
}
// The browser's own full screen, asked for in a press, where it isn't on yet. wantFull only once it is: the way out then closes both.
export function realFull(back) {
  const doc = document.documentElement;
  if (!doc.requestFullscreen) return appleFull(back);
  if (document.fullscreenElement) return;
  doc.requestFullscreen().then(() => { wantFull = true; layout(); }, () => {});
}
const leaveFull = () => {
  if (!body.classList.contains('full')) return;
  if (sideways.matches && !wantFull) sidewaysOut = true;
  wantFull = false;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  layout();
};

// An iPhone gives it to one video alone, with Apple's own buttons: a stream or a recording, never by the minute, where what it has cost
// stays in sight, and never a gig's clip, which is two videos taking turns. Nor held upright with the film turned on its side (full.js):
// Apple's own goes by how the phone is held, so it would stand the film up again, half the size. back: run on the way out, the film going on.
function appleFull(back) {
  const v = vids[0];
  if (!v.webkitEnterFullscreen || !playing || !body.classList.contains('live-video') || body.classList.contains('turned') || (byMinute && !replaying())) return;
  // Safari stops the film by itself as this closes, a moment before it says so or a moment after (Rajesh's iPhone, 31 Dec): it's set
  // going again until that's over. Stopped in there with Apple's own button, or refused: stopped here too, with Play.
  let since = 0;
  const paused = () => { since = Date.now(); }, played = () => { since = 0; };
  v.addEventListener('pause', paused); v.addEventListener('play', played);
  v.addEventListener('webkitendfullscreen', () => {
    v.removeEventListener('pause', paused); v.removeEventListener('play', played);
    back();
    if (!playing) return;
    if (since && Date.now() - since > 1500) { stop(''); return; }
    const on = () => { if (playing) v.play().catch(() => {}); };
    v.addEventListener('pause', on); on();
    setTimeout(() => { v.removeEventListener('pause', on); if (playing && v.paused) stop(''); }, 2500);
  }, { once: true });
  try { v.webkitEnterFullscreen(); } catch { /* no picture yet: Safari's bar stays */ }
}

// Run by the main file where this code was, so everything happens in the same order as before.
export function playerStart1() {
  try { liveFees = liveSpentSoFar || (byMinute && spentHere) ? Number(localStorage.getItem(`nutpub-fees${KEEP}`)) || 0 : 0; } catch {}
}

// Run by the main file where this code was, so everything happens in the same order as before.
export function playerStart2() {
  next = resumeAt; // the next piece to buy (the set loops on the server: piece n is file n % pieces)
  vids = [$('vid-a'), $('vid-b')];
  for (const v of vids) { v.addEventListener('loadedmetadata', fit); v.addEventListener('resize', fit); }
  addEventListener('pageshow', (e) => { if (e.persisted) cameBack(); });
  // The sound went quiet mid-set (Rajesh 19 Nov, Safari: no sound on gigs 2 and 4): any tap on the page brings it back.
  addEventListener('pointerdown', () => { if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {}); }, { capture: true });
}

// Run by the main file where this code was, so everything happens in the same order as before.
export function playerStart3() {
  liveSpent = liveSpentSoFar;
  try { $('budget').value = localStorage.getItem(limitKey()) || ''; } catch {}
  $('budget').value ||= cap() || limitOf(show.stream.perMinute);
  $('budget').oninput = () => { try { localStorage.setItem(limitKey(), $('budget').value); } catch {} };
  SCREEN = Math.random().toString(36).slice(2); // this page, this time: a ticket opens one screen at a time
  $('keep-watching').onclick = () => {
    $('free-over').hidden = true;
    if ($('free-over').dataset.for === 'ticket') return WATCH ? location.assign(`/ticket${location.search.includes('new') ? '?as=home&new' : '?as=home'}`) : $('whole').onclick();
    agreed = true;
    if (counted()) return void play(); // Add sats first, with nothing to pay with
    playLive();
  };
  $('mute').onclick = () => { muted = !muted; level(); };
  $('vol').oninput = () => { volume = Number($('vol').value); muted = volume === 0; level(); };
  $('play').onclick = toggle;
  $('big-play').onclick = toggle;
  // ---- Full screen: the picture fills the screen, with the controls and the tip on it. Phone turned sideways does
  // it by itself. The button also asks the browser for real full screen where it can (not on iPhone: there the
  // page alone fills the screen, with Safari's bars still round it).
  // The Mod page's player (session 56): a short wide frame, never a sideways phone (it went full screen, with "Leave full screen").
  sideways = PLAYER ? { matches: false, addEventListener() {} } : matchMedia('(orientation: landscape) and (max-height: 540px)');
  // Where the tip's amount lives off full screen (under the comment box, or under the money buttons).
  ownSpot = document.createComment('own-form');
  $('own-form').before(ownSpot);
  // One screen, full screen (15 Nov): the drink, the tip and the comment box go into the strip along the bottom, and come
  // back to where they were on the way out. The chat's newest lines sit over the picture (styles).
  parked = new Map();
  for (const e of ['mousemove', 'pointerdown', 'keydown']) document.addEventListener(e, wake, { passive: true });
  $('ov-btc').onclick = () => { unlockAudio(); ownForm($('own-form').hidden); };
  sideways.addEventListener('change', () => { sidewaysOut = false; layout(); });
  layout();
  let opening = false;
  $('full').onclick = () => {
    if (sideways.matches && !wantFull) { sidewaysOut = !sidewaysOut; layout(); return; }
    wantFull = !document.body.classList.contains('full');
    if (!wantFull && sideways.matches) sidewaysOut = true; // one press and it's out, on a phone held sideways too
    const doc = document.documentElement;
    const asked = wantFull && (doc.requestFullscreen || doc.webkitRequestFullscreen)?.call(doc);
    // Pressed out while it was still opening (a double click): it's shut as soon as it's open, or the browser would stay full with the small page in it.
    opening = !!asked?.then;
    const open = () => { opening = false; if (!wantFull && document.fullscreenElement) document.exitFullscreen().catch(() => {}); };
    asked?.then?.(open, open);
    if (!wantFull && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    layout();
    // A wide film on a phone held upright: turned on its side. Android turns the whole page; an iPhone can't, so it's drawn that way (full.js).
    if (WATCH && wantFull && innerWidth < innerHeight && document.body.dataset.shape !== 'tall' && matchMedia('(pointer: coarse)').matches) asked?.then?.(() => screen.orientation?.lock?.('landscape'))?.catch?.(() => {});
  };
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && wantFull && !opening) { wantFull = false; layout(); } // left with Esc or the back gesture
  });
  // Esc goes back where the browser has no real full screen (the page alone fills the window).
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && wantFull && !document.fullscreenElement) { wantFull = false; layout(); } });
  // iPhone (Low Power Mode) may refuse to start a video without a tap: any tap on the picture starts it.
  // With a mouse, a click on the picture plays and pauses it, as on YouTube (a phone's tap keeps the old way).
  // Session 73 (Rajesh 29 Nov, a trackpad tap did nothing): Safari's click may carry no pointerType, so a laptop's is
  // read from the screen (a fine pointer); the words and badges on the picture count as the picture; and a click
  // while the first piece is being paid does nothing (it used to stop it before it started).
  let pressed = '';
  $('player').addEventListener('pointerdown', (e) => { pressed = e.pointerType; }, { passive: true });
  $('player').addEventListener('click', (e) => {
    // The way the press came, not where it is now: a button that has changed its own words is already off the page, and counted as the picture (as01b: Add test sats stopped the show).
    const onPicture = !e.composedPath().some((x) => x.matches?.('button, a, input, label, form, .bar, .free-over, .countdown, .b4, .f-foot, .feed-hold, .w-purse, .received, .on-film'));
    const by = pressed || e.pointerType; // what went down on the picture: Safari can call a finger's click a mouse's, and a tap would stop the show
    const mouse = by ? by === 'mouse' : matchMedia('(pointer: fine)').matches;
    if (onPicture && mouse && starting) return;
    if (onPicture && mouse && !$('play').disabled) return toggle();
    if (e.target.tagName === 'VIDEO') vids.find((v) => v.classList.contains('on') || v.src)?.play().catch(() => {});
  });
}

export { inReplay, capped, liveFees, budget, setBudget, buying, unlockAudio, playing, readyLive, pays, stop, stoppedAt, next, play, nextPiece, leaveFull };
