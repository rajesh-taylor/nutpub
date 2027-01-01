// A page small enough for a quick test: enough of a browser's own parts for the cards the site builds by itself (viewer/adding.js,
// ticketpage/bitcoin.js), so they're pressed here as they are, over the tests' own mint. scripts/two-tabs.js does it in real browsers.
const camel = (s) => s.replace(/-(\w)/g, (_, c) => c.toUpperCase());
class El {
  constructor(tag) { this.tag = tag; this.kids = []; this.up = null; this.at = {}; this.names = new Set(); this.dataset = {}; this.style = {}; this.heard = {};
    const names = this.names; this.classList = { add: (...c) => c.forEach((x) => names.add(x)), remove: (...c) => c.forEach((x) => names.delete(x)), contains: (c) => names.has(c), toggle: (c, on = !names.has(c)) => { if (on) names.add(c); else names.delete(c); return on; } }; }
  get className() { return [...this.names].join(' '); }
  set className(v) { this.names.clear(); for (const c of String(v).split(/\s+/)) if (c) this.names.add(c); }
  get href() { return this.at.href || ''; } set href(v) { this.at.href = v; }
  set innerHTML(v) { this.kids = []; this.drawn = v; }
  get textContent() { return this.kids.map((k) => (k instanceof El ? k.textContent : k)).join(''); }
  set textContent(v) { this.replaceChildren(...(v === '' ? [] : [String(v)])); }
  get childNodes() { return [...this.kids]; } get children() { return this.kids.filter((k) => k instanceof El); }
  get childElementCount() { return this.children.length; } get firstElementChild() { return this.children[0] || null; } get parentElement() { return this.up; }
  get isConnected() { let e = this; while (e.up) e = e.up; return e === globalThis.document?.body; }
  append(...kids) { for (const k of kids) { if (k instanceof El) { k.remove(); k.up = this; this.kids.push(k); } else this.kids.push(String(k)); } }
  replaceChildren(...kids) { for (const k of this.children) k.up = null; this.kids = []; this.append(...kids); }
  remove() { if (this.up) { this.up.kids = this.up.kids.filter((k) => k !== this); this.up = null; } }
  replaceWith(...kids) { const { up } = this; if (!up) return; const i = up.kids.indexOf(this); const after = up.kids.slice(i + 1); up.kids.length = i; this.up = null; up.append(...kids); up.kids.push(...after); }
  setAttribute(k, v) { this.at[k] = String(v); } getAttribute(k) { return this.at[k] ?? null; } hasAttribute(k) { return k in this.at; } removeAttribute(k) { delete this.at[k]; }
  addEventListener(w, fn) { (this.heard[w] ||= []).push(fn); } removeEventListener() {}
  focus() { globalThis.document.activeElement = this; } scrollIntoView() {}
  is(sel) { const [, tag, rest] = sel.match(/^([\w-]*)(.*)$/); return (!tag || this.tag === tag) && [...rest.matchAll(/\.([\w-]+)|\[([\w-]+)="([^"]*)"\]/g)].every(([, c, k, v]) => (c ? this.names.has(c) : (k.startsWith('data-') ? this.dataset[camel(k.slice(5))] : this.at[k] ?? this[camel(k)]) === v)); }
  querySelectorAll(sel) { const [first, ...rest] = sel.split(' '); const out = []; const walk = (e) => { for (const k of e.children) { if (k.is(first)) out.push(...(rest.length ? k.querySelectorAll(rest.join(' ')) : [k])); walk(k); } }; walk(this); return [...new Set(out)]; }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  // A press, as a finger does it: nothing on a button that's off, or in a part that's shut.
  press() { if (this.disabled || !this.isConnected) return false; for (let e = this; e; e = e.up) if (e.hidden || e.inert) return false; let stopped = false; this.onclick?.({ preventDefault: () => { stopped = true; }, target: this, currentTarget: this }); return !stopped; }
}
// The page itself: document, and what was copied. say(key): a key pressed anywhere.
export function page() {
  const heard = {}; const body = new El('body');
  const on = (w, fn) => { (heard[w] ||= new Set()).add(fn); }; const off = (w, fn) => heard[w]?.delete(fn);
  globalThis.document = { hidden: false, visibilityState: 'visible', body, createElement: (t) => new El(t), addEventListener: on, removeEventListener: off, activeElement: null };
  globalThis.addEventListener = on; globalThis.removeEventListener = off;
  const board = { text: '', ok: true };
  Object.defineProperty(globalThis.navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { if (!board.ok) throw new Error('not allowed'); board.text = t; }, readText: async () => { if (!board.ok) throw new Error('not allowed'); return board.text; } } });
  const add = (tag, className) => { const e = new El(tag); e.className = className; body.append(e); return e; };
  return { body, add, board, say: (w, e = {}) => { for (const fn of [...heard[w] || []]) fn({ preventDefault() {}, stopImmediatePropagation() {}, ...e }); } };
}
export const dice = (seed) => { let a = seed >>> 0; const d = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; d.to = (n) => Math.floor(d() * n); d.of = (list) => list[d.to(list.length)]; return d; };
