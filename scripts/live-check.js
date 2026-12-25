// The live check (session 79): run from a laptop every few days and before each gig, against thenutpub.com. It does what
// a fan, a phone and an agent do, with test sats, and says in plain words what's wrong, if anything:
//   1. the home page; the test mint and the real mint answer; the Nostr relays answer a read (nothing is posted);
//   2. two practice stages, kept between runs in ~/.nutpub/live-check.json and made again once they've closed (7 days):
//      gig 2 (a paid stream) and gig 1 (a Watch online ticket), each with a takings key of this check's own, never the
//      artist's (only its public half is sent; the private half is thrown away, so the test sats paid stay where they are);
//   3. gig 2: the gig page and every script it loads; a paid minute, 10 seconds at a time, every payment locked to the
//      artist; coins not locked to the artist refused; a token used twice refused;
//   4. gig 1: an agent buys the ticket over plain HTTP (the 402, a swap at the mint, the same request paid);
//   5. how many times a day each limit held somebody up (server/limits.js), read from Cloudflare with this laptop's own
//      wrangler sign-in: the numbers are on no page and at no address.
// With a stage's address it only reads that stage (its page, its mint, the relays) and pays nothing: safe on a real
// night's stage, whatever its mint.
//   npm run live-check
//   npm run live-check -- https://<your stage>.thenutpub.com
//   SITE=http://localhost:8841 npm run live-check     (your own server)
import { request } from 'node:http';
import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Wallet, getEncodedToken, decodePaymentRequest, sumProofs } from '@cashu/cashu-ts';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { HELD } from '../server/limits.js';

export const RELAYS = ['wss://relay.damus.io', 'wss://nos.lol', 'wss://relay.primal.net', 'wss://purplepag.es']; // client/nostr.js
export const REAL_MINT = process.env.REAL_MINT || 'https://mint.minibits.cash/Bitcoin';
export const STATE_FILE = process.env.LIVE_CHECK_FILE || `${homedir()}/.nutpub/live-check.json`;
const WAIT = 10_000; // a question that takes longer has failed
const SLOW = 3_000;  // a step slower than this is flagged
const MINT_SLOW = 8_000; // steps that top up and swap at the mint
const MINUTE_SLOW = 15_000; // a paid minute: six swaps and thirteen questions, one after another
const NEW_SLOW = 6_000; // a new stage wakes and copies its gig
const RELAY_SLOW = 6_000; // each relay gets 5 s

// What each ✕ means on a gig night, and what to do. Plain words, short.
export const ADVICE = {
  home: 'The site isn’t answering. Fans can’t reach any gig. Look at Cloudflare’s dashboard, then try again in 5 minutes.',
  mint: 'The test mint didn’t answer. Fans can’t pay on test stages right now. Try again in 10 minutes.',
  realMint: 'The real mint didn’t answer. A real-sats gig can’t take payments right now. Try again in 10 minutes; if it’s still down near a gig, ask the mint.',
  relays: 'No relay answered. The chat and Nostr tips won’t work. Check your own internet first, then try again in 10 minutes.',
  stage: 'A test stage couldn’t be made. Every practice stage may be taken: try again in an hour.',
  page: 'The gig page or one of its scripts didn’t load. Fans would see a blank or broken page. Don’t start a gig until this passes.',
  refuse: 'The site took a payment it should have refused. Don’t run a real gig until this is fixed.',
  minute: 'Paying for the stream failed. Fans couldn’t watch a paid stream. Try again; if it fails twice, don’t sell a paid stream tonight.',
  ticket: 'An agent couldn’t buy a ticket. Fans buying online may hit the same. Try again; if it fails twice, sell at the door only.',
  read: 'The stage didn’t answer. Check its address, then try again in 5 minutes.',
};

