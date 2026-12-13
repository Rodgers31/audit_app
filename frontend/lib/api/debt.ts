/**
 * Debt API service
 */
import { evidenceUrl, type Qualifications } from '@/lib/evidence/qualification';
import { readDebtHeadline } from '@/lib/debt/headline';
import { normalizeCountyName } from '@/lib/counties/regions';
import { apiClient } from './axios';
import { apiGet } from './request';
import { COUNTIES_ENDPOINTS, DEBT_ENDPOINTS, buildUrlWithParams } from './endpoints';
import { ApiResponse, DebtDataResponse } from './types';
import type { ImfDsaRating } from '@/lib/debt/dsaRating';

// Get debt data for a county
export const getCountyDebtData = async (countyId: string, signal?: AbortSignal): Promise<DebtDataResponse> => {
  const response = await apiGet<ApiResponse<DebtDataResponse>>(
    apiClient,
    COUNTIES_ENDPOINTS.DEBT(countyId),
    signal
  );
  return response.data.data;
};

// Get national debt overview
export const getNationalDebtOverview = async (signal?: AbortSignal): Promise<any> => {
  const response = await apiGet<any>(apiClient, DEBT_ENDPOINTS.NATIONAL, signal);
  return response.data;
};

export interface DebtHeadlineSource {
  publisher: string;
  title: string;
  url: string;
  page: number;
}

export interface DebtHeadlineObservation {
  as_of: string;
  total_debt_kes: number;
  domestic_debt_kes: number | null;
  external_debt_kes: number | null;
  scope: string;
  source: DebtHeadlineSource;
  precision_kes: number;
  review_status?: string;
  component_rounding_difference_kes?: number;
  corroboration?: { source: DebtHeadlineSource };
}

export type DebtHeadlineResponse =
  | { status: 'success'; observation: DebtHeadlineObservation }
  | { status: 'no_data' | 'error'; observation: null };

export const getDebtHeadline = async (signal?: AbortSignal): Promise<DebtHeadlineResponse> => {
  const response = await apiGet<unknown>(apiClient, DEBT_ENDPOINTS.HEADLINE, signal);
  return readDebtHeadline(response.data);
};

/** IMF General-Government Gross Debt ("broader measure").
 *
 * Populated nightly by the `imf_weo` seeder. Shape documented in
 * backend/main.py `get_debt_broader`. Returns `status: 'unavailable'`
 * when the seeder has not yet run — callers should hide the UI that
 * depends on this in that case rather than show placeholder zeros. */
export interface BroaderDebtYearPoint {
  year: number;
  debt_to_gdp: number | null;
  debt_to_gdp_is_projection: boolean | null;
  gdp_kes: number | null;
  gdp_is_projection: boolean | null;
  value_kes: number | null;
  /** Whether the KES estimate uses a projection. Null indicates absent or unverified inputs. */
  is_projection: boolean | null;
}

export interface BroaderDebtResponse {
  status: 'success' | 'unavailable';
  reason?: string;
  source?: {
    name: string;
    indicator: string;
    code: string;
    dataset_url: string;
  };
  /** Newest KES estimate based on two verified actual observations. */
  latest?: BroaderDebtYearPoint | null;
  timeseries?: BroaderDebtYearPoint[];
  fx_rate_used?: number;
  vintage?: string;
  vintage_age_days?: number;
  stale?: boolean;
  as_of?: string;
}

export const getBroaderDebt = async (signal?: AbortSignal): Promise<BroaderDebtResponse> => {
  const response = await apiGet<BroaderDebtResponse>(apiClient, DEBT_ENDPOINTS.BROADER, signal);
  return response.data;
};

// Get debt breakdown by category
export const getDebtBreakdown = async (countyId?: string, signal?: AbortSignal): Promise<any> => {
  const endpoint = countyId
    ? DEBT_ENDPOINTS.BREAKDOWN_BY_COUNTY(countyId)
    : DEBT_ENDPOINTS.BREAKDOWN;
  const response = await apiGet<ApiResponse<any>>(apiClient, endpoint, signal);
  return response.data.data;
};

