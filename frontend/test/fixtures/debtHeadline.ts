import type { DebtHeadlineResponse } from '@/lib/api/debt';

export const JUNE_2026_DEBT_HEADLINE = {
  status: 'success',
  observation: {
    as_of: '2026-06-30',
    total_debt_kes: 13_097_471_100_000,
    domestic_debt_kes: 7_327_202_100_000,
    external_debt_kes: 5_770_269_000_000,
    scope: 'gross_public_and_publicly_guaranteed_debt',
    source: {
      publisher: 'Central Bank of Kenya',
      title: 'Statistical Bulletin, June 2026',
      url: 'https://centralbank.go.ke/wp-content/uploads/documents/75890805_Statistical-Bulletin-June-2026.pdf',
      page: 56,
    },
    precision_kes: 100_000,
    review_status: 'provisional',
    component_rounding_difference_kes: 0,
  },
} satisfies DebtHeadlineResponse;

export const SEPTEMBER_2026_DEBT_HEADLINE = {
  status: 'success',
  observation: {
    as_of: '2026-09-30',
    total_debt_kes: 13_532_780_000_000,
    domestic_debt_kes: 7_784_630_000_000,
    external_debt_kes: 5_748_160_000_000,
    scope: 'gross_public_and_publicly_guaranteed_debt',
    source: {
      publisher: 'The National Treasury',
      title: 'September 2026 Monthly Bulletin',
      url: 'https://www.treasury.go.ke/sites/default/files/Debt%20Monthly%20Bulletins/September%202026%20Monthly%20Bulletin.pdf',
      page: 1,
    },
    precision_kes: 10_000_000,
    review_status: 'provisional',
    component_rounding_difference_kes: 10_000_000,
    corroboration: {
      source: {
        publisher: 'The National Treasury',
        title: 'First Quarterly Economic and Budgetary Review, FY 2026/27',
        url: 'https://www.treasury.go.ke/sites/default/files/QEBRs/First%20QEBR%20Report%20in%20FY%202026-27.pdf',
        page: 36,
      },
    },
  },
} satisfies DebtHeadlineResponse;
