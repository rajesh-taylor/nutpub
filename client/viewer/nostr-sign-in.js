// The gig page's Nostr sign-in for the chat, and a moderator's invite.
import { extension, signIn, signOut, whoAmI, connect, connected, signer } from '../nostr.js';
import { me, MOD, pass, INVITE, show, noInvite } from '../viewer.js';
import { showTab } from './layout.js';
import { $, NOSTR_MOD, say, STAGE_ID, FRONT } from './base.js';
import { nutzapButton } from './tips.js';

let nostrMe = null;
let TOUCH; // set in nostrStart()
let waiting = null; // a Nostr Connect waiting for the fan's app
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
// Session 55b: mods see it too (a passkey mod may sign in with Nostr as well: a purple name and Nutzaps). A Nostr sign-in
// whose npub moderates this gig makes this page a mod's: it reloads as one. Signing out of it makes it a fan's again.
function nostrLine(me) {
  const line = $('nostr-in');
  line.hidden = false;
  line.classList.remove('connecting');
  nostrMe = me?.name ? me : null;
  nutzapButton();
  if (me?.mod && !MOD && top === self) return becomeMod();
  const btn = (text, onclick, className = 'linkish') => el('button', { type: 'button', className, textContent: text, onclick });
  if (me?.name) {
    line.replaceChildren(el('b', { textContent: me.name, title: me.npub || '' }), ' · ',
      btn('Sign out', async () => {
        await signOut(pass).catch(() => {});
        if (MOD?.nostr) { try { localStorage.removeItem(NOSTR_MOD); } catch {} location.reload(); return; }
        nostrLine({});
      }));
    return;
  }
  const b = btn('Nostr Sign In', () => nostrGo(b), 'nostr-btn');
  line.replaceChildren(b);
}
// Nostr Sign In, from the chat's button or a mod's invite (then it says yes to the invite too).
async function nostrGo(b) {
  b.disabled = true;
  const extra = INVITE ? { invite: INVITE } : {};
  // Already signed in through a signer app here (Amber, nsec.app): that app signs the invite's note, no new QR.
  const kept = !window.nostr && connected() ? await signer().catch(() => null) : null;
  if (kept) {
    say('Say yes in your signer app…');
    try { nostrLine(await signIn(pass, kept, extra)); } catch (e) { inviteSaid(e?.message); say(e?.message || 'Nostr sign-in didn’t work.'); }
    b.disabled = false;
    return;
  }
  if (!window.nostr) {
    if (INVITE) { $('mod-invite').hidden = true; showTab('chat'); $('nostr-in').scrollIntoView({ block: 'center', behavior: 'smooth' }); } // the QR is in the chat
    await connectPanel(extra).catch((e) => { inviteSaid(e?.message); say(e?.message || 'Nostr Connect didn’t start.'); nostrLine({}); });
    b.disabled = false;
    return;
  }
  try { nostrLine(await signIn(pass, null, extra)); } catch (e) { inviteSaid(e?.message); say(e?.message || 'Nostr sign-in cancelled.'); }
  b.disabled = false;
}
// This page, as a mod's: once per tab, so a server that disagrees can't keep it reloading. On an artist's stage a mod's
// place is the Mod page (session 55e): Nostr Sign In, from the chat or an invite, lands there.
function becomeMod() {
  try {
    localStorage.setItem(NOSTR_MOD, '1');
    sessionStorage.removeItem('nutpub-mod-invite');
    if (sessionStorage.getItem('nutpub-mod-again')) return;
    sessionStorage.setItem('nutpub-mod-again', '1');
  } catch {}
  if (STAGE_ID) location.assign('/mod'); else location.reload();
}
// Nostr Connect, waiting for the fan's signer app. Words for fans: no "NIP", no "bunker".
async function connectPanel(extra = {}) {
  const line = $('nostr-in');
  const c = await connect(pass, { extra, onAuth: (url) => { if (/^https:\/\//.test(url)) window.open(url, '_blank', 'noopener'); } });
  waiting = c;
  const btn = (text, onclick, className = 'linkish') => el('button', { type: 'button', className, textContent: text, onclick });
  const status = el('span', { className: 'nostr-wait', textContent: 'Waiting for your signer app…' });
  const copy = btn('Copy link', async () => { try { await navigator.clipboard.writeText(c.uri); copy.textContent = 'Copied'; } catch { say('Couldn’t copy.'); } });
  const cancel = btn('Cancel', () => { c.cancel(); waiting = null; nostrLine({}); });
  const open = el('a', { className: 'nostr-btn', href: c.uri, textContent: 'Open my signer app' });
  // Rajesh 12 Nov: a phone's own camera reads the QR but can't use it ("no usable data"), so say where to scan it.
  const parts = [el('span', { className: 'nostr-note', textContent: TOUCH
    ? 'Opens your Nostr signer app (such as Amber) to say yes. Your secret key stays in the app.'
    : 'Open your Nostr signer app (such as Amber or nsec.app) and scan this from inside it, not with the phone’s camera. Your secret key stays in the app.' })];
  const row = el('span', { className: 'nostr-row' }, status, ' ', copy, ' · ', cancel);
  if (!TOUCH) { // a computer: the QR, then the words and the waiting line beside it (Rajesh 13 Nov), not under it
    const { qrSvg } = await import('../qr.js');
    parts.unshift(el('span', { className: 'nostr-qr', innerHTML: await qrSvg(c.uri) }));
    parts.splice(1, 1, el('span', { className: 'nostr-side' }, parts[1], row));
  } else parts.push(open, el('span', { className: 'nostr-wait', textContent: 'Nothing opened? This phone needs a Nostr signer app first, or use Copy link and paste it into one.' }), row);
  line.classList.add('connecting');
  line.classList.toggle('side', !TOUCH);
  line.replaceChildren(...parts);
  try {
    const me = await c.done;
    if (waiting === c) nostrLine(me);
  } catch (e) {
    if (waiting !== c) return; // cancelled
    inviteSaid(e?.message);
    say(e?.message?.includes('closed') ? 'Nostr Connect stopped waiting: try again.' : e?.message || 'Nostr sign-in didn’t work.');
    nostrLine({});
  } finally { if (waiting === c) waiting = null; }
}
// ---- A moderator's invite (session 55b), opened on the gig page: Nostr Sign In says yes here (the invite goes with the
// sign-in, and their npub becomes their mod sign-in); Make your mod passkey goes to thenutpub.com/crew with it.
const inviteSaid = (text) => { if (!$('mod-invite').hidden && text) { $('mi-said').textContent = text; $('mi-said').hidden = false; } };

// Run by the main file where this code was, so everything happens in the same order as before.
export async function nostrStart() {
  // ---- Nostr sign-in for the chat, a purple button in the Live chat header for every fan (not mods: they have their own
  // names). With a Nostr extension (NIP-07) it signs straight in. Without one (phones, mostly), Nostr Connect (NIP-46):
  // a QR for the signer app on a computer, a button that opens it on a phone. Their Nostr name replaces "guest 3f2a"
  // from their next message on.
  TOUCH = matchMedia('(pointer: coarse)').matches;
  if (INVITE && top === self && STAGE_ID) {
    const r = await fetch('/api/mod/invite', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: INVITE }) }).catch(() => null);
    const info = r?.ok ? await r.json() : null;
    const artist = info?.artist || show.artist || 'the artist';
    $('mod-invite').hidden = false;
    if (info) {
      $('mi-chip').textContent = `Invited by ${artist} · ${[info.icon, info.name].filter(Boolean).join(' ')}`;
      $('mi-head').textContent = `Moderate ${artist}’s chat`;
      $('mi-passkey').href = `${FRONT}/crew#i=${STAGE_ID}.${INVITE}`;
      $('mi-nostr').onclick = (e) => nostrGo(e.currentTarget);
      $('mi-later').onclick = () => { // the invite stays good: open the link again to say yes
        noInvite();
        try { sessionStorage.removeItem('nutpub-mod-invite'); } catch {}
        $('mod-invite').hidden = true;
      };
    } else {
      $('mi-later').textContent = 'Close';
      $('mi-later').onclick = () => { $('mod-invite').hidden = true; };
      noInvite();
      try { sessionStorage.removeItem('nutpub-mod-invite'); } catch {}
      $('mi-chip').hidden = $('mi-btns').hidden = $('mi-fine').hidden = true;
      $('mi-head').textContent = 'This invite has gone';
      $('mi-say').textContent = `This invite has been used or has run out: ask ${artist} for a new one.`;
    }
  }
  // Fans: "I'm a mod", quietly under the chat: a passkey mod's way back in (thenutpub.com/crew, then straight back here).
  if (STAGE_ID) $('im-mod-link').href = `${FRONT}/crew#in=${STAGE_ID}`;
  nostrLine({});
  if (connected()) whoAmI(pass).then(nostrLine);
  else extension().then(async (n) => { if (n) nostrLine(await whoAmI(pass)); });
}

export { el, waiting, nostrMe };
