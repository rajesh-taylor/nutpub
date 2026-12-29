// Your ticket (/my-ticket) and the guest's page in its phone (/ticket?mine, up01b) speak through here, and only through here.
// Heard: a message from this very address, from the one window it should be. Told: that window, and only while it's still
// showing this address. So a page of somebody else's can neither put words on the ticket nor read what's being typed.
const NAME = 'ticket';
export const fromHere = (e, win, origin = location.origin) => !!win && e.origin === origin && e.source === win && !!e.data && e.data.nutpub === NAME;
export const tell = (win, data, origin = location.origin) => win.postMessage({ ...data, nutpub: NAME }, origin);
