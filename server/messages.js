// The live chat: who may write, what goes in it and what each phone is sent of it. Moderators are mods.js, the mute list and
// free comments chat.js, the word lists wordlist.js.
import { one, all, run, sql, kv, stageDb } from './db.js';
import { showOf } from './shows.js';
import { json, body, now } from './http.js';
import { modOf, hasLink, slowMode, slowBusy, noteBusy, pinned, SLOW, NORMAL } from './mods.js';
import { nostrOf, handle } from './nostr.js';
import { tipOnly, hiddenFrom, MIN_TIP, backSince } from './chat.js';
import { noBadWords } from './wordlist.js';
import { mayNotWrite } from './rules.js';
import { tryNow } from './setlist.js';
import { giftFor } from './gifts.js';
import { DEMO_POUND } from '../client/demo.js';
import { FALLBACK } from './rate.js';

// A message for the live chat: plain text, one paragraph, 120 letters at most (Rajesh 24 Dec: three lines of the comment box;
// the pages stop there too). Shown as text, never as HTML.
export const MOST_LETTERS = 120;
const clip = (text) => String(text || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, MOST_LETTERS);
// pence: a card tip's pounds (session 62b, stripe.js), put in the chat once Stripe says paid.
export async function addMessage(pass, text, sats = 0, mod = null, as = null, pence = 0, gift = null) {
  if (!clip(text) && !sats && !pence) return null;
  return (await (await messageSql(pass, text, sats, mod, as, pence, gift)).run()).meta.last_row_id;
}
// The same line as a statement, so a tip's is kept with its payment (gate.js grant).
// gift: whose name a gifted tip is on (gifts.js, as01c).
export async function messageSql(pass, text, sats = 0, mod = null, as = null, pence = 0, gift = null) {
  const t = clip(text);
  // Signed in with Nostr: their name goes with the message (as: a scripted line's). A mod's line shows the name the
  // artist gave them; signed in with Nostr too (session 55b), it's purple like any Nostr name.
  const row = as ? null : await nostrOf(pass);
  const nostr = as || handle(row);
  // A phone the artist quietened, or a Nostr key on their mute list (session 55c, chat.js): shown to that phone only.
  const hidden = !as && !mod && (await hiddenFrom(pass, row?.pubkey)) ? 2 : 0;
  return sql('INSERT INTO messages (at, pass, sats, text, mod, nostr, deleted, pence, gift) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', now(), pass, sats, t, mod?.name ?? null, nostr, hidden, pence, gift);
}
// Before a guest's words go out, with a tip or without: links are for the moderators.
export const noGuestLinks = (text) => async (c) => (hasLink(await text(c)) && !(await modOf(c))
  ? json({ error: 'no_links', detail: 'Links are for the moderators.' }, 400) : null);
// The X-Message header on a tip: URI-encoded, so any language survives the header.
export const tipMessage = (c) => { try { return decodeURIComponent(c.req.headers.get('X-Message') || ''); } catch { return ''; } };

// A demo's goal (dg01e3) counts every tip in its chat, the crowd's scripted ones and cards too, at the demo's own rate. Every other
// gig's: goalSats.
// By the minute (dg01f), each whole minute paid for fills it too, once: six pieces of ten seconds (setlist.js minute).
export const demoTipped = async () => {
  const [{ s }, minute] = await Promise.all([one(`SELECT COALESCE(SUM(sats), 0) + COALESCE(SUM(pence), 0) * ${DEMO_POUND / 100} AS s FROM messages WHERE deleted = 0`), kv.get('minute', null)]);
  if (!minute) return s;
  return s + Math.floor(((await one('SELECT COUNT(*) AS n FROM paid')).n - minute.from) / 6) * minute.sats;
};

// A real gig's goal (Rajesh, 30 Dec): everything given tonight, since the last New night. The tips and the paid minutes locked to
// the artist, and card tips in sats at the price when each was paid, less what's refunded.
export async function goalSats() {
  const start = await kv.get('nightStart', '');
  const [tips, minutes, cards] = await Promise.all([one("SELECT COALESCE(SUM(sats), 0) AS s FROM locked WHERE kind = 'tip' AND at >= ?", start), minutesPaid(start),
    all('SELECT pence - refunded AS pence, price FROM card_tips WHERE pence > refunded')]); // tonight's only: they go with each New night
  const last = cards.some((t) => !t.price) ? (await kv.get('rate'))?.gbp || FALLBACK.gbp : 0; // no price kept with it: the last one read
  return tips.s + minutes + cards.reduce((sum, t) => sum + Math.round((t.pence * 1e6) / (t.price || last)), 0);
}
// Six payments a minute from everyone watching: the sum so far is kept in memory, and each tick reads only the new ones.
const soFar = new WeakMap();
async function minutesPaid(start) {
  const stage = stageDb() || soFar; const had = soFar.get(stage); const from = had?.start === start ? had : { start, id: 0, sats: 0 };
  const more = await one("SELECT MAX(id) AS id, COALESCE(SUM(sats), 0) AS s FROM locked WHERE kind = 'piece' AND id > ? AND at >= ?", from.id, start);
  if (more.id) soFar.set(stage, { start, id: more.id, sats: from.sats + more.s });
  return from.sats + more.s;
}