// The site, or a stage: https://<id>.thenutpub.com, or http://<id>.localhost:<port> on your own server. Node can't look
// up <name>.localhost, so those go to 127.0.0.1 with the name in the Host header.
export function placeOf(arg) {
  const url = new URL(/^https?:\/\//.test(arg) ? arg : `https://${arg}`);
  const local = url.hostname === 'localhost' || url.hostname.endsWith('.localhost');
  return { host: url.host, origin: url.origin, local, url: (path) => (local ? `http://127.0.0.1:${url.port || 80}${path}` : `${url.origin}${path}`) };
}
export const stageAt = (site, id) => placeOf(`${new URL(site.origin).protocol}//${id}.${site.host}`);

// The scripts and styles a page loads from its own site (absolute paths only; others' are not ours to check).
export function partsOf(html) {
  const found = new Set();
  for (const m of html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="(\/[^"/][^"]*\.(?:js|css)(?:\?[^"]*)?)"/g)) found.add(m[1]);
  return [...found];
}

export function readState(file = STATE_FILE) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return {}; }
}
export function writeState(state, file = STATE_FILE) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
  chmodSync(file, 0o600); // a test stage's setup key: this laptop's user only
}

// One question, by fetch, or by node:http for a local stage (fetch won't send a Host header of our own).
export async function ask(place, path, { method = 'GET', headers = {}, body } = {}) {
  const url = place.url(path);
  const data = body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body);
  const all = { ...(data && typeof body !== 'string' ? { 'Content-Type': 'application/json' } : {}), ...headers };
  if (!place.local) {
    const res = await fetch(url, { method, headers: all, body: data, signal: AbortSignal.timeout(WAIT) });
    const bytes = Buffer.from(await res.arrayBuffer());
    return { status: res.status, header: (k) => res.headers.get(k), bytes, text: () => bytes.toString('utf8'), json: () => JSON.parse(bytes.toString('utf8')) };
  }
  return new Promise((done, fail) => {
    const req = request(url, { method, headers: { Host: place.host, ...all }, timeout: WAIT }, (res) => {
      const chunks = [];
      res.on('data', (d) => chunks.push(d)).on('end', () => {
        const bytes = Buffer.concat(chunks);
        done({ status: res.statusCode, header: (k) => res.headers[k.toLowerCase()] ?? null, bytes, text: () => bytes.toString('utf8'), json: () => JSON.parse(bytes.toString('utf8')) });
      });
    });
    req.on('timeout', () => req.destroy(new Error('no answer in 10 s'))).on('error', fail);
    req.end(data);
  });
}
const json = async (place, path, opts) => {
  const res = await ask(place, path, opts);
  let out = {};
  try { out = res.json(); } catch {}
  return { res, out };
};

// A relay answers a read: a REQ for one note, then EOSE (the end of what it holds). Nothing is posted.
export function relayAnswers(url, wait = 5000) {
  return new Promise((done) => {
    const started = Date.now();
    let ws;
    const end = (ok, why) => { clearTimeout(timer); try { ws?.close(); } catch {} done({ ok, why, ms: Date.now() - started }); };
    const timer = setTimeout(() => end(false, 'no answer in 5 s'), wait);
    try { ws = new WebSocket(url); } catch (e) { end(false, e.message); return; }
    ws.onopen = () => ws.send(JSON.stringify(['REQ', 'live-check', { kinds: [1], limit: 1 }]));
    ws.onmessage = (m) => { try { const [kind] = JSON.parse(m.data); if (kind === 'EOSE' || kind === 'CLOSED') end(kind === 'EOSE', kind === 'CLOSED' ? 'refused the read' : null); } catch {} };
    ws.onerror = () => end(false, 'couldn’t be reached');
  });
}

