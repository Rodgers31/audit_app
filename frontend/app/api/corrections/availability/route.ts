import { correctionsTransport } from '@/app/corrections/draft-mode';

export const dynamic = 'force-dynamic';

export async function GET() {
  const available = await correctionsTransport() === 'live';
  return Response.json(available ? { available: true } : { detail: 'Not found' }, {
    status: available ? 200 : 404,
    headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  });
}