// Get county debt timeline data
export const getCountyDebtTimeline = async (countyId?: string, years?: number, signal?: AbortSignal): Promise<any> => {
  const queryParams: Record<string, any> = {};
  if (years) queryParams.years = years;

  const baseEndpoint = countyId
    ? COUNTIES_ENDPOINTS.DEBT_TIMELINE(countyId)
    : DEBT_ENDPOINTS.TIMELINE;
  const url = buildUrlWithParams(baseEndpoint, queryParams);

  const response = await apiGet<ApiResponse<any>>(apiClient, url, signal);
  return response.data.data;
};

// Get debt comparison between counties
export const getDebtComparison = async (countyIds: string[], signal?: AbortSignal): Promise<any> => {
  const queryParams = { county_ids: countyIds };
  const url = buildUrlWithParams(DEBT_ENDPOINTS.COMPARISON, queryParams);

  const response = await apiGet<ApiResponse<any>>(apiClient, url, signal);
  return response.data.data;
};

// Get top loans/debt sources
export const getTopLoans = async (limit: number = 10, signal?: AbortSignal): Promise<any> => {
  const url = buildUrlWithParams(DEBT_ENDPOINTS.TOP_LOANS, { limit });
  const response = await apiGet<ApiResponse<any>>(apiClient, url, signal);
  return response.data.data;
};

// Get debt sustainability indicators
export const getDebtSustainabilityIndicators = async (countyId?: string, signal?: AbortSignal): Promise<any> => {
  const endpoint = countyId
    ? COUNTIES_ENDPOINTS.DEBT_SUSTAINABILITY(countyId)
    : DEBT_ENDPOINTS.SUSTAINABILITY;
  const response = await apiGet<ApiResponse<any>>(apiClient, endpoint, signal);
  return response.data.data;
};

// Get debt risk assessment
export const getDebtRiskAssessment = async (signal?: AbortSignal): Promise<any> => {
  const response = await apiGet<ApiResponse<any>>(apiClient, DEBT_ENDPOINTS.RISK_ASSESSMENT, signal);
  return response.data.data;
};

// Get individual national government loans

/** Where a published figure came from. */
export interface FigureSource {
  publisher: string;
  title: string;
  url: string;
  as_of?: string | null;
  publisher_date?: string | null;
  date_basis?: string;
  retrieved_at?: string | null;
  page?: string | null;
}

/**
 * One register row. The rate and the annual cost are each EITHER a value with
 * its basis, label and source, OR null with the reason there is none — the
 * backend publishes them only from a row's interest declaration
 * (backend/seeding/domains/national_debt/interest_terms.py, issue #235).
 * They used to be `"0.00%"` / `0` for 45 of 48 rows.
 */
export interface NationalLoan {
  id?: number;
  record_id?: number;
  qualifications?: Qualifications;
  lender: string;
  lender_type: string;
  currency?: string;
  principal: string;
  outstanding: string;
  issue_date: string;
  maturity_date: string;
  /** CBK aggregate month-end, or null when the date cannot be verified. */
  reporting_date?: string | null;
  /** null when the row has no maturity date — NOT "matured". */
  status: 'active' | 'matured' | null;
  outstanding_numeric: number;
  principal_numeric: number;
  /** "13.41%", or null when no publisher gives a rate. */
  interest_rate: string | null;
  interest_rate_pct: number | null;
  interest_rate_basis: 'coupon_weighted_average' | 'auction_yield' | null;
  interest_rate_label: string | null;
  interest_rate_source: (FigureSource & { issue_date?: string }) | null;
  interest_rate_absent_reason: string | null;
  annual_service_cost: number | null;
  /** `published`: a publisher's own interest-paid figure. `modelled`: balance × a published rate. */
  annual_service_basis: 'published' | 'modelled' | null;
  annual_service_label: string | null;
  annual_service_source: FigureSource | null;
  annual_service_absent_reason: string | null;
}

