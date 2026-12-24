// The ticket in a passkey (ticketpage.js): Save my ticket, Find my ticket, and a sealed ticket opened again.
import { passkeyName } from '../ticketview.js';
import { seedFor, keepSeed, keepSealed, opens } from '../ticket.js';
import { NO_KEEPER } from '../passkey-plain.js';
import { passkeysWork, makePasskey, checkPasskey, openSealed, keepHandle, warm } from '../passkey.js';
import { $, PREVIEW, say, show, kind, KEEP, pass, setPass, myDoor, door, setDoor } from './base.js';
import { bought } from './bought.js';
import { render } from '../ticketpage.js';

export function keepStart() {
  // ---- Save ticket with a passkey (tp03, Rajesh; the player page's Save ticket): opened on any of the fan's devices with it.
  $('keep').onclick = async () => {
    try {
      const room = kind === 'room';
      const seed = room ? seedFor(pass, KEEP) : null;
      const made = await makePasskey(pass, passkeyName(show, kind), seed, room);
      if (!made) return;
      if (made.again) { $('keep-note').textContent = 'One more press to finish saving.'; return; }
      if (made.sealed) keepSealed(pass, made, seed, KEEP);
      door.passkey = true;
      bought();
    } catch (e) {
      if (e.message === NO_KEEPER) $('keep-note').textContent = 'This phone has no password manager to save it in. Your ticket stays in this browser.';
      else say(e.message);
    }
  };
  // Find my ticket: a passkey made on another device brings its ticket here.
  $('tp-find').onclick = async () => {
    try {
      const t = await checkPasskey();
      if (!t) return;
      const keep = t.kind === 'home' ? '-home' : '';
      try {
        localStorage.setItem(`nutpub-pass${keep}`, t.pass);
        if (t.kind === 'room' && t.sealed) keepSealed(t.pass, t.sealed, t.seed, keep);
        else if (t.kind === 'room' && t.seed) keepSeed(t.pass, t.seed, keep);
        if (t.kind === 'home' && t.seed) keepHandle(t.pass, t.seed);
      } catch { return say('This browser can’t keep the ticket (private window?).'); }
      // This page's kind: the ticket shows here at once, no reload (session 85b); the other kind is its own page.
      if (t.kind === (kind === 'home' ? 'home' : 'room')) { setPass(t.pass); setDoor(await myDoor()); return render(); }
      location.replace(`${location.pathname}${t.kind === 'home' ? '?as=home' : ''}`);
    } catch (e) { say(e.message); }
  };
  // A sealed ticket on a later visit (session 59): its passkey opens it in this tab, then the door QR.
  $('tk-open').onclick = async () => {
    try {
      const seed = await openSealed(door.sealed);
      if (!seed) return;
      opens(pass, seed, KEEP);
      setDoor(await myDoor());
      render();
    } catch (e) { say(e.message); }
  };
  if (passkeysWork() && !PREVIEW) warm();
}
