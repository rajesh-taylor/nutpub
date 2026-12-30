// Where the show page's goals stand (dg01e3): the sums and the words alone, so the tests can check them. goal.js draws them.
export const CHEERS = 'Cheers!';

// Which goal the page is on, and what has just been met. state: how many were met last time (null: the page has only just
// opened, so what was met before it came says nothing).
export function goalStep(state, tipped, goals) {
  const list = goals.filter((g) => g.label && g.at > 0).sort((a, b) => a.at - b.at).slice(0, 2);
  const met = Math.max(state ?? 0, list.filter((g) => tipped >= g.at).length);
  const now = state === null ? [] : list.slice(state, met);
  const next = list[met] || null;
  return { list, met, now, next, last: list.length > 0 && met === list.length,
    along: list.length ? Math.min(1, tipped / list.at(-1).at) : 0 };
}
// What the card calls it (Rajesh, 30 Dec): the first is the tip goal, the one past it the stretch goal. The artist's own words go under it.
export const goalTitle = (count, met) => (count > 1 && met > 0 ? 'Stretch goal' : 'Tip goal');
// Its line in the chat, made from the goal's own name, so the artist writes nothing extra. Never when, or what comes next.
export const cheerFor = (label) => `${CHEERS} ${String(label).trim().replace(/[.!?…]+$/, '')} it is.`;

// 1k from four digits up, 7.8k, 1.4M. Never rounded up: 4,990 of 5,000 isn't there yet.
export function short(n) {
  const [by, sign] = n < 1000 ? [1, ''] : n < 1e6 ? [1000, 'k'] : [1e6, 'M'];
  return `${Math.floor((n / by) * 10 + 1e-9) / 10}${sign}`;
}
