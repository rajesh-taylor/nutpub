// Who's on the door? (or01b, the second half; drawn in ap01): me, on my own phone, or somebody else by a link. A link works
// once, for 7 days, and opens the door only (server/crew.js). The server keeps no link, only its SHA-256, so this browser
// keeps each one to copy again until it's used, in the same place as Cellar (public/setup/crew.js).
import { qrSvg } from '../qr.js';
import { typed } from './when.js';

const LINKS = 'nutpub-crew-links';
const links = () => { try { return JSON.parse(localStorage.getItem(LINKS) || '{}'); } catch { return {}; } };
const keepLink = (id, link) => { const all = links(); if (link) all[id] = link; else delete all[id]; try { localStorage.setItem(LINKS, JSON.stringify(all)); } catch {} };
const REENTRY = { none: 'No', stamp: 'Hand stamp', wrist: 'Wristband' };

// Who has it, from /api/admin/crew: { me, on: [joined], asked: [waiting], out: [ran out] }, and whether that's anybody.
export function doorOf(crew) {
  const door = (list) => (list || []).filter((r) => r.role === 'door');
  const here = door(crew?.crew);
  const on = here.filter((r) => r.joined || r.tonight), asked = here.filter((r) => !r.joined && !r.tonight), out = door(crew?.ranOut);
  return { me: !!crew?.me, on, asked, out, any: !!crew?.me || here.length > 0, full: here.length >= (crew?.max?.door || 4) };
}
// The job's line on the page: [what it says, its look]. due: what's said while nobody's been asked.
export function doorSays(d, due) {
  const names = [...(d.me ? ['Yours'] : []), ...d.on.map((r) => r.name)];
  if (names.length) return [`✓ ${names.length > 2 ? `${names.length} phones` : names.join(', ')}`, 'ok'];
  if (d.asked.length) return [d.asked.length > 1 ? `${d.asked.length} links sent` : `${d.asked[0].name} has the link`, ''];
  if (d.out.length) return [`${d.out[0].name}’s link ran out`, 'now'];
  return [due, due === 'Now' || due === 'Today' ? 'now' : ''];
}

