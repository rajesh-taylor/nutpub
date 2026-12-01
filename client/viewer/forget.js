// Forget this night (session 78, pr05): once the night is over and nothing here is still money, the fan can clear what
// this browser keeps of it: the wallet's list of payments and its spent coins, the ticket, its passkey's user ID, the
// tab's budget and card notes. The NutPub's own copy goes after 7 days anyway (the line above it says so).
// Left alone: the £/€ choice, anything of the artist's, a moderator's or a judge's in the same browser.
import { tidyPasskeys, handleOf } from '../passkey.js';
import { userIdOf } from '../ticket.js';
import { pass, wallet } from '../viewer.js';
import { $, KEEP } from './base.js';

const DONE = 'nutpub-forgot'; // this tab, across the reload: says it's done
const FAN = (k) => [`nutpub-ticket${k}`, `nutpub-pass${k}`, `nutpub-budget${k}`, `nutpub-card${k}`, `nutpub-fees${k}`,
  `nutpub-had${k}`, `nutpub-drink-due${k}`, 'nutpub-handle', 'nutpub-keep-skip', 'nutpub-nostr-connect'];

let done = false; // read once: the line shows on this page only
try { done = !!sessionStorage.getItem(DONE); sessionStorage.removeItem(DONE); } catch {}
let asked = null; // the mint is asked once per page, not every tick
export function forgetOffer(closed, left) {
  $('forgot').hidden = !done;
  if (done || !closed || left) { $('forget-night').hidden = true; return; }
  (asked ??= wallet.forgettable().catch(() => false)).then((ok) => { $('forget-night').hidden = !ok; });
}

$('forget-go').onclick = async () => {
  const btn = $('forget-go');
  btn.disabled = true;
  if (!(await wallet.forgettable().catch(() => false))) { // a note sent home that no wallet has taken yet, say
    $('forget-say').textContent = 'Some sats are still on their way. Try again in a minute.';
    btn.disabled = false;
    return;
  }
  // The ticket's passkey: the password manager is told it's gone (where the browser can say so).
  for (const id of [userIdOf(pass, KEEP), handleOf(pass)]) tidyPasskeys(id, []);
  await wallet.forget();
  try {
    for (const k of FAN(KEEP)) localStorage.removeItem(k);
    sessionStorage.removeItem(`nutpub-open${KEEP}`);
    sessionStorage.setItem(DONE, '1');
  } catch {}
  location.replace(location.pathname + location.search);
};
