// The fan's coins checked offline (session 78, pr05): each coin's DLEQ proof (NUT-12) against the public key the mint
// published for its keyset and amount, as kept in this browser. No question to the mint. A coin with no proof, or one
// signed with a key the mint didn't publish (a key kept for one fan, to follow them), counts as bad. The same check as
// the 402 gate's (server/gate.js), on the fan's side. `keysetOf(coin)`: { id, keys: { amount: pubkey } }, or null.
import { hasValidDleq } from '@cashu/cashu-ts';

export async function badCoins(coins, keysetOf) {
  let bad = 0;
  for (const p of coins) {
    const ks = await keysetOf(p);
    let ok = false;
    try { ok = !!ks && hasValidDleq(p, ks, { require: true }); } catch {} // an amount the keyset lacks, a point that isn't one
    if (!ok) bad++;
  }
  return bad;
}