export function doorScreens(P) {
  const { ask, el, h1, p, btn, nav, pick, fold, folds, tip, show } = P;
  let crew = null; let who = null; let name = ''; let link = ''; let qr = ''; let timer; let shown = '';
  const state = () => doorOf(crew);
  const load = async () => { const c = await ask('GET', '/api/admin/crew').catch(() => null); if (c?.crew) { crew = c; for (const r of c.crew) if (r.joined) keepLink(r.id); } return state(); };
  const failed = (e) => tip(e.status ? e.message : 'No signal. Press again.');
  const open = () => { clearTimeout(timer); link = ''; who = null; show(state().any || state().out.length ? 'doors' : 'door'); };

  // A new link, or the one already made for them here. One lost with another browser is replaced: it stops working.
  async function invite(to) {
    await load();
    const same = state().asked.find((r) => r.name === to);
    if (same && links()[same.id]) return { row: same, link: links()[same.id] };
    if (same) await ask('DELETE', `/api/admin/crew/${same.id}`);
    const row = await ask('POST', '/api/admin/crew', { role: 'door', name: to });
    const front = `${location.protocol}//${location.host.split('.').slice(1).join('.')}`; // thenutpub.com, from <stage>.thenutpub.com
    keepLink(row.id, `${front}/crew#i=${row.stage}.${row.code}`);
    return { row, link: links()[row.id] || `${front}/crew#i=${row.stage}.${row.code}` };
  }
  // Copied from the press itself: Safari only lets a page copy there, so the clipboard is given the link before it's made.
  async function copyFor(to, b) {
    if (b) b.disabled = true;
    const made = invite(to);
    made.catch(() => {});
    let copied = false;
    try { await navigator.clipboard.write([new ClipboardItem({ 'text/plain': made.then((m) => new Blob([m.link], { type: 'text/plain' })) })]); copied = true; } catch {}
    let got;
    try { got = await made; } catch (e) { if (b) b.disabled = false; return failed(e); }
    if (!copied) try { await navigator.clipboard.writeText(got.link); copied = true; } catch {}
    await load();
    who = got.row; name = ''; link = copied ? '' : got.link;
    show('doors');
    if (copied) tip(`${got.row.name}’s link copied`);
    else getSelection().selectAllChildren(document.querySelector('#ask .url'));
  }
  // My own phone. On a phone it's this one. On a laptop, a code for the phone's camera signs it in there, once (handoff.js).
  async function mine() {
    if (!typed()) { try { await ask('PUT', '/api/admin/crew/me', { on: true }); await load(); who = 'me'; show('doors'); } catch (e) { failed(e); } return; }
    try {
      const { code, ms } = await ask('POST', '/api/admin/handoff', { door: true });
      qr = `data:image/svg+xml,${encodeURIComponent(await qrSvg(`${location.origin}/my-ticket#h=${code}`))}`;
      const until = Date.now() + ms;
      show('door-me');
      shown = qr;
      const look = async () => {
        if (P.view() !== 'door-me' || qr !== shown) return;
        if (!document.hidden && (await load()).me) { who = 'me'; return show('doors'); }
        if (Date.now() > until) { qr = ''; return P.draw(); }
        timer = setTimeout(look, 2000);
      };
      clearTimeout(timer); timer = setTimeout(look, 2000);
    } catch (e) { failed(e); }
  }
  async function takeOff(r) {
    try {
      if (r === 'me') await ask('PUT', '/api/admin/crew/me', { on: false }); else { await ask('DELETE', `/api/admin/crew/${r.id}`); keepLink(r.id); }
      await load();
      open();
      tip(r === 'me' ? 'Your phone is off the door' : `${r.name} is off the door`);
    } catch (e) { failed(e); }
  }

  const chosen = () => P.info().show.door?.reentry || 'none';
  const reentry = () => fold('reentry', 'Going out and back in', () => REENTRY[chosen()], el('div', { className: 'chips' }, ...Object.entries(REENTRY).map(([v, text]) => {
    const b = btn(text, 'chip', async () => { try { await P.save({ reentry: v }); } catch {} P.draw(`[data-pick="reentry:${v}"]`); }, { ariaPressed: String(chosen() === v) });
    b.dataset.pick = `reentry:${v}`;
    return b;
  })));
  const row = (r, says, ...kids) => fold(`door${r.id}`, r.name, () => says, ...kids, btn(`Take ${r.name} off`, 'second small', () => { who = r; show('door-off'); }));
  // What the screen is about: whoever was just asked, or the one who's on.
  function head(d) {
    const all = [...(d.me ? ['me'] : []), ...d.on, ...d.asked, ...d.out];
    const one = who === 'me' ? 'me' : who ? all.find((r) => r.id === who.id) || all[0] : all.length === 1 ? all[0] : null;
    if (one === 'me') return ['Your phone is ready', `On the ${P.event() ? 'day' : 'night'}, press Open the doors, then scan.`];
    if (!one) return ['On the door', ''];
    if (d.asked.includes(one)) return [`${one.name} has the link`, 'It works once, for 7 days. It opens the door, and nothing else of yours.'];
    if (d.out.includes(one)) return [`${one.name}’s link ran out`, 'Nobody opened it in 7 days. Send a new one.'];
    return [`${one.name} is on the door`, 'Their phone opens the door, and nothing else of yours.'];
  }
  const screens = {
    door: () => ['solo', [h1('Who’s on the door?'),
      el('div', { className: 'opts' }, pick('Me', typed() ? 'Your own phone scans the tickets.' : 'This phone scans the tickets.', mine), state().full ? null : pick('Somebody else', 'You send them a link. They use their own phone.', () => { name = ''; show('door-name'); })),
      nav(btn('Back', 'plain', () => (state().any || state().out.length ? open() : P.home())))]],
    'door-me': () => ['solo', [h1('Use your own phone'),
      el('div', { className: 'withqr' }, p('say', 'Point your phone’s camera at this. It signs you in there, once.'), qr ? el('img', { className: 'qr', src: qr, alt: 'A code for your phone’s camera' }) : btn('Show a new code', 'second small', mine)),
      nav(btn('Back', 'plain', () => { clearTimeout(timer); show('door'); }))]],
    'door-name': () => {
      const go = btn('Copy their link', 'next', () => copyFor(name.trim(), go), { disabled: !name.trim() });
      const i = el('input', { type: 'text', autocomplete: 'off', maxLength: 24, placeholder: 'e.g. Sam', value: name });
      i.dataset.first = '1';
      i.addEventListener('input', () => { name = i.value; go.disabled = !name.trim(); });
      i.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (!go.disabled) go.click(); } });
      return ['solo', [h1('Who’s on the door?'), el('label', { className: 'f' }, 'Their name', i), nav(go, btn('Back', 'plain', () => show('door')))]];
    },
    doors: () => {
      const d = state(), [title, say] = head(d);
      const kept = links(), again = who && who !== 'me' && d.out.find((r) => r.id === who.id) || (!d.any && d.out[0]);
      const onward = again ? btn('Copy a new link', 'next', (e) => copyFor(again.name, e.currentTarget)) : btn('Done', 'next', P.home);
      return ['solo', [h1(title), say ? p('say', say) : null, link ? p('hint', 'Copy it from here, and send it to them.') : null, link ? p('url', link) : null,
        folds(d.me && fold('doorme', 'Your phone', () => '✓ Ready', btn('Take it off', 'second small', () => takeOff('me'))),
          ...d.on.map((r) => row(r, '✓ On the door')),
          ...d.asked.map((r) => row(r, 'Not opened yet', btn(kept[r.id] ? 'Copy their link' : 'Make a new link', 'second small', (e) => copyFor(r.name, e.currentTarget)))),
          ...(d.any ? d.out.map((r) => fold(`door${r.id}`, r.name, () => 'Ran out', btn('Copy a new link', 'second small', (e) => copyFor(r.name, e.currentTarget)))) : []),
          d.any && reentry()),
        nav(onward, again ? btn('Back', 'plain', P.home) : null, d.full || again ? null : btn('Somebody else', 'plain', () => show('door')))]];
    },
    'door-off': () => ['solo', [h1(`Take ${who.name} off the door?`), p('say', state().on.some((r) => r.id === who.id) ? 'Their phone stops opening the door.' : 'Their link stops working.'),
      nav(btn('Take them off', 'next', () => takeOff(who)), btn('Back', 'plain', () => show('doors')))]],
  };
  return { screens, load, open, state, ready: () => { who = 'me'; show('doors'); } };
}
