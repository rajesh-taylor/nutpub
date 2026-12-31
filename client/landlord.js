// thenutpub.com/landlord (np01, server/landlord.js): the NutPub's own sign-in, and every gig in one list. The first passkey is made with
// the code Rajesh set himself; after that a passkey alone. Every one is asked to be unlocked, not only touched. The sign-in is kept for
// this tab, twelve hours at most. A press on a gig opens its own show page with three tools on it (viewer/house.js).
import { b64u, unb64u, warm, take, cancelled, passkeysWork } from './passkey.js';
import { keptIn } from './house-words.js';
import { plain } from './passkey-plain.js';
import { dayShort } from './ticketview.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const KEPT = 'nutpub-landlord';
const NAME = 'The NutPub · every gig'; // what the password manager lists it as
let me = null; // { token, until }
try { me = JSON.parse(sessionStorage.getItem(KEPT)); } catch {}
const keep = (x) => { me = x; try { if (x) sessionStorage.setItem(KEPT, JSON.stringify(x)); else sessionStorage.removeItem(KEPT); } catch {} };
const said = (id, text = '', ok = false) => { $(id).textContent = text; $(id).classList.toggle('ok', ok); };

// Asked of the server: its answer. A no is thrown, with its code. A sign-in that has ended goes back to Sign in.
async function ask(method, path, data) {
  let r;
  try {
    r = await fetch(`/api/landlord${path}`, { method, headers: { ...(me ? { 'X-Landlord': me.token } : {}), ...(data ? { 'Content-Type': 'application/json' } : {}) }, ...(data ? { body: JSON.stringify(data) } : {}) });
  } catch { throw new Error('No signal. Press again.'); }
  const out = await r.json().catch(() => ({}));
  if (r.ok) return out;
  if (out.error === 'signed_out' && me) { keep(null); show(); said('in-said', 'Sign in again.'); }
  throw Object.assign(new Error(out.error === 'passkey' || !out.detail ? 'That didn’t work. Press again.' : out.detail), { code: out.error });
}
// One press at a time, and why not said beside it.
const press = (button, line, job) => async (e) => {
  e?.preventDefault(); said(line); button.disabled = true;
  try { await job(); } catch (err) { said(line, err.message || 'That didn’t work. Press again.'); }
  button.disabled = false; warm();
};

// ---- Passkeys.
let ids = []; // the ones it knows
const known = () => ids.map((id) => ({ type: 'public-key', id: unb64u(id) }));
async function make(kind) {
  const challenge = await take(); const r_ = kind === 'key';
  let cred;
  try {
    cred = await navigator.credentials.create({ publicKey: {
      rp: { name: 'The NutPub', id: location.hostname }, user: { id: crypto.getRandomValues(new Uint8Array(32)), name: NAME, displayName: NAME },
      challenge: unb64u(challenge), pubKeyCredParams: [-7, -8, -257].map((alg) => ({ type: 'public-key', alg })), excludeCredentials: known(),
      ...(r_ ? { hints: ['security-key'] } : {}),
      authenticatorSelection: { residentKey: r_ ? 'discouraged' : 'required', requireResidentKey: !r_, userVerification: 'required', ...(r_ ? { authenticatorAttachment: 'cross-platform' } : {}) },
      attestation: 'none', timeout: 120000 } });
  } catch (e) {
    if (e?.name === 'InvalidStateError') throw new Error('That one is here already.');
    if (cancelled(e)) return null;
    throw plain(e);
  }
  const r = cred.response;
  return { challenge, id: cred.id, kind, name: keptIn(r.getAuthenticatorData()) || `${r_ ? 'Security key' : 'Passkey'} ${ids.length + 1}`, alg: r.getPublicKeyAlgorithm(), publicKey: b64u(r.getPublicKey()), clientDataJSON: b64u(r.clientDataJSON), authenticatorData: b64u(r.getAuthenticatorData()) };
}
async function signIn() {
  const challenge = await take();
  let cred;
  try { cred = await navigator.credentials.get({ publicKey: { challenge: unb64u(challenge), rpId: location.hostname, allowCredentials: known(), userVerification: 'required', timeout: 120000 } }); } catch (e) { if (cancelled(e)) return false; throw plain(e); }
  const r = cred.response;
  keep(await ask('POST', '/in', { challenge, id: cred.id, clientDataJSON: b64u(r.clientDataJSON), authenticatorData: b64u(r.authenticatorData), signature: b64u(r.signature) }));
  return true;
}
$('go').onclick = press($('go'), 'in-said', async () => { if (await signIn()) show(); });
let right = ''; // the code, once it's known to be good: the next press opens the sheet with nothing to wait for
$('first').onsubmit = press($('make'), 'first-said', async () => {
  const code = $('code').value.trim();
  if (!code) return;
  // Looked at first, so a wrong code never leaves a passkey behind. Safari may want a press of its own after that: it says so.
  if (code !== right) { await ask('POST', '/code', { code }); right = code; }
  const cred = await make('passkey');
  if (!cred) { said('first-said', 'Press Make my passkey again.'); return; }
  keep(await ask('POST', '/first', { ...cred, code }));
  $('code').value = right = ''; ids = [cred.id]; show();
});
const lost = (on) => { $('in').hidden = on; $('first').hidden = !on; $('have').hidden = !ids.length; $('first-head').textContent = ids.length ? 'Start again' : 'Your passkey';
  $('first-say').textContent = ids.length ? 'Set a new code first. It removes every passkey you had here.' : 'Keep it in Proton Pass, for this and nothing else.'; };
