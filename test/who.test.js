// Who may do what (session se27b): every /api address the server has, read from the server itself so none can be left out,
// tried by every kind of person (stage-kit.js), on a gig, a paid gig, a closed night, a practice stage and thenutpub.com.
// The table says who may use each; anyone else is refused before anything happens. An address without a place in the table
// fails: a new one is put here on purpose. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ load(url, ctx, next) { const out = next(url, ctx); return url.endsWith('/server/app.js') ? { ...out, source: `${out.source}\nexport { routes as allRoutes };` } : out; } });
const { kit, people, gig, PEOPLE: STAGES_OWN, STAGE, sha } = await import('./stage-kit.js');
const { allRoutes } = await import('../server/app.js');
const { kv, withStage, d1Stage } = await import('../server/db.js');

// The NutPub's own sign-in (np01, server/landlord.js), kept on thenutpub.com: this gig's, the list's, and another gig's.
const SIGNED = { landlord: 'a1'.repeat(32), landlordsList: 'b2'.repeat(32), landlordElsewhere: 'c3'.repeat(32) };
const PEOPLE = { ...STAGES_OWN, ...Object.fromEntries(Object.entries(SIGNED).map(([who, t]) => [who, { 'X-Landlord': t }])) };
const signIns = async (k, front) => {
  const at = Date.now(), put = (text, ...args) => k.front.prepare(text).run(...args);
  put("INSERT OR IGNORE INTO landlord_keys (id, name, kind, pubkey, alg, created) VALUES ('kkkkkkkkkkkkkkkkkkkkkk', 'Proton', 'passkey', 'x', -7, 'x')");
  for (const [who, stage] of [['landlord', front ? '' : STAGE], ['landlordsList', '*'], ['landlordElsewhere', front ? STAGE : '']]) put('INSERT OR REPLACE INTO landlord_in (hash, key, stage, until, fresh) VALUES (?, ?, ?, ?, ?)', await sha(SIGNED[who]), 'kkkkkkkkkkkkkkkkkkkkkk', stage, at + 3_600_000, at);
};

