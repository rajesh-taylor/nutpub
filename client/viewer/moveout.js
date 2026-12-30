// Move sats out, for real (dg01f; as client/wallet-page.js has it): the whole wallet as one note, handed to Cashu.me after the # of its
// address, which is never sent to a server, or copied for any other Cashu wallet. A note made and not yet taken is still the fan's
// money, so it's kept in this browser until the mint says somebody has it. One note at a time: a second press opens the same one again.
// No page in here, only its rules: test/after-stop.test.js runs them.
export const CASHU_ME = 'https://wallet.cashu.me/#token=';

export function moveOut({ wallet, key, store = globalThis.localStorage }) {
  const read = () => { try { const n = JSON.parse(store.getItem(key) || 'null'); return n?.token && n.amount > 0 ? n : null; } catch { return null; } };
  let note = read();
  let job = null;
  let coming = 0; // being pasted back here
  const keep = (n) => { note = n; try { if (n) store.setItem(key, JSON.stringify(n)); else store.removeItem(key); } catch {} };
  async function make() {
    const has = await wallet.balance();
    if (note && has) { // more sats since: the old note first, taken or put back, so there's never a second one
      if (!(await wallet.landed(note.token))) await wallet.receive(note.token);
      keep(null);
    }
    if (!note) { const out = await wallet.takeHome(); if (out) keep(out); }
    return note;
  }
  return {
    get note() { return note; },
    // The note to hand over: { amount, token }, or null with nothing to move. Pressed twice: the same one.
    out() { job ??= make().finally(() => { job = null; }); return job; },
    // Has it been taken? Its sats, once; 0 while it hasn't, or while nobody can say.
    async taken() {
      const n = note;
      if (!n || coming || !(await wallet.landed(n.token).catch(() => false)) || note !== n || coming) return 0;
      keep(null);
      return n.amount;
    },
    // Pasted back in here, because their own wallet wouldn't take it: put() adds it, and it's no longer on its way.
    async back(text, put) {
      const n = note;
      if (!n || !text.includes(n.token)) return put();
      coming += 1;
      try { const r = await put(); if (r?.sats && note === n) keep(null); return r; } finally { coming -= 1; }
    },
  };
}
