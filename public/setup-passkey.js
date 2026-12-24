// Plan gig and Cellar (setup.html): the fan's-page link by the tabs, a producer's chip, and Cellar's Artist passkey row
// with Lock out other devices. Was inline in setup.html until session 69.
// The private link's key (#k=) first: on a first visit setup.js hasn't kept it yet (session 67).
// A link with a wrong key: the one saved here still opens the page (setup/main.js).
const linkKey = new URLSearchParams(location.hash.slice(1)).get('k');
let kept = null;
try { kept = localStorage.getItem('nutpub-admin'); } catch {}
const setlistFor = (key) => fetch('/api/admin/setlist', { headers: { 'X-Admin': key } }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
const r = (linkKey && await setlistFor(linkKey)) || (kept && kept !== linkKey && await setlistFor(kept)) || null;
if (r?.path) { const a = document.getElementById('head-fan'); a.href = r.fan || r.path; a.hidden = false; }
// A show producer (session 55): their chip by the tabs; the artist's own parts aren't drawn (app.css, data-artist).
if (r?.role === 'producer') { document.body.dataset.crew = 'producer'; document.querySelector('.board-head .tabs').after(Object.assign(document.createElement('span'), { className: 'crew-chip', textContent: `Producer · ${r.crew || ''}`.trim() })); }
// Cellar's Artist passkey row (session 53): not on Longy's own stage (no passkey field there).
if (r && 'passkey' in r) {
  const line = document.getElementById('passkey-line');
  const front = `${location.protocol}//${location.host.split('.').slice(1).join('.')}`;
  const span = (...kids) => { const x = document.createElement('span'); x.append(...kids); return x; };
  const tick = () => Object.assign(document.createElement('b'), { className: 'ok-tick', textContent: '✓ ' });
  // Session 54: opened with the 12 words, this browser holds a claim code: the next passkey adds the gig again.
  let claim = null;
  try { claim = JSON.parse(localStorage.getItem('nutpub-claim') || 'null'); } catch {}
  if (r.passkey?.name) { try { localStorage.removeItem('nutpub-claim'); } catch {} claim = null; }
  const make = `${front}/demo${claim?.claim ? `#claim=${claim.stage}.${claim.claim}.${r.setlist?.at || ''}` : '#passkey'}`;
  // Session 54b: a device that can't sync gets a passkey of its own from one that has it (on thenutpub.com/judge).
  // Session 77: each passkey is a row of its own above, with its spare (client/cellar.js); here, the way to add one.
  if (r.passkey?.name) line.replaceChildren(Object.assign(document.createElement('a'), { className: 'btn quiet', href: `${front}/demo#another`, textContent: 'Add a passkey on another device' }));
  else line.replaceChildren(span('None yet: this gig opens in this browser only.'), Object.assign(document.createElement('a'), { className: 'btn quiet', href: make, textContent: claim ? 'Add it to your passkey on thenutpub.com' : 'Make one on thenutpub.com' }));
  let recovered = false;
  try { recovered = sessionStorage.getItem('nutpub-recovered') === '1'; } catch {}
  if (recovered) {
    let found = 0;
    try { found = Number(sessionStorage.getItem('nutpub-recovered-found') || 0); } catch {}
    document.getElementById('passkey-said').replaceChildren(tick(), `Your 12 words opened this gig. Every other browser is signed out of it, and your old passkeys no longer open it.${found ? ` ${found.toLocaleString('en-GB')} sats collected before are back in this browser too.` : ''}`);
    document.getElementById('passkey-said').hidden = false;
  }
  document.getElementById('passkey-card').hidden = false;
  document.getElementById('lost-card').hidden = false;
  // Lost or stolen device? The same 12 words, from here (client/recover.js): this browser stays in, every other goes.
  const $ = (id) => document.getElementById(id);
  $('lost-open').onclick = () => { $('lost-err').textContent = ''; $('lost-sheet').showModal(); $('lost-words').focus(); };
  $('lost-cancel').onclick = () => $('lost-sheet').close();
  $('lost-sheet').addEventListener('close', () => { $('lost-words').value = ''; });
  $('lost-words').addEventListener('paste', (e) => { // a pasted list (numbered, one a line) shows as one line of words
    const t = e.clipboardData?.getData('text');
    if (!t) return;
    e.preventDefault();
    e.target.value = t.toLowerCase().normalize('NFKD').split(/[^a-z]+/).filter(Boolean).join(' ');
  });
  $('lost-words').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('lost-form').requestSubmit(); } });
  $('lost-form').onsubmit = async (e) => {
    e.preventDefault();
    $('lost-err').textContent = '';
    $('lost-go').disabled = true;
    const label = $('lost-go').textContent;
    try {
      const { openWithWords } = await import('/js/recover.js');
      const out = await openWithWords($('lost-words').value, { say: (t) => { $('lost-go').textContent = t; } });
      try { if (out.found) sessionStorage.setItem('nutpub-recovered-found', String(out.found)); } catch {}
      $('lost-sheet').close();
      location.reload();
    } catch (err) {
      $('lost-err').textContent = err.message || 'That didn’t work: try again.';
      $('lost-go').disabled = false;
      $('lost-go').textContent = label;
    }
  };
}
import('/judge-line.js').then((m) => m.judgeLine(r, document.body.dataset.room === 'night' ? 'setup' : 'cellar')).catch(() => {}); // a judge's stage: the one next thing to do
