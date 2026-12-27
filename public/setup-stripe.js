// Cellar's Card payments row (setup.html). Was inline in setup.html until session 69.
// Cellar's Card payments (session 62): Connect with Stripe once; Stripe's own pages do the rest and send the artist
// back here (#stripe). Stripe takes a few seconds to say yes after its last page, so a "checking" answer asks again.
if (document.body.dataset.room === 'cellar') {
  let key = null;
  try { key = localStorage.getItem('nutpub-admin'); } catch {}
  const card = document.getElementById('stripe-card');
  const line = document.getElementById('stripe-line');
  const back = location.hash === '#stripe';
  if (back) history.replaceState(null, '', location.pathname);
  const ask = (method, path) => fetch(path, { method, headers: { 'X-Admin': key || '' } }).then(async (r) => ({ ok: r.ok, ...(await r.json().catch(() => ({}))) }));
  const el = (tag, props, ...kids) => { const x = Object.assign(document.createElement(tag), props); x.append(...kids); return x; };
  const tick = () => el('b', { className: 'ok-tick', textContent: '✓ ' });
  // Amber only on the next thing to press (session 47): not while Cellar still asks for the 12 words.
  const connect = (label, primary) => {
    if (document.querySelector('#words-line .btn.primary')) primary = false;
    const b = el('button', { type: 'button', className: primary ? 'btn primary' : 'btn quiet', textContent: label });
    b.onclick = async () => {
      b.disabled = true; b.textContent = 'Opening Stripe…';
      const r = await ask('POST', '/api/admin/stripe/connect').catch(() => ({}));
      if (r.url) { location.href = r.url; return; }
      b.disabled = false; b.textContent = label;
      line.append(el('span', { className: 'stripe-err', textContent: r.error || 'Stripe didn’t answer. Try again in a minute.' }));
    };
    return b;
  };
  const open = () => el('a', { className: 'btn quiet', href: 'https://dashboard.stripe.com/test/dashboard', target: '_blank', rel: 'noopener', textContent: 'Open my Stripe ↗' });
  // Apple Pay and Google Pay (session 86): this stage's address, registered on the artist's Stripe by the NutPub.
  const wallets = (w) => el('small', { className: 'stripe-wallets', textContent: !w ? ''
    : w.on ? 'Apple Pay and Google Pay are on too.'
      : w.local ? 'Apple Pay and Google Pay work on your stage’s own address, not on this test server.'
        : 'Apple Pay and Google Pay: Stripe is still checking this address. Look again later.' });
  // Back from Stripe (session 63): Stripe can take a minute or more to say yes after the last Submit, so Cellar
  // keeps asking for two minutes while Stripe checks, and 15 s before it believes details are still missing.
  let tries = 0, gaps = 0;
  async function show() {
    const r = key ? await ask('GET', '/api/admin/stripe').catch(() => null) : null;
    if (!r || r.off || r.status === 403) return; // no Stripe on this site, or not the artist: no panel
    card.hidden = false;
    if (r.error) { line.replaceChildren(el('span', {}, 'Stripe didn’t answer. '), connect('Try again', false)); return; }
    // A judge's gig (session 63, Rajesh 26 Nov): wired for Stripe Connect; one press tries it with the NutPub's
    // demo account (nothing to fill in), or Connect with Stripe as a real artist does, once.
    if (r.state === 'none' && r.judge) {
      const demo = el('button', { type: 'button', className: 'btn quiet', textContent: 'Try it with the demo account' });
      demo.onclick = async () => {
        demo.disabled = true; demo.textContent = 'Connecting…';
        const d = await ask('POST', '/api/admin/stripe/demo').catch(() => ({}));
        if (d.state === 'on') return show();
        demo.disabled = false; demo.textContent = 'Try it with the demo account';
        line.append(el('span', { className: 'stripe-err', textContent: d.error || 'Stripe didn’t answer. Try again in a minute.' }));
      };
      line.replaceChildren(el('span', {}, 'Wired for Stripe Connect. An artist connects their own Stripe once. To try card tips on this gig, use the NutPub’s demo account: nothing to fill in.'), demo, connect('Connect with Stripe', false));
    } else if (r.state === 'none') line.replaceChildren(el('span', {}, r.freeOnly ? 'Fans pay with a pretend card. Connect yours when you like.' : 'Not connected. Fans pay in Bitcoin only.'), connect('Connect with Stripe', !r.freeOnly));
    else if (r.state === 'on' && r.demo) line.replaceChildren(el('span', {}, tick(), 'Connected to the NutPub’s demo Stripe account, test mode. Fans can pay by card too.'), wallets(r.wallets));
    else if (r.state === 'on') line.replaceChildren(el('span', {}, tick(), 'Connected. Fans can pay by card too.'), wallets(r.wallets), open());
    else if (r.state === 'checking' || (back && gaps++ < 5)) {
      line.replaceChildren(el('span', {}, 'Stripe is checking your details. This can take a minute or two…'));
      if (tries++ < 40) setTimeout(show, 3000); else line.replaceChildren(el('span', {}, 'Stripe is still checking your details. Look again in a few minutes.'), open());
    } else line.replaceChildren(el('span', {}, 'Stripe still needs a few details from you.'), connect('Finish with Stripe', true));
  }
  show();
}

// Plan gig's Card tip buttons (session 82): shown only once cards are on (Stripe connected in Cellar). Tickets by card
// need no switch since tp04: on for every gig once Stripe is connected.
const tipStep = document.getElementById('card-tip-step');
if (tipStep && document.body.dataset.room !== 'cellar') {
  let key = null;
  try { key = localStorage.getItem('nutpub-admin'); } catch {}
  if (key) fetch('/api/admin/stripe', { headers: { 'X-Admin': key } }).then((r) => r.json())
    .then((r) => { tipStep.hidden = r.state !== 'on' && !r.freeOnly; }).catch(() => {});
}
