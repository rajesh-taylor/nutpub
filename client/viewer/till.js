// Ten seconds being paid for when Stop is pressed (dg01e4): Stop says "Stopping…" until the answer is in and counted, and only
// then that nothing more is charged. It used to say so first, and add ten more afterwards.
export function till() {
  let job = null;
  return {
    // ask: the payment. count: what to add up when it was paid. Both are done before clear() answers.
    async pay(ask, count) {
      const mine = (async () => { const res = await ask(); if (res?.paidWith) await count(res); return res; })();
      job = mine;
      try { return await mine; } finally { if (job === mine) job = null; }
    },
    busy: () => !!job,
    async clear() { while (job) await job.catch(() => {}).then(() => new Promise((ok) => { setTimeout(ok); })); },
  };
}
