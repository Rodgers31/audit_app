// Inert auth transport for the real middleware and browser AuthProvider.
const { createServer } = require('node:http');
const { actor, session } = require('../admin-shell/service.cjs');

createServer((req, res) => {
  const path = new URL(req.url, 'http://127.0.0.1:8264').pathname;
  const send = (status, value) => {
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': 'http://127.0.0.1:3264',
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-api-version',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
    });
    res.end(JSON.stringify(value));
  };
  if (req.method === 'OPTIONS') return send(200, {});
  if (req.method !== 'GET') return send(403, {});
  if (path === '/health') return send(200, {});
  let role;
  try {
    const claims = JSON.parse(Buffer.from(req.headers.authorization.split('.')[1], 'base64url'));
    if (claims.sub === actor && ['admin', 'editor'].includes(claims.app_metadata.fixture_role)) role = claims.app_metadata.fixture_role;
  } catch {
    // An anonymous request has no fixture role.
  }
  if (path === '/auth/v1/user') return role ? send(200, session(role).user) : send(401, {});
  if (path === '/rest/v1/profiles' && role) {
    return send(200, { id: actor, roles: [role], display_name: 'Fixture reviewer' });
  }
  return send(503, {});
}).listen(8264, '127.0.0.1');
