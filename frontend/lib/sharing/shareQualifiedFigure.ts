import { evidenceUrl, qualificationMessageKey, type FigureQualification } from '@/lib/evidence/qualification';
import type { Lang } from '@/lib/i18n/messages';
import { FIGURE_SHARE_MESSAGES } from '@/lib/i18n/messages/figureShare';
import type { PublicFigureShareInput } from './figureShare';

function recordId(value: unknown): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

export function pdfShareSource(url: string, page: number, lang: Lang) {
  const destination = new URL(url);
  destination.hash = `page=${page}`;
  return {
    url: destination.href,
    location: FIGURE_SHARE_MESSAGES.pdfPage[lang].replace('{page}', String(page)),
  };
}

/** The displayed amount and expected identity come from the same API row. */
export function shareQualifiedFigure(
  qualification: FigureQualification | undefined,
  expected: Omit<FigureQualification['identity'], 'dimensions'> & { dimensions?: FigureQualification['identity']['dimensions'] },
  figure: { metric: string; value: string; period?: string },
  lang: Lang,
): PublicFigureShareInput | null {
  if (!qualification || qualificationMessageKey(qualification) !== 'evidence.status.verified') return null;
  const { identity, publisher, locator, source_kind } = qualification;
  const url = evidenceUrl(qualification.source_url);
  if (!url || typeof publisher !== 'string' || !publisher.trim()
      || !recordId(qualification.source_document_id) || !recordId(qualification.receipt_id)
      || !/^[a-f0-9]{64}$/.test(qualification.digest ?? '')
      || identity.measure !== expected.measure || identity.geography !== expected.geography
      || identity.entity_id !== expected.entity_id || identity.period !== expected.period
      || identity.unit !== expected.unit || identity.basis !== expected.basis
      || Object.entries(expected.dimensions ?? {}).some(([key, value]) => identity.dimensions?.[key] !== value)
      || !['pdf', 'api', 'web'].includes(source_kind)) return null;

  const page = locator?.page;
  if (source_kind === 'pdf' && (typeof page !== 'number' || !Number.isSafeInteger(page) || page < 1
      || !(locator?.table || locator?.cell || locator?.text_span))) return null;
  if (source_kind === 'api' && !locator?.json_path) return null;
  if (source_kind === 'web' && (!locator?.table || !locator.edition)) return null;
  return {
    visibility: 'public',
    metric: figure.metric,
    value: figure.value,
    source: {
      publisher,
      period: figure.period ?? expected.period,
      ...(source_kind === 'pdf' && typeof page === 'number' ? pdfShareSource(url, page, lang) : { url }),
    },
  };
}
