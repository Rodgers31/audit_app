// Disposable contract only. The inbox is visible to the test driver in this process.
const { createServer } = require('node:http');
const { randomBytes } = require('node:crypto');

const site = 'http://127.0.0.1:3265';
const api = 'http://127.0.0.1:8265';

async function startFixture() {
  const inbox = new Map();
  const tokens = new Map();
  const agreements = [];
  const server = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    const send = (status, body = {}) => { res.statusCode = status; res.end(JSON.stringify(body)); };
    if (req.headers.host !== new URL(api).host) return send(403);
    const origin = req.headers.origin;
    if (req.method === 'GET' && req.url.startsWith('/api/v1/newsletter/consent-notice')) {
      if (origin && ![site, 'http://localhost:3265'].includes(origin)) return send(403);
      if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
      return send(200, { active: false, notice: null });
    }
    if (origin !== site) return send(403);
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'OPTIONS, POST');
    if (req.method === 'OPTIONS') return send(204);
    if (req.method !== 'POST' || !req.url.startsWith('/consent-draft/')) return send(404);
    if (req.headers.cookie || req.headers.authorization || req.headers.referer ||
        req.headers['content-type'] !== 'application/json') return send(403);
    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 2048) return send(413);
    }
    let body;
    try { body = JSON.parse(raw); } catch { return send(400); }
    if (!body || typeof body !== 'object') return send(400);
    if (req.url === '/consent-draft/confirm') {
      const entry = tokens.get(body.token);
      if (!entry || Object.keys(body).length !== 1) return send(403);
      if (entry.expires < Date.now()) return send(410);
      const status = entry.confirmed ? 'already_confirmed' : 'confirmed';
      entry.confirmed = true;
      return send(200, { status, purpose: 'newsletter-confirm' });
    }

    const { email, wording, lang } = body;
    if (typeof email !== 'string' || !/^[^\s@]+@example\.test$/i.test(email) ||
        !['en', 'sw', 'plain'].includes(lang)) return send(422);
    if (req.url === '/consent-draft/signup' && wording === 'signup-draft-2026-11-22' &&
        body.agreed === true && Object.keys(body).length === 4) {
      agreements.push({ ...body, receivedAt: new Date().toISOString() });
      return send(200, { status: 'draft_received', wording, lang });
    }
    if (req.url !== '/consent-draft/newsletter' || wording !== 'newsletter-draft-2026-11-22' ||
        Object.keys(body).length !== 3) return send(422);
    const address = email.toLowerCase();
    let entry = inbox.get(address);
    if (!entry) {
      entry = { token: randomBytes(32).toString('base64url'), lang, wording,
        receivedAt: new Date().toISOString(), expires: Date.now() + 3600_000, confirmed: false };
      inbox.set(address, entry);
      tokens.set(entry.token, entry);
    }
    return send(200, { status: entry.confirmed ? 'already_subscribed' : 'pending', wording: entry.wording, lang: entry.lang });
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(8265, '127.0.0.1', resolve); });
  return { inbox, agreements, close: () => new Promise(resolve => server.close(resolve)) };
}
module.exports = { startFixture, site, api };
if (require.main === module) startFixture().catch(() => { process.exitCode = 1; });
