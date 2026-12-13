/**
 * Fiscal API service — national budget, revenue, borrowing, debt service data
 */
import type { FiscalFramework } from '@/lib/fiscal/framework';
import { apiClient } from './axios';
import { apiGet } from './request';
import { FISCAL_ENDPOINTS } from './endpoints';

export interface FiscalMeasureQualification {
  value_kes: number;
  fiscal_year: string;
  basis: string;
  vintage: string;
  precision_kes: number;
  source: {
    title?: string; publisher?: string; column?: string; column_identification?: string;
    url: string; page: string | number; sha256: string;
  };
}

export interface FiscalTaxObservation {
  fiscal_year: string; ordinary_revenue_billion: number; tax_revenue_billion: number;
  non_tax_revenue_billion: number; precision_kes: number; disclosure: string;
  source: { title: string; url: string; page: string };
}

export type TreasuryPlanEdition = {
  source: { title: string; url: string };
  unit?: 'KES' | null;
  document_date?: string | null;
  document_date_precision?: 'month' | 'day' | null;
} & (
  | {
    stage: 'original_approved' | 'supplementary_i';
    basis?: 'cob_gross' | null;
    gross_budget_kes: number;
    planned_debt_service_kes?: number | null;
    locator: { voted: number; cfs: number };
  }
  | {
    stage: 'framework_budget';
    cells_kes: { expenditure: number };
    locator: { page: number };
  }
);

export interface FiscalYearData {
  fiscal_year: string;
  absent_reasons?: Record<string, string>;
  measure_qualifications?: Record<string, FiscalMeasureQualification>;
  tax_split_observation?: FiscalTaxObservation | null;
  treasury_plan_editions?: TreasuryPlanEdition[];
  /** Declared unit of the money fields. "KES" = raw KES (stage1 3a
   *  migration). Absent on a pre-migration backend, whose values are
   *  bare billions — convert with toRawKES(), never by guessing. */
  unit?: 'KES';
  // Every money field is NULLABLE. `_row_to_dict` emits None for any value
  // it cannot source, and that is the normal case rather than an edge one:
  // a fiscal year carries only an enacted budget until the Controller of
  // Budget publishes execution, so FY 2026/27 has an appropriated_budget and
  // nulls for the rest until mid-November.
  //
  // Declaring these as `number` (reported as F2 on #136) let `null` flow into
  // arithmetic and formatting as though it were data — `null` coerces to 0 in
  // a sum, and 0 is a claim. Making the contract honest is what forces each
  // call site to decide what absence should look like.
  appropriated_budget: number | null;
  total_revenue: number | null;
  tax_revenue: number | null;
  non_tax_revenue: number | null;
  total_borrowing: number | null;
  borrowing_pct_of_budget: number | null;
  debt_service_cost: number | null;
  debt_service_source?: { title?: string; url?: string; page?: string } | null;
  debt_service_per_shilling: number | null;
  debt_ceiling: number | null;
  actual_debt: number | null;
  debt_ceiling_usage_pct: number | null;
  development_spending: number | null;
  recurrent_spending: number | null;
  county_allocation: number | null;

  // ── Which measure each figure is on (issue #237) ───────────────────
  budget_basis?: string | null;
  debt_redemption_billion?: number | null;
  /**
   * The split and the total it reconciles to, on Treasury's fiscal-framework
   * basis, in KSh BILLION. Draw breakdowns from this through
   * lib/fiscal/framework.ts, never against `appropriated_budget` (COB gross,
   * a different total). Absent for a year no Budget Summary supplies.
   */
  fiscal_framework?: FiscalFramework | null;
  /** "treasury_fiscal_framework" when the split columns above are on it. */
  split_basis?: string | null;
  fiscal_framework_absent_reason?: string | null;
  tax_split_absent_reason?: string | null;
  page_ref?: string | null;
}

/**
 * Fiscal anchor. The KES 10T NUMERIC debt ceiling was repealed by the PFM
 * (Amendment) Act 2023, which replaced it with a 55%-of-GDP (present-value)
 * anchor. The per-year debt_ceiling/debt_ceiling_usage_pct fields are
 * historical context only — not the binding rule.
 */
export interface DebtAnchor {
  anchor_pct_gdp: number;
  basis: string;
  debt_to_gdp_pct: number | null;
  debt_to_gdp_year: number | null;
  debt_to_gdp_basis: string;
  above_anchor: boolean | null;
  former_numeric_ceiling_kes_billion: number;
  former_ceiling_repealed: boolean;
}

export interface FiscalSummaryResponse {
  status: string;
  data_source: string;
  last_updated: string;
  source: string;
  current: FiscalYearData;
  history: FiscalYearData[];
  total_fiscal_years: number;
  debt_anchor?: DebtAnchor;
}

export const getFiscalSummary = async (signal?: AbortSignal): Promise<FiscalSummaryResponse> => {
  const response = await apiGet<FiscalSummaryResponse>(apiClient, FISCAL_ENDPOINTS.SUMMARY, signal);
  return response.data;
};
