import { createClient } from '@/lib/supabase/client';
import { getApiBase } from './base';
import { correctionsFixtureRequest } from './corrections-fixture';
import { readPublicCorrections } from '@/lib/corrections/contracts';

export type CorrectionsTransport = 'fixture' | 'live';

export const correctionsUiEnabled = process.env.NEXT_PUBLIC_AUDITGAVA_CORRECTIONS_ENABLED === 'true';
export const correctionsPageSize = 50;

export async function correctionsRequest(transport: CorrectionsTransport, resource: string, init: RequestInit = {}) {
  if (transport === 'fixture') return correctionsFixtureRequest(resource, init);
  const headers = new Headers(init.headers);
  const admin = /^moderation(?:[/?]|$)/.test(resource);
  if (admin) {
    const { data: { session }, error } = await createClient().auth.getSession();
    if (error || !session?.access_token) throw new Error('Corrections moderation requires an administrator.');
    headers.set('Authorization', 'Bearer ' + session.access_token);
  }
  const endpoint = admin
    ? '/api/v1/admin/corrections' + resource.slice('moderation'.length)
    : '/api/v1/corrections/' + resource;
  return fetch(getApiBase() + endpoint, {
    ...init, headers, cache: 'no-store', redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer',
  });
}

async function confirmedAvailable(request: () => Promise<Response>): Promise<boolean> {
  try {
    const response = await request();
    return response.ok && (await response.json())?.available === true;
  } catch {
    return false;
  }
}

export function readBackendCorrectionsAvailability(signal: AbortSignal) {
  return confirmedAvailable(() => correctionsRequest('live', 'availability', { signal }));
}

export function readCorrectionsAvailability(signal: AbortSignal) {
  return confirmedAvailable(() => fetch('/api/corrections/availability', {
    signal, cache: 'no-store', redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer',
  }));
}

export async function readCorrectionsLog(transport: CorrectionsTransport, signal: AbortSignal, offset = 0) {
  const response = await correctionsRequest(transport, 'log?limit=' + correctionsPageSize + '&offset=' + offset, { signal });
  if (!response.ok) throw new Error('Corrections log unavailable.');
  const entries = readPublicCorrections(await response.json());
  if (!entries) throw new Error('Invalid corrections log.');
  return entries;
}