const TABLE = {
  everyone: `
    GET health · GET show · GET show/qr.svg · POST cue · POST try/show · POST handoff · POST pass · GET door/gig · POST door/word · GET door/front · POST door/open ·
    POST door/handoff · GET door/practice · POST door/lock · GET stage · GET fan-qr.svg · GET tick · GET show/photo · GET show/photo/<id><small> ·
    GET rate · GET door/ticket.pkpass · GET door/ticket.gwallet · POST passkey/challenge · POST passkey/check · POST recover · GET stage/passkey ·
    POST stage/passkey · POST mod/invite · POST crew/handoff · POST card-tip/check · GET show/sold-out · POST late`, // anyone at all, a stranger too
  front: `
    POST speed · POST door/practice · POST door/try · POST crew/invite · POST crew · POST artist · POST artist/add · POST artist/add/check · POST stages ·
    POST stages/judge · GET stages/open · POST stages/back · POST join/invite · POST join/address · POST join · GET landlord · POST landlord/code · POST landlord/first · POST landlord/in`, // thenutpub.com only (on a stage, except where a line below says so: not found)
  fan: `
    GET pass/me · GET set/audio/<n> · GET set/video/<n> · GET tip · GET tip/<sats> · POST nutzap/<sats> · GET door/ticket · POST door/ticket/place · POST door/free · GET door/me ·
    POST message · GET live/token · GET replay/buy · GET replay/token · POST passkey · GET nostr · POST nostr · DELETE nostr · POST card-tip ·
    POST card-ticket · POST card-ticket/check · POST card-ticket/demo · POST card-tip/demo · POST gift`, // a phone with a pass
  mod: `
    GET mod/me · DELETE mod/me · DELETE mod/messages/<id> · POST mod/messages/<id>/back · POST mod/slow · GET mod/chat · DELETE mod/quiet/<id> · POST mod/quiet`, // this gig’s moderators
  mainMod: `
    POST mod/pin · POST mod/gifts/leave`, // the one main mod
  door: `
    POST door/scan · POST door/out · POST door/back · POST door/doors · POST door/late · POST door/message · GET door/count`, // a door phone, the artist and their producer
  bar: `
    GET bar/count · POST bar/scan · POST bar/pour`, // the bar’s page, the artist and their producer
  crew: `
    PUT admin/show · GET admin/setlist · GET admin/templates · POST admin/templates · POST admin/templates/load · POST admin/templates/delete ·
    GET admin/door-link · POST admin/door-link · POST admin/bar-link · GET admin/door · POST admin/door/seen · POST admin/door/let-in · POST admin/stage ·
    GET admin/sold · POST admin/bar/pour-word · POST admin/bar/say · GET admin/bar · DELETE admin/messages/<id> · GET admin/live/preview · POST admin/live
    · GET admin/live/larix · GET admin/free-stream · GET admin/mods · PUT admin/pin · GET admin/chat · POST admin/quiet · DELETE admin/quiet/<id> ·
    GET admin/nutzap-info · GET admin/gifts · POST admin/gifts/leave`, // the artist and their producer
  artist: `
    PUT admin/ticket · POST admin/open · POST admin/next-ticket · POST admin/next-gig · POST admin/setlist/again · POST admin/handoff · PUT admin/artist-key · GET admin/locked · POST admin/locked/collected · POST admin/moves ·
    GET admin/takings · POST admin/lightning/invoice · GET admin/gigs · POST admin/gigs/delete · PUT admin/picture/<name> · DELETE admin/picture/<name> ·
    PUT admin/photo-colours · PUT admin/photo · PUT admin/photo/<slot> · DELETE admin/photo · DELETE admin/photo/<slot> · GET admin/recordings ·
    POST admin/recordings/<uid>/download · POST admin/recordings/<uid>/delete · GET admin/free-stream/pay · POST admin/mods · DELETE admin/mods/<id> ·
    POST admin/mods/<id> · GET admin/chat-words · PUT admin/chat-words · GET admin/mute-list · PUT admin/mute-list · DELETE admin/mute-list ·
    PUT admin/nutzap-info · GET admin/nostr-live · PUT admin/nostr-live · PUT admin/recover-key · GET admin/recover-key · GET admin/plans ·
    POST admin/postpone · POST admin/cancel · POST admin/undo-postpone · POST admin/undo-cancel · GET admin/takings-seal · PUT admin/takings-seal ·
    GET admin/crew · POST admin/crew · PUT admin/crew/me · POST admin/crew/pass · DELETE admin/crew/<id> · GET admin/stripe · POST admin/stripe/connect ·
    POST admin/stripe/demo · GET admin/refunds · POST admin/refunds · GET admin/gifts/pay · POST admin/gifts/back`, // the artist alone
  longy: `
    GET admin/artists · POST admin/artists · DELETE admin/artists/<id>`, // Longy’s own setup key, on thenutpub.com only: who may have a stage
  stage: `
    POST admin/test-down`, // the artist alone, on a stage only (the live check's own)
  house: `
    GET landlord/gig · DELETE landlord/messages/<id> · POST landlord/messages/<id>/back · POST landlord/quiet · DELETE landlord/quiet/<id> · POST landlord/stop`, // the NutPub, signed in at this gig (np01)
  list: `
    DELETE landlord/in · GET landlord/keys · POST landlord/keys · DELETE landlord/keys/<id> · GET landlord/gigs · GET landlord/log · POST landlord/open`, // the NutPub, on its own list: thenutpub.com only
  code: `
    POST landlord/gig ·
    POST door/pass`, // nobody, whoever they are, without a door pass’s own code
};
const ALL = Object.keys(PEOPLE);
const MAY = { everyone: ALL, front: ALL, longy: ALL, house: ['landlord'], list: ALL, code: [], stage: ['artist'], fan: ['fan', 'mod', 'mainMod', 'nostrMod', 'otherArtist'], mod: ['mod', 'mainMod', 'nostrMod'], mainMod: ['mainMod'], // another stage's artist is a fan here
  door: ['helper', 'producer', 'artist'], bar: ['bar', 'producer', 'artist'], crew: ['producer', 'artist'], artist: ['artist'] };
