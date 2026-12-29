// Sign in on your phone: Plan gig, signed in on a computer, shows a QR that signs a phone in once. The QR carries a
// one-time code, not the setup key: it works once, for 5 minutes, so a photo of the screen later opens nothing.
// The phone trades the code for the key (kept in that browser, as the private setup link would be).
import { kv, one, adminKey } from './db.js';
import { json, body, randomHex } from './http.js';

export const HANDOFF_MS = 5 * 60 * 1000;
const sha = async (text) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');

// A new code replaces any earlier one: only the latest QR works. door: from Who's on the door? (Your ticket): the phone that
// uses it is the door phone, said once it has (kv 'doorMine', crew.js), never when the code is only shown.
export async function makeHandoff(at = Date.now(), { door = false } = {}) {
  const code = randomHex(16);
  await kv.set('handoff', { hash: await sha(code), until: at + HANDOFF_MS, ...(door ? { door } : {}) });
  return code;
}

// The code once, inside its 5 minutes: the key. Anything else: null. Used or not, a right code is spent.
export async function takeHandoff(code, at = Date.now()) {
  const saved = await kv.get('handoff');
  if (!saved || typeof code !== 'string' || !/^[0-9a-f]{32}$/.test(code)) return null;
  if ((await sha(code)) !== saved.hash) return null;
  // Spent in one statement, so two phones scanning at once can't both get in.
  const gone = await one("DELETE FROM kv WHERE key = 'handoff' AND value = ? RETURNING key", JSON.stringify(saved));
  if (!gone || at > saved.until) return null;
  if (saved.door) await kv.set('doorMine', true);
  return adminKey();
}

// landsOn: where this stage goes next (app.js), said with the key so the page needn't ask again. first: and what that page starts from.
export function mountHandoff(route, admin, landsOn = async () => ({})) {
  route('POST', '/api/admin/handoff', admin, async (c) => json({ code: await makeHandoff(Date.now(), { door: (await body(c))?.door === true }), ms: HANDOFF_MS }));
  route('POST', '/api/handoff', async (c) => {
    const { code, first } = (await body(c)) || {};
    const key = await takeHandoff(code);
    return key ? json({ key, ...(await landsOn(c, key, first === true)) }) : json({ error: 'handoff', detail: 'That code has been used or has run out: make a new one on Plan gig.' }, 403);
  });
}
