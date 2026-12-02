import { headers } from 'next/headers';
import { correctionsUiEnabled, type CorrectionsTransport } from '@/lib/api/corrections';

// The fixture carries only synthetic data. Live transport additionally
// requires the independently admitted API and its private schema.
export async function correctionsTransport(): Promise<CorrectionsTransport | null> {
  if (process.env.NODE_ENV === 'development' && process.env.AUDITGAVA_CORRECTIONS_FIXTURE === '1'
      && /^127\.0\.0\.1(?::[0-9]+)?$/.test((await headers()).get('host') ?? '')) return 'fixture';
  return correctionsUiEnabled && process.env.AUDITGAVA_CORRECTIONS_ENABLED === 'true' ? 'live' : null;
}
