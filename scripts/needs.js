// After the build: which pieces of script each page's own script is made of (public/js/needs.json), so the server can name them in
// the page and they're all asked for at once, not each once the one before it has come (server/app.js page). Run by: npm run build
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// made: esbuild's metafile. { 'myticket.js': [the pieces it can't start without] }, and look: Your ticket's phone (ticketpage/look.js), asked for there alone.
export function needsOf(made) {
  const all = made.outputs; const short = (p) => p.replace(/^public\/js\//, '');
  const pieces = (from) => { const got = new Set(); const go = (p) => { for (const i of all[p]?.imports || []) if (i.kind === 'import-statement' && !i.external && !got.has(i.path)) { got.add(i.path); go(i.path); } }; go(from); return [...got].map(short); };
  const own = Object.keys(all).filter((p) => /^public\/js\/[a-z-]+\.js$/.test(p));
  const look = ['client/ticketpage/look.js', 'client/qr-art.js'].map((from) => Object.keys(all).find((p) => all[p].entryPoint === from)).filter(Boolean); // that page's own part, and what draws the code
  return { ...Object.fromEntries(own.map((p) => [short(p), pieces(p)])), ...(look.length ? { look: [...new Set(look.flatMap((p) => [short(p), ...pieces(p)]))] } : {}) };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  writeFileSync('public/js/needs.json', JSON.stringify(needsOf(JSON.parse(readFileSync('public/js/made.json', 'utf8')))));
  rmSync('public/js/made.json');
}
