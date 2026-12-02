import type { FiscalMeasureQualification } from '@/lib/api/fiscal';
import { evidenceUrl } from '@/lib/evidence/qualification';
import type { Lang } from '@/lib/i18n/messages';
import { pdfShareSource } from './shareQualifiedFigure';

/** Fiscal receipts sometimes cite only a printed page or table. */
export function fiscalPdfShareSource(source: FiscalMeasureQualification['source'] | undefined, lang: Lang) {
  const url = evidenceUrl(source?.url);
  if (!url || !source || typeof source.publisher !== 'string' || !source.publisher.trim() ||
      !/^[a-f0-9]{64}$/.test(source.sha256) || !/^https:\/\/(?:www\.)?(?:treasury|cob)\.go\.ke\//.test(url) ||
      new URL(url).hash || typeof source.page !== 'string') return null;
  const page = Number(/\bPDF p\.\s*([1-9]\d*)$/i.exec(source.page.trim())?.[1]);
  return Number.isSafeInteger(page)
    ? { publisher: source.publisher, ...pdfShareSource(url, page, lang) }
    : null;
}
