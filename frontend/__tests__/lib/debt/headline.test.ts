import { readDebtHeadline } from '@/lib/debt/headline';
import { JUNE_2026_DEBT_HEADLINE, SEPTEMBER_2026_DEBT_HEADLINE } from '../../../test/fixtures/debtHeadline';

it.each([JUNE_2026_DEBT_HEADLINE, SEPTEMBER_2026_DEBT_HEADLINE])('keeps exact source amounts and receipts', payload => {
  expect(readDebtHeadline(payload)).toEqual(payload);
});

it('preserves a genuine published zero and distinguishes unavailable from a malformed success', () => {
  expect(readDebtHeadline({ ...JUNE_2026_DEBT_HEADLINE, observation: {
    ...JUNE_2026_DEBT_HEADLINE.observation, total_debt_kes: 0, domestic_debt_kes: 0, external_debt_kes: 0,
  } }).observation?.total_debt_kes).toBe(0);
  expect(readDebtHeadline({ status: 'no_data', observation: null })).toEqual({ status: 'no_data', observation: null });
  expect(readDebtHeadline({ status: 'success', observation: null })).toEqual({ status: 'error', observation: null });
});

it.each([
  { as_of: '2026-06-31' },
  { as_of: '2026-06' },
  { total_debt_kes: -1 },
  { total_debt_kes: '13,097,471,100,000' },
  { precision_kes: 0 },
  { source: { ...JUNE_2026_DEBT_HEADLINE.observation.source, url: 'javascript:alert(1)' } },
  { source: { ...JUNE_2026_DEBT_HEADLINE.observation.source, page: 0 } },
])('withholds a stock with a malformed amount, date or source (%j)', fields => {
  expect(readDebtHeadline({ ...JUNE_2026_DEBT_HEADLINE, observation: { ...JUNE_2026_DEBT_HEADLINE.observation, ...fields } }))
    .toEqual({ status: 'error', observation: null });
});

it('keeps the stock and withholds amounts that do not reconcile to the printed precision', () => {
  const { observation } = readDebtHeadline({
    ...JUNE_2026_DEBT_HEADLINE,
    observation: { ...JUNE_2026_DEBT_HEADLINE.observation, domestic_debt_kes: 1 },
  });
  expect(observation?.total_debt_kes).toBe(JUNE_2026_DEBT_HEADLINE.observation.total_debt_kes);
  expect(observation?.domestic_debt_kes).toBeNull();
  expect(observation?.external_debt_kes).toBeNull();
});
