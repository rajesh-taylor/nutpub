// One artist's stage: a SQLite Durable Object with the same tables as Longy's D1 (schema.sql), made by Put on a gig
// (stages.js). Every request for <id>.thenutpub.com comes here and runs app.js on this stage's own database; the
// daily clean-up and the sign-in's one-time code come here too, from the Worker (index.js, stages.js).
import { DurableObject } from 'cloudflare:workers';
import schema from '../schema.sql';
import { configure, SITE_URL } from './config.js';
import { sqliteStage, withStage, kv, ADDED_COLUMNS } from './db.js';
import { randomHex } from './http.js';
import { serve } from './app.js';
import { useStream, stopPractice, closeStream } from './live.js';
import { dropPhotos } from './photo.js';
import { makeHandoff } from './handoff.js';
import { landsOn, TICKET_IN } from './landing.js';
import { closeNights } from './closing.js';
import { setlist } from './setlist.js';
import { seedRate } from './rate.js';
import { demoOn } from './stripe.js';
import { onStripeEvent } from './stripe-events.js';
import { currentShow, stageNow } from './shows.js';
import { inviteInfo, joinCrew, crewCode } from './crew.js';
import { Counts, keepHeld } from './limits.js';
import { holdFree } from './onsale.js';
import { look } from './landlord.js';

// The stage's own id and setup key, in its kv table. Never 'stage': that's the gig's doors/open/on/closed.
const SELF = 'stage-self';

export class Stage extends DurableObject {
  // What one internet address has taken (limits.js, fx02): in this object's memory only. A stage with nothing to do forgets
  // within seconds, so while there's something to remember a timer keeps it awake: ten minutes at a time (Cloudflare lets
  // one timer hold it for fifteen), an hour after the last at most.
  counts = new Counts(undefined, () => this.stayAwake(), (held, at) => keepHeld(this.env.DB, held, at));
  stayAwake() {
    this.awake ??= setTimeout(() => { this.awake = null; if (this.counts.any()) this.stayAwake(); }, 10 * 60_000);
  }
  // thenutpub.com's own counts: asked of the one object named FRONT, which was never a stage and stores nothing.
  count(what, ...args) { return ['take', 'giveBack', 'start', 'notStarted', 'sit', 'heldUp'].includes(what) ? this.counts[what](...args) : null; }

  // This stage's database, or null if it was never made (any other <id>.thenutpub.com): nothing is written then.
  open() {
    if (this.db) return this.db;
    const { sql } = this.ctx.storage;
    const read = (key) => { const r = sql.exec('SELECT value FROM kv WHERE key = ?', key).toArray()[0]; return r ? JSON.parse(r.value) : null; };
    let self;
    try { self = read(SELF); } catch { return null; } // no tables yet
    if (!self) {
      // Stages made 14 Nov kept this under 'stage', the name the gig's doors/open state also uses (kv.get('stage')):
      // /api/stage showed it to anyone, and a stage button would have written over it. Moved, with a new setup key
      // (the old one was public): the artist signs in again with their passkey (Back to your stage).
      const old = read('stage');
      if (!old?.id) return null;
      self = { ...old, adminKey: randomHex(32) };
      this.ctx.storage.transactionSync(() => {
        sql.exec('INSERT INTO kv (key, value) VALUES (?, ?)', SELF, JSON.stringify(self));
        sql.exec("DELETE FROM kv WHERE key = 'stage'");
      });
    }
    sql.exec(schema); // tables added since it was made (every statement is IF NOT EXISTS)
    for (const [table, column, type] of ADDED_COLUMNS) { // and columns (db.js)
      const cols = sql.exec(`PRAGMA table_info(${table})`).toArray();
      if (cols.length && !cols.some((r) => r.name === column)) sql.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
    }
    return (this.db = sqliteStage(this.ctx.storage, { id: self.id, adminKey: self.adminKey, made: self.made || null, kept: !!self.kept, who: self.who || '', mint: self.mint || '', counts: this.counts }));
  }
  ready() { configure(this.env); useStream(this.env); return this.open(); }

