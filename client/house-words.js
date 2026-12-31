// What the artist and their mods read when the NutPub has stepped in (np01, server/landlord.js; words settled with Rajesh 31 Dec): in
// Show Time's chat, on the Mod page and in Show Time's stream box. Fans are never told who.
const names = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0]);
export const houseLines = (h) => (!h ? [] : [
  h.down && (h.down === 1 ? 'The NutPub took a comment down.' : `The NutPub took ${h.down} comments down.`),
  h.quiet?.length && `The NutPub made ${names(h.quiet)} quiet tonight.`,
].filter(Boolean));
export const STOPPED = { head: 'The NutPub stopped your stream.', text: 'Write to support@refueler.io.' };

// Where a passkey was kept, as it says itself when it's made (its maker's number, 16 bytes in): the list calls it that. None: ''.
const KEPT_IN = { 'fbfc3007154e4ecc8c0b6e020557d7bd': 'Apple Passwords', '50726f746f6e5061737350726f746f6e': 'Proton Pass' };
export const keptIn = (data) => KEPT_IN[Array.from(new Uint8Array(data).slice(37, 53), (b) => b.toString(16).padStart(2, '0')).join('')] || '';
