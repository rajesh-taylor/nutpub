// What's left after Stop (session as01b): give it to the artist, or move it out. Each is one press, only one of them ever happens, and
// nothing happens without one. No page in here, only its rules: test/topping.test.js runs them.
export const UNDO_MS = 5000; // to change your mind

// most(): what can be given, the mint's charge taken off. give(sats): true once it's the artist's. out(): Move sats out. says(state).
export function leftover({ most, give, out, says = () => {}, later = setTimeout, never = clearTimeout }) {
  let state = 'idle'; let timer = null; let busy = false; let sats = 0;
  const is = (s) => { state = s; says(s, sats); };
  async function gone() {
    if (state !== 'giving' || busy) return;
    busy = true; timer = null; is('going');
    const ok = await give(sats).catch(() => false);
    busy = false; is(ok ? 'given' : 'idle');
  }
  return {
    get state() { return state; },
    get sats() { return sats; },
    async give() {
      if (busy || state === 'giving') return;
      busy = true;
      sats = await most().catch(() => 0);
      busy = false;
      if (!sats) return is('idle');
      is('giving');
      timer = later(gone, UNDO_MS);
    },
    keep() { if (state !== 'giving' || busy) return; never(timer); timer = null; is('idle'); },
    async move() {
      if (busy || state === 'giving') return null;
      busy = true; is('moving');
      try { return await out(); } finally { busy = false; is('idle'); }
    },
  };
}
