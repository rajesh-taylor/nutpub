// The takings key kept with the artist's passkey (session 76, se03; client/takings-seal.js). The stage keeps one sealed
// copy per passkey (kv 'takings-seal:<passkey id>'), bytes it can't open: only that passkey's PRF answer opens them, in the
// artist's browser. The setup key reads and writes them; only the artist's own passkeys for this stage (thenutpub.com's
// artist_keys and key_stages) may have one, never a producer's or a mod's. A copy is set once per passkey: the same
// again is fine, another is refused, so a stolen setup key can't swap one. The 12 words opening the gig
// (POST /api/recover) clear them all: the gig is off every passkey then, and the keys are new.
import { all, kv, run, stageDb } from './db.js';
import { json, body } from './http.js';
import { isTakingsSeal } from '../client/takings-seal.js';

const PREFIX = 'takings-seal:';
const MAX = 5;
const CRED = /^[A-Za-z0-9_-]{16,256}$/;

// The artist's passkeys for this stage (their ids), from thenutpub.com's D1.
async function passkeysOf(c) {
  const DB = c.env?.DB;
  const stage = stageDb()?.id;
  if (!DB || !stage) return [];
  const { results } = await DB.prepare("SELECT a.id FROM artist_keys a JOIN key_stages k ON k.key = COALESCE(a.artist, a.id) WHERE k.stage = ? AND k.role = 'artist' ORDER BY a.created")
    .bind(stage).all();
  return results.map((r) => r.id);
}
const seals = async () => Object.fromEntries((await all('SELECT key, value FROM kv WHERE key LIKE ?', `${PREFIX}%`))
  .map((r) => [r.key.slice(PREFIX.length), JSON.parse(r.value)]));
export const clearTakingsSeals = () => run('DELETE FROM kv WHERE key LIKE ?', `${PREFIX}%`);

export function mountTakingsSeal(route, admin) {
  const onStage = () => (stageDb()?.id ? null : json({ error: 'not_found' }, 404));

  // Cellar: which passkeys could keep a copy, and the copies kept.
  route('GET', '/api/admin/takings-seal', onStage, admin, async (c) => json({ passkeys: await passkeysOf(c), seals: await seals() }));

  route('PUT', '/api/admin/takings-seal', onStage, admin, async (c) => {
    const b = await body(c);
    const cred = String(b?.cred || '');
    const sealed = String(b?.sealed || '');
    if (!CRED.test(cred) || !isTakingsSeal(sealed)) return json({ error: 'bad_seal' }, 400);
    if (!(await passkeysOf(c)).includes(cred)) return json({ error: 'not_yours', detail: 'That passkey doesn’t open this stage.' }, 403);
    const have = await seals();
    if (have[cred] && have[cred] !== sealed) return json({ error: 'set', detail: 'This passkey already keeps a copy.' }, 409);
    if (!have[cred] && Object.keys(have).length >= MAX) return json({ error: 'full', detail: `${MAX} passkeys keep a copy already.` }, 409);
    await kv.set(PREFIX + cred, sealed);
    return json({ ok: true });
  });
}
