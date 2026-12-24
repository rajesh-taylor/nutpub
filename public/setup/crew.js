// Cellar and Plan gig: moderators' links, producers' invites and the door link.
import { ask } from '/js/ask.js';
import { site, show, api, $, status, judgeStage } from './main.js';
import { copied, copy } from './media.js';

// ---- Moderators: a private link each. The server keeps only a hash of each key, so the links are kept in this
// browser to show again; on another browser, cancel the link and make a new one.
const MOD_KEYS = 'nutpub-mod-keys';
const modKeys = () => { try { return JSON.parse(localStorage.getItem(MOD_KEYS) || '{}'); } catch { return {}; } };
const keepModKey = (id, k) => { const all = modKeys(); if (k) all[id] = k; else delete all[id]; try { localStorage.setItem(MOD_KEYS, JSON.stringify(all)); } catch {} };
const modLink = (k) => `${site}${show?.page ? `/${show.page}` : ''}?as=home#mod=${k}`;
const iconPicker = (icons, value) => {
  const sel = document.createElement('select');
  sel.append(...icons.map((i) => Object.assign(document.createElement('option'), { value: i, textContent: i, selected: i === value })));
  return sel;
};
let pinShown = null;
// Invites (producers' and, since 55b, mods'): the server keeps their SHA-256; this browser keeps each link so it can be
// copied again until it's used.
const CREW_LINKS = 'nutpub-crew-links';
const crewLinks = () => { try { return JSON.parse(localStorage.getItem(CREW_LINKS) || '{}'); } catch { return {}; } };
const keepCrewLink = (id, link) => { const all = crewLinks(); if (link) all[id] = link; else delete all[id]; try { localStorage.setItem(CREW_LINKS, JSON.stringify(all)); } catch {} };
let frontDoor; // set in crewStart1()
const untilDay = (ms) => new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/London' });
// Session 55b: the rows are every mod (the example gig's scripted one, links made before, mods by invite) and then the
// invites still waiting. crewOn: this is an artist's stage, where moderators come by invite (Longy's own keeps links).
let crewOn = false;
const modInviteLink = (code) => `${location.origin}${show?.page ? `/${show.page}` : ''}?as=home#invite=${code}`; // this gig's own address, as the artist sees it
async function drawMods() {
  const [{ mods: list, icons, pin, max = 3 }, crew] = await Promise.all([api('GET', '/api/admin/mods'), api('GET', '/api/admin/crew').catch(() => null)]);
  crewOn = !!crew;
  const waiting = (crew?.crew || []).filter((m) => m.role === 'mod' && !m.joined);
  const keys = modKeys();
  const links = crewLinks();
  if (pinShown === null || document.activeElement !== $('pin-text')) { $('pin-text').value = pin; pinShown = pin; }
  if (!$('mod-icon').options.length) $('mod-icon').replaceWith(Object.assign(iconPicker(icons, icons[0]), { id: 'mod-icon' }));
  const used = [...list, ...waiting].map((m) => m.icon);
  if (!$('mod-name').value) $('mod-icon').value = icons.find((i) => !used.includes(i)) || icons[0]; // a new icon for each new mod
  const el = (tag, props) => Object.assign(document.createElement(tag), props);
  const drop = (text, sure, path, done, after = () => {}) => { // sure: the sheet's { title, text, yes, no }
    const b = el('button', { type: 'button', className: 'btn quiet', textContent: text });
    b.onclick = async () => {
      if (!(await ask(sure))) return;
      await api('DELETE', path);
      after();
      status(done, 'ok');
      drawMods();
    };
    return b;
  };
  const rows = list.map((m) => {
    const row = el('div', { className: 'mod-row' });
    const icon = iconPicker(icons, m.icon);
    icon.setAttribute('aria-label', `${m.name}'s icon`);
    icon.onchange = async () => { await api('POST', `/api/admin/mods/${m.id}`, { icon: icon.value }); status(`${m.name}'s icon changed.`, 'ok'); };
    const main = el('label', { className: 'mod-main', title: 'The main mod can also change the pinned message' });
    const radio = el('input', { type: 'radio', name: 'mod-main', checked: !!m.main });
    radio.onchange = async () => { await api('POST', `/api/admin/mods/${m.id}`, { main: true }); status(`${m.name} is the main mod.`, 'ok'); drawMods(); };
    main.append(radio, 'Main');
    main.hidden = list.length < 2; // one mod is the main mod anyway
    const name = el('b', { textContent: m.name });
    // By invite: how they sign in, and Remove (their crew row: their passkey or npub stops opening the gig).
    if (m.via === 'passkey' || m.via === 'nostr') {
      row.append(icon, name, el('span', { className: 'said', textContent: m.via === 'nostr' ? '✓ Signs in with Nostr' : '✓ Signs in with a passkey' }), main, el('span'),
        drop('Remove', { title: `Remove ${m.name}?`, text: 'They’re signed out at once and can’t moderate this gig again without a new invite.', yes: 'Remove', no: 'Keep them' }, `/api/admin/crew/${m.crew}`, `${m.name} is removed.`));
      return row;
    }
    // An example gig's mod (Aaron of Essex, setlist.js) has no link: his lines are scripted (Rajesh 19 Nov). A link made
    // before 55b keeps working until it's cancelled.
    const link = el('input', { readOnly: true, value: keys[m.id] ? modLink(keys[m.id]) : m.seed ? `Scripted for this example gig: ${m.name}’s lines come in by themselves.` : 'Made on another browser: cancel it and invite them instead.' });
    link.setAttribute('aria-label', `${m.name}'s moderator link`);
    const copyBtn = el('button', { type: 'button', className: 'btn quiet', textContent: 'Copy', disabled: !keys[m.id] });
    copyBtn.onclick = async () => { try { await navigator.clipboard.writeText(link.value); copied(copyBtn); status(`${m.name}'s link copied. Send it to them privately.`, 'ok'); } catch { link.select(); } };
    const cancel = drop('Cancel', { title: `Cancel ${m.name}’s link?`, text: 'It stops working at once.', yes: 'Cancel the link', no: 'Keep it' }, `/api/admin/mods/${m.id}`, `${m.name}'s link is cancelled.`, () => keepModKey(m.id, null));
    row.append(icon, name, link, main, copyBtn, cancel);
    return row;
  });
  // Invites still waiting: the link (kept in this browser until it's used), Copy, Share…, Cancel.
  for (const m of waiting) {
    const row = el('div', { className: 'mod-row' });
    const link = links[m.id];
    const what = link ? Object.assign(el('input', { readOnly: true, value: link }), { ariaLabel: `${m.name}'s invite` })
      : el('span', { className: 'said wait', textContent: `Invited · until ${untilDay(m.until)} · made on another browser: cancel it and invite again to see the link.` });
    const copyBtn = el('button', { type: 'button', className: 'btn quiet', textContent: 'Copy', hidden: !link });
    copyBtn.onclick = async () => { try { await navigator.clipboard.writeText(link); copied(copyBtn); status(`${m.name}'s invite copied. Send it however you like: it works once, until ${untilDay(m.until)}.`, 'ok'); } catch { what.select?.(); } };
    const share = el('button', { type: 'button', className: 'btn quiet', textContent: 'Share…', hidden: !link || !navigator.share });
    share.onclick = () => navigator.share({ title: 'The NutPub', text: show?.artist ? `Moderate ${show.artist}’s chat on the NutPub` : 'Moderate my chat on the NutPub', url: link }).catch(() => {});
    const cancel = drop('Cancel', { title: `Cancel ${m.name}’s invite?`, text: 'The link stops working at once.', yes: 'Cancel the invite', no: 'Keep it' }, `/api/admin/crew/${m.id}`, `${m.name}'s invite is cancelled.`, () => keepCrewLink(m.id, null));
    row.append(el('span', { className: 'mod-icon-now', textContent: m.icon || '', title: `${m.name}'s icon` }), el('b', { textContent: m.name }), what, share, copyBtn, cancel);
    rows.push(row);
  }
  $('mod-rows').replaceChildren(...rows);
  $('mod-make').textContent = crewOn ? 'Invite a moderator' : '+ Make a link';
  const modsFull = list.length + waiting.length >= max; // at the cap: the add row gives way to a line (session 67)
  $('mod-make').disabled = modsFull;
  $('mod-make').parentElement.hidden = modsFull;
  $('mod-full').hidden = !modsFull;
}
// ---- Producers (session 55): an invite each, a link that works once, for 7 days (thenutpub.com/crew#i=<stage>.<code>).
// The server keeps its SHA-256; this browser keeps the link so it can be copied again until it's used.
// Cellar: Words to keep out and the Nostr mute list (session 55c), saved on their own. The mute list is read from
// public relays by this browser (client/mute.js); the gig checks its signature and keeps the newest.
async function keepOut() {
  const [{ words }, mute] = await Promise.all([api('GET', '/api/admin/chat-words'), api('GET', '/api/admin/mute-list')]);
  $('chat-words').value = words.join('\n');
  muteLine(mute);
}
const many = (n, one, more) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : more}`;
function muteLine(m) {
  $('mute-on').hidden = !m.pubkey;
  $('mute-off').hidden = !!m.pubkey;
  if (!m.pubkey) return;
  const when = m.at ? new Date(m.at * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '';
  const what = [m.people && many(m.people, 'person', 'people'), m.words && many(m.words, 'word', 'words')].filter(Boolean).join(' and ') || 'Nobody';
  $('mute-what').textContent = m.found ? `✓ ${what}, from ${when}. Kept out of your chat.` : `No mute list found for ${m.npub.slice(0, 12)}…${m.npub.slice(-4)} yet.`;
}
const muteSay = (text) => { $('mute-say').textContent = text; };
async function findMute(m) {
  muteSay('Looking on Nostr…');
  const { refreshMuteList } = await import('/js/mute.js');
  const fresh = await refreshMuteList(api, m.pubkey).catch((e) => { muteSay(e.detail || e.message); return undefined; });
  if (fresh === undefined) return;
  muteLine(fresh || m);
  muteSay(fresh ? '' : m.found ? 'No newer list on Nostr.' : '');
}
// Producers and, since wn14a, door helpers: the same rows, each in its own card.
const ROLES = {
  producer: { rows: 'crew-rows', make: 'crew-make', full: 'crew-full', card: 'crew-card', max: 2, share: (a) => (a ? `Produce ${a}’s gigs on the NutPub` : 'Produce my gigs on the NutPub'), becomes: 'your producer', most: 'Two producers at most.' },
  door: { rows: 'door-rows', make: 'door-make', full: 'door-full', card: 'door-card', max: 4, share: (a) => (a ? `Check tickets at ${a}’s door` : 'Check tickets at my door'), becomes: 'a door helper', most: 'Four door helpers at most.' },
};
// Door pass for tonight (wn14e): the QR in the helper's own row, from this page's memory only, until their phone has it.
const passes = new Map(); // crew id → the QR's link
let passLook = null;
async function passQr(row, m) {
  const { qrSvg } = await import('/js/qr.js');
  const box = Object.assign(document.createElement('div'), { className: 'door-pass' });
  const qr = Object.assign(document.createElement('div'), { className: 'door-pass-qr', innerHTML: await qrSvg(passes.get(m.id)) });
  box.append(qr, Object.assign(document.createElement('p'), { className: 'switch-note', textContent: `${m.name} points their phone’s camera here. It works once, for 10 minutes.` }));
  row.append(box);
}
async function drawCrew() {
  const { crew: list, max, gigDay } = await api('GET', '/api/admin/crew');
  for (const id of passes.keys()) if (!list.some((m) => m.id === id && !m.joined)) passes.delete(id); // used, run out or cancelled
  $('door-pass').hidden = $('door-pass-note').hidden = !gigDay;
  clearTimeout(passLook);
  if (passes.size) passLook = setTimeout(() => drawCrew().catch(() => {}), 3000); // until their phone has it
  const links = crewLinks();
  for (const id of Object.keys(links)) if (!list.some((m) => String(m.id) === id && !m.joined)) keepCrewLink(id, null); // used or gone (a mod's invite too)
  for (const role of Object.keys(ROLES)) drawRole(role, list.filter((m) => m.role === role), links, max);
}
function drawRole(role, people, links, max) {
  const R = ROLES[role];
  const el = (tag, props) => Object.assign(document.createElement(tag), props);
  $(R.rows).replaceChildren(...people.map((m) => {
    const row = el('div', { className: 'crew-row' });
    const link = links[m.id];
    const pass = !!m.tonight;
    const what = pass ? el('span', { className: `said${m.joined ? '' : ' wait'}`, textContent: m.joined ? '✓ Door pass, until 6am' : passes.has(m.id) ? 'Door pass, waiting for their phone' : 'Door pass, its QR was on another page: cancel it and make a new one' })
      : m.joined ? el('span', { className: 'said', textContent: '✓ Signs in with a passkey' })
      : link ? Object.assign(el('input', { readOnly: true, value: link }), { ariaLabel: `${m.name}'s invite` })
        : el('span', { className: 'said wait', textContent: `Invited · until ${untilDay(m.until)} · made on another browser: cancel it and invite again to see the link.` });
    const copy = el('button', { type: 'button', className: 'btn quiet', textContent: 'Copy', hidden: m.joined || !link });
    copy.onclick = async () => { try { await navigator.clipboard.writeText(link); copied(copy); status(`${m.name}'s invite copied. Send it however you like: it works once, until ${untilDay(m.until)}.`, 'ok'); } catch { what.select?.(); } };
    const share = el('button', { type: 'button', className: 'btn quiet', textContent: 'Share…', hidden: m.joined || !link || !navigator.share });
    share.onclick = () => navigator.share({ title: 'The NutPub', text: R.share(show?.artist), url: link }).catch(() => {});
    const drop = el('button', { type: 'button', className: 'btn quiet', textContent: !m.joined ? 'Cancel' : pass ? 'End' : 'Remove' });
    drop.onclick = async () => {
      if (!(await ask(pass && m.joined ? { title: `End ${m.name}’s door pass?`, text: 'That phone stops at once. Tickets it let in before now still count.', yes: 'End it', no: 'Keep it' } : pass ? { title: `Cancel ${m.name}’s door pass?`, text: 'The QR stops working at once.', yes: 'Cancel it', no: 'Keep it' } : m.joined ? { title: `Remove ${m.name}?`, text: role === 'door' ? 'Their passkey stops opening the door at once.' : 'They’re signed out at once and their passkey stops opening this gig.', yes: 'Remove', no: 'Keep them' } : { title: `Cancel ${m.name}’s invite?`, text: 'The link stops working at once.', yes: 'Cancel the invite', no: 'Keep it' }))) return;
      await api('DELETE', `/api/admin/crew/${m.id}`);
      keepCrewLink(m.id, null);
      status(pass ? `${m.name}’s door pass is ${m.joined ? 'ended' : 'cancelled'}.` : m.joined ? `${m.name} is removed.` : `${m.name}'s invite is cancelled.`, 'ok');
      drawCrew();
    };
    row.append(el('b', { textContent: m.name }), what, copy, share, drop);
    if (passes.has(m.id)) passQr(row, m).catch(() => {});
    return row;
  }));
  const full = people.length >= (max?.[role] || R.max); // at the cap: the add row gives way to a line (session 67)
  $(R.make).disabled = full;
  $(R.make).parentElement.hidden = full;
  $(R.full).hidden = !full;
  if (role === 'door' && full) $('door-pass-note').hidden = true;
  $(R.card).hidden = false;
}
// The door and bar passes moved to Show Time's Door and bar tab in session 85c (client/barstrip.js).
// The pinned message: saved on its own as you type, like the rest of the page.
let pinTimer = null;

