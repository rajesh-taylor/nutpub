// The wallet page: this browser's wallet. Balance, Move to my own wallet (all of it as one note, to Cashu.me or copied) and
// Receive ecash (a note from another wallet, this mint only). A note made and not taken yet is kept in this browser, the same one the
// show page keeps (viewer/moveout.js), so closing the page loses nothing.
// Topping up is on the viewer page, where the sats get spent.
import { getTokenMetadata } from '@cashu/cashu-ts';
import { openWallet } from './wallet.js';
import { oneAtATime } from './paying.js';
import { moveOut, CASHU_ME } from './viewer/moveout.js';
import { KEEPS, NOTE, noteLeft, mintLeft, countLeft, markLeft, walletAt } from './left.js';

const $ = (id) => document.getElementById(id);
const say = (text) => { $('status').textContent = text; };
const plain = (n) => n.toLocaleString('en-GB');

const health = await fetch('/api/health').then((r) => r.json());
// The wallet belongs to the address this page was opened at (localhost and the public address are two wallets).
$('where').textContent = location.host;
// Back to the page that sent us here (an artist's page, once there are several); else the home page.
try { const from = new URL(document.referrer); if (from.origin === location.origin && from.pathname !== location.pathname) $('back').href = from.pathname + from.search; } catch {}

// Watching at home and in the room are two wallets: the page that sent us here says which (?as=home).
const HERE = new URLSearchParams(location.search);
const HOME = HERE.get('as') === 'home';
const KEEP = HOME ? '-home' : '';
const LEFT = HERE.has('left'); // from the next gig's ticket (ty01b, left.js): sats from an earlier night, on the mint they came from
const noteMint = () => { try { return getTokenMetadata(noteLeft(KEEP).token).mint; } catch { return ''; } };
const MINT = (LEFT && (mintLeft(KEEP) || noteMint())) || health.mint.url;
const wallet = await openWallet(MINT, `nutpub${KEEP}`);
const out = moveOut({ wallet, key: NOTE(KEEP), lock: oneAtATime(`nutpub${KEEP}`, 'note') });
// Whose wallet: a fan's, and for which ticket and gig (each ticket keeps its own wallet in this browser).
fetch('/api/show').then((r) => r.json()).then(({ show }) => {
  const small = document.createElement('small');
  small.textContent = ` · ${HOME ? 'watching online' : 'venue ticket'}${show?.artist && !LEFT ? ` · ${show.artist}` : ''}`;
  $('role').append(small);
}).catch(() => {});
// Sats still here, or on their way out in a note nobody has taken yet: those are said too, or they'd look lost.
let asking = 0;
const show = async () => {
  const n = await wallet.balance();
  const note = out.look();
  $('balance').textContent = plain(n || note?.amount || 0);
  $('cashu-me').disabled = !n && !note;
  $('token').value = note?.token || '';
  $('takeout').hidden = !note;
  if (!n && !note && LEFT) markLeft(KEEP, 0, '', MINT);
  clearTimeout(asking);
  if (note) asking = setTimeout(taken, 2500);
};
async function taken() {
  const sats = document.hidden ? 0 : await out.taken(); // said when they're back here to read it
  if (sats) say(`${plain(sats)} sats moved to your own wallet.`);
  show();
}
await show();
const onWay = () => { if (out.note && !$('status').textContent) say(`${plain(out.note.amount)} sats are on their way.`); };
onWay();
out.find().then((n) => n && show().then(onWay)); // one made here that no page kept
wallet.on('proofs:saved', show);
addEventListener('storage', (e) => { if (e.key === NOTE(KEEP)) show(); }); // another tab
$('home').hidden = $('receive').hidden = $('where-note').hidden = $('move').hidden = false;
if (LEFT) { $('receive').hidden = true; $('back').textContent = '← Back'; }
// The other wallet has some too: one press away.
const other = KEEPS.find((k) => k !== KEEP);
const more = noteLeft(other)?.amount || (LEFT && await countLeft(other, mintLeft(other)).catch(() => 0));
if (LEFT && more) {
  $('more-words').textContent = `${plain(more)} sats more, from ${other ? 'watching online' : 'the room'}.`;
  $('more-show').onclick = () => { location.href = walletAt(other); };
  $('more-left').hidden = false;
}
// The night's over (Rajesh 18 Nov): sats only go out now, never in, and there's no set to go back to.
fetch('/api/stage').then((r) => r.json()).then(({ stage }) => {
  if (stage !== 'closed') return;
  $('receive').hidden = $('paste').hidden = true;
  $('back').textContent = '← Back';
}).catch(() => {});
// A judge's stage (Rajesh 20 Nov): one press, Move to my own wallet; the note to copy stays for real fans.
fetch('/api/show').then((r) => r.json()).then(({ judge }) => { if (judge) $('home').hidden = true; }).catch(() => {});
$('receive').addEventListener('click', () => {
  $('paste').hidden = !$('paste').hidden;
  if (!$('paste').hidden) { $('takeout').hidden = true; $('paste-token').focus(); }
});

