// Tip by card on a demo (dg01e3): the demo's own card, one press, nothing charged. As with its ticket (cardticket.js demoCard),
// all three or nothing: a demo's own stage, a Stripe test key, and the NutPub's demo account. Anywhere else there is no such
// route. The words a visitor typed never come here: the page draws them itself (client/viewer/try.js). fr01: an invited stage held to
// free tickets has the same card (cardticket.js demoCard).
import { run, kv } from './db.js';
import { current } from './shows.js';
import { json, body, now } from './http.js';
import { demoCard, DEMO_CARD, ONE_PRESS_MS } from './cardticket.js';
import { stripe, payAccount, stageTag, tipPence, fee, landTip, cardText } from './stripe.js';
import { noGuestLinks } from './messages.js';
import { noBadWords } from './wordlist.js';
import { held } from './onsale.js';
import { startCard, heldUp, BUSY } from './limits.js';

export const DEMO_TIP_FLOOR = 300; // £3, the least on the new show page

export function mountDemoTip(route, pass) {
  route('POST', '/api/card-tip/demo', pass, noGuestLinks(cardText), noBadWords(cardText), async (c) => {
    if (!(await demoCard())) return json({ error: 'not_found' }, 404);
    const pence = tipPence((await body(c))?.pence);
    const floor = held() ? 200 : DEMO_TIP_FLOOR; // an invited stage has the gig page's own box: £2, and the fan's words go in the chat (fr01)
    if (!pence || pence < floor) return json({ error: `A card tip is £${floor / 100} to £100.` }, 400);
    // One at a time for each phone, so two presses at once are one tip; a press cut off half way frees itself.
    const claim = `demoTip:${c.pass}`, at = Date.now();
    const { meta } = await run('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE CAST(kv.value AS INTEGER) < ?', claim, String(at), at - ONE_PRESS_MS);
    if (meta.changes !== 1) return json({ error: 'paying', detail: 'Your tip is still going through.' }, 409);
    try {
      const may = await startCard(c); // one internet address starts so many (limits.js)
      if (may.wait) { await heldUp(c, 'cards'); return json({ error: 'busy', detail: BUSY.card(may.wait) }, 429); }
      const { show, path } = await current(c);
      const pi = await stripe('POST', '/v1/payment_intents', { account: await payAccount(), form: {
        amount: String(pence), currency: 'gbp', application_fee_amount: String(fee(pence)), 'automatic_payment_methods[enabled]': 'true',
        description: `Tip for ${String(show?.artist || 'the artist').slice(0, 60)} on the NutPub`,
        'metadata[nutpub]': 'tip', 'metadata[gig]': path, 'metadata[stage]': stageTag(), ...DEMO_CARD } });
      if (pi.status !== 'succeeded') return json({ status: pi.status });
      await kv.set(`cardSaid:${pi.id}`, { pass: c.pass, text: held() && show?.comments !== false ? await cardText(c) : '', mod: null, at: now() }); // its line in the chat, once (landTip)
      await landTip(pi);
      return json({ status: 'succeeded', pence: pi.amount });
    } catch (e) { return json({ error: 'stripe', detail: e.message }, 502); } finally { await run('DELETE FROM kv WHERE key = ? AND value = ?', claim, String(at)); }
  });
}
