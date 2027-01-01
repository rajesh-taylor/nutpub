// Move sats out, for real (dg01f; as client/wallet-page.js has it): the whole wallet as one note, handed to Cashu.me after the # of its
// address, which is never sent to a server, or copied for any other Cashu wallet. A note made and not yet taken is still the fan's
// money, so it's kept in this browser until the mint says somebody has it. One note at a time: a second press opens the same one again.
// No page in here, only its rules: test/after-stop.test.js runs them.
export const CASHU_ME = 'https://wallet.cashu.me/#token=';

// lock: one tab at a time, so two tabs that press at once hand over the one note.
export function moveOut({ wallet, key, store = globalThis.localStorage, lock = (fn) => fn() }) {
  const read = () => { try { const n = JSON.parse(store.getItem(key) || 'null'); return n?.token && n.amount > 0 ? n : null; } catch { return null; } };
  let note = read();
  let only = false; // this page has the only copy: the browser wouldn't keep it
  let job = null;
  let coming = 0; // being pasted back here
  const keep = (n) => { note = n; only = false; try { if (n) store.setItem(key, JSON.stringify(n)); else store.removeItem(key); } catch { only = !!n; } };
  const look = () => { if (!only) note = read(); return note; }; // another tab's may be newer
  // Done with this one. Another tab may have put a newer one in its place since: that's somebody's money, so it stays, and this tab has it now.
  const done = (n) => { if (!only && read() && read().token !== n.token) { look(); return false; } keep(null); return true; };
  // One this browser's wallet made and no page kept: the tab closed just then (fz01a). It's their money, so it's the note again.
  async function seek() { const n = await wallet.stray?.(); if (n && !look()) keep(n); return note; }
  async function make() {
    look();
    const has = await wallet.balance();
    if (note && has) { // more sats since: the old note first, taken or put back, so there's never a second one. Put back is asked first: if its
      try { await wallet.receive(note.token); } catch (e) { if (!/spent/i.test(e.message)) throw e; } // answer was lost last time, the mint calls it spent, and it's ours (fz01a)
      done(note);
    }
    if (!note) await seek();
    if (!note) { const out = await wallet.takeHome(); if (out) keep(out); }
    return note;
  }
  return {
    get note() { return note; },
    look,
    // As the page opens: the note, or one nobody kept.
    find: () => Promise.resolve(lock(async () => look() || seek())).catch(() => null),
    // The note to hand over: { amount, token }, or null with nothing to move. Pressed twice: the same one.
    out() { job ??= Promise.resolve(lock(make)).finally(() => { job = null; }); return job; },
    // Has it been taken? Its sats, once; 0 while it hasn't, or while nobody can say.
    async taken() {
      const n = note;
      if (!n || coming || !(await wallet.landed(n.token).catch(() => false)) || note !== n || coming) return 0;
      return done(n) ? n.amount : 0;
    },
    // Pasted back in here, because their own wallet wouldn't take it: put() adds it, and it's no longer on its way.
    async back(text, put) {
      const n = note;
      if (!n || !text.includes(n.token)) return put();
      coming += 1;
      try { const r = await put(); if (r?.sats && note === n) done(n); return r; } finally { coming -= 1; }
    },
  };
}
