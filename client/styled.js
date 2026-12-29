// The page's styles, in. Safari can run a page's script before they've come, about one time in three hundred, and what's measured then
// stays wrong: Your ticket's phone came out taller than the window (29 Dec). So nothing is measured till this is done, or 3 s are up.
export const styled = (page = document) => Promise.race([new Promise((f) => setTimeout(f, 3000)), Promise.all([...page.querySelectorAll('link[rel="stylesheet"]')].filter((l) => !l.sheet)
  .map((l) => new Promise((done) => { l.addEventListener('load', done, { once: true }); l.addEventListener('error', done, { once: true }); })))]);
