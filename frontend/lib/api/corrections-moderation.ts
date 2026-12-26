import { correctionsPageSize, correctionsRequest, type CorrectionsTransport } from './corrections';
import { publicCorrectionPath } from '@/lib/corrections/contracts';
import type { CorrectionSubmission } from './corrections-intake';

export type ModerationStatus = 'received' | 'accepted' | 'rejected' | 'published';
export type PrivateCorrection = CorrectionSubmission & { id: string; revision: number; status: ModerationStatus };
export type ModerationDecision = { action: 'accept' | 'reject' } |
  { action: 'publish'; summary: string; namedBody: string | null };

function readPrivateCorrection(value: unknown): PrivateCorrection {
  if (!value || typeof value !== 'object') throw new Error('Invalid private correction');
  const row = value as Record<string, unknown>;
  const { id, revision, status, name, email, message, organisation, evidence, page, findingId, kind } = row;
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(id)
    || typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1
    || (status !== 'received' && status !== 'accepted' && status !== 'rejected' && status !== 'published')
    || typeof name !== 'string' || typeof email !== 'string' || typeof message !== 'string'
    || (organisation !== null && typeof organisation !== 'string') || (evidence !== null && typeof evidence !== 'string')
    || typeof page !== 'string' || publicCorrectionPath(page) !== page
    || (findingId !== null && (typeof findingId !== 'number' || !Number.isSafeInteger(findingId) || findingId <= 0))
    || (kind !== 'reply' && kind !== 'error')) throw new Error('Invalid private correction');
  return { id, revision, status, name, email, message, organisation, evidence, page, findingId, kind };
}

export async function readModerationQueue(transport: CorrectionsTransport, signal: AbortSignal, offset = 0) {
  const response = await correctionsRequest(transport, 'moderation?limit=' + correctionsPageSize + '&offset=' + offset, { signal });
  if (!response.ok) throw new Error('Unable to review corrections');
  const rows: unknown = await response.json();
  if (!Array.isArray(rows)) throw new Error('Invalid corrections queue');
  const privateRows = rows.map(readPrivateCorrection);
  if (new Set(privateRows.map(row => row.id)).size !== privateRows.length) throw new Error('Duplicate correction');
  return privateRows;
}

export async function moderateCorrection(transport: CorrectionsTransport, row: PrivateCorrection, decision: ModerationDecision, signal: AbortSignal) {
  const response = await correctionsRequest(transport, 'moderation/' + row.id, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...decision, revision: row.revision }),
    signal,
  });
  if (!response.ok) throw new Error('Correction decision could not be confirmed');
  const updated = await response.json();
  const expected = { accept: 'accepted', reject: 'rejected', publish: 'published' } as const;
  if (!updated || updated.id !== row.id || updated.revision !== row.revision + 1 || updated.status !== expected[decision.action]) {
    throw new Error('Correction decision receipt mismatch');
  }
  return { ...row, revision: row.revision + 1, status: expected[decision.action] };
}