// ---- The run.
const TTY = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code) => (s) => (TTY ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const [green, red, amber, grey, bold] = [paint('32'), paint('31'), paint('33'), paint('90'), paint('1')];
const secs = (ms) => `${(ms / 1000).toFixed(1)} s`;
let failed = 0;
let warned = 0;
// One line per step: ✓ or ✕, how long it took, and on ✕ what it means. A step slower than 3 s is flagged.
async function step(what, advice, fn, slow = SLOW) { // `slow`: more for steps that wait on the mint or a relay
  const started = Date.now();
  try {
    const detail = await fn();
    const ms = Date.now() - started;
    console.log(`${green('✓')} ${what}${detail ? grey(` · ${detail}`) : ''} ${ms > slow ? amber(`(${secs(ms)}, slow)`) : grey(`(${secs(ms)})`)}`);
    if (ms > slow) warned += 1;
    return true;
  } catch (e) {
    failed += 1;
    console.log(`${red('✕')} ${what} ${grey(`(${secs(Date.now() - started)})`)}\n    ${whyOf(e).slice(0, 160)}\n    ${bold(ADVICE[advice])}`);
    return false;
  }
}
const must = (ok, why) => { if (!ok) throw new Error(why); };
// A failed question in plain words: no answer at all, too slow, or what the check saw.
export const whyOf = (e) => (e?.name === 'TimeoutError' ? 'no answer in 10 s' : e?.cause?.code ? `no answer (${e.cause.code})` : String(e?.message || e));

async function mintAnswers(url) {
  const res = await fetch(`${url}/v1/info`, { signal: AbortSignal.timeout(WAIT) });
  must(res.ok, `${new URL(url).host} answered ${res.status}`);
  const info = await res.json();
  const keys = await fetch(`${url}/v1/keysets`, { signal: AbortSignal.timeout(WAIT) }).then((r) => r.json());
  must(keys.keysets?.some((k) => k.active && k.unit === 'sat'), 'no active sat keyset');
  return `${new URL(url).host} · ${info.version || 'version not said'}`;
}

async function relays() {
  const results = await Promise.all(RELAYS.map(async (url) => ({ url, ...(await relayAnswers(url)) })));
  for (const r of results.filter((x) => !x.ok)) { warned += 1; console.log(`${amber('!')} ${new URL(r.url).host}: ${r.why} ${grey('(the others carry the chat; a warning, not a failure)')}`); }
  const ok = results.filter((r) => r.ok);
  must(ok.length, 'none of the four answered');
  return `${ok.length} of ${results.length} answered: ${ok.map((r) => new URL(r.url).host).join(', ')}`;
}

// The scripts a built script imports (esbuild's "./chunks/x.js"), as paths from the site's root.
export function importsOf(js, from) {
  const found = new Set();
  for (const m of js.matchAll(/(?:from|import)\s*\(?\s*"(\.{1,2}\/[^"]+\.js)"/g)) found.add(new URL(m[1], `http://x${from}`).pathname);
  return [...found];
}

// The gig page and every script and style it loads, and every script those import.
async function gigPage(place) {
  const { out: show } = await json(place, '/api/show');
  must(show.path, 'the stage gave no gig');
  const page = await ask(place, show.path);
  must(page.status === 200 && page.text().includes('viewer.js'), `the gig page answered ${page.status}`);
  const seen = new Set();
  const bad = [];
  let todo = partsOf(page.text());
  while (todo.length) { // a level at a time, each level's files at once, as a browser fetches them
    const level = [...new Set(todo)].filter((p) => !seen.has(p.split('?')[0]));
    level.forEach((p) => seen.add(p.split('?')[0]));
    const got = await Promise.all(level.map(async (p) => [p, await ask(place, p)]));
    todo = [];
    for (const [p, r] of got) {
      if (r.status !== 200 || r.bytes.length < 20) bad.push(`${p} → ${r.status}`);
      else if (p.split('?')[0].endsWith('.js')) todo.push(...importsOf(r.text(), p.split('?')[0]));
    }
  }
  must(!bad.length, `didn't load: ${bad.join(', ')}`);
  return `${show.path} and ${seen.size} scripts and styles`;
}

// A kept test stage, still open and still ours, or a new one: its setup key traded from the one-time code, and a takings
// key of this check's own (only the public half is sent).
// A gig's date before today, UK time (no date: not gone).
export const dayGone = (date, at = new Date()) => !!date && date < at.toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
async function stageFor(site, state, gig) {
  const kept = state[gig];
  if (kept) {
    const stage = stageAt(site, kept.id);
    const { out } = await json(site, `/api/stages/open?ids=${kept.id}`);
    const ours = out.open?.includes(kept.id) && (await ask(stage, '/api/admin/setlist', { headers: { 'X-Admin': kept.key } })).status === 200;
    // Kept from a day that has gone: since fx04 it says Ended and sells nothing, rightly, so gig 1 starts on a new stage.
    const over = ours && gig === 'longy' && dayGone((await json(stage, '/api/show')).out.show?.date);
    if (ours && !over) return { ...kept, stage, fresh: false };
  }
  const { res, out } = await json(site, '/api/stages/judge', { method: 'POST', body: { gig } });
  must(res.status === 200 && out.url, `${res.status} ${out.detail || out.error || ''}`.trim());
  const code = new URL(out.url).hash.match(/h=([0-9a-f]{32})/)?.[1];
  const stage = stageAt(site, out.stage);
  const { out: got } = await json(stage, '/api/handoff', { method: 'POST', body: { code } });
  must(got.key, 'the stage didn’t give its setup key');
  state[gig] = { id: out.stage, key: got.key, made: new Date().toISOString() };
  return { ...state[gig], stage, fresh: true };
}
async function takingsKey(s) {
  const { out } = await json(s.stage, '/api/show');
  if (out.artistKey && out.artistKey === s.pubkey) return;
  const pubkey = Buffer.from(secp256k1.getPublicKey(secp256k1.utils.randomSecretKey(), true)).toString('hex');
  const { res } = await json(s.stage, '/api/admin/artist-key', { method: 'PUT', headers: { 'X-Admin': s.key }, body: { pubkey } });
  must(res.status === 200, `the takings key wasn't taken (${res.status})`);
  s.pubkey = pubkey;
}

// Test sats over the test mint's fake Lightning (its quotes pay themselves).
async function topUp(mintUrl, amount) {
  const wallet = new Wallet(mintUrl, { unit: 'sat' });
  await wallet.loadMint();
  let quote = await wallet.createMintQuoteBolt11(amount);
  for (let i = 0; quote.state !== 'PAID' && i < 20; i += 1) {
    await new Promise((r) => setTimeout(r, 500));
    quote = await wallet.checkMintQuoteBolt11(quote.quote);
  }
  must(quote.state === 'PAID', `${new URL(mintUrl).host} wants a real Lightning payment: the check only uses a test mint`);
  return { wallet, proofs: await wallet.mintProofsBolt11(amount, quote.quote) };
}
// Coins for a 402: exactly the amount, locked as the request asks (or as `lock` says, to test the refusals).
async function coinsFor(purse, mintUrl, creq, lock) {
  const req = decodePaymentRequest(creq);
  const p2pk = lock === undefined ? req.toP2PKOptions() : lock;
  const send = purse.wallet.ops.send(Number(req.amount), purse.proofs);
  const { keep, send: out } = await (p2pk ? send.asP2PK(p2pk) : send).run();
  purse.proofs = keep;
  return { token: getEncodedToken({ mint: mintUrl, unit: 'sat', proofs: out }), proofs: out };
}
const errorOf = (r) => { try { return r.json().error; } catch { return r.status; } };

// Gig 2: the refusals, then a paid minute, 10 seconds at a time.
async function paidMinute(s, mintUrl) {
  const { out: show } = await json(s.stage, '/api/show');
  must(show.show?.stream?.mode === 'pay', 'gig 2 isn’t a paid stream any more');
  const { out: made } = await json(s.stage, '/api/pass', { method: 'POST' });
  const pass = { 'X-Pass': made.pass };
  const per = Math.ceil(show.show.stream.perMinute / 6);
  const purse = await topUp(mintUrl, per * 6 + 21 * 2 + 40);
  const get = (path, token) => ask(s.stage, path, { headers: { ...pass, ...(token ? { 'X-Cashu': token } : {}) } });

  await step('Gig 2: coins not locked to the artist are refused', 'refuse', async () => {
    const tip = await get('/api/tip/21');
    const lock = decodePaymentRequest(tip.header('X-Cashu')).nut10;
    must(tip.status === 402 && lock?.kind === 'P2PK' && lock.data === s.pubkey, 'the 402 didn’t ask for coins locked to the artist');
    const plain = await coinsFor(purse, mintUrl, tip.header('X-Cashu'), null);
    must(errorOf(await get('/api/tip/21', plain.token)) === 'not_locked', 'unlocked coins were taken');
    purse.proofs = [...purse.proofs, ...(await purse.wallet.receive(plain.token))]; // never taken, so still ours
    const priv = secp256k1.utils.randomSecretKey();
    const stranger = await coinsFor(purse, mintUrl, tip.header('X-Cashu'), { kind: 'P2PK', data: Buffer.from(secp256k1.getPublicKey(priv, true)).toString('hex') });
    must(errorOf(await get('/api/tip/21', stranger.token)) === 'wrong_lock', 'coins locked to a stranger were taken');
    return 'unlocked, and locked to someone else';
  }, MINT_SLOW);

  let last = null;
  const ok = await step(`Gig 2: a paid minute, ${per} sats every 10 seconds`, 'minute', async () => {
    for (let i = 0; i < 6; i += 1) {
      const first = await get(`/api/set/audio/${i}`);
      must(first.status === 402, `piece ${i}: ${first.status}, not 402`);
      if (i === 0) must((await get('/api/set/video/0')).status === 403, 'the picture was served before paying');
      last = await coinsFor(purse, mintUrl, first.header('X-Cashu'));
      const paid = await get(`/api/set/audio/${i}`, last.token);
      must(paid.status === 200 && paid.bytes.length > 10_000, `piece ${i}: paid, but ${paid.status}`);
      if (i === 0) must((await get('/api/set/video/0')).status === 200, 'the picture wasn’t served after paying');
    }
    const me = (await get('/api/pass/me')).json();
    must(me.spent === per * 6 && me.next === 6, `charged ${me.spent} sats, next piece ${me.next}`);
    return `${per * 6} sats, charged once each`;
  }, MINUTE_SLOW);
  if (ok) {
    await step('Gig 2: a token used twice is refused', 'refuse', async () => {
      must(errorOf(await get('/api/set/audio/6', last.token)) === 'reused', 'the same coins paid twice');
      return 'reused';
    });
  }
}

// Gig 1: an agent buys the Watch online ticket (as scripts/agent.js does).
async function agentTicket(s) {
  const { out: made } = await json(s.stage, '/api/pass', { method: 'POST' });
  const pass = { 'X-Pass': made.pass };
  const ticket = '/api/door/ticket?as=home';
  const ask402 = await ask(s.stage, ticket, { headers: pass });
  must(ask402.status === 402, `the ticket answered ${ask402.status}, not 402`);
  const bill = decodePaymentRequest(ask402.header('X-Cashu'));
  must(bill.nut10?.kind === 'P2PK' && bill.nut10.data === s.pubkey, 'the bill didn’t lock to the artist');
  const mintUrl = bill.mints[0];
  const purse = await topUp(mintUrl, Number(bill.amount) + 32);
  const { token } = await coinsFor(purse, mintUrl, ask402.header('X-Cashu'));
  const paid = await ask(s.stage, ticket, { headers: { ...pass, 'X-Cashu': token } });
  must(paid.status === 200 && paid.json().in, `paid, but ${paid.status} ${paid.text().slice(0, 80)}`);
  return `${Number(bill.amount).toLocaleString('en-GB')} test sats, 402 → paid → 200`;
}

// The limits' numbers, a line for each day somebody was held up, the newest first. rows: kv's 'held:<date>' rows.
export function heldLines(rows) {
  return rows.map(({ key, value }) => ({ day: key.slice(5), n: JSON.parse(value) })).sort((a, b) => b.day.localeCompare(a.day))
    .map(({ day, n }) => `${new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}: ${Object.keys(HELD).filter((k) => n[k]).map((k) => `${n[k]} ${HELD[k]}`).join(', ')}`);
}
const HELD_DAYS = 30;
const heldRows = () => new Promise((done) => {
  const since = new Date(Date.now() - HELD_DAYS * 86_400_000).toISOString().slice(0, 10);
  execFile('npx', ['wrangler', 'd1', 'execute', 'nutpub', '--remote', '--json', '--command', `SELECT key, value FROM kv WHERE key LIKE 'held:%' AND key >= 'held:${since}'`], { timeout: 25_000 }, (e, out) => {
    try { done(JSON.parse(out)[0].results); } catch { done(null); }
  });
});

async function main() {
  const started = Date.now();
  const arg = process.argv[2];
  const site = placeOf(process.env.SITE || 'https://thenutpub.com');
  console.log(`\n${bold('The NutPub · live check')} ${grey(`· ${arg || site.origin} · ${new Date().toLocaleString('en-GB')}`)}\n`);

  if (arg) { // a stage's own address: read only, pay nothing
    const stage = placeOf(arg);
    let health = {};
    await step(`${stage.host} answers`, 'read', async () => { health = (await json(stage, '/api/health')).out; must(health.mint, 'not a NutPub stage'); });
    if (health.mint) await step(`Its mint answers (${health.mint.test ? 'test sats' : 'real sats'})`, health.mint.test ? 'mint' : 'realMint', () => mintAnswers(health.mint.url));
    await step('Its gig page loads', 'page', () => gigPage(stage));
    await step('The relays answer', 'relays', relays, RELAY_SLOW);
  } else {
    await step(`${site.host}: the home page`, 'home', async () => { const r = await ask(site, '/'); must(r.status === 200, `answered ${r.status}`); });
    const held = site.local ? null : heldRows(); // read meanwhile
    let health = {};
    await step('The test mint answers', 'mint', async () => { health = (await json(site, '/api/health')).out; must(health.mint?.ok, `the site says the mint: ${health.mint?.error || 'no answer'}`); return mintAnswers(health.mint.url); });
    await step('The real mint answers', 'realMint', () => mintAnswers(REAL_MINT));
    await step('The relays answer', 'relays', relays, RELAY_SLOW);

    const all = readState();
    const state = all[site.origin] || {};
    const stages = {};
    for (const [gig, name] of [['frankie', 'gig 2'], ['longy', 'gig 1']]) {
      await step(`A test stage for ${name}`, 'stage', async () => {
        stages[gig] = await stageFor(site, state, gig);
        await takingsKey(stages[gig]);
        const { id, key, pubkey, made, fresh } = stages[gig];
        state[gig] = { id, key, pubkey, made };
        return `${id}${fresh ? ', new (closes itself in 7 days)' : ', kept from last time'}`;
      }, NEW_SLOW);
    }
    writeState({ ...all, [site.origin]: state });
    if (stages.frankie) {
      if (await step('Gig 2: the gig page and its scripts', 'page', () => gigPage(stages.frankie.stage))) await paidMinute(stages.frankie, health.mint?.url);
    }
    if (stages.longy) await step('Gig 1: an agent buys the Watch online ticket', 'ticket', () => agentTicket(stages.longy), MINT_SLOW);
    if (held) { // numbers to look at, never a problem
      const rows = await held;
      const lines = rows && heldLines(rows);
      console.log(`${grey('·')} The limits, last ${HELD_DAYS} days: ${!lines ? 'not read (npx wrangler login, then try again)' : lines.length ? 'who was held up' : 'nobody held up'}`);
      for (const l of lines || []) console.log(`    ${l}`);
    }
  }

  const took = secs(Date.now() - started);
  if (failed) console.log(`\n${red(`✕ ${failed} problem${failed === 1 ? '' : 's'}`)} ${grey(`in ${took}`)}: the lines marked ✕ say what to do.\n`);
  else console.log(`\n${green('✓ All good for a gig night.')} ${grey(`${took}${warned ? `, ${warned} warning${warned === 1 ? '' : 's'} (!)` : ''}`)}\n`);
  process.exit(failed ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main().catch((e) => { console.log(`\n${red('✕')} ${e.message || e}`); process.exit(1); });
