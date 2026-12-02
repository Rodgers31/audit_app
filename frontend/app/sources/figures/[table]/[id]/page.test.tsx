/** @jest-environment node */
import api from '@/lib/api/axios';
import type { FigureQualification } from '@/lib/evidence/qualification';
import { figureReceipt, type VerificationResponse } from './figureReceipt';
import Page from './page';

jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock('./FigureEvidencePage', () => ({ __esModule: true, default: () => null }));

const get = jest.mocked(api.get);

beforeEach(() => get.mockReset());

it('uses the direct public observation to name the figure on the server', async () => {
  const report = {
    value: 'KES 800,000 (Synthetic bond series A)',
    reason: null,
    qualifications: { outstanding: { identity: { measure: 'outstanding', dimensions: { lender: 'Synthetic bond series A' } } } },
  };
  get.mockResolvedValue({ data: report });

  const page = await Page({ params: Promise.resolve({ table: 'loans', id: '8' }) });
  expect(page.props.initialReport).toBe(report);
  expect(get).toHaveBeenCalledWith('/provenance/verify/loans', {
    params: { record_id: '8' }, signal: expect.any(AbortSignal),
  });
});

it('keeps the evidence title when the observation cannot be retrieved', async () => {
  get.mockRejectedValue(new Error('Unavailable figure'));

  const page = await Page({ params: Promise.resolve({ table: 'loans', id: '8' }) });
  expect(page.props.initialReport).toBeUndefined();
});

it.each([['unknown', '8'], ['loans', '08'], ['loans', '2?other=1']])(
  'validates the table %s and record %s before reading the API', async (table, id) => {
    const page = await Page({ params: Promise.resolve({ table, id }) });
    expect(page.props.initialReport).toBeUndefined();
    expect(get).not.toHaveBeenCalled();
  }
);

const allocation: FigureQualification = {
  status: 'verified',
  reason: 'retained_source_and_observation_matched',
  source_kind: 'pdf',
  identity: {
    measure: 'allocated_amount',
    entity_id: 1,
    geography: 'Sample County',
    period: 'FY2025/26',
    unit: 'KES',
    basis: 'actual',
    dimensions: { category: 'Total' },
  },
  source_document_id: 1,
  source_url: 'https://cob.go.ke/reports/',
  publisher: 'Controller of Budget',
  receipt_id: 1,
  digest: 'a'.repeat(64),
  locator: { page: 43, table: '2.5' },
  document_bytes_checked: true,
  value_checked: true,
};

function report(qualification: FigureQualification): VerificationResponse {
  return {
    value: 'KES 1,000',
    reason: null,
    qualifications: { allocated_amount: qualification },
    source_url: 'https://www.treasury.go.ke/another-document/',
    publisher: 'National Treasury',
  };
}

it('shares the published value with the exact measure publisher, period and PDF page', () => {
  expect(figureReceipt('budget_lines', report(allocation), 'en').shareFigure).toEqual({
    visibility: 'public',
    metric: 'Budget allocation · Sample County',
    value: 'KES 1,000',
    source: {
      publisher: 'Controller of Budget',
      period: 'FY2025/26',
      url: 'https://cob.go.ke/reports/#page=43',
    },
  });
});

it.each<Partial<FigureQualification>>([
  { status: 'conflicting' },
  { status: 'projected' },
  { status: 'qualified' },
  { value_checked: false },
  { document_bytes_checked: false },
  { publisher: null },
  { source_url: null },
  { source_url: 'http://private.local/receipt' },
  { identity: { ...allocation.identity, measure: 'actual_spent' } },
  { identity: { ...allocation.identity, period: 'unreported_reporting_date' } },
])('withholds sharing without a verified, attributable primary observation (%j)', change => {
  expect(figureReceipt('budget_lines', report({ ...allocation, ...change }), 'en').shareFigure).toBeNull();
});

it('withholds sharing when the public value is absent', () => {
  expect(figureReceipt('budget_lines', { ...report(allocation), value: null }, 'en').shareFigure).toBeNull();
});

it('shows a comparison unavailable only for a conflict on the displayed measure', () => {
  const verified = report(allocation);
  const conflict = {
    ...allocation,
    status: 'conflicting',
    reason: 'multiple_observation_evidence',
  } satisfies FigureQualification;
  expect(figureReceipt('budget_lines', {
    ...verified,
    qualifications: {
      ...verified.qualifications,
      actual_spent: { ...conflict, identity: { ...allocation.identity, measure: 'actual_spent' } },
    },
  }, 'en').comparisonUnavailable).toBeUndefined();
  expect(figureReceipt('budget_lines', report(conflict), 'en').comparisonUnavailable)
    .toBe('The evidence for this figure conflicts. The details of the disagreement are unavailable.');
  expect(figureReceipt('budget_lines', report({
    ...conflict,
    reason: 'conflicting_reporting_dates',
    identity: { ...allocation.identity, period: 'conflicting_reporting_dates' },
  }), 'en').comparisonUnavailable)
    .toBe('A separate reported figure for each date is unavailable.');
});

it('shows only real conflicting loan dates and honors the explicit month period', () => {
  const response: VerificationResponse = {
    value: 'KES 800,000',
    reason: 'conflicting_reporting_dates',
    qualifications: { outstanding: {
      ...allocation,
      status: 'conflicting',
      reason: 'conflicting_reporting_dates',
      identity: { ...allocation.identity, measure: 'outstanding', period: 'conflicting_reporting_dates' },
    } },
  };
  const read = (provenance_chain: unknown) => figureReceipt('loans', { ...response, provenance_chain }, 'en').recordedDates;
  expect(read([{ as_at: '2026-06-30' }, { as_of: '2026-03-31' }])).toEqual(['31 March 2026', '30 June 2026']);
  expect(read([{ measurement_period: '2026-06', as_at: '2099-01-01' }, { measurement_period: '2026-03' }]))
    .toEqual(['March 2026', 'June 2026']);
  expect(read([{ as_at: '2026-06-30' }, { as_of: '2026-02-31' }])).toEqual([]);
});
