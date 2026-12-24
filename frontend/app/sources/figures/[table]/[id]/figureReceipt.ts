import { evidenceUrl, qualificationMessageKey, type FigureQualification, type Qualifications, type QualificationTable } from '@/lib/evidence/qualification';
import type { Lang } from '@/lib/i18n/messages';
import { preparePublicFigure, type PublicFigureShareInput } from '@/lib/sharing/figureShare';
import { figureLabels, figureReceiptCopy } from './messages';
import { selectedLoanObservation, type LoanFigureReport } from './LoanFigureHistory';

export interface VerificationResponse {
  value: string | null;
  reason: string | null;
  qualifications: Qualifications;
  source_document?: string | null;
  source_url?: string | null;
  publisher?: string | null;
  fetch_date?: string | null;
  provenance_chain?: unknown;
  loan_evidence?: LoanFigureReport | null;
}

// The provenance endpoint publishes one top-level value. Use the measure that
// produces that value rather than another qualification from the same row.
const primaryMeasures = {
  budget_lines: 'allocated_amount',
  loans: 'outstanding',
  gdp_data: 'gdp_value',
  poverty_indices: 'poverty_headcount_rate',
  debt_timeline: 'total',
  revenue_by_source: 'amount_billion_kes',
} satisfies Record<Exclude<QualificationTable, 'economic_indicators'>, string>;

function primaryQualification(table: QualificationTable, qualifications: Qualifications): FigureQualification | undefined {
  const keys = Object.keys(qualifications);
  const measure = table === 'economic_indicators'
    ? (keys.length === 1 ? keys[0] : undefined)
    : primaryMeasures[table];
  const qualification = measure ? qualifications[measure] : undefined;
  return qualification?.identity?.measure === measure ? qualification : undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** Years read "2025/26" on every page. The record keeps its own "FY2025/26". */
const plainYear = <T extends string | undefined>(words: T) => words?.replace(/\bFY\s?(?=\d{4}\/\d{2})/g, '') as T;

function documentUrl(url: string): string {
  const document = new URL(url);
  document.hash = '';
  return document.href;
}

function calendarDate(value: string, lang: Lang, monthOnly = false): string | undefined {
  const day = monthOnly ? `${value}-01` : value;
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== day) return undefined;
  return new Intl.DateTimeFormat(lang === 'sw' ? 'sw-KE' : 'en-GB', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'long',
    day: monthOnly ? undefined : 'numeric',
  }).format(date);
}

function observationPeriod(period: string | undefined, lang: Lang): string {
  const copy = figureReceiptCopy[lang];
  if (period === 'conflicting_reporting_dates') return copy.conflictingDates;
  if (period === 'invalid_reporting_date') return copy.invalidDates;
  if (!period || period === 'unreported_reporting_date' || period.startsWith('period:')) return copy.noPeriod;
  if (/^\d{4}-\d{2}-\d{2}$/.test(period)) return calendarDate(period, lang) ?? copy.invalidDates;
  if (/^\d{4}-\d{2}$/.test(period)) return calendarDate(period, lang, true) ?? copy.invalidDates;
  return plainYear(period);
}

function recordedLoanDates(provenance: unknown, lang: Lang): string[] {
  const entries = (Array.isArray(provenance) ? provenance : [provenance])
    .filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === 'object' && !Array.isArray(entry));
  // Match the loan identity rule: explicit month periods take precedence over day declarations.
  const months = entries.flatMap(entry => 'measurement_period' in entry ? [entry.measurement_period] : []);
  const keys = ['as_at', 'as_of', 'measurement_date'];
  const raw = months.length ? months : entries.flatMap(entry => keys.flatMap(key => key in entry ? [entry[key]] : []));
  const dates = Array.from(new Set(raw));
  if (dates.length < 2 || !dates.every((date): date is string => typeof date === 'string' && (
    months.length ? /^\d{4}-\d{2}$/.test(date) : /^\d{4}-\d{2}-\d{2}$/.test(date)
  ))) return [];
  const formatted = dates.sort().map(date => calendarDate(date, lang, months.length > 0));
  return formatted.every((date): date is string => date !== undefined) ? formatted : [];
}