// On thenutpub.com the setup key is Longy's own, and there's no crew: no producer, and one moderator's link (the first).
const AT_FRONT = { ...MAY, longy: ['longy'], list: ['landlordsList'], stage: [], mod: ['mainMod'], door: ['helper', 'longy'], bar: ['bar', 'longy'], crew: ['longy'], artist: ['longy'] };
const place = new Map(Object.entries(TABLE).flatMap(([who, list]) => list.split('·').map((a) => [a.trim(), who])));

// An address as the table writes it, and one like it that exists.
const IDS = [['landlord/keys/', 'k'.repeat(22)], ['picture/', 'phone'], ['quiet/', 'abcdefabcdef'], ['recordings/', 'a'.repeat(32)], ['photo/', 'tall1']];
const nameOf = (r) => `${r.method} ${typeof r.path === 'string' ? r.path : r.path.source.replace(/^\^|\$$/g, '').replace(/\\([/.])/g, '$1').replace(/\(\?<(\w+)>(?:[^()]|\([^()]*\))*\)\??/g, '<$1>')}`.replace('/api/', '');
const tryOne = (r, name) => {
  const path = `/api/${name.split(' ')[1]}`;
  const out = path.replace('<small>', '').replace(/<\w+>/, (IDS.find(([k]) => path.includes(k)) || [0, '1'])[1]);
  assert.ok(typeof r.path === 'string' ? r.path === out : r.path.test(out), `${name}: ${out} isn’t that address`);
  return out;
};
const REFUSED = (r) => r.status === 401 || (r.status === 403 && ['forbidden', 'not_mod', 'not_main', 'locked', 'not_door', 'not_bar', 'pass', 'no_pass', 'signed_out'].includes(r.error));

const PLACES = {
  'a gig': {},
  'a paid gig': { over: { ticket: { free: false, price: 1000 }, stream: { mode: 'free' } } },
  'a closed night': { prep: () => kv.set('stage', 'closed') },
  'a practice stage': { prep: () => kv.set('setlist', { at: 'door', done: [], only: true }) },
  'thenutpub.com': { front: true },
};
for (const [where, { over, prep = () => {}, front }] of Object.entries(PLACES)) {
  test(`who may do what, on ${where}: every address, every kind of person`, async () => {
    const log = console.log; console.log = () => {};
    const k = kit();
    const wrong = [];
    try {
      const seen = new Set();
      for (const r of allRoutes) {
        const name = nameOf(r);
        if (!`${r.path.source ?? r.path}`.replace(/\\/g, '').replace('^', '').startsWith('/api/')) continue;
        seen.add(name);
        const who = place.get(name);
        if (!who) { wrong.push(`${name}: not in the table. Who may use it?`); continue; }
        const path = tryOne(r, name);
        for (const [person, keys] of Object.entries(PEOPLE)) {
          const ready = async () => { await people(gig(over)); await prep(); await signIns(k, front); };
          await (front ? withStage(d1Stage(k.env.DB), ready) : k.on(ready));
          const x = await k.call(r.method, path, keys, {}, front ? 'front' : 'stage');
          const only = front ? /(recover-key|takings-seal|admin\/crew|crew\/pass)/.test(name) : ['front', 'longy', 'list'].includes(who) && !['POST speed', 'POST door/practice'].includes(name);
          const let_ = !REFUSED(x);
          if (only) { if (x.status !== 404 && let_) wrong.push(`${name}, ${person}: ${x.status}, not found expected`); } else if (let_ !== (front ? AT_FRONT : MAY)[who].includes(person)) wrong.push(`${name}, ${person}: ${let_ ? 'let in' : 'refused'} (${x.status} ${x.error ?? ''})`);
          if (x.status >= 500 && x.status !== 503 && !/isn’t set up/.test(x.error)) wrong.push(`${name}, ${person}: ${x.status} ${x.text.slice(0, 80)}`);
        }
      }
      for (const name of place.keys()) if (!seen.has(name)) wrong.push(`${name}: in the table, but the server has no such address`);
    } finally { console.log = log; }
    assert.deepEqual(wrong, []);
  });
}