  // Made once, by Put on a gig or a gig card on /demo (only: that one gig): the tables, the stage's id and its setup
  // key (the artist's, as Longy's ADMIN_KEY is). Gives back a one-time code that signs the artist in on their new stage.
  // kept (session 70): an invited artist's own stage (join.js): no example gigs, a blank gig to plan, never closed.
  // who: the name the invite was made for, the artist's name until their first gig has one (a producer's invite says it).
  // mint (session 72): a real mint the invite named (REAL_MINT_URL then), kept here for good; '' for the test mint.
  async setup(id, only = null, kept = false, who = '', mint = '', rate = null) {
    configure(this.env);
    const { sql } = this.ctx.storage;
    sql.exec(schema);
    sql.exec('INSERT OR IGNORE INTO kv (key, value) VALUES (?, ?)', SELF, JSON.stringify({ id, adminKey: randomHex(32), made: new Date().toISOString(), ...(kept ? { kept: true, who: String(who || '').slice(0, 40) } : {}), ...(kept && /^https:\/\//.test(mint || '') ? { mint } : {}) }));
    this.db = null;
    const db = this.ready();
    if (db.kept) await withStage(db, () => kv.set('soldBefore', '')); // nothing was on sale before it was made (onsale.js)
    if (rate) await withStage(db, () => seedRate(rate)); // the site's rate, so the example gigs' prices need no fetch (wn14a)
    if (!db.kept) await withStage(db, () => setlist(this.env, only)); // the example gigs (or the one), this stage's own copies
    if (only) await withStage(db, () => demoOn()); // a judge's gig: card tips on, on the demo account (session 63b)
    return this.handoff();
  }
  // Back to your stage: a fresh one-time code (5 minutes, once), traded on the stage's page for the setup key.
  async handoff() {
    const db = this.ready();
    return db ? withStage(db, () => makeHandoff()) : null;
  }
  // The artist's passkey opens this stage (stages.js, session 53): its name, for Cellar's Artist passkey row.
  async passkey(name) {
    const db = this.ready();
    if (db) await withStage(db, () => kv.set('artist-passkey', { name: String(name || ''), at: new Date().toISOString() }));
  }
  // Back to your gigs: what the list says about this stage (artist · venue · on now), and a fresh one-time code. With
  // `who` (session 55), for a crew member: their own sign-in code (crew.js), never the setup key's; null if removed.
  async welcome(who = null) {
    const db = this.ready();
    if (!db) return null;
    return withStage(db, async () => {
      const crew = who ? await crewCode(who) : null;
      if (who && !crew) return null;
      const { show } = await currentShow();
      const list = await kv.get('setlist', null);
      const now = await stageNow(show);
      const state = list?.only && list.done?.includes(list.at) ? 'done' : now === 'closed' ? 'over' : now === 'on' ? 'on' : 'soon';
      return { gig: list?.only ? list.at : null, artist: show.artist || '', venue: String(show.venue || '').split(',')[0].trim(), state,
        ...(crew ? { crew: crew.code, role: crew.role } : { code: await makeHandoff(), ...(db.kept && !list && (await landsOn(show)).to === '/my-ticket' ? { path: TICKET_IN } : {}) }) };
    });
  }
  // How it is, for the NutPub's own list (landlord.js, np01).
  async look() {
    const db = this.ready();
    return db ? withStage(db, async () => { await holdFree(); return look(); }) : null;
  }
  // An invite from Cellar (session 55), from thenutpub.com/crew: what it's for, then, with the invitee's passkey, spent.
  async invite(code) {
    const db = this.ready();
    return db ? withStage(db, () => inviteInfo(code)) : null;
  }
  async joinCrew(code, who) {
    const db = this.ready();
    return db ? withStage(db, () => joinCrew(code, who)) : null;
  }
  async close(at) {
    const db = this.ready();
    return db ? withStage(db, async () => { await holdFree(); return closeNights(at); }) : null;
  }
  // Closed for good, 7 days after it was made (stages.js): Stream's recordings and input, its photos, then every row and
  // the alarm. If one of them can't go now, the stage stays and tomorrow's clean-up tries again.
  // Its address then goes to the home page, as an address that was never a stage does.
  async shut() {
    const db = this.ready();
    if (db) await withStage(db, async () => { await closeStream(); await dropPhotos(this.env.PHOTOS); });
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    this.db = null;
  }
  // A note from Stripe about one of this stage's card payments (webhook.js, session 81): checked by asking Stripe.
  async stripeEvent(ev) {
    const db = this.ready();
    return db ? withStage(db, async () => { await holdFree(); return onStripeEvent(ev); }) : { ignored: 'no_stage' };
  }
  // The practice stream's 20 minutes are up (live.js).
  async alarm() {
    const db = this.ready();
    if (db) await withStage(db, async () => { await holdFree(); return stopPractice(); });
  }
  async fetch(req) {
    const db = this.ready();
    if (!db) return Response.redirect(SITE_URL || new URL('/', req.url).origin, 302); // no such stage: the home page
    return withStage(db, () => serve(req, this.env));
  }
}
