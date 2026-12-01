// Cellar's 12 words (session 46): the artist's key, made here the first time (as Your takings does, night.js), and
// session 42's padlock and two sheets, so an artist backs the key up while setting up, before any gig. The same browser
// storage as Takings (the nutpub-takings wallet, nutpub-takings-checked), so both pages agree. Bringing the key back
// from typed words stays on Your takings, beside the money. No new encryption: wallet.js and words.js as they are.
// Session 54: the words' recovery key goes on record with the gig (client/recover.js), and once two words are checked
// this browser forgets the words: the paper is then the only copy, so a stolen browser can't win the gig back with them.
// Session 77: the keys have a page of their own, /keys (the same page, data-room="keys"): each passkey with its spare,
// the 12 words, Lost or stolen device. Cellar keeps one line each (#keys-sum) and a link. Both are drawn here.
import { openWallet, wordsFor, forgetWords } from './wallet.js';

const CHECKED = 'nutpub-takings-checked';
const $ = (id) => document.getElementById(id);
const remember = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const recall = (k) => { try { return localStorage.getItem(k); } catch { return null; } };

// The padlock, as on Your takings: open (an arm lifted, no fill) until the words are checked, then shut and filled.
// Session 77: sage when shut, smoke when open; amber is only for the next press.
const LOCK_OK = '#8cc49a', LOCK_OPEN = '#bab5a7';
function padlock(shut) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '26'); svg.setAttribute('height', '26'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  const body = document.createElementNS(ns, 'rect');
  for (const [k, v] of Object.entries({ x: 4, y: 11, width: 16, height: 10, rx: 2, fill: shut ? LOCK_OK : 'none', stroke: shut ? LOCK_OK : LOCK_OPEN, 'stroke-width': 2 })) body.setAttribute(k, v);
  const arm = document.createElementNS(ns, 'path');
  for (const [k, v] of Object.entries({ d: shut ? 'M8 11V7a4 4 0 0 1 8 0v4' : 'M8 11V7a4 4 0 0 1 7.6-1.7', fill: 'none', stroke: shut ? LOCK_OK : LOCK_OPEN, 'stroke-width': 2 })) arm.setAttribute(k, v);
  svg.append(body, arm);
  return svg;
}
const button = (text, cls, onclick) => Object.assign(document.createElement('button'), { type: 'button', className: `btn ${cls}`, textContent: text, onclick });