/** The current fiscal year's published debt service — the same row /fiscal/summary calls current. */
export interface AnnualDebtService {
  value_kes: number | null;
  fiscal_year?: string;
  measure?: string;
  source?: FigureSource;
  absent_reason: string | null;
}

export interface NationalLoansResponse {
  loans: NationalLoan[];
  total_loans: number;
  total_outstanding: number | null;
  /**
   * Always null now: the rows are on different bases, so their sum is not a
   * published figure. It was 1,022Bn — three 2025 fixture rates × three
   * balances. Read `annual_debt_service` instead.
   */
  total_annual_service_cost: null;
  total_annual_service_cost_absent_reason?: string;
  annual_debt_service: AnnualDebtService;
  source: string;
  source_url: string;
  last_updated?: string;
}

/** Treasury's Annual Public Debt Reports, discovered from its own listing page. */
export interface AnnualDebtReportsResponse {
  status: 'success' | 'unavailable';
  listing_url: string;
  reason?: string;
  reports: Array<{ fiscal_year: string; title: string; url: string }>;
}

export const getAnnualDebtReports = async (signal?: AbortSignal): Promise<AnnualDebtReportsResponse> => {
  const response = await apiGet<AnnualDebtReportsResponse>(apiClient, DEBT_ENDPOINTS.ANNUAL_REPORTS, signal);
  return response.data;
};

export const getNationalLoans = async (signal?: AbortSignal): Promise<NationalLoansResponse> => {
  const response = await apiGet<NationalLoansResponse>(apiClient, DEBT_ENDPOINTS.LOANS, signal);
  return response.data;
};

// Get historical debt timeline (year-by-year external/domestic breakdown)
export interface DebtTimelineEntry {
  qualifications?: Qualifications;
  year: number;
  external: number | null;
  domestic: number | null;
  total: number | null;
  gdp: number | null;
  period?: { stock_as_of_month: string | null; gdp_calendar_year: number; year_end_stock: boolean; publication_date: string | null; vintage_date: string | null };
  absent_reasons?: Record<string, string>;
  gdp_ratio: number | null;
  /** Declared unit of the money fields. "KES" = raw KES (stage1 3a
   *  migration). Absent on a pre-migration backend, whose values are
   *  bare billions — convert with toRawKES(), never by guessing. */
  unit?: 'KES';
}

export interface DebtTimelineResponse {
  status: string;
  data_source: string;
  last_updated: string;
  source: string;
  years: number;
  timeline: DebtTimelineEntry[];
}

export const getDebtTimeline = async (signal?: AbortSignal): Promise<DebtTimelineResponse> => {
  const response = await apiGet<DebtTimelineResponse>(apiClient, DEBT_ENDPOINTS.TIMELINE, signal);
  return response.data;
};

// Pending bills types and API
export interface PendingBillEntry {
  entity_name: string;
  entity_type: string;
  lender: string;
  total_pending: number;
  eligible_pending: number | null;
  ineligible_pending: number | null;
  fiscal_year: string;
  category: string;
  notes: string | null;
}

export interface PendingBillsSummary {
  // Each null when nothing is published for it; the total is null unless
  // national and county are both published and stated at one date — the
  // national half is the Treasury BROP's, the county half the Controller of
  // Budget's year-end report (#265, #238).
  total_pending: number | null;
  national_total: number | null;
  county_total: number | null;
  total_absent_reason?: string | null;
  reported_county_sum?: number | null;
  coverage?: {
    national_components: number;
    national_expected: number;
    national_complete: boolean;
    county_count: number;
    county_expected: number;
    county_complete: boolean;
    missing_counties: string[];
    qualified_counties: string[];
  };
  record_count: number;
  /** ISO date both halves are stated at; null when they differ. */
  as_at?: string | null;
  national_as_at?: string | null;
  county_as_at?: string | null;
}

