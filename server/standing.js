// The new show page is there from its first moment (session sp01; Rajesh 29 Dec: a page appears whole, never an empty background
// first): the picture, the name and the place, where the page itself puts them, and its panels round them. client/viewer.js takes
// this away once its own are ready. With it, the two answers that anyone's page asks for first: the show, and the night's stage.
import { shotOf } from '../client/ticketview.js';
import { DEMO_WORDS } from '../client/demo.js';
import { longName } from '../client/viewer/who.js';
import { sellsBoth } from '../client/ways.js';

const safe = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Who this address is for may still belong on the ticket page (client/viewer/who.js whereTo). Then nothing stands here meanwhile.
export function staysHere({ info, stage, as, query }) {
  if (stage === 'closed' || query.has('view')) return false; // the goodbye, or the replay; the Mod page's frame has only the picture
  if (info.demo || query.has('live')) return true; // live: from their own ticket
  if (sellsBoth(info.show)) return as === 'home' && stage !== 'doors'; // its prices come first (ww01)
  return ['free', 'pay'].includes(info.show.stream?.mode) && (as === 'home' || stage !== 'doors');
}

export function standing(info) {
  const { show, colours } = info; const shot = shotOf(show, info, 'laptop'); const url = safe(encodeURI(decodeURI(shot.url)));
  const back = !url ? 'var(--front)' : shot.logo ? `${safe(colours?.ground || '#000')} center / contain no-repeat url('${url}')` : `#000 ${safe(shot.focus)} / cover no-repeat url('${url}')`;
  const place = String(show.venue || '').split(',')[0].trim(); const goals = (show.goals || []).filter((g) => g?.at).length;
  return `<div class="w-standing${goals ? '' : ' no-goal'}" id="w-standing" aria-hidden="true"><div class="w-lap"><div class="w-left"><div class="player" style="background:${back}"></div>`
    + `<div class="w-who${longName(show.artist) ? ' long' : ''}"><h1>${safe(show.artist)}</h1><p class="w-place"><span>${safe(place)}</span>${show.town ? `<span class="w-town">, ${safe(show.town)}</span>` : ''}</p>${info.demo || info.testMoney ? `<span class="w-demo">${DEMO_WORDS.tag}</span>` : ''}</div>`
    + `<div class="tabs"></div><div class="w-under">${goals ? '<div class="w-card"></div>' : ''}<div class="w-card"></div></div></div><div class="chat"></div></div></div>`;
}

// The page with both in it. at: this server's clock, so a page kept by a browser is known for what it is.
export function filled(html, { info, stage, as, query }) {
  const shot = shotOf(info.show, info, 'laptop');
  // A demo's stage is set by the page's own first call, so it's asked for after that. The replay's answer is each fan's own.
  const first = { '/api/show': info, ...(info.demo || !stage || stage.stage === 'closed' ? {} : { '/api/stage': stage }) };
  const now = staysHere({ info, stage: stage?.stage, as, query }) ? standing(info) : '';
  return html.replace('</head>', () => `${shot.url ? `<link rel="preload" as="image" href="${safe(shot.url)}" fetchpriority="high">\n` : ''}</head>`)
    .replace('<main>', () => `<main>${now}`)
    .replace('<script type="module"', () => `<script type="application/json" id="w-first">${JSON.stringify(first).replace(/</g, '\\u003c')}</script>\n  <script type="module"`);
}