// Said right under the box and its buttons: the page's own status line is off the screen here (Rajesh's door run, 22 Dec;
// a Door pass that couldn't be made looked like nothing at all, 24 Dec). It goes on the next letter typed or the next press.
function under(input, text) {
  const row = input.closest('.mod-add');
  if (row.nextElementSibling?.matches('.row-say')) row.nextElementSibling.remove();
  if (!text) return;
  const say = Object.assign(document.createElement('p'), { className: 'switch-note row-say', textContent: text });
  say.setAttribute('role', 'status');
  row.after(say);
  input.addEventListener('input', () => say.remove(), { once: true });
}
const nameFirst = (input) => { under(input, 'Type their name first.'); input.focus(); };
// An invite or a pass asked for: what's made, or why not, under the button. An answer with no code in it is no answer.
async function make(input, path, body, most) {
  under(input);
  try {
    const m = await api('POST', path, body);
    if (!m.id || !(m.code || m.key)) throw new Error('no code');
    return m;
  } catch (err) {
    under(input, err.message === 'too_many' ? most : `Not made. ${err.detail || 'Reload this page and try again.'}`);
    return null;
  }
}

// Run by the main file where this code was, so everything happens in the same order as before.
export function crewStart1() {
  frontDoor = `${location.protocol}//${location.host.split('.').slice(1).join('.')}`; // thenutpub.com, from <id>.thenutpub.com
  $('chat-words-save').onclick = async () => {
    try {
      const { words } = await api('PUT', '/api/admin/chat-words', { words: $('chat-words').value });
      $('chat-words').value = words.join('\n');
      $('chat-words-say').textContent = `✓ Saved: ${many(words.length, 'word', 'words')}.`;
    } catch (e) { $('chat-words-say').textContent = e.detail || 'Not saved: try again.'; }
  };
  $('chat-words').addEventListener('input', () => { $('chat-words-say').textContent = 'Not saved yet.'; }); // the ✓ stays until the next change (Rajesh 23 Nov)
  $('mute-use').onclick = async () => {
    try { const m = await api('PUT', '/api/admin/mute-list', { npub: $('mute-npub').value }); muteLine(m); await findMute(m); } catch (e) { muteSay(e.detail || e.message); }
  };
  $('mute-refresh').onclick = async () => { try { await findMute(await api('GET', '/api/admin/mute-list')); } catch (e) { muteSay(e.detail || e.message); } };
  $('mute-stop').onclick = async () => { await api('DELETE', '/api/admin/mute-list').catch(() => {}); $('mute-npub').value = ''; muteLine({}); muteSay('Your Nostr mute list no longer applies here.'); };
  for (const [role, nameId] of [['producer', 'crew-name'], ['door', 'door-name']]) {
    const R = ROLES[role];
    $(nameId).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $(R.make).click(); } });
    $(R.make).onclick = async () => {
      const name = $(nameId).value.trim();
      if (!name) return nameFirst($(nameId));
      const m = await make($(nameId), '/api/admin/crew', { role, name }, R.most);
      if (!m) return;
      keepCrewLink(m.id, `${frontDoor}/crew#i=${m.stage}.${m.code}`);
      $(nameId).value = '';
      status(`${m.name}'s invite is ready: copy it and send it however you like. It works once, until ${untilDay(m.until)}. Whoever opens it first becomes ${R.becomes}.`, 'ok');
      drawCrew().catch(() => {});
    };
  }
  $('door-pass').onclick = async () => {
    const name = $('door-name').value.trim();
    if (!name) return nameFirst($('door-name'));
    const m = await make($('door-name'), '/api/admin/crew/pass', { name }, ROLES.door.most);
    if (!m) return;
    passes.set(m.id, `${location.origin}/door.html#p=${m.code}`);
    $('door-name').value = '';
    drawCrew().catch(() => {});
  };
  // Scan at the door needs the venue's yes: turning it on asks first (a click that's cancelled leaves it off, unsaved).
  $('door-on').addEventListener('click', async (e) => {
    if (!$('door-on').checked || judgeStage) return;
    e.preventDefault(); // off until the venue's yes (the sheet can't hold the click, as confirm did)
    if (!(await ask({ title: 'Has the venue agreed?', text: 'Each venue ticket gets a QR on the gig day, and whoever is on the door scans it once with a phone.', yes: 'Yes, scan at the door', no: 'Not yet' }))) return;
    $('door-on').checked = true;
    for (const t of ['input', 'change']) $('door-on').dispatchEvent(new Event(t, { bubbles: true }));
  });
}

