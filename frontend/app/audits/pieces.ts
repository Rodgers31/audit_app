import type { AuditFinding } from '@/lib/api/auditRecords';

/** Words that make a piece a year, a step, or one half of a pair, such as "First payment" or "Still due". */
const IN_TURN = /\d|\b(?:first|second|third|last|next|this|before|after|years?|phase|still|due|owed|paid|sent|received|spent)\b/i;

/**
 * The pieces of a torn note, biggest first. The report's own order stays when a
 * piece is marked wrong ("Received" and "Not received"), or when the pieces are
 * years or steps.
 */
export function biggestPieceFirst(finding: AuditFinding): AuditFinding {
  const parts = finding.plain?.parts;
  if (!parts || parts.some(({ wrong, label }) => wrong || IN_TURN.test(label))) return finding;
  return { ...finding, plain: { ...finding.plain!, parts: [...parts].sort((a, b) => b.kes - a.kes) } };
}