// Paste ecash: check it's this show's mint first (other mints need real Lightning to move over: not on the test mint).
const same = (a, b) => String(a).replace(/\/+$/, '') === String(b).replace(/\/+$/, '');
$('paste-go').addEventListener('click', async () => {
  const token = $('paste-token').value.trim();
  if (!token) return say('Paste a note first (it starts with cashuA or cashuB).');
  let meta;
  try { meta = getTokenMetadata(token); } catch { return say('That isn’t an ecash note.'); }
  if (!same(meta.mint, MINT)) return say(`That note is from another mint (${meta.mint}). This wallet takes ${health.mint.name} only.`);
  $('paste-go').disabled = true;
  say('Adding it…');
  try {
    const before = await wallet.balance();
    await out.back(token, async () => { await wallet.receive(token); return { sats: 1 }; }); // the one on its way, pasted back, is here again
    $('paste-token').value = '';
    $('paste').hidden = true;
    await show();
    say(`+${(await wallet.balance()) - before} sats added to your wallet.`);
  } catch (e) {
    say(/spent/i.test(e.message) ? 'That note was already used.' : `Couldn’t add it: ${e.message}`);
  }
  $('paste-go').disabled = false;
});

const COPIED = 'Copied. Paste them in any Cashu wallet.';
// The whole wallet as one note (one already out, not yet taken, is the same one again).
async function note() {
  const n = await out.out();
  $('paste').hidden = true;
  await show();
  return n?.token || null;
}
$('home').addEventListener('click', async () => {
  try {
    const token = await note();
    if (!token) return say('Nothing in your wallet to move.');
    say(await navigator.clipboard.writeText(token).then(() => COPIED, () => ''));
  } catch (e) {
    say(`Couldn’t move them: ${e.message}`);
  }
});
// Move to my own wallet (Rajesh 14 Nov: the fan's wallet page as Takings). The tab opens on the tap (a phone blocks one opened
// later), then goes to Cashu.me with the note after the #, so it never reaches Cashu.me's server.
$('cashu-me').addEventListener('click', async () => {
  const tab = window.open('', '_blank');
  try {
    const token = await note();
    if (!token) { tab?.close(); return say('Nothing in your wallet to move.'); }
    const url = `${CASHU_ME}${token}`;
    if (tab) { tab.opener = null; tab.location.href = url; } else location.href = url;
    say('');
  } catch (e) {
    tab?.close();
    say(`Couldn’t move them: ${e.message}`);
  }
});
// Copy: the note to the clipboard; the box shows it too, for copying by hand.
$('copy').addEventListener('click', async () => {
  $('token').hidden = false;
  try { await navigator.clipboard.writeText($('token').value); say(COPIED); }
  catch { $('token').select(); say('Select and copy the note above.'); }
});