// Run by the main file where this code was, so everything happens in the same order as before.
export function crewStart2() {
  $('pin-text').addEventListener('input', () => {
    clearTimeout(pinTimer);
    status('Saving…', 'todo');
    pinTimer = setTimeout(async () => {
      try { pinShown = (await api('PUT', '/api/admin/pin', { text: $('pin-text').value })).pin; status('Pinned message saved.', 'ok'); }
      catch (err) { status(`Not saved: ${err.message}`, 'bad'); }
    }, 700);
  });
  // Inside the gig's own form (which saves as you type), so it's a button, not a form of its own.
  $('mod-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('mod-make').click(); } });
  $('mod-make').onclick = async () => {
    const name = $('mod-name').value.trim();
    if (!name) return $('mod-name').focus();
    try {
      if (crewOn) { // an artist's stage (session 55b): an invite that opens the gig page, once, for 7 days
        const m = await api('POST', '/api/admin/crew', { role: 'mod', name, icon: $('mod-icon').value });
        keepCrewLink(m.id, modInviteLink(m.code));
        $('mod-name').value = '';
        status(`${m.name}'s invite is ready: copy it and send it however you like. It works once, until ${untilDay(m.until)}. Whoever opens it first becomes your moderator.`, 'ok');
      } else {
        const m = await api('POST', '/api/admin/mods', { name, icon: $('mod-icon').value });
        keepModKey(m.id, m.key);
        $('mod-name').value = '';
        status(`${m.name}'s link is ready: copy it and send it to them privately.`, 'ok');
      }
      drawMods();
    } catch (err) { status(err.message === 'too_many' ? '3 moderators at most: one main mod and two helpers.' : `Not made: ${err.message}`, 'bad'); }
  };
}

export { drawMods, drawCrew, keepOut };
