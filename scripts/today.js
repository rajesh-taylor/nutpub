// Local gigs moved to today (session 74): a copy of yesterday's local state opens with yesterday's gigs, which look over
// (the bought-ahead view, the once-a-minute phone) and read as bugs. Run on the local server's saved state while the
// server is stopped (the session's serve script runs it first): every stage whose gig's date has gone gets today, its
// stream opening by now and last orders still ahead, as Finish gig would. A gig dated today or later is left as it is,
// and so is everything else (tickets, chat, takings). Local files only: it never touches thenutpub.com.
//   node scripts/today.js <wrangler dev's --persist-to folder>
import { existsSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const dir = process.argv[2];
if (!dir || !existsSync(`${dir}/v3`)) { console.log('usage: node scripts/today.js <the --persist-to folder of wrangler dev>'); process.exit(1); }

const UK = 'Europe/London';
const today = new Date().toLocaleDateString('en-CA', { timeZone: UK }); // 2026-11-30
const nowHm = new Date().toLocaleTimeString('en-GB', { timeZone: UK, hour: '2-digit', minute: '2-digit', hour12: false });
const mins = (hm) => { const [h, m] = String(hm).split(':').map(Number); return h * 60 + m; };
const hm = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;

// Longy's D1 and every stage's own database (server/stage.js), as wrangler dev keeps them.
const files = [];
for (const sub of ['d1/miniflare-D1DatabaseObject', 'do/thenutpub-Stage']) {
  const d = `${dir}/v3/${sub}`;
  if (existsSync(d)) for (const f of readdirSync(d)) if (f.endsWith('.sqlite')) files.push(`${d}/${f}`);
}

let moved = 0;
for (const file of files) {
  const db = new DatabaseSync(file);
  try {
    const row = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'shows'").get()
      && db.prepare("SELECT settings FROM shows WHERE id = 'current'").get();
    if (!row) continue;
    const show = JSON.parse(row.settings);
    if (!show.date || show.date >= today) continue;
    const was = show.date;
    show.date = today;
    if (show.streams && mins(show.streams) > mins(nowHm)) show.streams = nowHm; // the stream already open
    if (show.lastOrders && mins(show.lastOrders) <= mins(nowHm)) show.lastOrders = hm(Math.min(mins(nowHm) + (show.hours || 3) * 60, 23 * 60 + 59));
    db.prepare("UPDATE shows SET settings = ?, updated = ? WHERE id = 'current'").run(JSON.stringify(show), new Date().toISOString());
    moved += 1;
    console.log(`today: ${show.artist || 'a gig'} at ${show.venue || '?'} was ${was}`);
  } finally {
    db.close();
  }
}
console.log(`today: ${moved} of ${files.length} local stages moved to ${today}`);
