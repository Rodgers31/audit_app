/**
 * Civic figures API — live fiscal magnitudes for the Learn glossary.
 *
 * These are the numbers the glossary used to hardcode (GDP, national
 * budget, public debt, county equitable share). They now resolve from the
 * backend's one canonical DB source per metric, each carrying the period it
 * refers to and its provenance, so the glossary self-updates as new data is
 * seeded instead of going stale. See backend `/learn/civic-figures`.
 */
import { evidenceUrl } from '@/lib/evidence/qualification';
import { fiscalYear } from '@/lib/fiscal/framework';
import { apiClient } from './axios';
import { apiGet } from './request';
import { LEARN_ENDPOINTS } from './endpoints';

export type CivicFigureKey =
  | 'nominal_gdp'
  | 'national_budget'
  | 'public_debt'
  | 'equitable_share';

export interface CivicFigure {
  /** True only when a real value AND its period were resolved from the DB. */
  available: boolean;
  /** Raw KES (e.g. 16_224_478_000_000), or null when never seeded. */
  value: number | null;
  unit: string;
  /** The period the figure refers to: a fiscal year ("FY2025/26") or year ("2024"). */
  period: string | null;
  /** Human-readable source/publisher. */
  source: string;
  /** Source-document vintage (ISO date), not the request time. */
  as_of: string | null;
  /** "official" | "estimated" | "projected". */
  data_quality: string;
  citation?: {
    url?: string;
    page?: string | number;
    title?: string;
    edition?: string;
    publisher?: string;
    column?: string;
  } | null;
}

export interface CivicFiguresResponse {
  status: string;
  data_source: string;
  figures: Partial<Record<CivicFigureKey, CivicFigure>>;
}

/** Link to the page in a public PDF when the citation supplies a physical page. */
export function civicSourcePageHref(value?: string | null, page?: string | number | null) {
  const href = evidenceUrl(value);
  if (!href?.startsWith('https:')) return null;
  const url = new URL(href);
  const pdfPage = /^(?:[1-9]\d*)$|\bPDF\s+pp?\.\s*([1-9]\d*)\b/i.exec(String(page));
  if (pdfPage) url.hash = `page=${pdfPage[1] ?? pdfPage[0]}`;
  return url.href;
}

/** The civic API's equitable_share figure is the Treasury framework line. */
export function treasuryEquitableShare(figure?: CivicFigure) {
  const citation = figure?.citation;
  const column = citation?.column ?? 'Vintage unconfirmed';
  const publisher = citation?.publisher;
  const period = typeof figure?.period === 'string' ? figure.period.trim() : '';
  const title = citation?.edition ?? citation?.title;
  const href = civicSourcePageHref(citation?.url, citation?.page);
  if (figure?.available !== true || typeof figure.value !== 'number' || !Number.isFinite(figure.value)
      || figure.value < 0 || typeof figure.unit !== 'string' || figure.unit.toLowerCase() !== 'kes'
      || figure.source !== 'National Treasury fiscal framework' || figure.data_quality !== 'official'
      || !fiscalYear(period)
      || !citation?.page || !href
      || !['Approved', 'Actual', 'Preliminary', 'Supplementary I', 'Vintage unconfirmed'].includes(column)) return null;

  if (!['https://treasury.go.ke', 'https://www.treasury.go.ke'].includes(new URL(href).origin)
      || (publisher != null && (typeof publisher !== 'string' || !/^(?:the )?national treasury$/i.test(publisher.trim())))) return null;

  return {
    amountKes: figure.value,
    period,
    column,
    sourceHref: href,
    sourceLabel: [publisher?.trim() ?? 'The National Treasury', title, citation.page].filter(Boolean).join(' · '),
  };
}

export const getCivicFigures = async (signal?: AbortSignal): Promise<CivicFiguresResponse> => {
  const response = await apiGet<CivicFiguresResponse>(
    apiClient,
    LEARN_ENDPOINTS.CIVIC_FIGURES,
    signal
  );
  return response.data;
};
