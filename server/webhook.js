// Stripe's notes (session 81): Stripe tells the NutPub itself when a card tip or ticket is paid, or refunded, so a fan
// who closes the tab still gets the ticket and the tip still reaches the chat and Takings. One address for every
// artist's account (a Connect webhook): https://thenutpub.com/api/stripe/webhook. Each payment names its stage in its
// metadata (stage: the stage's id, or 'apex' for Longy's); the note goes to that stage inside the Worker, never over the
// web. The stage doesn't take the note's word for anything either: it asks Stripe itself (stripe-events.js).
//
// The signature: Stripe signs each note with HMAC-SHA256, keyed by the webhook's signing secret (whsec_…, a Worker
// secret; nutpub-local.env locally), over "<time>.<the note's exact text>". WebCrypto checks it (crypto.subtle.verify
// compares in constant time; nothing hand-made), and a note more than five minutes from now is refused, so an old one
// can't be sent again. The secret has this one job. Nothing here is encrypted.
import { STRIPE_WEBHOOK_SECRET } from './config.js';
import { stripe } from './stripe.js';
import { bytesOf } from './http.js';

export const TOLERANCE = 300; // seconds either side of now
const MAX_BYTES = 256 * 1024;
const enc = new TextEncoder();
const PI = /^pi_[A-Za-z0-9]{8,64}$/;
export const STRIPE_EVENTS = ['payment_intent.succeeded', 'charge.refunded'];

// The Stripe-Signature header: t=<seconds>,v1=<hex>[,v1=<hex>…] (more than one v1 while a secret is being rolled).
export function parseSignature(header) {
  let t = null; const v1 = [];
  for (const part of String(header || '').split(',')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const k = part.slice(0, i).trim(), v = part.slice(i + 1).trim();
    if (k === 't' && /^\d{1,12}$/.test(v)) t = Number(v);
    if (k === 'v1' && /^[0-9a-f]{64}$/.test(v)) v1.push(v);
  }
  return { t, v1 };
}
const hexBytes = (h) => Uint8Array.from(h.match(/../g), (b) => parseInt(b, 16));

// True only for a note Stripe signed with this secret, within five minutes of now (seconds).
export async function stripeSigned(secret, header, raw, nowSec = Math.floor(Date.now() / 1000)) {
  if (!secret) return false;
  const { t, v1 } = parseSignature(header);
  if (t == null || !v1.length || Math.abs(nowSec - t) > TOLERANCE) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const data = enc.encode(`${t}.${raw}`);
  for (const sig of v1) if (await crypto.subtle.verify('HMAC', key, hexBytes(sig), data)) return true;
  return false;
}

const say = (status, text) => new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

// POST /api/stripe/webhook on thenutpub.com (index.js). toStage(stage, event) runs the event on that stage and gives
// back what happened; a retry asks Stripe to send the note again later (any answer but 2xx does).
export async function stripeWebhook(req, toStage, { secret = STRIPE_WEBHOOK_SECRET, nowSec } = {}) {
  if (req.method !== 'POST') return say(405, 'POST only');
  if (!secret) return say(503, 'No webhook here yet.');
  let raw;
  try { raw = new TextDecoder().decode(await bytesOf(req, MAX_BYTES)); } catch (e) { if (e.status === 413) return say(413, 'Too big.'); throw e; }
  if (!(await stripeSigned(secret, req.headers.get('stripe-signature'), raw, nowSec))) return say(400, 'Not signed by Stripe.');
  let ev;
  try { ev = JSON.parse(raw); } catch { return say(400, 'Not JSON.'); }
  // Test mode only for now (config.js takes test keys only); anything else is noted and left.
  if (ev.livemode || !STRIPE_EVENTS.includes(ev.type)) return say(200, 'Not for the NutPub.');
  const account = String(ev.account || '');
  const obj = ev.data?.object || {};
  const pi = ev.type === 'payment_intent.succeeded' ? obj.id : obj.payment_intent;
  if (!/^acct_[A-Za-z0-9]{6,64}$/.test(account) || !PI.test(String(pi || ''))) return say(200, 'Not for the NutPub.');
  try {
    // The stage it's for: on the payment itself (a refund's charge may not carry it: then Stripe is asked).
    let stage = obj.metadata?.stage;
    if (!stage && ev.type !== 'payment_intent.succeeded') stage = (await stripe('GET', `/v1/payment_intents/${pi}`, { account })).metadata?.stage;
    if (!stage) return say(200, 'Not for the NutPub.'); // a payment made before session 81, or not the NutPub's
    const done = await toStage(String(stage), { type: ev.type, pi, account });
    if (done?.retry) return say(500, 'Try again later.');
    return say(200, 'OK');
  } catch (e) {
    console.log(`stripe note ${ev.id || ''} ${ev.type}: ${String(e.message || e).slice(0, 200)}`);
    return say(500, 'Try again later.');
  }
}
