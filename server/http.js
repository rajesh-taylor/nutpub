// What Express did for us, in a few lines: JSON replies, a step-by-step chain (each step returns a Response to
// answer, or nothing to carry on), and a JSON body with a size limit.
export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers } });

// Session 73: a request answered without reading its body (a photo PUT refused for want of the key) froze its stage:
// the next request waited over a minute (workerd: "Can't read from request stream after response has been sent").
// So whatever a route left unread is read to the end and dropped, a piece at a time (nothing kept), before answering.
const drain = async (req) => {
  if (req?.body && !req.bodyUsed) await req.body.pipeTo(new WritableStream()).catch(() => {});
};
export const chain = (...steps) => async (c) => {
  for (const step of steps) {
    const res = await step(c);
    if (res) { await drain(c.req); if (c.took) res.headers.set('X-Paid', '1'); return res; }
  }
  await drain(c.req);
  return json({ error: 'not_found' }, 404);
};

// A request's body in bytes, never read past `limit`: refused by the length it gives, or at the piece that goes over, and
// the rest is let go unread.
export async function bytesOf(req, limit) {
  const tooBig = async (stop) => { await stop().catch(() => {}); throw Object.assign(new Error('too_big'), { status: 413 }); };
  if (!req.body) return new Uint8Array(0);
  if (Number(req.headers.get('content-length') || 0) > limit) await tooBig(() => req.body.cancel());
  const from = req.body.getReader();
  const pieces = [];
  let n = 0;
  for (;;) {
    const { done, value } = await from.read();
    if (done) break;
    n += value.byteLength;
    if (n > limit) await tooBig(() => from.cancel());
    pieces.push(value);
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of pieces) { out.set(p, at); at += p.byteLength; }
  return out;
}

// A request on its way to a stage (index.js): too big is refused here, so the stage never sees it (it logs an error of its own
// for a body let go half read). The body goes on as it was read; a picture's goes on unread, if it says its size (browsers do)
// and photo.js takes that size.
export const JSON_BYTES = 3 * 16 * 1024;
export async function fits(req, isPicture, most) {
  if (!req.body) return req;
  if (isPicture) {
    const size = req.headers.get('content-length');
    if (size !== null && Number(size) <= most) return req;
    await req.body.cancel().catch(() => {});
    throw Object.assign(new Error('too_big'), { status: 413 });
  }
  return new Request(req, { body: await bytesOf(req, JSON_BYTES) });
}

// The request's JSON body (16 kB at most: characters, each three bytes at most). Bad JSON: an empty body, as
// express.json() left it. So is JSON that isn't an object (null, a list, a number: session 68's fuzz), so every route can
// read its fields without checking.
export async function body(c, limit = 16 * 1024) {
  if (c.body !== undefined) return c.body;
  const text = new TextDecoder().decode(await bytesOf(c.req, limit * 3));
  if (text.length > limit) throw Object.assign(new Error('too_big'), { status: 413 });
  let v = {};
  try { v = text ? JSON.parse(text) : {}; } catch {}
  c.body = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  return c.body;
}
export const list = (v) => (Array.isArray(v) ? v : []);
export const str = (v) => (typeof v === 'string' ? v : ''); // a field from outside: text, or nothing

// Two secrets compared in the same time whether they match or not (their SHA-256s, so length says nothing either).
export async function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const h = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const [x, y] = await Promise.all([h(a), h(b)]);
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

export const randomHex = (bytes) => [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
export const now = () => new Date().toISOString();