export interface PendingBillsSource {
  side: 'national' | 'county';
  title: string;
  url: string | null;
  as_at: string | null;
}

export interface PendingBillsResponse {
  status: string;
  data_source: string;
  last_updated?: string;
  pending_bills: PendingBillEntry[];
  summary: PendingBillsSummary;
  source: string;
  source_url: string | null;
  sources?: PendingBillsSource[];
  currency: string;
  explanation: string;
  how_to_populate?: {
    option_1: string;
    option_2: string;
    option_3: string;
    data_sources: string[];
  };
}

export const getPendingBills = async (signal?: AbortSignal): Promise<PendingBillsResponse> => {
  const response = await apiGet<PendingBillsResponse>(apiClient, DEBT_ENDPOINTS.PENDING_BILLS, signal);
  return response.data;
};

// Enhanced pending bills summary (breakdown by type, aging, top counties, trend)
export type PendingBillsAgingScope = 'county_executive' | 'county_assembly' | 'national' | 'combined';
interface PendingBillsAgingObservationBase {
  version: 1 | 2;
  scope: PendingBillsAgingScope;
  status: 'qualified' | 'unavailable';
  absent_reason: string | null;
  buckets: { bucket: string; amount: number | null; raw_value: string | null; absent_reason: string | null }[] | null;
  as_at?: string;
  unit?: 'KES';
  currency?: 'KES';
  source_url?: string;
  publisher?: string;
  table?: string;
  page?: number;
  artifact_sha256?: string;
  extraction_id?: number;
  reported_total?: number | null;
  complete_total: null;
  chart_supported?: boolean;
  coverage?: { reported_counties: number; expected_counties: number; missing_counties: string[]; qualified_counties: string[]; complete: false; counties_with_all_bands?: number; missing_band_counties?: string[] };
  reader_notes?: { code: string; comparison_table?: string; comparison_amount?: string; aging_reported_total?: string }[];
}
export type PendingBillsAgingObservation = PendingBillsAgingObservationBase & (
  | { scope: 'county_assembly'; status: 'qualified'; version: 2;
      coverage: NonNullable<PendingBillsAgingObservationBase['coverage']> & {
        counties_with_all_bands: number; missing_band_counties: string[];
      } }
  | { scope: 'county_assembly'; status: 'unavailable' }
  | { scope: Exclude<PendingBillsAgingScope, 'county_assembly'> }
);
export type PendingBillsAgingObservations = Record<PendingBillsAgingScope, PendingBillsAgingObservation>;

export interface PendingBillsSummaryResponse {
  aging_observations?: PendingBillsAgingObservations;
  total_pending_amount: number | null;
  total_absent_reason?: string | null;
  reported_county_sum?: number | null;
  coverage?: PendingBillsSummary['coverage'];
  breakdown_by_type: {
    type: string;
    amount: number;
    percentage: number;
  }[] | Record<string, number>;
  top_counties_by_amount: {
    county_id: string;
    county_name: string;
    amount: number;
    per_capita: number;
    population: number;
  }[];
  /** All selected county amounts in rank order. Older responses only carry the top 15. */
  county_ranking_by_amount?: { county: string; entity_id: number; amount: number }[];
  aging_buckets: {
    bucket: string;
    amount: number;
    percentage: number;
    count: number;
  }[] | Record<string, number> | null;
  aging_buckets_absent_reason?: string | null;
  trend: {
    year: string;
    total_amount: number;
  }[];
  /** Why ``trend`` is empty when the halves are stated at different dates. */
  trend_absent_reason?: string | null;
}

export const getPendingBillsSummary = async (signal?: AbortSignal): Promise<PendingBillsSummaryResponse> => {
  const response = await apiGet<PendingBillsSummaryResponse>(apiClient, DEBT_ENDPOINTS.PENDING_BILLS_SUMMARY, signal);
  return response.data;
};

