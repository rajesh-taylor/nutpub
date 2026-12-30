// No check ever plays a sound. Chrome's engine has a switch for it (--mute-audio); Safari's has none, so there the sound a page makes
// goes nowhere: its Web Audio ends in a gain of nothing, and every video and audio is muted, whatever the page thinks it set.
//   const browser = await quiet(playwright[engine].launch(…));      a context kept on disk too
const HUSH = () => {
  const P = window.BaseAudioContext?.prototype; const d = P && Object.getOwnPropertyDescriptor(P, 'destination'); const ends = new WeakMap();
  if (d) Object.defineProperty(P, 'destination', { configurable: true, get() { if (!ends.has(this)) { const g = this.createGain(); g.gain.value = 0; g.connect(d.get.call(this)); ends.set(this, g); } return ends.get(this); } });
  const M = window.HTMLMediaElement?.prototype; const m = M && Object.getOwnPropertyDescriptor(M, 'muted'); const said = new WeakMap(); const play = M?.play;
  if (!m) return;
  Object.defineProperty(M, 'muted', { configurable: true, get() { return said.has(this) ? said.get(this) : m.get.call(this); }, set(v) { said.set(this, !!v); m.set.call(this, true); } });
  M.play = function () { if (!said.has(this)) said.set(this, m.get.call(this)); m.set.call(this, true); return play.call(this); };
};
// This Mac now and then loses a connection to its own local site before the site hears of it (30 Dec: plain ones too, no browser). A
// page that never got there is opened again, and that's said; whatever the site did answer is left as it was.
const LOST = /ERR_(SOCKET_NOT_CONNECTED|CONNECTION_TIMED_OUT|CONNECTION_RESET)|chrome-error:/;
function sure(p) {
  const goto = p.goto.bind(p);
  p.goto = async (url, o) => { for (let i = 0; ; i += 1) try { return await goto(url, o); } catch (e) { if (i > 2 || !LOST.test(e.message)) throw e; console.log(`  (connection lost on this Mac, opened again: ${String(url).split('#')[0]})`); await new Promise((r) => setTimeout(r, 700)); } }; // Chrome's own error page first
  return p;
}
function steady(c) {
  const page = c.newPage.bind(c);
  c.pages().forEach(sure); // one kept on disk opens with a page of its own
  c.newPage = async () => sure(await page());
  return c;
}
export async function quiet(launched) {
  const b = await launched;
  if (b.addInitScript) { await b.addInitScript(HUSH); return steady(b); } // a context
  const context = b.newContext.bind(b);
  b.newContext = async (...a) => { const c = await context(...a); await c.addInitScript(HUSH); return steady(c); };
  b.newPage = async (...a) => (await b.newContext(...a)).newPage();
  return b;
}
