// Stripe's notes, on the stage they're for (session 81; webhook.js checked the signature and picked the stage). The
// note only says which payment: the stage asks Stripe itself what happened to it, on its own artist's account, and
// does what the fan's page would have done (a card tip kept and in the chat, a ticket made), once. Refunds the artist
// gives in Stripe: kept for Takings, the NutPub's fee given back in the same share, a ticket refunded in full stopped.
import { stripe, stripeAccount, stageTag, landTip } from './stripe.js';
import { landTicket, ticketRefunded } from './cardticket.js';
import { run, one } from './db.js';

// The NutPub's fee back, in the same share as the refund (all of it for a full refund). The application fee lives on the
// NutPub's own Stripe account; Stripe's figures say how much is back already, and the key makes a repeat a no-op.
// Gives back the pence of the fee now returned.
export async function feeBackFor(charge, amount) {
  const feeId = typeof charge?.application_fee === 'string' ? charge.application_fee : charge?.application_fee?.id;
  if (!feeId || !amount) return 0;
  const fee = await stripe('GET', `/v1/application_fees/${feeId}`);
  const want = Math.min(fee.amount, Math.round((fee.amount * Math.min(charge.amount_refunded || 0, amount)) / amount));
  if (want > (fee.amount_refunded || 0)) {
    await stripe('POST', `/v1/application_fees/${feeId}/refunds`, { form: { amount: String(want - (fee.amount_refunded || 0)), 'metadata[nutpub]': 'artist_refund' },
      idem: `nutpub-fee-back-${feeId}-${want}` });
  }
  return Math.max(want, fee.amount_refunded || 0);
}

// One note: { type, pi, account }. Gives back { retry: true } when it should come again later (Stripe resends).
export async function onStripeEvent({ type, pi: id, account }) {
  if (!account || account !== (await stripeAccount())) return { ignored: 'account' };
  const pi = await stripe('GET', `/v1/payment_intents/${id}?expand[]=latest_charge.balance_transaction`, { account });
  if (pi.metadata?.stage !== stageTag()) return { ignored: 'stage' }; // the demo account is shared by judges' stages
  const what = pi.metadata?.nutpub;
  if (type === 'payment_intent.succeeded') {
    if (pi.status !== 'succeeded') return { ignored: 'status' };
    if (what === 'tip') { await landTip(pi); return { done: 'tip' }; }
    if (what === 'ticket') return landTicket(pi, account);
    return { ignored: 'what' };
  }
  if (type === 'charge.refunded') {
    const charge = pi.latest_charge;
    if (!charge?.amount_refunded) return { ignored: 'no_refund' };
    if (what === 'tip') {
      const row = await one('SELECT pence FROM card_tips WHERE pi = ?', id);
      if (!row) return { ignored: 'unknown_tip' };
      await run('UPDATE card_tips SET refunded = ?, fee_back = ? WHERE pi = ?', Math.min(charge.amount_refunded, row.pence), await feeBackFor(charge, pi.amount), id);
      return { done: 'tip_refund' };
    }
    if (what === 'ticket') {
      if (!(await one('SELECT 1 AS x FROM card_tickets WHERE pi = ?', id))) return { ignored: 'unknown_ticket' }; // the NutPub's own refund
      return { done: (await ticketRefunded(pi, await feeBackFor(charge, pi.amount))) ? 'ticket_refund' : 'none' };
    }
  }
  return { ignored: 'type' };
}
