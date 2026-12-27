// Keeps the phone awake while the page is open (the browser's wake lock), as the door phone does (door.js): asked again on
// coming back, as the lock goes when the page is hidden. An iPhone grants it only from a tap, so every tap asks if it isn't held.
export function stayAwake({ page = document, win = window, nav = navigator } = {}) {
  let held = null;
  const ask = async () => {
    if (page.hidden || !nav.wakeLock || (held && !held.released)) return;
    try { held = await nav.wakeLock.request('screen'); } catch { /* not allowed yet: the next tap asks */ }
  };
  page.addEventListener('visibilitychange', ask);
  win.addEventListener('click', ask, true);
  ask();
}