export async function cellarWords(adminKey) {
  const [health, show] = await Promise.all([fetch('/api/health').then((r) => r.json()), fetch('/api/show').then((r) => r.json())]);
  const artist = await openWallet(health.mint.url, 'nutpub-takings');
  let pubkey = show.artistKey;
  if (!pubkey) { // a new stage: the key every payment locks to, made now, so tickets can sell before Takings is opened
    const { publicKeyHex } = await artist.coco.keyring.generateKeyPair();
    const r = await fetch('/api/admin/artist-key', { method: 'PUT', headers: { 'X-Admin': adminKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ pubkey: publicKeyHex }) });
    if (r.ok) pubkey = publicKeyHex;
  }

  // The spare (session 76, client/takings-seal.js): on an artist's stage only, not thenutpub.com's own.
  const host = location.hostname;
  const onStage = host.split('.').length >= (host.endsWith('localhost') ? 2 : 3);
  const seal = onStage && pubkey && window.PublicKeyCredential ? await import('./takings-seal.js').catch(() => null) : null;
  let st = { ok: false };
  const look = async () => { st = seal ? await seal.sealState(adminKey).catch(() => ({ ok: false })) : { ok: false }; };
  await look();
  const canPrf = seal ? await seal.canAsk() : false;
  let said = ''; // what the last press came to; from the stage's page too, after Sign in with your passkey
  try { said = sessionStorage.getItem('nutpub-key-back') || ''; sessionStorage.removeItem('nutpub-key-back'); } catch {}

  const wordsNow = async () => wordsFor(pubkey && await artist.coco.keyring.getKeyPair(pubkey), pubkey);
  async function backup() {
    const pair = pubkey && await artist.coco.keyring.getKeyPair(pubkey);
    if (!pubkey) return 'none';
    if (!pair) return 'away';
    if (wordsFor(pair, pubkey)) return recall(CHECKED) ? 'shut' : 'open';
    if (recall(CHECKED)) return 'kept'; // checked, then forgotten
    if (pair.derivationIndex == null) return 'brought';
    return 'old';
  }
  // The words' key on record with the gig (once), then, if they're checked, forgotten here. Kept if the gig didn't answer.
  async function settle() {
    const w = await wordsNow();
    if (!w) return;
    const { recordWords } = await import('./recover.js');
    if ((await recordWords(w, adminKey)) && recall(CHECKED)) forgetWords();
  }
  let recovered = false;
  try { recovered = sessionStorage.getItem('nutpub-recovered') === '1'; } catch {}
  const span = (...parts) => { const x = document.createElement('span'); x.append(...parts); return x; };
  const b = (t) => Object.assign(document.createElement('b'), { textContent: t });
  const tick = () => Object.assign(document.createElement('span'), { className: 'ok-tick', textContent: '✓' });
  const kept = () => Object.keys(st.seals || {});
  const BACKED = ['shut', 'kept', 'brought'];

  async function draw(note = '') {
    const kind = await backup();
    const spare = st.ok && kept().length > 0;
    const bring = () => button('Bring my key back', 'primary', bringBack);
    // Keys: the 12 words' line. Session 77: where the key is gone and a spare is kept, the passkey is the one way shown.
    const line = $('words-line');
    if (kind === 'open' && recovered) line.replaceChildren(padlock(false), span(b('Your old words open nothing now.'), ' Write these down: the next payments lock to them.'), button('Write down your 12 words', 'primary', showWords));
    else if (kind === 'open') line.replaceChildren(padlock(false), span(b('Not backed up yet.'), ' Only this browser can open your bitcoin.'), button('Write down your 12 words', 'primary', showWords));
    else if (kind === 'shut') line.replaceChildren(padlock(true), span(b('Backed up with your 12 words.'), note ? ` ${note}` : ''), button('Show my words', 'quiet', showWords));
    else if (kind === 'kept') line.replaceChildren(padlock(true), span(b('Backed up with your 12 words.'), ' This browser has forgotten them: your paper is the only copy.'));
    else if (kind === 'brought') line.replaceChildren(padlock(true), span(b('Backed up with your 12 words.')));
    else if (kind === 'old') line.replaceChildren(padlock(false), span('This stage was made before the 12 words: only this browser can open your bitcoin. Move it after each gig.'));
    else if (kind === 'away' && spare) line.replaceChildren(padlock(false), span(b('This browser forgot your key.'), ' Your passkey can bring it back.'), bring());
    else if (kind === 'away') {
      const a = Object.assign(document.createElement('a'), { className: 'btn quiet', href: '/takings', textContent: 'Your takings →' });
      line.replaceChildren(padlock(false), span('Your key is in another browser. Bring it here with your 12 words on Your takings.'), a);
    } else line.replaceChildren(span('Couldn’t make your key just now. Open Your takings once, or reload this page.'));

    // Cellar: one line each.
    const sum = (id, ...nodes) => { $(id).replaceChildren(...nodes); $(id).hidden = !nodes.length; };
    const passkeys = st.passkeys || [];
    sum('sum-passkey', ...(!st.ok ? [] : passkeys.length ? [tick(), span(b('Passkey:'), ' opens this gig on any device.')] : [span(b('Passkey:'), ' none yet.')]));
    if (kind === 'open') sum('sum-words', span(b('12 words:'), ' not backed up yet.'), button('Write down your 12 words', 'primary', showWords));
    else if (BACKED.includes(kind)) sum('sum-words', tick(), span(b('12 words:'), ' backed up.'));
    else if (kind === 'away' && spare) sum('sum-words', span(b('This browser forgot your key.')), bring());
    else if (kind === 'away') sum('sum-words', span(b('12 words:'), ' your key is in another browser.'));
    else if (kind === 'old') sum('sum-words', span(b('12 words:'), ' this stage was made before them.'));
    else sum('sum-words', span('Couldn’t make your key just now. Reload this page.'));
    const offer = st.ok && passkeys.length && BACKED.includes(kind);
    sum('sum-spare', ...(spare ? [tick(), span(b('Spare:'), ' kept with your passkey.')] : offer && canPrf ? [span(b('Spare:'), ' not kept.')] : []));
    $('keys-sum').dataset.state = BACKED.includes(kind) && (!st.ok || passkeys.length) ? 'kept' : 'not-yet';
    document.dispatchEvent(new Event('nutpub:keys')); // the Judges line: words backed up already means gig 1's step 1 is done

    // Keys: a row per passkey, with its spare. Each keeps its own: a passkey that doesn't sync too.
    const rows = $('passkey-rows');
    let offered = false;
    rows.replaceChildren(...passkeys.map((id) => {
      const about = st.about?.[id] || {};
      const row = Object.assign(document.createElement('div'), { className: 'passkey-row' });
      const name = span(Object.assign(document.createElement('span'), { className: 'pk-name', textContent: about.name || 'The NutPub' }));
      if (about.synced === false) name.append(Object.assign(document.createElement('span'), { className: 'pk-where', textContent: ' · this device only' }));
      row.append(name);
      if (st.seals?.[id]) row.append(Object.assign(document.createElement('span'), { className: 'pk-spare', textContent: '✓ Spare kept' }));
      else if (BACKED.includes(kind) && canPrf) { offered = true; row.append(button('Keep a spare', 'quiet', (e) => keep(e, id))); }
      return row;
    }));
    if (offered) seal.warm(); // a challenge ready, so the sheet opens straight from the press (Safari)
    const tell = {
      back: [tick(), span(b('Your key is back.'))],
      'no-prf': [span('This passkey can’t keep a spare. Your 12 words are your backup.')],
      'browser-no-prf': [span('You’re in. This browser can’t open your spare: your 12 words bring your key back.')],
      'not-yours': [span('That passkey doesn’t open this gig.')],
      wrong: [span('That passkey can’t open it.')],
      failed: [span('That didn’t work: try again.')],
    }[said];
    const sl = $('seal-line');
    if (tell) sl.replaceChildren(...tell);
    else if (offered) sl.replaceChildren(span('A spare lets your passkey bring your money back if this browser forgets it. Anyone who opens your passkey could too.'));
    else if (st.ok && passkeys.length && BACKED.includes(kind) && !canPrf && !kept().length) sl.replaceChildren(span('This browser can’t keep a spare. Your 12 words are your backup.'));
    else sl.replaceChildren();
    sl.hidden = !sl.childNodes.length;
  }
  async function keep(e, id) {
    e.target.disabled = true;
    const r = await seal.keepWithPasskey(adminKey, artist, [id]).catch(() => 'failed');
    said = r === 'kept' || r === 'cancelled' ? '' : r;
    await look();
    await draw();
  }
  async function bringBack(e) {
    e.target.disabled = true;
    e.target.textContent = 'Bringing it back…';
    const r = await seal.bringBack(adminKey, health.mint.url, st.seals).catch(() => 'failed');
    said = r === 'cancelled' ? '' : r;
    await draw();
  }

  // Sheet 1, the words; sheet 2, two of them checked (picked at random each time), as on Your takings.
  let toCheck = [];
  async function showWords() {
    const list = ((await wordsNow()) || '').split(' ');
    if (list.length !== 12) return;
    $('words-list').replaceChildren(...list.map((w) => Object.assign(document.createElement('li'), { textContent: w })));
    $('words-sheet').showModal();
  }
  $('words-sheet').addEventListener('close', () => $('words-list').replaceChildren()); // the words leave the page once the sheet is shut
  $('words-later').onclick = () => $('words-sheet').close();
  $('words-done').onclick = async () => {
    $('words-sheet').close();
    toCheck = (await import('./words.js')).twoToCheck();
    $('check-a-l').textContent = `Word ${toCheck[0]}`;
    $('check-b-l').textContent = `Word ${toCheck[1]}`;
    $('check-a').value = $('check-b').value = '';
    $('check-err').textContent = '';
    $('check-sheet').showModal();
  };
  $('check-again').onclick = () => { $('check-sheet').close(); showWords(); };
  $('check-form').onsubmit = async (e) => {
    e.preventDefault();
    const list = ((await wordsNow()) || '').split(' ');
    const wrong = toCheck.filter((at, i) => ($(i ? 'check-b' : 'check-a').value.trim().toLowerCase() !== list[at - 1]));
    if (wrong.length === 2) { $('check-err').textContent = `Words ${wrong[0]} and ${wrong[1]} aren't right. Look at your paper again.`; return; }
    if (wrong.length) { $('check-err').textContent = `Word ${wrong[0]} isn't right. Look at your paper again.`; return; }
    remember(CHECKED, '1');
    $('check-sheet').close();
    try { sessionStorage.removeItem('nutpub-recovered'); } catch {}
    recovered = false;
    await settle();
    await draw('Keep the paper somewhere safe.'); // the words are backed up now: the spare can be offered
  };
  await settle();
  await draw();
}