// `me`: the phone asking (X-Pass). A quiet phone's own lines (deleted = 2) come back to it alone.
export const chatSince = async (c, after) => {
  const me = c.req.headers.get('X-Pass') || '';
  const LINE = 'SELECT m.id, m.pass, m.sats, m.pence, m.text, m.mod, m.nostr, m.gift, n.locked AS zap FROM messages m LEFT JOIN nutzaps n ON n.message = m.id';
  const [rows, gone, show, slow, busy, pin, cued, back, tipped, gift] = await Promise.all([
    all(`${LINE} WHERE m.id > ? AND (m.deleted = 0 OR (m.deleted = 2 AND m.pass = ?)) ORDER BY m.id DESC LIMIT 50`, after, me),
    all('SELECT id FROM messages WHERE (deleted = 1 OR (deleted = 2 AND pass != ?)) AND id > ?', me, Math.max(after - 60, 0)), // the page shows the last 60
    showOf(c), slowMode(), slowBusy(), pinned(), kv.get('cuedIds', []),
    // Lines brought back by Undo (or Stop on the mute list), older than this chat's last: sent again, marked back.
    after ? backSince(after).then((ids) => (ids.length ? all(`${LINE} WHERE m.id IN (SELECT value FROM json_each(?)) AND m.deleted = 0`, JSON.stringify(ids)) : [])) : [],
    tryNow().then((on) => (on ? demoTipped() : goalSats())), giftFor(c, me),
  ]);
  const scripted = new Set(cued);
  const backIds = new Set(back.map((m) => m.id)); // an example gig's scripted lines (setlist.js cue): the TV page lets them go first
  const words = show.comments !== false; // off: only the tips, without their words
  return {
    // A mod's name comes first, then the Mod tag (drawn by the page).
    messages: [...back, ...rows.reverse()].filter((m) => words || m.sats > 0 || m.pence > 0 || m.gift).map((m) => ({ id: m.id, sats: m.sats, ...(m.pence ? { pence: m.pence } : {}), text: words || (m.gift && !m.sats) ? m.text : '', ...(m.gift ? { gift: m.gift } : {}),
      who: m.mod || m.nostr || `guest ${String(m.pass || '').slice(0, 4)}`, ...(m.mod ? { mod: true } : {}), ...(m.nostr ? { nostr: true } : {}), ...(m.zap ? { nutzap: true } : {}), ...(scripted.has(m.id) ? { cue: true } : {}), ...(backIds.has(m.id) ? { back: true } : {}), ...(me && m.pass === me ? { mine: true } : {}) })), // mine: only ever said to the phone that wrote it
    slow, ...(busy ? { busy } : {}), ...((await tipOnly(show)) ? { tipOnly: true } : {}), pin: words ? pin : '',
    deleted: gone.map((r) => r.id), tipped, goals: show.goals.filter((g) => g.label && g.at), thanks: show.goalsThanks || '', ...(gift ? { gift } : {}),
  };
};

// The room's tippers screen (?top=1): tonight's three biggest tippers, by their tips' total. Tonight's chat is the
// chat not yet cleared (New night clears it), and a tip a mod deleted doesn't count, nor one that was a gift (as01c).
export const topTippers = async () => (await all(`SELECT MAX(mod) AS mod, MAX(nostr) AS nostr, MIN(pass) AS pass, SUM(sats) AS sats FROM messages
  WHERE sats > 0 AND deleted = 0 AND gift IS NULL GROUP BY COALESCE(mod, pass) ORDER BY sats DESC LIMIT 3`))
  .map((r) => ({ who: r.mod || r.nostr || `guest ${String(r.pass || '').slice(0, 4)}`, sats: r.sats, ...(!r.mod && r.nostr ? { nostr: true } : {}) }));

export function mountMessages(route, pass) {
  // ---- The live chat. Free messages: one per 10 s per phone, 30 s in slow mode; mods any time, and only they may post
  // links. Tips with a message arrive through the tip routes. Session 55c: every message is checked for slurs and the
  // artist's own words first (wordlist.js); on a gig whose comments need a tip, free ones wait for a mod (chat.js); a
  // busy chat turns slow mode on by itself (mods.js).
  const said = async (c) => (await body(c))?.text;
  route('POST', '/api/message', pass, noGuestLinks(said), noBadWords(said), async (c) => {
    const mod = await modOf(c);
    const show = await showOf(c);
    const last = mod || show.comments === false ? null : await one('SELECT at FROM messages WHERE pass = ? AND sats = 0 ORDER BY id DESC LIMIT 1', c.pass);
    const wait = (await slowMode()) ? SLOW : NORMAL;
    const no = mayNotWrite({ mod, comments: show.comments, tipOnly: !mod && (await tipOnly(show)), last: last?.at, now: Date.now(), wait });
    if (no === 'comments_off') return json({ error: no, detail: 'Comments are off for this gig.' }, 403);
    if (no === 'tip_words') return json({ error: no, detail: `Add a tip to send it: ${MIN_TIP} sats or more.` }, 403);
    if (no === 'too_soon') {
      const why = wait !== SLOW ? '.' : (await slowBusy()) ? ' while the chat is busy.' : ': slow mode is on.';
      return json({ error: 'too_soon', detail: `One message every ${wait / 1000} seconds${why}` }, 429);
    }
    const id = await addMessage(c.pass, await said(c), 0, mod);
    if (!id) return json({ error: 'empty' }, 400);
    if (!mod) await noteBusy();
    return json({ id: Number(id) });
  });
}
export function mountDelete(route, crew) {
  route('DELETE', /^\/api\/admin\/messages\/(?<id>\d+)$/, crew, async (c) => {
    await run('UPDATE messages SET deleted = 1 WHERE id = ?', Number(c.params.id));
    return json({ ok: true });
  });
}
