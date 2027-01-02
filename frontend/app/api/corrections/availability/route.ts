import { openForm } from '@/app/corrections/draft-mode';

export const dynamic = 'force-dynamic';

export async function GET() {
  const form = await openForm();
  return Response.json(form ? { available: true, kept_days: form.keptDays } : { detail: 'Not found' }, {
    status: form ? 200 : 404,
    headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  });
}
