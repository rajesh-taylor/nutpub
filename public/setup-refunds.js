// Cellar's Refunds (session 82): the artist's own policy, as the seller, set once for every gig. Saved as soon as it
// changes; fans see it in one line under Pay and Pay by card (server/refunds.js, server/refund-line.js).
import { refundLine } from '/js/refund-line.js';

const card = document.getElementById('refunds-card');
if (card && document.body.dataset.room === 'cellar') {
  let key = null;
  try { key = localStorage.getItem('nutpub-admin'); } catch {}
  const days = document.getElementById('refund-days');
  const note = document.getElementById('refunds-note');
  const radios = [...card.querySelectorAll('input[name="refunds"]')];
  const ask = (method, body) => fetch('/api/admin/refunds', { method, headers: { 'X-Admin': key || '', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined }).then((r) => (r.ok ? r.json() : null));
  // What a fan reads, for a gig a fortnight away.
  const sample = (p) => { const d = new Date(Date.now() + 14 * 86400e3).toISOString().slice(0, 10); return refundLine(p, { kind: 'room', date: d }); };
  const show = (p) => {
    for (const r of radios) r.checked = r.value === p.mode;
    if (p.mode === 'until') days.value = String(p.days);
    note.textContent = `Fans read: “${sample(p)}”`;
  };
  const save = async () => {
    const mode = radios.find((r) => r.checked)?.value || 'none';
    const p = await ask('POST', mode === 'until' ? { mode, days: Number(days.value) } : { mode }).catch(() => null);
    if (p) show(p); else note.textContent = 'Not saved: try again in a minute.';
  };
  for (const r of radios) r.onchange = save;
  days.onchange = () => { radios.find((r) => r.value === 'until').checked = true; save(); };
  if (key) ask('GET').then((p) => p && show(p)).catch(() => {});
}
