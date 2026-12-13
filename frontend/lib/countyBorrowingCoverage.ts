import type { TranslationKey } from '@/lib/i18n/messages';

export type BorrowingSource = {
  url: string;
  scope: string;
  pdf_pages: readonly number[];
  reporting_period_end?: string | null;
  scope_reviewed_on?: string | null;
};

type ReviewedBorrowingSource = BorrowingSource & {
  publisher: string;
  title: string;
  artifact_sha256: string;
};

type BorrowingScopeReview = {
  scope_reviewed_on: string;
  limitation: Record<'en' | 'sw' | 'plain', string>;
  sources: ReadonlyArray<ReviewedBorrowingSource>;
};

export type BorrowingCoverage = {
  status?: string;
  complete_liability_coverage?: false;
  sources?: ReadonlyArray<BorrowingSource>;
  reviewed_scope?: BorrowingScopeReview;
};

export function borrowingSources(coverage?: BorrowingCoverage): readonly BorrowingSource[] {
  const sources = coverage?.sources;
  if (!Array.isArray(sources) || sources.length > 8) return [];
  const valid = sources.every(source => {
    if (!source || typeof source !== 'object' || typeof source.scope !== 'string' ||
        !source.scope || source.scope.length > 200 || typeof source.url !== 'string' || source.url.length > 2048 ||
        !Array.isArray(source.pdf_pages) || !source.pdf_pages.length || source.pdf_pages.length > 4 ||
        (source.reporting_period_end != null && !stockDate(source.reporting_period_end)) ||
        (source.scope_reviewed_on != null && (!stockDate(source.scope_reviewed_on) ||
          source.scope_reviewed_on > new Date().toISOString().slice(0, 10))) ||
        !source.pdf_pages.every((page: unknown) => typeof page === 'number' && Number.isInteger(page) && page > 0 && page <= 5000)) return false;
    try { const url = new URL(source.url); return url.protocol === 'https:' && !url.username && !url.password; } catch { return false; }
  });
  return valid ? sources : [];
}

function stockDate(value?: string | null): boolean {
  if (typeof value !== 'string' || (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number(value.slice(0, 4)) < 1)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function borrowingScopeReview(coverage?: BorrowingCoverage): BorrowingScopeReview | null {
  const review = coverage?.reviewed_scope;
  if (!review || !stockDate(review.scope_reviewed_on) ||
      review.scope_reviewed_on > new Date().toISOString().slice(0, 10) ||
      !borrowingSources({ sources: review.sources }).length) return null;
  if (![review.limitation?.en, review.limitation?.sw, review.limitation?.plain]
      .every(text => typeof text === 'string' && text.trim() && text.length <= 1200)) return null;
  if (!review.sources.every(source => typeof source.publisher === 'string' && source.publisher.trim() &&
      typeof source.title === 'string' && source.title.trim() &&
      typeof source.artifact_sha256 === 'string' && /^[a-f0-9]{64}$/.test(source.artifact_sha256))) return null;
  return review;
}

export function borrowingCoverageKey(
  balance: number | null | undefined,
  absentReason?: string | null,
  coverage?: BorrowingCoverage,
  asAt?: string | null,
): TranslationKey {
  if ((absentReason && (absentReason !== 'no_eligible_instruments' || balance != null)) ||
      coverage?.status === 'withheld_or_conflicting') return 'county.borrowing.withheld';
  if (typeof balance === 'number' && Number.isFinite(balance) && balance >= 0) {
    return balance === 0 && stockDate(asAt) ? 'county.borrowing.zero' : 'county.borrowing.selected';
  }
  if (balance != null) return 'county.borrowing.withheld';
  if (coverage?.status === 'not_reported_in_checked_source' && borrowingSources(coverage).length) {
    return 'county.borrowing.not_reported';
  }
  return 'county.borrowing.not_integrated';
}
