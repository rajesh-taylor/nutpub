// The printed poster (/poster.html, from Plan gig): the gig's photo, who, when, where, the ticket and its QR.
import { placeOf, timesLine, UK, dayShort, shotOf } from './ticketview.js';

const $ = (id) => document.getElementById(id);
const [info, health] = await Promise.all([fetch('/api/show').then((r) => r.json()), fetch('/api/health').then((r) => r.json())]);
const { show, path, called = null } = info;
const site = health.site || location.origin;
const n = (v) => Number(v || 0).toLocaleString('en-GB');
// The gig's wide picture round its focus point, as on the ticket page; the 2,560 px copy prints at about 300 dpi. A logo
// (tp09): whole, on its own ground, with no fade over it.
const shot = shotOf(show, info, 'laptop');
$('sheet').classList.toggle('bare', !!shot.bare); // or01b: no picture yet, so none
if (!shot.bare) $('photo').style.backgroundImage = `url("${shot.url}")`;
$('photo').style.backgroundPosition = shot.focus;
$('sheet').classList.toggle('logo', shot.logo);
if (info.colours?.ground) $('sheet').style.setProperty('--ground', info.colours.ground);
$('artist').textContent = show.artist;
$('title').textContent = show.title.replace(new RegExp(`^${show.artist}\\s*·\\s*`), '');
const off = ['postponed', 'cancelled'].includes(called?.state) ? called.state : ''; // mo36a: a poster printed now says so
$('date').textContent = off ? off.toUpperCase() : show.date ? new Date(`${show.date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '';
const place = placeOf(show); // wn15: where and when, as on the ticket page
$('venue').textContent = place.name;
$('where').textContent = place.full;
$('times').textContent = off ? (off === 'postponed' ? 'New date to follow' : `${dayShort(called.was)} isn’t happening`) : timesLine(show).replace(UK, '').trim(); // no flag: the poster hangs in the town it's for
const total = show.ticket.price || 0; // 85c: a Bar collab is in the one price, and a surprise: no word of it here
$('price').innerHTML = '';
const b = document.createElement('b');
const free = show.ticket.on && show.ticket.free; // wn15
b.textContent = free ? 'Free ticket.' : `${info.testMoney ? 'Demo · ' : ''}Privacy ticket: ${n(total)} sats.`; // fr01: Demo, beside the price
$('price').append(b, document.createElement('br'), free ? 'One press on your phone. No email, no account.' : 'Pay with card or bitcoin (Cashu ecash). With ecash, nobody learns who you are.');
$('price').hidden = !!off; // nothing to get while it's off: the QR opens the page that says so
if (off) document.querySelector('.scan').textContent = 'Scan for the news';
$('qr').src = '/api/show/qr.svg';
$('link').textContent = `${site}${path}`.replace(/^https?:\/\//, '');
document.title = `${show.artist} · Poster`;
