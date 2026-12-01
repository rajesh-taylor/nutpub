// Takings: the artist's key (made here the first time), its 12 words, and the bar's key.
import { wordsFor, forgetWords } from '../wallet.js';
import { ask } from '../ask.js';
import { artist, api, $, refresh, state, key, health, sats } from '../night.js';

// ---- The artist's key: made here, without a word, the first time (the server has none). Only when the server's key
// is in another browser does the page say so, in plain words, with a way to start again here.
async function holds(wallet, pubkey) { return !!pubkey && !!(await wallet.coco.keyring.getKeyPair(pubkey)); }
async function artistKeyHere(pubkey) {
  if (!pubkey) {
    const { publicKeyHex } = await artist.coco.keyring.generateKeyPair();
    await api('PUT', '/api/admin/artist-key', { pubkey: publicKeyHex });
    return publicKeyHex;
  }
  keyAway = !(await holds(artist, pubkey));
  $('key-warn').hidden = !keyAway; // its two ways out: the 12 words, or a new key (asks first)
  if (keyAway) spareWay().catch(() => {});
  return pubkey;
}
// Session 77: where a spare of the key is kept with the artist's passkey (client/takings-seal.js), the passkey is the
// first way back: Bring my key back, the 12 words second, and no new key offered beside them.
let spareDrawn = false;
async function spareWay() {
  if (spareDrawn || !window.PublicKeyCredential || location.hostname.split('.').length < (location.hostname.endsWith('localhost') ? 2 : 3)) return;
  const m = await import('../takings-seal.js');
  const st = await m.sealState(key);
  if (!st.ok || !Object.keys(st.seals || {}).length) return;
  spareDrawn = true;
  $('key-warn-text').textContent = 'This browser forgot your key. Your passkey can bring it back.';
  $('back-open').className = 'btn quiet';
  $('back-open').textContent = 'Use my 12 words';
  $('key-new').hidden = true;
  const go = Object.assign(document.createElement('button'), { type: 'button', className: 'btn primary', textContent: 'Bring my key back' });
  go.onclick = async () => {
    go.disabled = true;
    go.textContent = 'Bringing it back…';
    const r = await m.bringBack(key, health.mint.url, st.seals).catch(() => 'failed');
    if (r === 'back') { keyAway = false; $('key-warn').hidden = true; $('key-status').textContent = 'Your key is back.'; await refresh(); return; }
    go.disabled = false;
    go.textContent = 'Bring my key back';
    $('key-status').textContent = { 'no-prf': 'This browser can’t open your spare: use your 12 words.', wrong: 'That passkey can’t open it.', failed: 'That didn’t work: try again.' }[r] || '';
  };
  $('back-open').before(go);
}
let keyAway = false;
let narrow; // set in keysStart()
const placeKeyWarn = () => (narrow.matches ? $('key-status').before($('key-warn')) : $('recs').before($('key-warn')));
// ---- The 12 words (session 42): the backup of the key above, made with this browser's takings wallet (wallet.js).
// The padlock beside Move: open until the words are written down and two of them checked, then shut. A key brought
// back from typed words is backed up by those words. A stage made before 20 Nov has no words: today's line stays.
// The words never leave this browser; checked once, the browser remembers it (nutpub-takings-checked).
const CHECKED = 'nutpub-takings-checked';
const remember = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const recall = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
// Session 54: the words back the key only if they make it (wordsFor); once checked they're put on record with the gig
// and forgotten here (as Cellar does), so the paper is the only copy.
const wordsNow = async () => wordsFor(state.pubkey && await artist.coco.keyring.getKeyPair(state.pubkey), state.pubkey);
async function backup(pubkey) {
  const pair = pubkey && await artist.coco.keyring.getKeyPair(pubkey);
  if (!pair) return 'away';
  if (wordsFor(pair, pubkey)) return recall(CHECKED) ? 'shut' : 'open';
  if (recall(CHECKED)) return 'brought'; // checked, then forgotten: backed up all the same
  if (pair.derivationIndex == null) return 'brought';
  return 'old';
}
async function settleWords() {
  const w = await wordsNow();
  if (!w) return;
  const { recordWords } = await import('../recover.js');
  if ((await recordWords(w, key)) && recall(CHECKED)) forgetWords();
}
const linkButton = (text, onclick) => Object.assign(document.createElement('button'), { type: 'button', className: 'link', textContent: text, onclick });
async function drawLock() {
  const kind = await backup(state.pubkey);
  const shut = kind === 'shut' || kind === 'brought';
  $('lock-arm').setAttribute('d', kind === 'open' ? 'M8 11V7a4 4 0 0 1 7.6-1.7' : 'M8 11V7a4 4 0 0 1 8 0v4');
  $('lock-body').setAttribute('fill', shut ? '#8cc49a' : 'none'); // session 77: sage when shut, smoke when open; amber is for the next press
  $('lock').querySelector('svg').setAttribute('stroke', shut ? '#8cc49a' : '#bab5a7');
  $('lock').hidden = kind === 'away'; // the key's in another browser: the box says so instead
  const t = $('lock-text');
  if (kind === 'open') t.replaceChildren('Only this browser can open your bitcoin. ', linkButton('Write down your 12 words', showWords), ' to bring it back on another.');
  else if (shut) t.replaceChildren(Object.assign(document.createElement('b'), { textContent: 'Backed up with your 12 words.' }), ' Move it after the gig, or the next day.',
    ...(kind === 'shut' ? [' ', linkButton('Show my words', showWords)] : []));
  else t.replaceChildren('Only this browser can open your bitcoin. Move it after the gig, or the next day.');
}
// Sheet 1, the words; sheet 2, two of them checked (picked at random each time).
let toCheck = [];
async function showWords() {
  const words = ((await wordsNow()) || '').split(' ');
  if (words.length !== 12) return;
  $('words-list').replaceChildren(...words.map((w) => Object.assign(document.createElement('li'), { textContent: w })));
  $('words-sheet').showModal();
}
const forget = () => $('words-list').replaceChildren(); // the words leave the page once the sheet is shut
async function keyLine(id, wallet, pubkey, who, path) { // the bar's card (hidden until the first drink returns)
  const here = await holds(wallet, pubkey);
  $(id).replaceChildren(here ? `This browser holds ${who}'s key.` : `${who}'s key is on another browser.`);
  if (here) return;
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'btn quiet pour-btn';
  b.textContent = 'Make a new key here';
  b.onclick = async () => {
    if (!(await ask({ title: `Make ${who}’s key here?`, text: 'Payments locked to the old key can only be collected where that key is.', yes: 'Make it here' }))) return;
    const { publicKeyHex } = await wallet.coco.keyring.generateKeyPair();
    await api('PUT', path, { pubkey: publicKeyHex });
    await refresh();
  };
  $(id).append(' ', b);
}