export interface CountyTreasuryPendingBillsHistory {
  county_code: '029';
  as_at: string;
  currency: 'KES';
  measure: 'outstanding_trade_payables';
  basis: 'county_treasury_self_report';
  total_pending: number;
  executive_pending: number;
  assembly_pending: number;
  assembly_basis: 'explicit_nil_in_narrative';
  component_difference_kes: number;
  aging_buckets: null;
  aging_absent_reason: 'published_aging_repeats_opening_stock';
  source: DebtHeadlineSource & { table: string; sha256: string };
}

const nandiHistoricalReport = 'https://nandi.go.ke/wp-content/uploads/Q2%20COUNTY%20BUDGET%20IMPLEMENTATION%20REVIEW%20REPORT%20FY%202025-2026.pdf';

function validCountyTreasuryHistory(value: CountyTreasuryPendingBillsHistory, county?: string, asAt?: string): boolean {
  const source = value?.source;
  const url = evidenceUrl(source?.url);
  return asAt === '2025-12-31' && value?.as_at === asAt && value.county_code === '029'
    && typeof county === 'string' && normalizeCountyName(county) === 'nandi'
    && value.currency === 'KES' && value.measure === 'outstanding_trade_payables'
    && value.basis === 'county_treasury_self_report' && Number.isSafeInteger(value.total_pending)
    && value.total_pending >= 0 && value.executive_pending === value.total_pending
    && value.assembly_pending === 0 && value.assembly_basis === 'explicit_nil_in_narrative'
    && Number.isSafeInteger(value.component_difference_kes) && value.aging_buckets === null
    && value.aging_absent_reason === 'published_aging_repeats_opening_stock'
    && url === nandiHistoricalReport && source.publisher === 'Nandi County Treasury'
    && source.title === 'Quarter Two Nandi County Budget Implementation Review Report, FY 2025/26'
    && source.table === 'Table 1.2' && source.page === 7
    && source.sha256 === '4a392367aab6fe629fba716c733ac2dde0942efc98d05145c98e6cb1a3d8e3b0';
}

// County-level pending bills breakdown
export interface CountyPendingBillsResponse {
  county?: string;
  county_treasury_observation?: CountyTreasuryPendingBillsHistory;
  pending_bills_as_at?: string | null;
  pending_bills_source?: { publisher?: string; title?: string; url?: string } | null;
  pending_bills_notes?: Array<{ code: string } & Record<string, unknown>>;
  selection?: { as_at: string | null };
  aging_observations?: PendingBillsAgingObservations;
  county_id: string;
  county_name: string;
  total_pending: number | null;
  breakdown_by_type: {
    type: string;
    amount: number;
    percentage: number;
  }[];
  aging_buckets: {
    bucket: string;
    amount: number;
    percentage: number;
    count: number;
  }[];
}

export const getCountyPendingBills = async (countyId: string, signal?: AbortSignal, asAt?: string): Promise<CountyPendingBillsResponse> => {
  const path = DEBT_ENDPOINTS.PENDING_BILLS_COUNTY(countyId) + (asAt ? '?as_at=' + encodeURIComponent(asAt) : '');
  const response = await apiGet<CountyPendingBillsResponse>(apiClient, path, signal);
  const value = response.data;
  const noteCodes = new Set(['assembly_not_printed', 'cob_marked_inconsistent', 'chapter_table_differs']);
  if (!value || value.county_id !== countyId ||
      !(value.total_pending === null || typeof value.total_pending === 'number' && Number.isFinite(value.total_pending) && value.total_pending >= 0) ||
      value.pending_bills_notes !== undefined && (!Array.isArray(value.pending_bills_notes) || value.pending_bills_notes.some(note => {
        if (!note || typeof note !== 'object' || !noteCodes.has(note.code)) return true;
        if (['table', 'chapter_table'].some(key => note[key] != null && typeof note[key] !== 'string')) return true;
        if (note.chapter_page != null && !(typeof note.chapter_page === 'number' && Number.isInteger(note.chapter_page) && note.chapter_page > 0)) return true;
        return note.code === 'chapter_table_differs' && !(typeof note.chapter_total === 'string' &&
          /^\d+(?:\.\d+)?$/.test(note.chapter_total) && note.chapter_total === note.chapter_total.trim() && Number.isFinite(Number(note.chapter_total)));
      })) ||
      value.county_treasury_observation !== undefined && !validCountyTreasuryHistory(value.county_treasury_observation, value.county, asAt) ||
      asAt && (value.selection?.as_at !== asAt || value.total_pending !== null && value.pending_bills_as_at !== asAt)) {
    throw new Error('Pending bills response does not match the requested county and reporting date.');
  }
  return value;
};

