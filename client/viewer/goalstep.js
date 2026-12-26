// Where the show page's goals stand (dg01e3): the sums and the words alone, so the tests can check them. goal.js draws them.
export const CHEERS = 'Cheers!';

// Which goal the page is on, and what has just been met. state: how many were met last time (null: the page has only just
// opened, so what was met before it came says nothing).
export function goalStep(state, tipped, goals) {
  const list = goals.filter((g) => g.label && g.at > 0).sort((a, b) => a.at - b.at).slice(0, 2);
  const met = Math.max(state ?? 0, list.filter((g) => tipped >= g.at).length);
  const now = state === null ? [] : list.slice(state, met);
  const from = met ? list[met - 1].at : 0;
  const next = list[met] || null;
  return { list, met, now, next, last: list.length > 0 && met === list.length,
    parts: list.map((g, i) => { const low = i ? list[i - 1].at : 0; return Math.max(0, Math.min(1, (tipped - low) / (g.at - low))); }),
    part: next ? Math.max(0, (tipped - from) / (next.at - from)) : 1, along: list.length ? Math.min(1, tipped / list.at(-1).at) : 0 };
}
// Its line in the chat, made from the goal's own name, so the artist writes nothing extra. Never when, or what comes next.
export const cheerFor = (label) => `${CHEERS} ${String(label).trim().replace(/[.!?…]+$/, '')} it is.`;
