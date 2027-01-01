import { getApiBase } from './base';
import { readPublicCorrections } from '@/lib/corrections/contracts';

export const correctionsUiEnabled = process.env.NEXT_PUBLIC_AUDITGAVA_CORRECTIONS_ENABLED === 'true';
export const correctionsPageSize = 50;

/** The form is open, and what a reader sends is deleted after this many days. */
export type OpenForm = { keptDays: number };

export function correctionsRequest(resource: string, init: RequestInit = {}) {
  return fetch(`${getApiBase()}/api/v1/corrections/${resource}`, {
    ...init, cache: 'no-store', redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer',
  });
}

async function confirmedOpen(request: () => Promise<Response>): Promise<OpenForm | null> {
  try {
    const response = await request();
    const answer = response.ok ? await response.json() : null;
    return answer?.available === true && Number.isSafeInteger(answer.kept_days) && answer.kept_days > 0 ? { keptDays: answer.kept_days } : null;
  } catch {
    return null;
  }
}

export function readBackendCorrectionsAvailability(signal: AbortSignal) {
  return confirmedOpen(() => correctionsRequest('availability', { signal }));
}

export function readCorrectionsAvailability(signal: AbortSignal) {
  return confirmedOpen(() => fetch('/api/corrections/availability', {
    signal, cache: 'no-store', redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer',
  }));
}

export async function readCorrectionsLog(signal: AbortSignal, offset = 0) {
  const response = await correctionsRequest(`log?limit=${correctionsPageSize}&offset=${offset}`, { signal });
  if (!response.ok) throw new Error('Corrections log unavailable.');
  const entries = readPublicCorrections(await response.json());
  if (!entries) throw new Error('Invalid corrections log.');
  return entries;
}