// Debt sustainability indicators (national level)
//
// Written against the actual `GET /debt/sustainability` response. The previous
// declaration described a payload the endpoint has never sent: `debt_to_gdp`
// and `debt_service_to_revenue` are objects with their own thresholds, not
// bare numbers, and a projection row carries `projected_debt_to_gdp`, not
// `debt_to_gdp`/`debt_service_to_revenue`.
//
// That is not cosmetic. A type that says `array` where the API sends an object
// is exactly how the county pending-bills aging section came to be dead code:
// `aging_buckets.length > 0` compiled, evaluated `undefined > 0`, and rendered
// nothing for months. Nothing reads this interface today — the peer strip and
// the sustainability gauges were withdrawn (credibility audit F5/F10/F26) — so
// the cost of it being wrong is deferred, not absent.

/** A measured ratio, independent of the separately cited DSA assessment. */
export interface SustainabilityIndicator {
  value: number;
  /** Calendar year, or a fiscal-year label such as "FY 2026/27". */
  year: number | string;
}

export interface DebtToGdpIndicator extends SustainabilityIndicator {
  year: number;
  assessment?: string;
  /**
   * Which measure this ratio is, in words. Present since #179 — the same
   * figure and basis as /debt/national's headline, so a reader comparing the
   * two pages is comparing one thing.
   */
  basis?: string;
  source?: string;
}

export interface DebtServiceIndicator extends SustainabilityIndicator {
  basis?: string;
  source_document_id?: number | null;
  page_ref?: string | null;
}

/**
 * What a regional-peer column measures, keyed by the column name.
 *
 * Published with the data so no reader has to infer a measure from a field
 * name — the failure this replaces was three different measures served under
 * one label depending on whether the World Bank API answered.
 */
export interface PeerColumnBasis {
  measure: string;
  /** The publisher's own series code, e.g. "GC.XPN.INTP.RV.ZS". */
  indicator: string;
  publisher: string;
  /**
   * The single year the whole column is pinned to, on the one column that is
   * pinned (`debt_to_gdp`). Absent on the other columns; null when no
   * reference year could be established, in which case no row's
   * `debt_to_gdp_year` is stamped either.
   */
  reference_year?: number | null;
}

export type PeerAbsentReason =
  | 'no_reference_year'
  | 'no_observation'
  | 'provider_unavailable'
  | 'invalid_provider_response'
  | 'invalid_observation';

export interface PeerObservationSource {
  publisher: string;
  indicator: string;
  url: string;
  origin: 'provider' | 'accepted_kenya_anchor';
}

