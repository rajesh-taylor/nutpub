// bt02, Check tickets at the door (wn14a; /practice on a demo stage of gig 'door'). The laptop shows a practice ticket's
// door QR, made as a bought one is: the seed here, only the blinded ticket sent, signed blind by tonight's gig key, then
// unblinded here (no payment: server/door.js). Beside it, the QR that makes the visitor's phone the door phone (the
// demo's DOOR pass, which opens this stage's door only). Show a screenshot freezes a QR from two minutes ago: Try again.
import { ticketFrom, unblind } from '../server/blind.js';
import { stepAt, STEP } from '../server/totp.js';
import { doorLink } from './ticket.js';
import { qrSvg } from './qr.js';
import { frameName, frameRun } from './qframe.js';

const $ = (id) => document.getElementById(id);
const KEEP = `nutpub-practice-${location.hostname.split('.')[0]}`;
const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
const unhex = (s) => Uint8Array.from(String(s).match(/../g) || [], (h) => parseInt(h, 16));
const svgSrc = async (text, level) => `data:image/svg+xml,${encodeURIComponent(await qrSvg(text, { icons: true, level }))}`;

const show = (await fetch('/api/show').then((r) => r.json())).show || {};
frameName($('qf'), String(show.artist || '').toUpperCase());
const { pass, pub } = await fetch('/api/door/practice').then((r) => r.json());
if (!pass) { // not a door demo's stage: nothing to practise on here
  document.querySelectorAll('.two, ol').forEach((s) => { s.hidden = true; });
  document.querySelector('.lede').textContent = 'This practice starts from the home page: Check tickets at the door.';
  await new Promise(() => {});
}
$('phone-qr').src = await svgSrc(`${location.origin}/door.html#k=${pass}`);

// The practice ticket: kept in this browser for an hour, so a reload shows the same one (and the door remembers it's
// in); after that a fresh one, so a practice opened again another day starts with Come in, not Already in.
let kept = null;
try { kept = JSON.parse(localStorage.getItem(KEEP) || 'null'); } catch {}
if (!(Date.now() - kept?.at < 3600_000)) kept = null;
const seed = kept?.seed ? unhex(kept.seed) : crypto.getRandomValues(new Uint8Array(32));
const t = await ticketFrom(seed);
let C = kept?.C;
if (!C || kept.pub !== pub) {
  const out = await fetch('/api/door/practice', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ B_: t.B_ }) }).then((r) => r.json());
  if (!out.sig) { $('ticket-say').textContent = out.detail || 'No practice ticket: start again from the home page.'; throw new Error('no ticket'); }
  C = unblind(t, out.sig, out.pub);
  try { localStorage.setItem(KEEP, JSON.stringify({ seed: hex(seed), C, pub: out.pub, at: Date.now() })); } catch {}
}
const mine = { t, C };

let frozen = null; // Show a screenshot: a step from two minutes ago, held
let drawn = -1;
async function draw() {
  const step = frozen ?? stepAt(Date.now());
  if (step !== drawn) { drawn = step; $('ticket-qr').src = await svgSrc(doorLink(mine, step), 'M'); }
  frameRun($('qf'), frozen != null ? 1 : ((Date.now() / 1000) % STEP) / STEP);
  requestAnimationFrame(draw);
}
draw();
$('old').onclick = () => {
  frozen = frozen == null ? stepAt(Date.now()) - 12 : null;
  $('ticket-side').classList.toggle('old', frozen != null);
  $('old').textContent = frozen != null ? 'Show the ticket' : 'Show a screenshot';
  $('ticket-say').textContent = frozen != null ? 'A screenshot from two minutes ago.' : 'As a fan’s phone shows it. It changes every 10 seconds.';
};
