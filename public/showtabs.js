// Show Time without long scrolling (session 70b, Rajesh 28 Nov). The night's buttons, the times and the stream's light
// stay on top; under them, three tabs in the night's order: What fans see, Door and bar (only with tickets or drinks),
// The chat. Nobody has to work out which tab to be on: the page opens where the night is (before the stream, What fans
// see; once it's on, The chat) and never jumps while someone's looking. A tab with something new glows instead: The
// chat when the stream starts and with each new line, Door and bar when someone's at the door or the bar.
// (Folded cards were tried at ?look=b; Rajesh kept the tabs.)
const $ = (id) => document.getElementById(id);
const TABS = { fans: $('tab-fans'), door: $('tab-door'), chat: $('tab-chat') };
const PANES = { fans: $('pane-fans'), door: $('pane-door'), chat: $('pane-chat') };
let current = null; // the tab shown
let chosen = false; // someone pressed a tab: the page never moves them after that
// Only when it changes: the observers below watch these attributes, so setting one to what it was would wake them again.
const hide = (el, on) => { if (el.hidden !== on) el.hidden = on; };

for (const [k, tab] of Object.entries(TABS)) tab.onclick = () => { chosen = true; show(k); };
// Arrow keys between tabs, as a tab list should.
$('st-tabs').addEventListener('keydown', (e) => {
  if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  const on = Object.keys(TABS).filter((k) => !TABS[k].hidden);
  const next = on[(on.indexOf(current) + (e.key === 'ArrowRight' ? 1 : on.length - 1)) % on.length];
  chosen = true; show(next); TABS[next].focus();
});

function show(k) {
  current = k;
  for (const [n, tab] of Object.entries(TABS)) {
    const on = n === k;
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
    hide(PANES[n], !on);
  }
  seen(k);
  document.body.dataset.stTab = k; // narrow screens: the fan's phone shows in What fans see only
}

// What's new on each, and the glow until it's looked at.
const marks = { chat: '', door: '' };
function seen(k) {
  TABS[k].classList.remove('glow');
  if (k === 'chat') TABS.chat.textContent = 'The chat';
  marks[k] = mark(k);
}
function mark(k) {
  if (k === 'chat') return [...$('chat-lines').children].map((li) => li.textContent).join('\n');
  if (k === 'door') return `${$('door-tickets').textContent}|${$('door-say').textContent}|${$('bar-drinks').textContent}|${$('bar-say').textContent}|${$('say-drink').hidden}`;
  return '';
}
function glow(k) {
  if (current === k) { marks[k] = mark(k); return; }
  TABS[k].classList.add('glow');
}
// The chat: new lines since it was last looked at (newest at the top), counted on the tab.
new MutationObserver(() => {
  hide($('chat-off'), !$('chat-strip').hidden);
  if (current === 'chat') { marks.chat = mark('chat'); return; }
  const was = new Set(marks.chat.split('\n'));
  const fresh = [...$('chat-lines').children].filter((li) => !li.classList.contains('none') && !was.has(li.textContent)).length;
  if (!fresh) return;
  TABS.chat.textContent = `The chat · ${Math.min(99, fresh)}`;
  glow('chat');
}).observe($('pane-chat'), { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
// Door and bar: shown with the door on (its passes, session 85c), tickets at the door or drinks; glows when what it says changes.
new MutationObserver(() => {
  const any = !$('passes').hidden || !$('door-strip').hidden || !$('bar-strip').hidden;
  hide(TABS.door, !any);
  if (!any && current === 'door') show('fans');
  if (any && marks.door && mark('door') !== marks.door) glow('door');
  else if (any && !marks.door) marks.door = mark('door');
}).observe($('pane-door'), { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });

// Where the night is: the stream button lit (now) or ticked (done) means the stream is on.
const streamOn = () => { const b = $('stream-btn'); return b.classList.contains('now') || b.classList.contains('done') || !$('after').hidden; };
let wasOn = null;
function where() {
  const on = streamOn();
  if (!chosen) show(on ? 'chat' : 'fans'); // opens where the night is, until someone picks a tab
  if (wasOn === false && on) glow('chat'); // the stream just started: The chat lights up
  wasOn = on;
}
new MutationObserver(where).observe(document.querySelector('.night-btns'), { subtree: true, attributes: true, attributeFilter: ['class'] });
new MutationObserver(where).observe($('after'), { attributes: true, attributeFilter: ['hidden'] });
show('fans');
where();
// The night's state comes a moment after the page; until then the page still follows it. After a few seconds, only a
// press moves the tabs.
setTimeout(() => { chosen = true; }, 4000);