interface RegionalPeerColumns {
  country: string;
  /** Additive metadata: older API versions may omit these fields. */
  debt_to_gdp_absent_reason?: PeerAbsentReason | null;
  debt_to_gdp_source?: PeerObservationSource | null;
  interest_payments_pct_revenue_year?: number | null;
  interest_payments_pct_revenue_absent_reason?: PeerAbsentReason | null;
  interest_payments_pct_revenue_source?: PeerObservationSource | null;
  external_debt_pct_gni_year?: number | null;
  external_debt_pct_gni_absent_reason?: PeerAbsentReason | null;
  external_debt_pct_gni_source?: PeerObservationSource | null;
  /**
   * Always null. Kenya's headline 77.6% is total debt service (principal +
   * interest) over revenue; no cross-country series measures that here, and
   * the nearest-looking World Bank one is interest only — which is what put
   * 77.6% and 24.3% on the same page. The key is kept rather than dropped so
   * a caller reads a stated absence instead of `undefined`.
   */
  debt_service_to_revenue: null;
  debt_service_to_revenue_absent_reason?: string;
  /**
   * Always null, for the same reason: the headline 44.4% is external debt over
   * TOTAL PUBLIC DEBT, and the series that used to fill this column is
   * external debt over GNI — a different denominator, which is why Rwanda read
   * as holding 93.9% of its debt externally.
   */
  external_debt_share: null;
  external_debt_share_absent_reason?: string;
  /** Interest payments, % of revenue — excludes principal (GC.XPN.INTP.RV.ZS). */
  interest_payments_pct_revenue: number | null;
  /** External debt stocks, % of GNI — denominator is GNI, not debt (DT.DOD.DECT.GN.ZS). */
  external_debt_pct_gni: number | null;
}

/**
 * One row of the peer table.
 *
 * `debt_to_gdp` (general government gross debt, % of GDP — IMF GGXWDG_NGDP)
 * is only comparable across rows when every row is on the same year, and it
 * is not always possible to put them there. So the vintage travels with the
 * cell:
 *
 *   debt_to_gdp_year = <number>  the cell IS on the column's reference year
 *   debt_to_gdp_year = null      no supported observation; the value is null
 *
 * An absence carries a reason; it must never become a zero or static value. The
 * column previously carried each country's 2031 IMF *forecast* under a
 * present-tense label, because the DataMapper honours neither its country nor
 * its period filter and the old code took `max(year)`. Ethiopia read 27.0
 * against an actual 43.1. Nothing on the page could have shown that, because
 * no row said which year it was on.
 *
 * The union forbids the one combination that would be nonsense — a vintage
 * stamped on a cell that has no value. Reading `peer.debt_to_gdp` still gives
 * `number | null` with no narrowing, so this costs a consumer nothing.
 */
export type RegionalPeer = RegionalPeerColumns &
  (
    | { debt_to_gdp: number; debt_to_gdp_year: number }
    | { debt_to_gdp: null; debt_to_gdp_year: null }
  );

export interface DebtProjection {
  year: number;
  projected_debt_to_gdp: number;
  /**
   * Present and true on a projection somebody published. Its absence on a row
   * is the tell for a fitted line — the endpoint used to emit a least-squares
   * extrapolation of our own history under this key.
   */
  is_published_projection?: boolean;
}

export interface DebtSustainabilityResponse {
  status?: string;
  imf_dsa?: ImfDsaRating;
  debt_to_gdp: DebtToGdpIndicator | null;
  debt_service_to_revenue: DebtServiceIndicator | null;
  debt_service_to_revenue_absent_reason?: string | null;
  /** External debt as % of total public debt. */
  external_debt_share: number | null;
  /** Empty when no published forecast is seeded — see `projections_absent_reason`. */
  projections: DebtProjection[];
  projections_source?: string | null;
  projections_absent_reason?: string | null;
  regional_peers: RegionalPeer[];
  /** Keyed by peer column name; absent on an older backend. */
  regional_peers_basis?: Record<string, PeerColumnBasis>;
  currency?: string;
  source?: string;
}

export const getDebtSustainability = async (signal?: AbortSignal): Promise<DebtSustainabilityResponse> => {
  const response = await apiGet<DebtSustainabilityResponse>(apiClient, DEBT_ENDPOINTS.DEBT_SUSTAINABILITY, signal);
  return response.data;
};
