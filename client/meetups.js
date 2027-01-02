// The Free meetups page (/meetups, fm01; drawn in up01): one meetup at a time in four phones, from its link to how many came. The
// other one comes in by a press on the button that names it, all four at once, and never by itself. Its pictures are asked for once
// the first four are there. They're photographs of the live pages: scripts/meetup-pictures.js takes them, V is in their names.
export const V = 'v1';
export const WIDTHS = [618, 927]; // a laptop's phone, and the sharpest phones'
export const SIZES = '(max-width: 760px) 284px, (min-width: 1440px) and (min-height: 960px) 324px, 264px';
export const MEETUPS = {
  ravens: { name: 'Late Night Ravens', logo: '/logos/late-night-ravens.svg', came: 54 },
  bakers: { name: 'Pudding Lane Bakers', logo: '/logos/pudding-lane-bakers.svg', came: 31 },
};
// Each picture, and what it shows for somebody who can't see it.
export const STEPS = {
  page: (m) => `What your link opens: ${m.name}, free, and Get my ticket`,
  ticket: (m) => `A ticket for ${m.name} on the day, with the code for the door`,
  in: () => 'Your friend’s phone after a scan: Come in, good to see you!',
  came: (m) => `The same phone at the end: Door closed, ${m.came} came in`,
};
export const picture = (key, step, w) => `/meetups/${key}-${step}-${V}-${w}.webp`;
export const srcset = (key, step) => WIDTHS.map((w) => `${picture(key, step, w)} ${w}w`).join(', ');
export const other = (key) => Object.keys(MEETUPS).find((k) => k !== key);

const $ = (id) => document.getElementById(id);
function start() {
  let on = 'ravens'; let busy = false;
  const four = { ravens: [...document.querySelectorAll('.four img')] }; const coming = {};
  const there = (im) => (im.complete ? Promise.resolve() : new Promise((ok) => { im.onload = im.onerror = ok; }));
  // The other four, made and drawn before any is shown. One that doesn't come: none are kept, and the next press asks again.
  const load = (key) => (coming[key] ??= Promise.all(Object.entries(STEPS).map(async ([step, says]) => {
    const im = Object.assign(new Image(), { alt: says(MEETUPS[key]), width: WIDTHS[0], height: 1314, decoding: 'sync', sizes: SIZES, srcset: srcset(key, step) });
    im.src = picture(key, step, WIDTHS[0]); await im.decode(); return im;
  })).then((all) => { four[key] = all; }, (e) => { delete coming[key]; throw e; }));
  const said = (text) => { $('said').textContent = text; };
  $('other').addEventListener('click', async () => {
    if (busy) return; busy = true; said(''); const next = other(on);
    try {
      if (!four[next]) await load(next);
      four[on].forEach((im, i) => im.replaceWith(four[next][i])); // all four in one go
      const m = MEETUPS[next]; const after = MEETUPS[on]; on = next;
      $('go').href = `/try/${on}`; $('go').setAttribute('aria-label', `Try demo: ${m.name}`); $('other-name').textContent = `See ${after.name}`; $('other-logo').src = after.logo; $('showing').textContent = `Showing ${m.name}`;
      $('four').scrollTo({ left: 0, behavior: 'instant' }); // on a phone the four are swiped: back to the first
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) $('four').animate([{ opacity: 0.35 }, { opacity: 1 }], 180);
    } catch { said('No signal. Press again.'); }
    busy = false;
  });
  Promise.all(four.ravens.map(there)).then(() => load('bakers')).catch(() => {}); // a press asks again
  // The menu closes on a press anywhere else, and on Escape.
  const menu = $('menu');
  document.addEventListener('click', (e) => { if (!menu.contains(e.target)) menu.open = false; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu.open) { menu.open = false; menu.querySelector('summary').focus(); } });
}
if (typeof document !== 'undefined' && document.getElementById('four')) start();
