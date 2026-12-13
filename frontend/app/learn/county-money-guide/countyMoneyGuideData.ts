import { civicSourcePageHref } from '@/lib/api/civic';
import type { CountyRevenue } from '@/types';

export const COUNTY_MONEY_GUIDE_PATH = '/learn/county-money-guide';
export const COUNTY_MONEY_GUIDE_COUNTY = 'nairobi';
export const COUNTY_MONEY_GUIDE_ENTRY = '/learn#guided-paths';

export const COUNTY_MONEY_GUIDE_STEPS = [
  { key: 'national-share', article: 218, destination: '/budget' },
  { key: 'county-allocation', article: 217, destination: '/counties/nairobi?tab=budget' },
  { key: 'additional', article: 202, destination: '/counties/nairobi?tab=overview' },
  { key: 'own-revenue', article: 209, destination: '/counties/nairobi?tab=overview' },
] as const;

export type CountyMoneyGuideStep = (typeof COUNTY_MONEY_GUIDE_STEPS)[number];

export function findCountyMoneyGuideStep(parameter?: string | string[]) {
  return COUNTY_MONEY_GUIDE_STEPS.find(step => step.key === parameter) ?? COUNTY_MONEY_GUIDE_STEPS[0];
}

export function countyMoneyGuideHref(step: CountyMoneyGuideStep) {
  return `${COUNTY_MONEY_GUIDE_PATH}?step=${step.key}`;
}

function publishedAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

export function countyReceipts(revenue: CountyRevenue | undefined, step: Exclude<CountyMoneyGuideStep, { key: 'national-share' }>) {
  const receiptsSources = revenue?.sources?.filter(source => source.measure === 'cash_receipts');
  if (!revenue?.fiscal_year || !revenue.source || revenue.total_revenue_absent_reason ||
      revenue.total_revenue_basis !== 'cash_receipts_including_opening_balance' ||
      receiptsSources?.length !== 1) return null;

  const receipt = receiptsSources[0];
  const href = civicSourcePageHref(receipt.url, receipt.page_ref);
  if (!href || !receipt.page_ref) return null;
  const amount = step.key === 'county-allocation' ? revenue.equitable_share
    : step.key === 'additional' ? revenue.additional_allocations
    : revenue.streams?.find(stream => stream.stream === 'Own Source Revenue')?.actual;
  if (!publishedAmount(amount)) return null;

  return {
    amountKes: amount,
    period: revenue.fiscal_year,
    sourceHref: href,
    sourceLabel: `${revenue.source} · ${receipt.page_ref}`,
  };
}
