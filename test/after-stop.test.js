// The new show page after Stop, and full screen (dg01e4): Stop never charges after it says so, Play calls the ten seconds off,
// the last page opens after the sats are moved and with none to move, and how full screen is set out. Run: npm test
import { test, describe, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { wayOn, WAIT } from '../client/viewer/wayon.js';
import { till } from '../client/viewer/till.js';
import { fullLook, FOOT } from '../client/viewer/fulllook.js';

const page = (f) => readFileSync(f, 'utf8');
const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

// ---- Stop.
test('Stop never charges after it says so: "Stopping…" stays until the ten seconds on their way are answered and counted', async () => {
  const owed = till(); const said = []; let spent = 0; let answer;
  const paying = owed.pay(() => new Promise((ok) => { answer = ok; }), async () => { await null; spent += 10; });
  // Stop, as player.js does it.
  assert.equal(owed.busy(), true); said.push(['Stopping…', spent]);
  const done = owed.clear().then(() => said.push(['Stopped. Nothing more is charged.', spent]));
  await new Promise((ok) => { setTimeout(ok, 20); });
  assert.equal(said.length, 1, 'said it was stopped while it was still paying');
  answer({ paidWith: true }); await paying; await done;
  assert.deepEqual(said, [['Stopping…', 0], ['Stopped. Nothing more is charged.', 10]]);
  assert.equal(owed.busy(), false);
});
test('Stop with nothing being paid says so at once; a payment refused, or cut off, never leaves it at "Stopping…"', async () => {
  const owed = till(); let spent = 0;
  assert.equal(owed.busy(), false); await owed.clear();
  await owed.pay(async () => ({ ok: false }), () => { spent += 10; }); assert.equal(spent, 0); // refused: nothing to count
  const cut = owed.pay(async () => { await null; throw new Error('no signal'); }, () => { spent += 10; });
  const clear = owed.clear();
  await assert.rejects(cut, /no signal/); await clear;
  assert.deepEqual([spent, owed.busy()], [0, false]);
});
test('the player buys through it, ten seconds or a minute, and a run that was stopped buys no more', () => {
  const js = page('client/viewer/player.js');
  // Every payment but the replay's own Buy, which nothing is playing under.
  assert.deepEqual(js.split('\n').filter((l) => l.includes('paidFetch({') && !l.includes('owed.pay(')).map((l) => /url: '([^']+)'/.exec(l)?.[1]), ['/api/replay/buy']);
  assert.equal(js.match(/owed\.pay\(\(\) => paidFetch\(/g).length, 2);
  assert.match(js, /if \(still\) owed\.clear\(\)\.then\(\(\) => \{ if \(at === run\) now\(line, 'stopped'\); \}\);/);
  const loop = js.slice(js.indexOf('async function play()'), js.indexOf("what: 'piece'"));
  assert.match(loop, /if \(!playing \|\| mine !== run\) break;/); // looked at right before each ten seconds is bought
});

// ---- The ten seconds.
describe('after Stop', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
  afterEach(() => mock.timers.reset());
  const way = (more) => { let gone = 0; const w = wayOn({ go: () => { gone += 1; }, ...more }); return { ...w, gone: () => gone }; };
  const wait = (ms) => mock.timers.tick(ms);

  test('nothing pressed: the last page by itself, once, ten seconds after Stop, with no sats left', () => {
    const w = way(); wait(WAIT * 3); assert.equal(w.gone(), 0, 'still playing');
    w.stopped(); wait(WAIT - 1); assert.equal(w.gone(), 0); wait(1); assert.equal(w.gone(), 1); wait(WAIT * 5); assert.equal(w.gone(), 1);
  });
  test('sats still in the wallet: it waits, however long, and goes on once they’re given or moved', () => {
    let sats = 1968; const w = way({ busy: () => sats > 0 }); w.stopped(); wait(WAIT * 30); assert.equal(w.gone(), 0, 'left with sats still there');
    sats = 0; w.moved(); wait(WAIT); assert.equal(w.gone(), 1);
    assert.match(page('client/viewer/watch.js'), /export const noteOut = [^\n]*\(over && !!spare\)/);
  });
  test('Play calls the ten seconds off, and pressing things while it plays doesn’t start them', () => {
    const w = way(); w.stopped(); wait(WAIT - 500); w.playing(); w.pressed(); wait(WAIT * 9); assert.equal(w.gone(), 0);
    w.stopped(); wait(WAIT); assert.equal(w.gone(), 1); // stopped again: from the start
  });
  test('every press starts them again', () => {
    const w = way(); w.stopped();
    for (let i = 0; i < 6; i++) { wait(WAIT - 100); w.pressed(); }
    assert.equal(w.gone(), 0); wait(WAIT); assert.equal(w.gone(), 1);
  });
  test('they never run while sats are being added, tipped or moved, two at once included', async () => {
    const w = way(); w.stopped(); const ends = [];
    const jobs = [0, 1].map(() => w.during(new Promise((ok) => { ends.push(ok); })));
    w.pressed(); wait(WAIT * 4); assert.equal(w.gone(), 0);
    ends[0](7); assert.equal(await jobs[0], 7); await settle(); wait(WAIT * 4); assert.equal(w.gone(), 0, 'one still on its way');
    ends[1](); await jobs[1]; await settle(); wait(WAIT - 1); assert.equal(w.gone(), 0); wait(1); assert.equal(w.gone(), 1);
    const x = way(); x.stopped(); await assert.rejects(x.during(Promise.reject(new Error('no')))); wait(WAIT); assert.equal(x.gone(), 1, 'one that failed holds nothing up');
  });
  test('the sats moved: the last page soon after, not ten seconds later; and never while it plays', () => {
    const w = way(); w.stopped(); w.moved(); wait(1000); assert.equal(w.gone(), 0, 'no time to read it'); wait(2000); assert.equal(w.gone(), 1);
    const x = way(); x.moved(); wait(WAIT * 3); assert.equal(x.gone(), 0);
  });
  test('something open on the page: it waits another ten seconds', () => {
    let open = true; const w = way({ busy: () => open }); w.stopped(); wait(WAIT * 2); assert.equal(w.gone(), 0); open = false; wait(WAIT); assert.equal(w.gone(), 1);
  });
});

// ---- Full screen.
test('full screen: a laptop’s strip, a phone on its side, a wide film turned on an upright phone, an upright one filling it', () => {
  const wide = 1.893, tall = 9 / 16;
  for (const [w, h] of [[915, 412], [844, 390], [667, 375]]) assert.deepEqual(fullLook({ w, h, ratio: wide }), { look: 'side', turned: false, clear: false }, `${w}`);
  for (const [w, h] of [[412, 915], [375, 667]]) {
    assert.deepEqual(fullLook({ w, h, ratio: wide }), { look: 'side', turned: true, clear: false });
    assert.deepEqual(fullLook({ w, h, ratio: tall }), { look: 'up', turned: false, clear: false });
  }
  for (const [w, h, clear] of [[1280, 800, true], [1000, 800, true], [850, 800, true], [1920, 1080, false]]) assert.deepEqual(fullLook({ w, h, ratio: wide }), { look: 'lap', turned: false, clear }, `${w}`);
  assert.equal(fullLook({ w: 1200, h: 600 + FOOT, ratio: 2 }).clear, true); assert.equal(fullLook({ w: 1200, h: 599 + FOOT, ratio: 2 }).clear, false);
});
test('the comments hidden: the film alone, real full screen where the browser has it, and everything back at Stop', () => {
  const css = page('public/watch.css'), full = page('client/viewer/full.js'), player = page('client/viewer/player.js');
  assert.match(css, /\.full\.hush:not\(\.stopped\) :is\(\.w-goal, \.say, \.say-thanks\), \[data-look="lap"\]\.full\.hush:not\(\.stopped\) \.f-top \{[^}]*visibility: hidden/);
  // On a phone the name and Live come and go with the buttons: a tap says it's live (Rajesh, 31 Dec, on his Pixel).
  assert.match(css, /\.hush\.idle:not\(\.stopped\):is\(\[data-look="side"\], \[data-look="up"\]\) :is\(\.bar \.icon, \.f-top\) \{ opacity: 0; visibility: hidden;/);
  assert.match(css, /\.full\.hush:not\(\.stopped\) \.f-foot > \* \{ pointer-events: none; \}/);
  assert.doesNotMatch(css, /\.full\.hush(?!:not\(\.stopped\)|\.idle:not\(\.stopped\)| \.feed-hold)/); // stopped: nothing but the comments stays hidden
  assert.match(full, /if \(off\) \{[^\n]*realFull\(\(\) => hush\(false\)\);/);
  assert.match(player, /const by = pressed \|\| e\.pointerType;/); // a finger's tap never stops the show
  assert.match(full, /else \{ hush\(false\);/); // out of full screen and in again: they're there
  assert.match(player, /requestFullscreen\(\)\.then\(\(\) => \{ wantFull = true;/); // never before it's on: an iPhone hasn't got it
});

// ---- Only the demos, until sp01.
test('a real gig’s page has none of it: no full screen of the new kind, no ten seconds', () => {
  const js = page('client/viewer/player.js');
  assert.match(js, /if \(WATCH\) fullIs\(full\); else fullMoves\(full\);/);
  assert.match(js, /if \(!WATCH \|\| wasLive \|\| ended === true \|\| ended === 'through'\) v\.classList\.remove\('on'\)/);
  assert.match(js, /TRY\?\.stopped\(\)/); assert.match(js, /TRY\?\.playing\(\)/);
  assert.doesNotMatch(js + page('client/viewer.js') + page('client/viewer/watch.js'), /^import .*wayon/m); // only viewer/try.js has it, and only a demo loads that
});

// ---- An iPhone (sp01): a page there can't fill the screen, one video can.
test('hiding the comments on an iPhone opens Apple’s own full screen: a stream or a recording, never by the minute, never a clip; the way out brings them back', () => {
  const js = readFileSync('client/viewer/player.js', 'utf8'); const from = js.indexOf('function appleFull(back) {'); const code = js.slice(from, js.indexOf('\n}\n', from) + 2);
  const press = ({ live = true, minute = false, replay = false, playing = true, turned = false, video = {} } = {}) => {
    const did = []; let out;
    const v = { webkitEnterFullscreen: () => did.push('full'), addEventListener: (name, fn) => { if (name === 'webkitendfullscreen') out = fn; }, removeEventListener() {}, play: async () => { did.push('play'); }, ...video };
    new Function('vids', 'playing', 'body', 'byMinute', 'replaying', `${code}; return appleFull;`)([v], playing, { classList: { contains: (k) => ({ 'live-video': live, turned })[k] } }, minute, () => replay)(() => did.push('comments'));
    return { did, out };
  };
  const one = press(); assert.deepEqual(one.did, ['full']); one.out(); assert.deepEqual(one.did, ['full', 'comments', 'play']);
  assert.deepEqual(press({ minute: true }).did, []); // what it has cost stays in sight
  assert.deepEqual(press({ minute: true, replay: true }).did, ['full']); // paid for whole: nothing counts
  assert.deepEqual(press({ turned: true }).did, []); // held upright, the page has turned the film: Apple's own would stand it up again, half the size (Rajesh, 31 Dec)
  assert.deepEqual(press({ live: false }).did, []); assert.deepEqual(press({ playing: false }).did, []); assert.deepEqual(press({ video: { webkitEnterFullscreen: undefined } }).did, []);
  assert.doesNotThrow(() => press({ video: { webkitEnterFullscreen: () => { throw new Error('no picture yet'); } } }));
  assert.match(js, /if \(!doc\.requestFullscreen\) return appleFull\(back\);/); assert.match(readFileSync('client/viewer/full.js', 'utf8'), /realFull\(\(\) => hush\(false\)\)/);
});
test('closed with its X, the show goes on: Safari stops the film by itself as it closes, before it says so or after (Rajesh, 31 Dec)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const js = readFileSync('client/viewer/player.js', 'utf8'); const from = js.indexOf('function appleFull(back) {'); const code = js.slice(from, js.indexOf('\n}\n', from) + 2);
  const later = async (ms) => { t.mock.timers.tick(ms); await null; await null; };
  const show = (refuses = () => false) => { // an iPhone's one video, in Apple's full screen
    const v = new EventTarget(); const did = []; const at = { playing: true }; v.paused = false;
    v.pause = () => { if (!v.paused) { v.paused = true; v.dispatchEvent(new Event('pause')); } };
    v.play = async () => { if (refuses()) throw new Error('NotAllowedError'); if (v.paused) { v.paused = false; v.dispatchEvent(new Event('play')); } };
    v.webkitEnterFullscreen = () => {};
    const stop = (why) => { at.playing = false; did.push(`stop${why}`); v.pause(); };
    new Function('vids', 'at', 'body', 'byMinute', 'replaying', 'stop', `${code.replace(/\bplaying\b/g, 'at.playing')}; return appleFull;`)([v], at, { classList: { contains: (k) => k === 'live-video' } }, false, () => false, stop)(() => did.push('comments'));
    return { v, did, at, x: () => v.dispatchEvent(new Event('webkitendfullscreen')) };
  };
  const before = show(); before.v.pause(); await later(600); before.x(); await later(5000);
  assert.deepEqual([before.v.paused, before.at.playing, before.did], [false, true, ['comments']], 'stopped just before it says so');
  const after = show(); after.x(); await later(50); after.v.pause(); await later(400); after.v.pause(); await later(5000);
  assert.deepEqual([after.v.paused, after.at.playing], [false, true], 'stopped after, twice');
  const theirs = show(); theirs.v.pause(); await later(9000); theirs.x(); await later(5000);
  assert.deepEqual([theirs.v.paused, theirs.did], [true, ['comments', 'stop']], 'paused in there by the fan: stopped here, with Play');
  const twice = show(); twice.v.pause(); await later(9000); await twice.v.play(); await later(9000); twice.v.pause(); twice.x(); await later(5000);
  assert.deepEqual([twice.v.paused, twice.at.playing], [false, true], 'paused, played again, then the X');
  const no = show(() => true); no.v.pause(); no.x(); await later(5000);
  assert.deepEqual([no.v.paused, no.did], [true, ['comments', 'stop']], 'Safari won’t start it: never a still picture that says it’s playing');
  const own = show(); own.x(); await later(5000); own.v.pause(); await later(5000); assert.equal(own.v.paused, true, 'long after, a pause is a pause');
});
test('the film turned on an upright phone fades in once it’s there, so the turn itself isn’t seen; a clip’s two films taking turns don’t', () => {
  const css = readFileSync('public/watch.css', 'utf8');
  assert.match(css, /\.turned \.player video \{ animation: f-turn [^}]*\}/); // on turning, never on .on, which changes every ten seconds
  assert.match(css, /@keyframes f-turn \{ 0%, \d+% \{ opacity: 0; \} \}/); assert.doesNotMatch(css, /video\.on[^{]*\{[^}]*animation/);
});

// Mod, then Back (Rajesh, 31 Dec): the browser brings the page back as it was left. 85 seconds away on a real stream left it 104 behind, for good.
test('back from another page, a live stream starts again from now: a payment on its way is waited for, nobody is made to pay who hadn’t said yes, a recording goes on from its place', async () => {
  const js = readFileSync('client/viewer/player.js', 'utf8'); const from = js.indexOf('async function cameBack() {'); assert.ok(from > 0); const code = js.slice(from, js.indexOf('\n}\n', from) + 2);
  const back = async ({ playing = true, live = true, replay = false, stopped = false } = {}) => {
    const did = []; let run = 1;
    const it = new Function('playing', 'body', 'replaying', 'owed', 'playLive', 'did', 'runs', `let hls = { destroy: () => did.push('old stream gone') }; ${code.replaceAll('run', 'runs.n')}; return cameBack;`);
    const runs = { n: run };
    await it(playing, { classList: { contains: (k) => k === 'live-video' && live } }, () => replay, { clear: async () => { did.push('waited'); if (stopped) runs.n += 1; } }, (...a) => did.push(['plays', ...a]), did, runs)();
    return did;
  };
  assert.deepEqual(await back(), ['waited', 'old stream gone', ['plays', false, true]]);
  for (const no of [{ playing: false }, { live: false }, { replay: true }]) assert.deepEqual(await back(no), []);
  assert.deepEqual(await back({ stopped: true }), ['waited']); // Stop pressed while a payment was on its way
  assert.match(js, /async function playLive\(rp = false, back = false\) \{[\s\S]{0,120}if \(!back && freeLeft\(\) <= 0\) agreed = true;/);
  assert.match(js, /addEventListener\('pageshow', \(e\) => \{ if \(e\.persisted\) cameBack\(\); \}\);/);
});
