import { headers } from 'next/headers';
import { cache } from 'react';
import {
  correctionsUiEnabled, readBackendCorrectionsAvailability, type CorrectionsTransport,
} from '@/lib/api/corrections';

export function builtCorrectionsTransport(): CorrectionsTransport | null {
  if (process.env.NODE_ENV === 'development' && process.env.AUDITGAVA_CORRECTIONS_FIXTURE === '1') return 'fixture';
  return correctionsUiEnabled ? 'live' : null;
}

export const correctionsTransport = cache(async (): Promise<CorrectionsTransport | null> => {
  const transport = builtCorrectionsTransport();
  if (transport === 'fixture') {
    return /^127\.0\.0\.1(?::[0-9]+)?$/.test((await headers()).get('host') ?? '') ? transport : null;
  }
  if (transport === 'live' && process.env.AUDITGAVA_CORRECTIONS_ENABLED === 'true'
      && await readBackendCorrectionsAvailability(AbortSignal.timeout(2500))) return transport;
  return null;
});