export function figureReceipt(table: QualificationTable, response: VerificationResponse, lang: Lang) {
  const copy = figureReceiptCopy[lang];
  const primary = primaryQualification(table, response.qualifications ?? {});
  const lender = table === 'loans' ? text(primary?.identity.dimensions?.lender) : undefined;
  const label = lender ?? figureLabels[table][lang];
  const loanEvidence = table === 'loans' ? response.loan_evidence : undefined;
  const selection = selectedLoanObservation(loanEvidence, lang);
  const value = loanEvidence ? selection?.amount : text(response.value);
  // The loan response appends the lender name to its balance. Keep the API
  // amount verbatim while putting the same name first in the reader's title.
  const lenderSuffix = lender ? ` (${lender})` : undefined;
  const amount = plainYear(lenderSuffix && value?.endsWith(lenderSuffix) ? value.slice(0, -lenderSuffix.length) : value);
  // "KES 8,000 allocated (Total)" is a figure and a few words about it.
  const [, figure, about] = /^((?:KES )?-?[\d,.]+%?)\s+(\D.*)$/.exec(amount ?? '') ?? [undefined, amount, undefined];

  const usePublishedReceipt = !loanEvidence || !!selection;
  const responseUrl = usePublishedReceipt ? evidenceUrl(response.source_url) : undefined;
  const measureUrl = usePublishedReceipt ? evidenceUrl(primary?.source_url) : undefined;
  const useResponseSource = !measureUrl || (!!responseUrl && documentUrl(responseUrl) === documentUrl(measureUrl));
  const responseName = usePublishedReceipt ? text(response.source_document) ?? text(response.publisher) : undefined;
  const sourceName = (useResponseSource ? responseName : undefined) ??
    (usePublishedReceipt && (measureUrl || !responseUrl) ? text(primary?.publisher) : undefined);
  let sourceUrl = measureUrl ?? responseUrl;
  const locator = measureUrl ? primary?.locator : undefined;
  const tableName = typeof locator?.table === 'number' && Number.isSafeInteger(locator.table) && locator.table > 0
    ? String(locator.table) : text(locator?.table);
  const number = locator?.page;
  const page = measureUrl && primary?.source_kind === 'pdf' && typeof number === 'number' &&
    Number.isSafeInteger(number) && number > 0 ? number : undefined;
  if (sourceUrl && page) {
    const pageUrl = new URL(sourceUrl);
    pageUrl.hash = `page=${page}`;
    sourceUrl = pageUrl.href;
  }
  const source = [
    sourceName ?? (sourceUrl ? copy.openSource : undefined),
    tableName && (/^\d+$/.test(tableName) ? copy.table.replace('{number}', tableName) : tableName),
    page && copy.page.replace('{number}', String(page)),
  ].filter(Boolean).join(' · ');
  const retrieved = usePublishedReceipt && useResponseSource && text(response.fetch_date)?.match(/^(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?)?$/)?.[1];
  const period = usePublishedReceipt ? observationPeriod(text(primary?.identity.period), lang) : copy.noPeriod;
  const datesConflict = period === copy.conflictingDates || primary?.reason === 'conflicting_reporting_dates';
  const comparisonUnavailable = datesConflict
    ? copy.dateComparisonUnavailable
    : primary?.status === 'conflicting' ? copy.evidenceComparisonUnavailable : undefined;
  const recordedDates = datesConflict && table === 'loans' ? recordedLoanDates(response.provenance_chain, lang) : [];
  const geography = text(primary?.identity.geography);
  const category = table === 'budget_lines' ? text(primary?.identity.dimensions?.category) : undefined;
  const shareLabel = [
    label,
    geography !== 'KEN' ? geography : undefined,
    category !== 'Total' ? category : undefined,
  ].filter(Boolean).join(' · ');
  const verified = qualificationMessageKey(primary) === 'evidence.status.verified';
  const reason = text(response.reason);
  const shareFigure: PublicFigureShareInput | null =
    !comparisonUnavailable && verified &&
    measureUrl && sourceUrl && ![copy.noPeriod, copy.invalidDates, copy.conflictingDates].includes(period)
      ? {
          visibility: 'public',
          metric: shareLabel,
          value: amount ?? null,
          source: { publisher: text(primary?.publisher) ?? null, period, url: sourceUrl },
        }
      : null;

  const publisher = usePublishedReceipt ? text(primary?.publisher) ?? text(response.publisher) : undefined;
  const document = useResponseSource && usePublishedReceipt ? text(response.source_document) : undefined;
  const periodKnown = ![copy.noPeriod, copy.invalidDates, copy.conflictingDates].includes(period);
  const tableText = tableName && (/^\d+$/.test(tableName) || /^[\d.]+$/.test(tableName) ? copy.table.replace('{number}', tableName) : tableName);
  return {
    label: shareLabel.split(' · ').join(', '),
    amount,
    figure,
    about: about?.replace(/^\((.*)\)$/, '$1'),
    /** Only what we know. A row with no answer is left out. */
    publisher,
    document: document !== publisher ? plainYear(document) : undefined,
    page,
    place: [page && String(page), tableText].filter(Boolean).join(', ') || undefined,
    checked: verified,
    knownPeriod: periodKnown ? period : undefined,
    knownRetrieval: (retrieved && calendarDate(retrieved, lang)) || undefined,
    geography: geography !== 'KEN' ? geography : undefined,
    title: amount ? `${label}: ${amount}` : label,
    hasValue: !!amount,
    source: source || copy.noSource,
    sourceUrl,
    period,
    retrieved: (retrieved && calendarDate(retrieved, lang)) || copy.noRetrieval,
    sourceNote: amount && sourceUrl && reason && !verified ? copy.sourceMatchUnconfirmed : undefined,
    technicalNote: reason === primary?.reason ? undefined : reason,
    comparisonUnavailable,
    recordedDates,
    shareFigure: preparePublicFigure(shareFigure).status === 'ready' ? shareFigure : null,
  };
}
