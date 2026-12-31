// Is this the NutPub asking (np01)? Its own sign-in, made and kept on thenutpub.com (landlord.js), read there by every stage: the
// artist's own database has nothing of it, so nothing an artist, a producer or a mod does can end it. It says who's looking,
// and no more: it's never a mod's, a producer's or the artist's key, and no address but the ones that ask houseOf knows it.
import { stageDb } from './db.js';

export const sha = async (text) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
export const front = (c, text, ...args) => c.env.DB.prepare(text).bind(...args); // thenutpub.com's own database
export const LIST = '*'; // the list's sign-in; a gig's has that stage's id ('' on thenutpub.com's own)
const KEY = /^[0-9a-f]{64}$/;
// The sign-in behind this request, or null: { key, until, fresh }. For one place: the list, or this stage.
export async function signedIn(c, place) {
  const token = c.req?.headers.get('X-Landlord') || '';
  if (!KEY.test(token) || !c.env?.DB) return null;
  return front(c, 'SELECT s.hash, s.key, s.until, s.fresh FROM landlord_in s JOIN landlord_keys k ON k.id = s.key WHERE s.hash = ? AND s.stage = ? AND s.until > ?', await sha(token), place, Date.now()).first();
}
// At this gig, once a request.
export const houseOf = (c) => (c.house ??= signedIn(c, stageDb()?.id ?? ''));
