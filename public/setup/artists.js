// Cellar, the NutPub's own (Longy's, on thenutpub.com; session 70): Invite an artist. A link for one person, once, for
// 7 days (server/join.js). The server keeps its SHA-256; this browser keeps the link so it can be copied again until
// it's used. On an artist's stage /api/admin/artists answers 404 and the card stays hidden.
import { ask } from '/js/ask.js';
import { api, $, status } from './main.js';
import { copied } from './media.js';

const LINKS = 'nutpub-artist-links';
const links = () => { try { return JSON.parse(localStorage.getItem(LINKS) || '{}'); } catch { return {}; } };
const keepLink = (id, link) => { const all = links(); if (link) all[id] = link; else delete all[id]; try { localStorage.setItem(LINKS, JSON.stringify(all)); } catch {} };
const untilDay = (ms) => new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/London' });
// The stage's address as this browser would open it: <address>.thenutpub.com (or <address>.localhost:port here).
const stageUrl = (id) => `${location.protocol}//${id}.${location.host}`;
const showCode = (code) => `${code.slice(0, 5)}-${code.slice(5)}`;
// The link carries the code: the row shows it as typed on /join (K7QXM-3PAT2), for a text or a chat in person.
const codeOf = (link) => /#i=([0-9A-Z]{10})$/.exec(link || '')?.[1] || null;

// The code as it's typed at Artists on the home page, in a box of its own with a copy button beside it.
const COPY_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h9"/></svg>';
const TICK_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
function codeBox(name, code) {
  const box = document.createElement('div');
  box.className = 'code-box';
  const text = Object.assign(document.createElement('span'), { className: 'code', textContent: showCode(code) });
  const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'code-copy', innerHTML: COPY_ICON, title: 'Copy the code' });
  btn.setAttribute('aria-label', `Copy ${name}'s code`);
  btn.onclick = async () => {
    try { await navigator.clipboard.writeText(showCode(code)); } catch { getSelection().selectAllChildren(text); return; }
    btn.innerHTML = TICK_ICON; btn.classList.add('done');
    status(`${name}'s code ${showCode(code)} copied: they type it at Artists on the home page.`, 'ok');
    clearTimeout(btn.timer); btn.timer = setTimeout(() => { btn.innerHTML = COPY_ICON; btn.classList.remove('done'); }, 2000);
  };
  box.append(text, btn);
  return box;
}

export async function drawArtists() {
  let out;
  try { out = await api('GET', '/api/admin/artists'); } catch { return; } // an artist's stage: not theirs to see
  const kept = links();
  for (const id of Object.keys(kept)) if (!out.artists.some((a) => String(a.id) === id && !a.stage)) keepLink(id, null); // used or gone
  const el = (tag, props) => Object.assign(document.createElement(tag), props);
  $('artist-rows').replaceChildren(...out.artists.map((a) => {
    const row = el('div', { className: 'crew-row' });
    const link = kept[a.id];
    let what;
    if (a.stage) {
      what = el('span', { className: 'said' });
      what.append('✓ ', Object.assign(el('a', { href: stageUrl(a.stage), textContent: `${a.stage}.${location.host}`, target: '_blank', rel: 'noopener' })), a.real ? ' · real sats' : '');
    } else if (codeOf(link)) what = codeBox(a.name, codeOf(link));
    else what = el('span', { className: 'said wait', textContent: `Invited · until ${untilDay(a.until)}${a.hold ? ` · ${a.hold} kept` : ''} · made on another browser: cancel it and invite again to see the code.` });
    const copy = el('button', { type: 'button', className: 'btn quiet', textContent: 'Copy link', hidden: !!a.stage || !link });
    copy.onclick = async () => { try { await navigator.clipboard.writeText(link); copied(copy); status(`${a.name}'s link copied. Send it however you like: it works once, until ${untilDay(a.until)}.`, 'ok'); } catch { status(link, 'ok'); } };
    const share = el('button', { type: 'button', className: 'btn quiet', textContent: 'Share…', hidden: !!a.stage || !link || !navigator.share });
    share.onclick = () => navigator.share({ title: 'The NutPub', text: 'Your NutPub stage', url: link }).catch(() => {});
    const cancel = el('button', { type: 'button', className: 'btn quiet', textContent: 'Cancel', hidden: !!a.stage });
    cancel.onclick = async () => {
      if (!(await ask({ title: `Cancel ${a.name}’s invite?`, text: 'The link stops working at once.', yes: 'Cancel the invite', no: 'Keep it' }))) return;
      await api('DELETE', `/api/admin/artists/${a.id}`);
      keepLink(a.id, null);
      status(`${a.name}'s invite is cancelled.`, 'ok');
      drawArtists();
    };
    row.append(el('b', { textContent: a.name + (a.real && !a.stage ? ' · real sats' : '') }), what, copy, share, cancel);
    return row;
  }));
  // Session 72: real sats, only once the Worker has a real mint (REAL_MINT_URL); the mint's address beside it.
  $('artist-real-row').hidden = !out.realMint;
  $('artist-real-mint').textContent = out.realMint ? `at ${out.realMint.replace(/^https:\/\//, '')}` : '';
  const full = out.n >= out.max;
  $('artist-make').parentElement.hidden = full;
  $('artist-full').hidden = !full;
  $('artists-card').hidden = false;
}

export function artistsStart() {
  for (const id of ['artist-name', 'artist-hold']) $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('artist-make').click(); } });
  $('artist-make').onclick = async () => {
    const name = $('artist-name').value.trim();
    if (!name) return $('artist-name').focus();
    try {
      const a = await api('POST', '/api/admin/artists', { name, hold: $('artist-hold').value.trim().toLowerCase() || null, real: $('artist-real').checked });
      keepLink(a.id, `${location.origin}/join#i=${a.code}`);
      $('artist-name').value = $('artist-hold').value = '';
      $('artist-real').checked = false;
      status(`${a.name}'s invite is ready${a.real ? ', on real sats' : ''}: send the link, or the code ${showCode(a.code)} to type at Artists on the home page. It works once, until ${untilDay(a.until)}.`, 'ok');
      drawArtists();
    } catch (err) { status(err.detail || `Not made: ${err.message}`, 'bad'); }
  };
}
