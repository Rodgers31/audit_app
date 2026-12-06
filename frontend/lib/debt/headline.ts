import type { DebtHeadlineResponse, DebtHeadlineSource } from '@/lib/api/debt';
import { evidenceUrl } from '@/lib/evidence/qualification';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function isAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isReportDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function readSource(value: unknown): DebtHeadlineSource | null {
  if (!isRecord(value) || !isText(value.publisher) || !isText(value.title)
      || typeof value.url !== 'string' || typeof value.page !== 'number'
      || !Number.isSafeInteger(value.page) || value.page < 1) return null;
  const url = evidenceUrl(value.url);
  return url ? { publisher: value.publisher, title: value.title, url, page: value.page } : null;
}

/** An undated or unsourced response cannot provide a published stock. */
export function readDebtHeadline(payload: unknown): DebtHeadlineResponse {
  if (isRecord(payload) && payload.status === 'no_data' && payload.observation === null) {
    return { status: 'no_data', observation: null };
  }
  const unavailable: DebtHeadlineResponse = { status: 'error', observation: null };
  if (!isRecord(payload) || payload.status !== 'success' || !isRecord(payload.observation)) return unavailable;
  const { as_of, total_debt_kes, scope, source, precision_kes } = payload.observation;
  const primary = readSource(source);
  if (!isReportDate(as_of) || !isAmount(total_debt_kes) || !isAmount(precision_kes) || precision_kes === 0
      || !isText(scope) || !primary) return unavailable;
  const { corroboration } = payload.observation;
  const secondary = isRecord(corroboration) ? readSource(corroboration.source) : null;

  const { domestic_debt_kes: domestic, external_debt_kes: external,
    review_status, component_rounding_difference_kes } = payload.observation;
  let domesticDebt = isAmount(domestic) && domestic <= total_debt_kes + precision_kes ? domestic : null;
  let externalDebt = isAmount(external) && external <= total_debt_kes + precision_kes ? external : null;
  // Allow the rounding error of the total and each of the two independently printed parts.
  if (domesticDebt != null && externalDebt != null
      && Math.abs(domesticDebt + externalDebt - total_debt_kes) > 1.5 * precision_kes) {
    domesticDebt = null;
    externalDebt = null;
  }
  return {
    status: 'success',
    observation: {
      as_of,
      total_debt_kes,
      domestic_debt_kes: domesticDebt,
      external_debt_kes: externalDebt,
      scope,
      source: primary,
      ...(secondary ? { corroboration: { source: secondary } } : {}),
      precision_kes,
      ...(isText(review_status) ? { review_status } : {}),
      ...(typeof component_rounding_difference_kes === 'number'
        && Number.isFinite(component_rounding_difference_kes) ? { component_rounding_difference_kes } : {}),
    },
  };
}
