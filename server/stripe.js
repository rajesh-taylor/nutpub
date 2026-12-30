// Stripe Connect (session 62): fans pay by card straight into the artist's own Stripe account. The artist is the
// merchant (direct charges): Stripe pays the artist, takes its own fee from them and hands the NutPub its share as an
// application fee. The NutPub never holds the money, asks nobody for an email (Stripe's own pages ask the artist) and,
// for now, runs on test keys only (config.js).
// Cellar's Connect with Stripe: the stage keeps one thing, the artist's Stripe account id (kv 'stripe'). Accounts are
// made with Stripe's Accounts v2 (it refuses v1 for new platforms): the full Stripe Dashboard, Stripe collects its fees
// from the artist and carries losses, the artist fills in Stripe's hosted onboarding.
import { kv, one, all, run, siteUrl, stageDb } from './db.js';
import { current } from './shows.js';
import { STRIPE_SECRET_KEY, STRIPE_PUBLISHABLE_KEY, FEE_PERCENT } from './config.js';
import { json, body, now } from './http.js';
import { addMessage, noGuestLinks } from './messages.js';
import { noBadWords } from './wordlist.js';
import { modOf } from './mods.js';
import { walletDomain } from './wallets.js';
import { startCard, heldUp, BUSY } from './limits.js';
import { held, paidOn } from './onsale.js';
import { rateKept } from './rate.js';

const API = 'https://api.stripe.com';
const V2_VERSION = '2026-11-18.endive'; // the version Stripe named when it refused v1 accounts (25 Nov 2026)
export const stripeOn = () => !!(STRIPE_SECRET_KEY && STRIPE_PUBLISHABLE_KEY);
export const testKey = () => /^[rs]k_test_/.test(STRIPE_SECRET_KEY); // Stripe's test mode: no money moves

