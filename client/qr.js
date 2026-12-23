// A QR drawn in this browser, as SVG text, for links that carry a key or a payment (an invoice, a sign-in), so nothing
// secret goes to the server. The gig's own QRs, a ticket's door QR and the page's, are drawn in client/qr-art.js.
import QRCode from 'qrcode';

const COLOR = { dark: '#050914', light: '#efe3c8' };
export const qrSvg = (text, { level = 'M' } = {}) => QRCode.toString(text, { type: 'svg', margin: 1, color: COLOR, errorCorrectionLevel: level });
