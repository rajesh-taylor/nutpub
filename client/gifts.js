// Tips for the chat (session as01c; drawn in as01): the bar that sets them aside and leaves them, the same on Plan gig, Show Time and
// the Mod page. Set aside by the artist only, paid from their wallet in this browser (asides.js); left by the artist, a producer or
// the main mod. The numbers are the server's (server/gifts.js): this only draws them and presses. Looks: public/gifts.css.
import { GIFT, LEAST_LEFT, MOST_LEFT, MOST_ASIDE } from './gift-words.js';
import { nut, pick } from './badges.js';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null)); return e; };
const n = (x) => Math.round(x).toLocaleString('en-GB');
const COLOUR = '#a52f1d'; // a gig with no picture to take one from
const linkish = (textContent, onclick) => el('button', { type: 'button', className: 'linkish', textContent, onclick });

// artist: this is the artist's own page, so they can set some aside. plan: Plan gig, where they're only set aside and taken back.
// eye: the gig's colour. gbp(): the bitcoin price, for the pounds. leave(n), back(): the server's answer, { aside, left, of, on, over }.
// asides(): the artist's wallet part, opened only when it's needed.
export function giver({ artist = false, plan = false, eye = '', gbp = () => null, leave, back, asides = null }) {
  let is = null; let count = 10; let card = null; let going = null; let busy = false; let why = ''; let whyTimer = 0; let drawn = '';
  const box = el('div', { className: 'gv-box' });
  box.style.setProperty('--gig', eye || COLOUR);
  const said = el('p', { className: 'gv-why', role: 'status' });
  const on = () => (artist ? 'you' : is.on);
  const words = (big, small) => el('span', { className: 'ft-words' }, el('b', { textContent: big }), el('small', { textContent: small }));
  const money = (tips) => { const g = gbp(); return `${n(tips * GIFT)} sats${g ? ` · £${((tips * GIFT * g) / 1e8).toFixed(2)}` : ''}`; };
  const room = () => Math.floor((MOST_ASIDE - is.aside) / 10) * 10; // how many more can be set aside, in tens
  const top = () => Math.min(MOST_LEFT, Math.floor(is.aside / LEAST_LEFT) * LEAST_LEFT);
  const say = (text) => { why = text; clearTimeout(whyTimer); whyTimer = setTimeout(() => { why = ''; draw(); }, 6000); draw(); };
  const doing = async (job) => { if (busy) return; busy = true; draw(); try { set(await job()); } catch (e) { say(e.detail || (e.status ? e.message : 'No signal. Press again.')); } finally { busy = false; draw(); } };
  const more = (text) => (artist && room() ? linkish(text, open) : null);

  function parts() {
    if (going) return [el('div', { className: 'ft gv' }, words(`${going.done} of ${going.of} set aside`, going.off ? 'No signal. Trying again…' : 'Keep this page open'))];
    if (is.over && !plan) { // End night: nobody can take one now, and none are left or set aside
      const back = artist ? is.left + is.aside : 0;
      return back ? [el('div', { className: 'ft gv' }, words(`${back} tip${back === 1 ? '' : 's'} back`, 'Yours again, in Takings'))] : [];
    }
    if (is.left && !plan) {
      return [el('div', { className: 'ft gv going' }, words(`${is.left} left`, `${GIFT} sats each, on ${on()}`), el('span', { className: 'gv-nuts', role: 'img', ariaLabel: `${is.left} of ${is.of} left` },
        ...Array.from({ length: is.of }, (_, i) => { const p = nut('var(--gig)'); if (i >= is.left) p.classList.add('gone'); return p; })))];
    }
    if (!is.aside || (!plan && !top())) {
      if (!artist) return [];
      return [el('div', { className: 'ft gv' }, words('Tips for the chat', plan ? 'Leave some, and fans tip you with them' : `${GIFT} sats each, on you`), el('button', { type: 'button', className: 'gv-set', textContent: 'Set some aside', onclick: open }))];
    }
    if (plan) {
      return [el('div', { className: 'ft gv' }, words(`${is.aside} tips set aside`, money(is.aside)), room() ? el('button', { type: 'button', className: 'gv-set', textContent: 'Add more', onclick: open }) : null),
        el('p', { className: 'gv-under' }, 'Leave them in the chat from Show Time. ', linkish('Take them back', () => doing(back)))];
    }
    count = Math.max(LEAST_LEFT, Math.min(count, top()));
    const step = (textContent, ariaLabel, by, disabled) => { const b = el('button', { type: 'button', textContent, ariaLabel, disabled: disabled || busy, onclick: () => { count += by; draw(ariaLabel); } }); return b; };
    return [el('div', { className: 'ft gv' }, words(`${count} tips`, `${GIFT} sats each, on ${on()}`),
      el('span', { className: 'gv-step' }, step('−', 'Fewer', -LEAST_LEFT, count <= LEAST_LEFT), step('+', 'More', LEAST_LEFT, count >= top())),
      el('button', { type: 'button', className: 'nut-tip', disabled: busy, onclick: () => doing(() => leave(count)) }, nut('currentColor'), 'Leave')),
    el('p', { className: 'gv-under' }, `${is.aside} set aside`, ...(more('Add more') ? [' · ', more('Add more')] : []))];
  }
  function draw(focus = '') {
    if (!is || card) return;
    const now = JSON.stringify([is, count, going, busy, why, gbp()]);
    if (now === drawn) return;
    drawn = now;
    const held = focus || (box.contains(document.activeElement) && (document.activeElement.ariaLabel || document.activeElement.textContent));
    said.textContent = why;
    box.replaceChildren(...parts(), ...(why ? [said] : []));
    box.hidden = !box.firstChild;
    if (held) [...box.querySelectorAll('button:not(:disabled)')].find((b) => (b.ariaLabel || b.textContent) === held)?.focus({ preventScroll: true });
  }
  const set = (gifts) => { if (!gifts) return; is = gifts; draw(); };

  // ---- Set some aside: the Add sats card, in tips.
  async function open() {
    if (busy) return;
    busy = true; draw();
    try {
      const a = await asides();
      const c = a.card({ room: room(), eye: eye || COLOUR, money, close: () => { card = null; drawn = ''; draw(); box.querySelector('button')?.focus({ preventScroll: true }); } });
      card = c; box.replaceChildren(c);
      c.querySelector('.gv-left button:not(:disabled)')?.focus({ preventScroll: true });
    } catch { say('No signal. Press again.'); } finally { busy = false; if (!card) draw(); }
  }
  // Paid for: one payment each, so 50 take a minute and a half. on(done, of, off) from asides.js; null when they're all in.
  const progress = (p) => { card = null; going = p; drawn = ''; draw(); };
  return { box, set, progress, say };
}
export { pick };
