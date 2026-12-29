// The comment box and its tip (Rajesh 24 Dec, session cb01): two lines for the words, a third when they need it, a count in
// the corner, and under them how to pay, how much, and Send. Enter sends; a comment is one paragraph, as it always was. In
// full screen the same boxes sit on one line in the strip (public/app.css). The amount's commas are drawn here, so whoever
// reads it takes them off again (plain).
export const plain = (v) => String(v).replace(/,/g, '');
const MOST_SATS = 1_000_000;

// An amount as typed: whole sats get a comma each three; pounds and dollars keep two figures of pence, and a comma typed for
// them (a French or German phone's keyboard has no point) is a point.
export function tidy(v, pence) {
  if (!pence) return String(v).replace(/\D/g, '').replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+$)/g, ',');
  const [whole, ...rest] = String(v).replace(/,/g, '.').replace(/[^\d.]/g, '').split('.');
  return whole.replace(/^0+(?=\d)/, '') + (rest.length ? `.${rest.join('').slice(0, 2)}` : '');
}

// withIt: Enter's words go with a tip left for the chat, while there's one to press (viewer/gift.js); Send still sends them alone.
export function wordsBox({ form, text, count, amount, word, send, feed, withIt = () => false }) {
  const max = text.maxLength;
  // ---- The words.
  const grow = () => {
    const low = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 40;
    text.style.height = '';
    if (text.scrollHeight > text.clientHeight) text.style.height = `${text.scrollHeight + 2}px`;
    if (low) feed.scrollTop = feed.scrollHeight; // the chat's newest line stays in sight as the box grows
  };
  const words = () => {
    if (/[\r\n]/.test(text.value)) text.value = text.value.replace(/\s*[\r\n]+\s*/g, ' '); // pasted
    const n = text.value.length;
    count.textContent = n ? `${n}/${max}` : '';
    count.classList.toggle('near', n > max - 20);
    grow();
  };
  const enter = (e) => { e.preventDefault(); if (!withIt() && !send.disabled) send.click(); };
  text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) enter(e); });
  text.addEventListener('beforeinput', (e) => { if (/^insert(LineBreak|Paragraph)$/.test(e.inputType)) enter(e); }); // a phone's keyboard
  text.addEventListener('input', words);
  text.addEventListener('blur', () => { text.scrollLeft = 0; }); // full screen's one line: read from its start
  let was = 0;
  new ResizeObserver(([e]) => { const w = Math.round(e.contentRect.width); if (w !== was) { was = w; requestAnimationFrame(grow); } }).observe(form);

  const box = amount.parentElement;
  // ---- The amount: as wide as what's in it, so its unit sits beside it.
  const fit = () => {
    const v = amount.value;
    const marks = v.replace(/\d/g, '').length;
    amount.style.setProperty('--w', v ? `calc(${v.length - marks}ch + ${marks * 0.5}ch + 3px)` : '100%');
    word.hidden = !v || !word.textContent;
    box.classList.toggle('empty', !v);
    if (!word.hidden && amount.scrollWidth > amount.clientWidth) word.hidden = true; // a million: the figure whole, without its word
  };
  let last = '';
  const typed = () => {
    const pence = amount.inputMode === 'decimal';
    const digits = (s) => s.replace(pence ? /[^\d.,]/g : /\D/g, '').length;
    let before = digits(amount.value.slice(0, amount.selectionStart ?? amount.value.length));
    let v = tidy(amount.value, pence);
    if (!pence && Number(plain(v)) > MOST_SATS) { before -= digits(v) - digits(last); v = last; } // the figure and the cursor as they were
    last = v;
    if (v !== amount.value) {
      amount.value = v;
      let at = 0;
      while (at < v.length && digits(v.slice(0, at)) < before) at += 1;
      if (document.activeElement === amount) amount.setSelectionRange(at, at);
    }
    fit();
  };
  amount.addEventListener('input', typed);
  words(); fit();
  return {
    clear() { text.value = ''; words(); },
    // The page changed the amount or its money itself (viewer/money.js, cardtip.js). beside: the word after the figure.
    amountIs(beside = null) { if (beside !== null) word.textContent = beside; last = amount.value; fit(); },
  };
}
