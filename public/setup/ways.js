// Plan gig, Fans at home (ww01, Rajesh 31 Dec): Paid or Free + Tips, then two ticks, the whole show and by the minute. One of the two is
// always on. The settings saved are stream.mode and stream.whole (client/ways.js says which is which).
import { sellsMinutes, sellsWhole, sumWords } from '/js/ways.js';
import { $, show, form } from './main.js';

const USUAL = 150; // sats a minute, until the artist says
const mode = (v) => { form.querySelector(`[data-path="stream.mode"][value="${v}"]`).checked = true; };
const both = () => form.querySelector('[data-path="stream.whole"]');
let last = { whole: true, minutes: false }; // the ticks, kept while the stream is free or there's none

// A tick, or Paid | Free, was pressed: the settings follow, before the form is read.
export function waysFrom(el) {
  const pay = el.name === 'home-pay';
  if (!pay && !['sell-whole', 'sell-minutes'].includes(el.id)) return;
  const free = pay && el.value === 'free';
  const [whole, minutes] = pay ? [last.whole, last.minutes] : [$('sell-whole').checked, $('sell-minutes').checked];
  mode(free ? 'free' : minutes ? 'pay' : 'ticket');
  both().checked = !free && whole && minutes;
  const each = form.querySelector('[data-path="stream.perMinute"]');
  if (!free && minutes && !each.value) each.value = USUAL;
}
// Back from a Room only night: as it was.
export const waysBack = (was) => { both().checked = was === 'pay' && last.whole && last.minutes; };
export function waysSay(minutes) {
  const paid = !['free', 'off'].includes(show.stream.mode);
  if (paid) last = { whole: sellsWhole(show), minutes: sellsMinutes(show) };
  for (const el of form.querySelectorAll('[name="home-pay"]')) el.checked = (el.value === 'paid') === paid;
  $('ways-paid').hidden = !paid;
  $('sell-whole').checked = last.whole; $('sell-minutes').checked = last.minutes;
  $('sell-whole').disabled = !last.minutes; $('sell-minutes').disabled = !last.whole; // the last one stays
  $('whole-in').hidden = !last.whole; $('minutes-in').hidden = !last.minutes;
  $('ways-sum').textContent = paid && last.minutes ? sumWords({ perMinute: show.stream.perMinute, whole: last.whole ? show.online?.price || 0 : 0, minutes, free: show.stream.freeMinutes || 0 }) : '';
}
// Taken off sale here, and the server kept it, as somebody has it: which tick to say so under, or null.
export const wayKept = (sent, got) => (sellsWhole(got) && !sellsWhole(sent) ? 'stream.whole' : sellsMinutes(got) && !sellsMinutes(sent) ? 'stream.minutes' : null);
export const KEPT = 'Somebody has it, so it stays on sale.';
export const tickOf = (path) => (path === 'stream.whole' || (path === 'stream.mode' && !$('sell-whole').checked) ? $('sell-whole') : /^stream\.(mode|minutes)$/.test(path || '') ? $('sell-minutes') : null);
