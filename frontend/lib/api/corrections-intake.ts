import { correctionsRequest } from './corrections';
import { correctionPrefill } from '@/lib/corrections/contracts';

export const intakeLimits = { page: 2048, message: 5000, evidence: 2048, organisation: 200, email: 254 };
export type IntakeField = keyof typeof intakeLimits;
export type IntakeDraft = Record<IntakeField, string> & {
  /** They answer for the office the page is about */
  reply: boolean;
  /** They want an answer. Only then do we ask for an email. */
  answer: boolean;
};

export type CorrectionSubmission = {
  page: string;
  message: string;
  evidence: string | null;
  kind: 'error' | 'reply';
  organisation: string | null;
  email: string | null;
};

export function validateCorrection(draft: IntakeDraft) {
  const { email, organisation, page, message, evidence, reply, answer } = draft;
  const target = correctionPrefill(page);
  const errors: Partial<Record<IntakeField, true>> = {};
  if (!target) errors.page = true;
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
  if (reply && (!organisation.trim() || organisation.length > intakeLimits.organisation)) errors.organisation = true;
  if (answer && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || email.length > intakeLimits.email)) errors.email = true;
  const submission: CorrectionSubmission = {
    page: target, message: message.trim(), evidence: evidence.trim() || null, kind: reply ? 'reply' : 'error',
    // What stands in a closed box is not sent.
    organisation: reply ? organisation.trim() : null, email: answer ? email.trim() : null,
  };
  return { errors, submission };
}

export async function sendCorrection(submission: CorrectionSubmission, key: string, website: string) {
  const response = await correctionsRequest('submissions', {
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