$('lost').onclick = () => lost(true); $('have').onclick = () => lost(false);
$('out').onclick = press($('out'), 'said', async () => { await ask('DELETE', '/in'); keep(null); show(); });

// ---- The list.
let gigs = []; let timer = 0;
// What's in the search box: a gig's link (its stage), or part of a name. Exported for the tests.
export function wanted(text, host) {
  const t = text.trim().toLowerCase();
  if (!t) return () => true;
  const m = t.match(/^(?:https?:\/\/)?([a-z0-9.:-]+)(?:[/?#]|$)/), at = m?.[1] || '';
  if (at === host) return (g) => g.stage === '';
  if (at.endsWith(`.${host}`)) { const stage = at.slice(0, -host.length - 1); return (g) => g.stage === stage; }
  return (g) => `${g.artist || ''} ${g.venue || ''} ${g.stage}`.toLowerCase().includes(t);
}
const row = (g) => {
  const go = el('button', { type: 'button', className: 'btn', textContent: 'Open', ariaLabel: `Open ${g.artist || g.stage}` });
  go.onclick = press(go, 'said', async () => { location.href = (await ask('POST', '/open', { stage: g.stage })).url; });
  const chips = [g.stopped && ['Stopped', 'off'], g.stream && ['Stream on'], g.chat && ['Chat on']].filter(Boolean).map(([textContent, className = '']) => el('em', { textContent, className }));
  return el('li', {}, el('span', {}, el('b', { textContent: g.artist || (g.away ? 'No answer' : 'No name yet') }), el('i', { textContent: [g.venue, g.date && dayShort(g.date), g.stage || 'thenutpub.com'].filter(Boolean).join(' · ') }), ...(chips.length ? [el('div', {}, ...chips)] : [])), ...(g.away ? [] : [go]));
};
// Practice gigs, folded: their film plays round the clock, and there are dozens. One somebody is really streaming on is on now, with the rest.
let unfolded = false;
const up = (g) => g.on && (!g.practice || g.live);
const fold = (list) => {
  const head = el('summary', { textContent: `Practice · ${list.length}` });
  const d = el('details', { open: unfolded || !!$('find').value.trim() }, head, el('ul', {}, ...list.map(row)));
  head.onclick = () => { unfolded = !d.open; };
  return d;
};
function draw() {
  const found = gigs.filter(wanted($('find').value, location.host));
  const parts = [['On now', up], ['Stopped', (g) => !up(g) && g.stopped], ['The rest', (g) => !up(g) && !g.stopped && !g.practice]];
  const practice = found.filter((g) => !up(g) && !g.stopped && g.practice);
  $('gigs').replaceChildren(...parts.flatMap(([name, is]) => { const list = found.filter(is); return list.length ? [el('h2', { textContent: name }), el('ul', {}, ...list.map(row))] : []; }), ...(practice.length ? [fold(practice)] : []), ...(found.length ? [] : [el('p', { textContent: gigs.length ? 'No gig by that name.' : 'Getting the gigs…' })]));
}
async function load() {
  clearTimeout(timer);
  if (!me) return;
  if (!document.hidden) try { ({ gigs } = await ask('GET', '/gigs')); draw(); if ($('said').textContent === 'No signal.') said('said'); } catch (e) { if (me) said('said', 'No signal.'); }
  timer = setTimeout(load, 60_000);
}
$('find').oninput = draw;
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
addEventListener('pageshow', (e) => { if (e.persisted) load(); }); // back from a gig

// ---- What you've done, and your passkeys.
const when = (at) => new Date(at).toLocaleString('en-GB', { timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
$('log').ontoggle = async () => {
  if (!$('log').open) return;
  try { const { log } = await ask('GET', '/log'); $('log-list').replaceChildren(...(log.length ? log.map((x) => el('li', {}, el('span', {}, el('b', { textContent: x.what }), el('i', { textContent: [x.gig, when(x.at)].filter(Boolean).join(' · ') })))) : [el('li', { textContent: 'Nothing yet.' })])); } catch (e) { said('said', e.message); }
};
// Added and removed only just after a passkey was used. Later than that there's one button, which says so before any sheet opens: the sheet
// to sign in and the sheet to save a new one look alike (Rajesh, 31 Dec).
let stale = 0;
const kindOf = (k) => (k.kind === 'key' ? 'Security key' : 'Passkey');
async function keys() {
  const out = await ask('GET', '/keys'); const left = out.freshUntil - 20_000 - Date.now(), fresh = left > 0;
  ids = out.keys.map((k) => k.id);
  clearTimeout(stale); if (fresh) stale = setTimeout(() => keys().catch(() => {}), left + 200);
  $('adds').hidden = !fresh; $('again').hidden = fresh;
  $('until').textContent = `Signed in until ${new Date(out.until).toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: 'numeric', minute: '2-digit', hour12: true })}.`;
  // Where it's kept, if that's known; if not, its kind, and a number once there are two.
  const named = (k) => { if (k.name && !/^(Passkey|Security key) \d+$/.test(k.name)) return k.name; const like = out.keys.filter((x) => x.kind === k.kind); return `${kindOf(k)}${like.length > 1 ? ` ${like.indexOf(k) + 1}` : ''}`; };
  $('key-list').replaceChildren(...out.keys.map((k) => {
    const off = el('button', { type: 'button', className: 'btn', textContent: 'Remove', ariaLabel: `Remove ${named(k)}` });
    let sure = false;
    off.onclick = press(off, 'keys-said', async () => {
      if (!sure) { sure = true; off.textContent = 'Remove it?'; setTimeout(() => { sure = false; off.textContent = 'Remove'; }, 5000); return; }
      await ask('DELETE', `/keys/${k.id}`); await keys();
    });
    return el('li', {}, el('span', {}, el('b', { textContent: named(k) }), el('i', { textContent: [k.mine && 'This one', k.used ? `Used ${when(k.used)}` : `Added ${when(k.created)}`].filter(Boolean).join(' · ') })), ...(out.keys.length > 1 && fresh ? [off] : []));
  }));
}
$('keys').ontoggle = () => { if ($('keys').open) keys().catch((e) => said('keys-said', e.message)); };
$('use').onclick = press($('use'), 'keys-said', async () => { if (await signIn()) await keys(); });
const add = (button, kind) => press(button, 'keys-said', async () => {
  const cred = await make(kind);
  if (!cred) return;
  try { await ask('POST', '/keys', cred); } finally { await keys(); }
  said('keys-said', 'Added. Sign out, then sign in with it once.', true);
});
$('add-passkey').onclick = add($('add-passkey'), 'passkey'); $('add-key').onclick = add($('add-key'), 'key');

// ---- Which of the three this is.
function show() {
  $('all').hidden = $('me').hidden = !me; $('in').hidden = !!me || !ids.length; $('first').hidden = !!me || !!ids.length;
  if (me) { draw(); load(); keys().catch(() => {}); } else { clearTimeout(timer); clearTimeout(stale); unfolded = false; gigs = []; $('gigs').replaceChildren(); $('log').open = $('keys').open = false; }
}
if (me && !(me.until > Date.now())) keep(null);
if (!passkeysWork()) { $('in').hidden = false; $('go').hidden = $('lost').hidden = true; said('in-said', 'This browser can’t use passkeys. Open it in Safari, Chrome or Firefox.'); } else {
  warm(); // a challenge ahead: Safari wants the sheet straight from the press
  try { ids = (await ask('GET', '')).keys; } catch (e) { ids = ['x']; said('in-said', e.message); }
  show();
}
