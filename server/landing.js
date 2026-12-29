// Where an invited artist's own stage opens (stage.html), said with their key or their code so it's one question, not six: Your
// ticket, the first time too; Show Time once the show's on; Takings once a priced night's over. keyed: their key is made already.
import { stageNow } from './shows.js';
import { artistKey } from './takings.js';
import { isFree } from '../client/ticketview.js';

export async function landsOn(show) {
  const [stage, key] = await Promise.all([stageNow(show), artistKey()]);
  const free = isFree(show) && show.stream?.mode === 'off'; // over: how many came, and the next one
  return { to: stage === 'closed' && !free ? '/takings' : stage === 'on' ? '/show' : '/my-ticket', keyed: !!key };
}
export const TICKET_IN = '/my-ticket?in'; // signed in straight onto Your ticket: no page in between
// What Your ticket starts from (public/my-ticket.html asks for the same three when it's signed in already).
export const FIRST = ['/api/show', '/api/admin/sold', '/api/admin/crew'];