// Run by the main file where this code was, so everything happens in the same order as before.
export function keysStart() {
  // Session 62c (Rajesh 25 Nov): on a laptop the box is a card of its own, top right, above Your recordings, so the left
  // column is earnings only; on a phone it stays right under the figure.
  narrow = matchMedia('(max-width: 1000px)');
  placeKeyWarn();
  narrow.addEventListener('change', placeKeyWarn);
  $('key-new').onclick = () => $('key-sheet').showModal();
  $('key-keep').onclick = () => $('key-sheet').close();
  $('key-switch').onclick = async () => {
    $('key-sheet').close();
    const { publicKeyHex } = await artist.coco.keyring.generateKeyPair();
    await api('PUT', '/api/admin/artist-key', { pubkey: publicKeyHex });
    $('key-status').textContent = '';
    await refresh();
  };
  $('words-sheet').addEventListener('close', forget);
  $('words-later').onclick = () => $('words-sheet').close();
  $('words-done').onclick = async () => {
    $('words-sheet').close();
    toCheck = (await import('../words.js')).twoToCheck();
    $('check-a-l').textContent = `Word ${toCheck[0]}`;
    $('check-b-l').textContent = `Word ${toCheck[1]}`;
    $('check-a').value = $('check-b').value = '';
    $('check-err').textContent = '';
    $('check-sheet').showModal();
  };
  $('check-again').onclick = () => { $('check-sheet').close(); showWords(); };
  $('check-form').onsubmit = async (e) => {
    e.preventDefault();
    const words = ((await wordsNow()) || '').split(' ');
    const wrong = toCheck.filter((at, i) => ($(i ? 'check-b' : 'check-a').value.trim().toLowerCase() !== words[at - 1]));
    if (wrong.length === 2) { $('check-err').textContent = `Words ${wrong[0]} and ${wrong[1]} aren't right. Look at your paper again.`; return; }
    if (wrong.length) { $('check-err').textContent = `Word ${wrong[0]} isn't right. Look at your paper again.`; return; }
    remember(CHECKED, '1');
    $('check-sheet').close();
    await settleWords();
    $('key-status').textContent = 'Backed up. Keep the paper somewhere safe: this browser has forgotten them.';
    await drawLock();
  };
  // Sheet 3, on a browser without the key: the typed words find which of their keys is the stage's, and it goes into
  // this browser's keyring as it is (this browser keeps its own seed: two browsers sharing one seed would trip over each
  // other's coins). Then the mint is asked for coins made from the words' seed (collected, never moved): Coco's sweep
  // swaps any it finds into this browser's wallet, so Move takes them too.
  $('back-open').onclick = () => { $('back-err').textContent = ''; $('back-sheet').showModal(); $('back-words').focus(); };
  $('back-cancel').onclick = () => $('back-sheet').close();
  $('back-sheet').addEventListener('close', () => { $('back-words').value = ''; });
  $('back-words').addEventListener('paste', (e) => { // a pasted list (numbered, one a line) shows as one line of words
    const t = e.clipboardData?.getData('text');
    if (!t) return;
    e.preventDefault();
    e.target.value = t.toLowerCase().normalize('NFKD').split(/[^a-z]+/).filter(Boolean).join(' ');
  });
  $('back-words').addEventListener('keydown', (e) => { // Enter brings it back (the words never need a new line)
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('back-form').requestSubmit(); }
  });
  $('back-form').onsubmit = async (e) => {
    e.preventDefault();
    const { checkWords, seedOf, findKey, keyAt } = await import('../words.js');
    const typed = checkWords($('back-words').value);
    if (typed.error) { $('back-err').textContent = typed.error; return; }
    const seed = seedOf(typed.words);
    const at = findKey(seed, state.pubkey);
    if (at < 0) { $('back-err').textContent = 'These words are for a different stage.'; return; }
    await artist.coco.keyring.addKeyPair(keyAt(seed, at).secretKey);
    $('back-sheet').close();
    import('../recover.js').then((m) => m.recordWords(typed.words, key)).catch(() => {}); // a gig with no words on record gets these

    const say = (t) => { $('key-status').textContent = t; };
    say('Your bitcoin is back in this browser. Looking for sats collected before…');
    await refresh();
    const before = await artist.balance();
    const looked = await Promise.race([
      artist.coco.wallet.sweep(health.mint.url, seed, { units: ['sat'] }).then(() => true, () => false),
      new Promise((ok) => setTimeout(() => ok(false), 30000)),
    ]);
    const found = (await artist.balance()) - before;
    say(found > 0 ? `Your bitcoin is back in this browser. Also found ${sats(found)} collected before.`
      : looked ? 'Your bitcoin is back in this browser.' : 'Your bitcoin is back in this browser. The mint didn’t answer about sats collected before.');
    await refresh();
  };
}

export { artistKeyHere, settleWords, drawLock, keyLine, keyAway };
