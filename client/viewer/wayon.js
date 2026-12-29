// The way on from a demo's show (dg01e4): once it's stopped or over, the demo's own phones open once the sats are given or moved, or, with
// none left, by themselves ten seconds after the last press. It never runs while sats are being added, tipped or moved, and Play calls it off.
export const WAIT = 10_000;
const READ = 2_500; // "50,000 sats moved to your own wallet." stays long enough to be read

// go: the last page. busy: something's open on the page (a box, a form half done): not now, ask again in ten seconds.
export function wayOn({ go, busy = () => false }) {
  let on = false; let timer = 0; let jobs = 0;
  const arm = (ms = WAIT) => {
    clearTimeout(timer);
    if (on && !jobs) timer = setTimeout(() => { if (busy()) return arm(); on = false; go(); }, ms);
  };
  return {
    stopped() { on = true; arm(); },
    playing() { on = false; clearTimeout(timer); },
    pressed: () => arm(),
    moved: () => arm(READ),
    async during(job) {
      jobs += 1; clearTimeout(timer);
      try { return await job; } finally { jobs -= 1; arm(); }
    },
  };
}
