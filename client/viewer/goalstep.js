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
// What the room's screen calls it, one goal at a time (screen.js): the first is the tip goal, the one past it the stretch goal.
export const goalTitle = (count, met) => (count > 1 && met > 0 ? 'Stretch goal' : 'Tip goal');
// Its line in the chat, made from the goal's own name, so the artist writes nothing extra. Never when, or what comes next.
export const cheerFor = (label) => `${CHEERS} ${String(label).trim().replace(/[.!?…]+$/, '')} it is.`;

// What's been raised, to the sat so everybody's tip shows, in pounds too: £2.98 / 7,840 sats. And in full screen, where nothing stands
// under the line, what it's out of: 7,840 of 12K sats (Rajesh, 30 Dec). pounds: '' while there's no rate.
export const raised = (n, pounds) => `${pounds && `${pounds} / `}${Number(n).toLocaleString('en-GB')} sats`;
export const outOf = (n, at) => `${Number(n).toLocaleString('en-GB')} of ${at < 1000 || at % 100 ? Number(at).toLocaleString('en-GB') : short(at)} sats`; // a goal that isn't a round one in full: 12,340 of 12.3k would look met
// The fan's card lists both goals, each with what it comes to: £1.90 / 5K sats. Under the line, the only words that change while the
// show's on (Rajesh, 30 Dec): what's in so far, tips and paid minutes. Cheers! for a moment when a goal is met, and for good at the last.
export const cardTitle = (count) => (count > 1 ? 'Tip goals' : 'Tip goal');
export const costs = (at, pounds) => `${pounds && `${pounds} / `}${short(at)} sats`;
export const soFar = (s, words, cheering = s.now.length > 0) => (s.last || cheering ? `${CHEERS} ${words}` : `${words} so far`);
// 1k from four digits up, 7.8k, 1.4M. Never rounded up: 4,990 of 5,000 isn't there yet.
export function short(n) {
  const [by, sign] = n < 1000 ? [1, ''] : n < 1e6 ? [1000, 'K'] : [1e6, 'M'];
  return `${Math.floor((n / by) * 10 + 1e-9) / 10}${sign}`;
}
