import { correctionsRequest, type CorrectionsTransport } from './corrections';
import { correctionPrefill } from '@/lib/corrections/contracts';

export const intakeLimits = { name: 150, email: 254, organisation: 200, page: 2048, message: 5000, evidence: 2048 };
export type IntakeField = keyof typeof intakeLimits;
export type IntakeDraft = Record<IntakeField, string> & { reply: boolean };

export type CorrectionSubmission = {
  name: string;
  email: string;
  organisation: string | null;
  page: string;
  findingId: number | null;
  message: string;
  evidence: string | null;
  kind: 'error' | 'reply';
};

export function validateCorrection(draft: IntakeDraft, targetPage: string, findingId: number | null) {
  const { name, email, organisation, page, message, evidence, reply } = draft;
  const target = correctionPrefill(page, findingId);
  const errors: Partial<Record<IntakeField, true>> = {};
  if (!name.trim() || name.length > intakeLimits.name) errors.name = true;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || email.length > intakeLimits.email) errors.email = true;
  if (organisation.length > intakeLimits.organisation) errors.organisation = true;
  if (!target.page || page.length > intakeLimits.page) errors.page = true;
  if (!message.trim() || message.length > intakeLimits.message) errors.message = true;
  if (evidence.trim()) {
    try {
      const url = new URL(evidence.trim());
      if (!/^https?:\/\/[^/]/i.test(evidence.trim()) || url.username || url.password
        || evidence.length > intakeLimits.evidence) errors.evidence = true;
    } catch {
      errors.evidence = true;
    }
  }
  const submission: CorrectionSubmission = {
    name: name.trim(), email: email.trim(), organisation: organisation.trim() || null,
    page: target.page, findingId: target.page === targetPage ? target.finding : null,
    message: message.trim(), evidence: evidence.trim() || null, kind: reply ? 'reply' : 'error',
  };
  return { errors, submission };
}

export async function sendCorrection(transport: CorrectionsTransport, submission: CorrectionSubmission, key: string, website: string) {
  const response = await correctionsRequest(transport, 'submissions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify(website ? { ...submission, website } : submission),
    signal: AbortSignal.timeout(15000),
  });
  if (response.status === 429) return 'rateLimited';
  if (response.status === 422) return 'rejectedSubmission';
  if (![201, 409].includes(response.status)) return 'sendFailed';
  const receipt = await response.json();
  if (!receipt || typeof receipt.receiptId !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(receipt.receiptId)) {
    return 'sendFailed';
  }
  if (response.status === 201 && receipt.outcome === 'received') return 'received';
  if (response.status === 409 && receipt.outcome === 'duplicate') return 'duplicate';
  return 'sendFailed';
}