// One call to Stripe. v2 takes JSON; v1 takes a form. `account`: on the artist's own account (a direct charge).
// idem: Stripe's Idempotency-Key, so the same request sent twice is done once (session 81: the fee given back).
export async function stripe(method, path, { json, form, account, idem } = {}) {
  const v2 = path.startsWith('/v2/');
  const headers = { Authorization: `Bearer ${STRIPE_SECRET_KEY}` };
  if (v2) headers['Stripe-Version'] = V2_VERSION;
  if (account) headers['Stripe-Account'] = account;
  if (idem) headers['Idempotency-Key'] = idem;
  let body;
  if (json) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  if (form) { headers['Content-Type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(form).toString(); }
  const r = await fetch(`${API}${path}`, { method, headers, body, signal: AbortSignal.timeout(10000) }).catch((e) => { // too slow, or not there: the fan reads this one
    console.log(`stripe ${method} ${path.split('?')[0]} ${e.name}`);
    throw new Error('Stripe is slow to answer. Try again in a minute.');
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.log(`stripe ${method} ${path.split('?')[0]} ${r.status} ${String(data.error?.message || data.error?.code || '').slice(0, 200)}`);
    throw Object.assign(new Error('Stripe didn’t answer as expected. Try again in a minute.'), { stripe: r.status, why: data.error?.code });
  }
  return data;
}

export const stripeAccount = async () => (await kv.get('stripe', null))?.account || null;
// Which stage a payment is for (session 81): on every payment the NutPub makes, so Stripe's notes (webhook.js) find it.
export const stageTag = () => stageDb()?.id || 'apex';

// Judges' gigs (session 63, Rajesh 26 Nov): one press links a judge's stage to the NutPub's demo artist account, a
// Stripe test account already through Stripe's pages, so judges try card tips without filling them in. Test mode
// only (config.js takes test keys only); a real artist still connects their own account. Keep this account when
// tidying Stripe's test accounts.
export const DEMO_ACCOUNT = 'acct_1UfoVe9YLAboalr7';
// Whose account fans' payments go through: the artist's own, or on a stage held to free tickets (onsale.js, fr01) the
// NutPub's demo account, whatever the artist has connected.
export const payAccount = async () => (held() ? DEMO_ACCOUNT : stripeAccount());
const judgeStage = async () => !!(await kv.get('setlist', null))?.only;
// Session 63b (Rajesh 26 Nov): a judge's stage starts with card tips on, on the demo account, on all three gigs:
// nothing to press, and a judge who comes back to any gig can tip by card. A stage with its own account keeps it.
export async function demoOn() {
  if (!stripeOn() || !(await judgeStage()) || (await stripeAccount())) return false;
  await kv.set('stripe', { account: DEMO_ACCOUNT, on: true, demo: true, made: new Date().toISOString() });
  return true;
}

// Where the artist's account stands, in Cellar's words: none, unfinished (Stripe still needs details), checking
// (Stripe is looking at them; a few seconds after their last page, longer if it asks for a document) or on.
export function cardState(acct) {
  const cards = acct?.configuration?.merchant?.capabilities?.card_payments;
  if (cards?.status === 'active') return 'on';
  // Session 63: restricted alone isn't unfinished. Right after the artist's last Submit, Stripe keeps cards restricted
  // while it checks (a minute or more); only something asked of the artist (an entry awaiting the user, or
  // "provide_info") sends them back to Stripe's pages.
  const due = (acct?.requirements?.entries || []).some((e) => e.awaiting_action_from === 'user')
    || (cards?.status_details || []).some((d) => d.resolution === 'provide_info');
  if (due || !cards) return 'unfinished';
  return 'checking';
}

async function status(c) {
  const account = await stripeAccount();
  if (!account) return { state: 'none', judge: await judgeStage() };
  const acct = await stripe('GET', `/v2/core/accounts/${account}?include=configuration.merchant&include=requirements`);
  const state = cardState(acct);
  // Kept, so the fan's page knows card tips are on without asking Stripe on every visit.
  const saved = await kv.get('stripe', {});
  if (saved.on !== (state === 'on')) await kv.set('stripe', { ...saved, on: state === 'on' });
  // Apple Pay and Google Pay (session 86): this stage's address registered on the artist's account, once cards are on.
  const wallets = state === 'on' ? await walletDomain(c, account) : null;
  return { state, name: acct.display_name || null, demo: !!saved.demo, wallets };
}

// Card tips are on: this site has Stripe keys and the artist's account takes cards (Cellar saw it so).
// fr01: held to free tickets, the demo card works before the artist has connected anything; selling for real, a test key's
// card buys nothing.
const realCards = () => stripeOn() && !(paidOn() && testKey());
export const cardTipsOn = async () => (held() ? stripeOn() : realCards() && !!(await kv.get('stripe', null))?.on);
// For the fan's page: what Stripe's card box needs (both public: the publishable key and the artist's account id).
export async function cardTipsInfo() {
  if (held()) return stripeOn() ? { pk: STRIPE_PUBLISHABLE_KEY, account: DEMO_ACCOUNT, demo: true } : null;
  const saved = realCards() ? await kv.get('stripe', null) : null;
  return saved?.on ? { pk: STRIPE_PUBLISHABLE_KEY, account: saved.account } : null;
}

// What Stripe took and what it pays the artist, from Stripe's own record of the charge (its fee depends on the card).
// Not there yet: left out, and Takings asks again.
export function fees(pi) {
  const bt = pi.latest_charge?.balance_transaction;
  if (!bt || typeof bt !== 'object') return {};
  const stripeFee = (bt.fee_details || []).filter((f) => f.type === 'stripe_fee').reduce((t, f) => t + f.amount, 0);
  return { stripeFee, net: bt.net };
}

// Stripe's figures for a row not settled when it was kept (tips and tickets alike), asked about again for Takings.
async function settle(table, account) {
  const rows = await all(`SELECT * FROM ${table}`);
  for (const r of rows) {
    if (r.net != null || !account) continue;
    try {
      const f = fees(await stripe('GET', `/v1/payment_intents/${r.pi}?expand[]=latest_charge.balance_transaction`, { account }));
      if (f.net != null) { await run(`UPDATE ${table} SET stripe_fee = ?, net = ? WHERE pi = ?`, f.stripeFee, f.net, r.pi); r.stripe_fee = f.stripeFee; r.net = f.net; }
    } catch { /* Stripe away: Takings says so */ }
  }
  return rows;
}
// Card tips kept in kv until session 81 (a list): moved into card_tips once, so a gig on tonight keeps them.
async function oldTips() {
  const tips = await kv.get('cardTips', null);
  if (!tips) return;
  for (const t of tips) await run('INSERT OR IGNORE INTO card_tips (pi, pence, fee, stripe_fee, net, at) VALUES (?, ?, ?, ?, ?, ?)', t.id, t.pence, t.fee || 0, t.stripeFee ?? null, t.net ?? null, t.at || now());
  await run("DELETE FROM kv WHERE key = 'cardTips'");
}

// Tonight's card money, for Takings: null when this gig has no card tips and card tips aren't on (Takings then looks
// as it did). Payments whose fees Stripe hadn't settled at the time are asked about once more here.
// Session 81: refunds the artist gave in Stripe come off. Stripe keeps its own fee on a refund; the NutPub gives its fee
// back (fee_back), so the artist's figure is Stripe's net, less the refunds, plus the fee back.
export async function cardMoney() {
  await oldTips();
  const on = await cardTipsOn();
  const account = await payAccount();
  const tips = await settle('card_tips', account);
  const tickets = await settle('card_tickets', account);
  if (!tips.length && !tickets.length && !on) return null;
  const all2 = [...tips, ...tickets];
  const sum = (rows, k) => rows.reduce((n, t) => n + (t[k] || 0), 0);
  const known = all2.every((t) => t.net != null);
  const refunded = sum(all2, 'refunded'), back = sum(all2, 'fee_back');
  const ticketsBack = tickets.filter((t) => (t.refunded || 0) >= t.pence).length;
  return { on, demo: !!(await kv.get('stripe', null))?.demo, count: tips.length, tipPence: sum(tips, 'pence'),
    tickets: tickets.length, ticketPence: sum(tickets, 'pence'),
    ...(refunded ? { refunds: all2.filter((t) => t.refunded > 0).length, refundPence: refunded, ticketsBack } : {}),
    pence: sum(all2, 'pence') - refunded, nutpub: sum(all2, 'fee') - back,
    stripeFee: known ? sum(all2, 'stripe_fee') : null, net: known ? sum(all2, 'net') - refunded + back : null };
}

// A card tip, in pence: £2 to £100 (Rajesh 4 Dec, session 82: Stripe keeps a fixed fee from every card payment, so a
// smaller tip would lose too much of itself; Stripe's own least in pounds is 30p).
export const TIP_FLOOR_PENCE = 200;
export const tipPence = (x) => (Number.isInteger(x) && x >= TIP_FLOOR_PENCE && x <= 10000 ? x : null);
export const fee = (pence) => Math.round((pence * FEE_PERCENT) / 100);

// The words with a card tip (session 62b, the comment box's £ card): the same checks as a sats comment's (links are
// for the moderators; the slur list and the artist's own words), at most 120 letters (messages.js clips them).
export const cardText = async (c) => String((await body(c))?.text || '');

export function mountStripe(route, admin, pass) {
  // Cellar's panel. off: this server has no Stripe keys (a judge sees no panel, nothing changes).
  route('GET', '/api/admin/stripe', admin, async (c) => {
    if (!stripeOn()) return json({ off: true });
    try { return json({ ...(await status(c)), freeOnly: held() }); } catch (e) { return json({ error: e.message }, 502); }
  });
  // Connect with Stripe: the artist's account (made once, then kept), and a fresh link into Stripe's own pages. Back
  // to Cellar either way (finished, or the link ran out). The page's own address, so localhost comes back to localhost.
  route('POST', '/api/admin/stripe/connect', admin, async (c) => {
    if (!stripeOn()) return json({ error: 'Card payments aren’t on for this site yet.' }, 400);
    try {
      // What the NutPub already knows, so Stripe's pages ask fewer questions (Rajesh 25 Nov): the artist's name, their
      // NutPub page as the website and the industry (MCC 7929: bands, orchestras and entertainers). Never an email: Stripe
      // asks the artist for that itself. Not the product description: Stripe clears it when it makes the onboarding link
      // (seen 25 Nov), to have it in the artist's own words.
      const { show, path } = await current(c);
      const name = String(show?.artist || '').trim().slice(0, 60) || undefined;
      const profile = { business_url: `${siteUrl(c)}${path}`, doing_business_as: name };
      let account = await stripeAccount();
      if (!account) {
        const acct = await stripe('POST', '/v2/core/accounts', { json: {
          display_name: name, dashboard: 'full', identity: { country: 'gb' },
          configuration: { merchant: { mcc: '7929', capabilities: { card_payments: { requested: true } } } },
          defaults: { responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' }, profile },
        } });
        account = acct.id;
        await kv.set('stripe', { account, made: new Date().toISOString() });
      } // Once the artist has opened Stripe's pages the details are theirs: Stripe refuses the NutPub's changes (403).
      const back = `${c.url.origin}/cellar#stripe`;
      const link = await stripe('POST', '/v2/core/account_links', { json: { account, use_case: { type: 'account_onboarding',
        account_onboarding: { refresh_url: back, return_url: back } } } });
      return json({ url: link.url });
    } catch (e) { return json({ error: e.message }, 502); }
  });

  // Try it with the demo account (judges' gigs only; see DEMO_ACCOUNT): nothing to fill in, cards on at once.
  route('POST', '/api/admin/stripe/demo', admin, async (c) => {
    if (!stripeOn()) return json({ error: 'Card payments aren’t on for this site yet.' }, 400);
    if (!(await judgeStage())) return json({ error: 'The demo account is for the judges’ gigs only.' }, 403);
    if (await stripeAccount()) return json({ error: 'This stage already has a Stripe account.' }, 409);
    await demoOn(); // stages made before 26 Nov's afternoon: one press, as before
    return json({ state: 'on', demo: true, wallets: await walletDomain(c, DEMO_ACCOUNT) });
  });

  // Tip by card, from the fan's page. A direct charge on the artist's own account: the artist is the merchant, Stripe
  // pays them and hands the NutPub its share as an application fee. The fan's card details go to Stripe's own box on the
  // page, never here; no email asked. Made when the fan presses Pay, so nothing is left half-made by browsing.
  // Session 62b: every card tip goes in the live chat once Stripe says paid, as a sats tip does, tagged with its pounds;
  // from the comment box, with the fan's words. The words stay here, kept by Stripe's payment id (kv cardSaid:<id>),
  // and never go to Stripe.
  route('POST', '/api/card-tip', pass, noGuestLinks(cardText), noBadWords(cardText), async (c) => {
    const pence = tipPence((await body(c))?.pence);
    if (!pence) return json({ error: 'A card tip is £2 to £100.' }, 400);
    if (held()) return json({ error: 'A demo: only the demo card here.', demo: true }, 409);
    const account = await stripeAccount();
    if (!(await cardTipsOn()) || !account) return json({ error: 'Card tips aren’t on for this gig.' }, 400);
    const may = await startCard(c); // one internet address starts so many (limits.js)
    if (may.wait) { await heldUp(c, 'cards'); return json({ error: 'busy', detail: BUSY.card(may.wait) }, 429); }
    try {
      const { show, path } = await current(c);
      const pi = await stripe('POST', '/v1/payment_intents', { account, form: {
        amount: String(pence), currency: 'gbp', application_fee_amount: String(fee(pence)),
        'automatic_payment_methods[enabled]': 'true',
        description: `Tip for ${String(show?.artist || 'the artist').slice(0, 60)} on the NutPub`,
        'metadata[nutpub]': 'tip', 'metadata[gig]': path, 'metadata[stage]': stageTag(),
      } });
      const mod = await modOf(c);
      await kv.set(`cardSaid:${pi.id}`, { pass: c.pass, text: show?.comments === false ? '' : await cardText(c),
        mod: mod ? { name: mod.name } : null, at: now() }); // at: cleared 7 days on if never checked (closing.js)
      return json({ secret: pi.client_secret });
    } catch (e) { return json({ error: e.message }, 502); }
  });
  // After Stripe's box says paid: the NutPub asks Stripe itself (the page's word isn't proof) and keeps the tip for
  // Takings, once, and its line in the chat, once. Since session 81 Stripe's own note (webhook.js) does the same, so a
  // tip from a closed tab still lands; whichever comes first keeps it, the other finds it kept.
  route('POST', '/api/card-tip/check', async (c) => {
    const id = String((await body(c))?.id || '');
    const account = await payAccount();
    if (!/^pi_[A-Za-z0-9]{8,64}$/.test(id) || !account) return json({ error: 'Not a card tip.' }, 400);
    try {
      const pi = await stripe('GET', `/v1/payment_intents/${id}?expand[]=latest_charge.balance_transaction`, { account });
      if (pi.metadata?.nutpub !== 'tip') return json({ error: 'Not a card tip.' }, 400);
      if (pi.status !== 'succeeded') return json({ status: pi.status });
      await landTip(pi);
      return json({ status: 'succeeded', pence: pi.amount });
    } catch (e) { return json({ error: e.message }, 502); }
  });
}

// A card tip Stripe says is paid (pi: Stripe's own record, asked by the NutPub): kept for Takings once (card_tips, keyed
// by Stripe's payment id), and its line in the chat once (the words taken from kv in one statement).
export async function landTip(pi) {
  await oldTips();
  await run('INSERT OR IGNORE INTO card_tips (pi, pence, fee, stripe_fee, net, refunded, at, price) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    pi.id, pi.amount, pi.application_fee_amount || 0, fees(pi).stripeFee ?? null, fees(pi).net ?? null, pi.latest_charge?.amount_refunded || 0, now(), (await rateKept())?.gbp ?? null);
  const said = await one('DELETE FROM kv WHERE key = ? RETURNING value', `cardSaid:${pi.id}`);
  if (said) { const w = JSON.parse(said.value); await addMessage(w.pass, w.text, 0, w.mod, null, pi.amount); }
}
