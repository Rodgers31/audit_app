import { getApiBase } from '@/lib/api/base';

export const dynamic = 'force-dynamic';

export async function GET() {
  let healthy = false;
  try {
    const response = await fetch(getApiBase() + '/health/db', {
      method: 'HEAD', cache: 'no-store', credentials: 'omit', redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    healthy = response.status === 200;
  } catch { /* A failed connection or timeout is an unavailable dependency. */ }
  return Response.json({ status: healthy ? 'ok' : 'unavailable' }, {
    status: healthy ? 200 : 503, headers: { 'Cache-Control': 'no-store' },
  });
}
