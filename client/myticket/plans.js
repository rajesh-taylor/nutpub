// Plans changed? (or01b, the second half; drawn in ap01): a new date, Postpone, Cancel, Undo and the news, as Plan gig does
// them (public/setup/plans.js), and the same server (server/plans.js). Postpone, Cancel and Undo each take a press of the
// artist's passkey, where they have one; its code is loaded and warmed ahead, so its sheet opens from the press (Safari).
import { newsText, dayShort, atClock } from '../ticketview.js';

const dayLong = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const days = (n) => `${n} day${n === 1 ? '' : 's'}`;
export const offNow = (info) => (['postponed', 'cancelled'].includes(info.called?.state) ? info.called.state : '');
export const outWords = (n, then) => (n ? `${n} ticket${n === 1 ? ' is' : 's are'} out. ${n === 1 ? 'It’ll' : 'They’ll'} ${then}` : 'No tickets are out yet.');

export function plansScreens(P) {
  const { ask, el, h1, p, btn, nav, pick, tip, show, info } = P;
  let passkeys = null; let keyed = null; let line = ''; let old = null;
  async function ready() {
    try { passkeys = (await ask('GET', '/api/admin/plans')).passkeys; } catch { passkeys = null; return; }
    if (passkeys.length) { keyed ??= await import('../takings-seal.js'); keyed.warm(); }
  }
  const news = async () => {
    const text = newsText(info().show, info().called, P.address());
    if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ text }); } catch {} return; }
    try { await navigator.clipboard.writeText(text); tip('News copied. Paste it anywhere.'); } catch { tip('Your browser didn’t copy it. Try again.'); }
  };
  // One press of the passkey, then the change. A closed sheet changes nothing.
  async function press(what, data, b) {
    b.disabled = true;
    try {
      if (!passkeys) await ready();
      if (!passkeys) throw new Error('No signal. Press again.');
      const signed = passkeys.length ? await keyed.signedPress(passkeys) : null;
      if (passkeys.length && !signed) { b.disabled = false; keyed.warm(); return; }
      await ask('POST', `/api/admin/${what}`, { ...data, press: signed });
      line = '';
      await P.again();
      P.home();
    } catch (e) { b.disabled = false; tip(e.status || !/fetch|load|abort|network|timed/i.test(`${e.name} ${e.message}`) ? e.message : 'No signal. Press again.'); }
    keyed?.warm();
  }
  const lineBox = () => {
    const i = el('input', { type: 'text', autocomplete: 'off', maxLength: 140, value: line });
    i.addEventListener('input', () => { line = i.value; });
    return el('label', { className: 'f' }, 'A line from you, for the ticket page', i);
  };
  const act = (what, words, then) => () => {
    const go = btn(words, 'next', () => press(what, { line }, go));
    return ['solo', [h1(what === 'cancel' ? 'Cancel it?' : 'Postpone it?'), p('say', then()), lineBox(), nav(go, btn(what === 'cancel' ? 'Keep it' : 'Back', 'plain', () => (offNow(info()) ? P.home() : show('plans'))))]];
  };
  const open = async (view) => { ready(); await P.count().catch(() => {}); show(view); };
  const undo = (what, words, cls) => { const b = btn(words, cls, () => press(what, {}, b)); return b; };
  const screens = {
    plans: () => ['solo', [h1('Plans changed?'),
      el('div', { className: 'opts' }, pick('Set a new date', 'If you know it already.', () => P.newDate()), pick('Postpone it', 'Every ticket stays good for the new date.', () => open('postpone')), pick('Cancel it', 'Everybody with a ticket sees it on their page.', () => open('cancel'))),
      p('hint', passkeys?.length ? 'To postpone or cancel, your passkey is asked for. You can undo either.' : 'You can undo either.'), nav(btn('Back', 'plain', P.home))]],
    postpone: act('postpone', 'Postpone it', () => outWords(P.taken(), 'work on the new date.')),
    cancel: act('cancel', 'Cancel it', () => `${outWords(P.taken(), 'stop working.')} You can undo this for 24 hours.`),
    // Called off: how it stands, and what's next.
    off: () => {
      const c = info().called;
      const links = (...kids) => { const list = kids.filter(Boolean); return list.length ? el('div', { className: 'links' }, ...list) : null; };
      if (c.state === 'postponed') {
        const share = (cls) => btn('Share the news', cls, news), date = (cls) => btn('Set a new date', cls, () => P.newDate({ newDate: c.at }));
        return ['solo', [h1(c.warn ? 'No new date yet' : 'Postponed'), p('say', c.warn ? `${days(c.days)} left. Then it cancels itself.` : `Set a new date by ${dayLong(c.by)}, or it cancels itself.`),
          el('div', { className: 'nav flat stack' }, ...(c.warn ? [date('next'), share('second')] : [share('next'), date('second')])),
          links(c.undo ? undo('undo-postpone', `Undo, back to ${dayShort(c.was)}`, '') : null, btn('Cancel it', '', () => open('cancel')))]];
      }
      return ['solo', [h1('Cancelled'), p('say', c.undo ? `Undo until ${dayShort(new Date(c.undo).toLocaleDateString('en-CA', { timeZone: 'Europe/London' }))}, ${atClock(c.undo)}.` : c.auto ? 'It went 90 days with no new date. The ticket page says it’s cancelled.' : 'The ticket page says so.'),
        el('div', { className: 'nav flat stack' }, btn('Share the news', 'next', news), c.undo ? undo('undo-cancel', 'Undo', 'second') : null),
        links(P.allFree() ? btn('Plan the next one', '', () => show('next')) : P.link('Your takings', '', '/takings'))]]; // a priced one: what's been paid is settled there first
    },
    next: () => {
      const go = btn('Plan the next one', 'next', () => P.planNext(go));
      return ['solo', [h1('Plan the next one?'), p('say', `This page becomes the new ${P.event() ? 'event' : 'night'}’s. The cancelled one’s tickets go, and you can’t undo that.`), nav(go, btn('Back', 'plain', P.home))]];
    },
    // Its date went by with tickets out, and End night was never pressed: only the artist knows.
    happened: () => ['solo', [h1(`Did ${dayShort(old.was)} go ahead?`),
      el('div', { className: 'opts' }, pick('No, it moved', 'Every ticket works on the new date.', () => P.saidSo('no')), pick('Yes, it went ahead', 'This is your next one. The old tickets stop working.', () => P.saidSo('yes'))),
      nav(btn('Back', 'plain', P.undo))]],
  };
  return { screens, ready, news, open: () => { ready().then(() => { if (P.view() === 'plans') P.draw(); }); show('plans'); }, asked: (h) => { old = h; show('happened'); } };
}
