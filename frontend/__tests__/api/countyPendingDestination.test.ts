import { apiClient } from '@/lib/api/axios';
import { getCountyPendingBills } from '@/lib/api/debt';
jest.mock('@/lib/api/axios', () => ({apiClient: {get: jest.fn()}}));
const get = apiClient.get as jest.Mock;
const receipt = {county_id: '71', total_pending: 86899380000, pending_bills_as_at: '2026-06-30', selection: {as_at: '2026-06-30'}, pending_bills_notes: [{code: 'chapter_table_differs', table: 'Table 2.10', chapter_table: 'Table 4.3', chapter_total: '86000000000'}]};
beforeEach(() => jest.clearAllMocks());
test('real response notes survive and date is passed to the HTTP adapter', async () => {
  get.mockResolvedValue({data: receipt});
  expect(await getCountyPendingBills('71', undefined, '2026-06-30')).toEqual(receipt);
  expect(get.mock.calls[0][0]).toBe('/pending-bills/counties/71?as_at=2026-06-30');
});
test.each([
  {county_id:'72'}, {pending_bills_as_at:'2025-06-30'}, {selection:{as_at:'2025-06-30'}},
  {total_pending:'86899380000'}, {total_pending:-1}, {total_pending:Number.POSITIVE_INFINITY},
  {total_pending:null,selection:{as_at:'2025-06-30'}},
  {pending_bills_notes: ['reader note']}, {pending_bills_notes: [null]}, {pending_bills_notes: [{code:'constructor'}]},
])('wrong receipt or invalid amount is refused: %j', async change => {
  get.mockResolvedValue({data:{...receipt,...change}});
  await expect(getCountyPendingBills('71', undefined, '2026-06-30')).rejects.toThrow(/does not match/);
});
test('a dated absence remains absent without a date for an invented figure', async () => {
  const absent = {...receipt,total_pending:null,pending_bills_as_at:null}; get.mockResolvedValue({data:absent});
  expect(await getCountyPendingBills('71', undefined, '2026-06-30')).toEqual(absent);
});
test.each([null, true, false, '', [], {}, ' ', '1e3', '-1', '100\n', '9'.repeat(400)])('chapter amount %j cannot be coerced into a public figure', async chapter_total => {
  get.mockResolvedValue({data:{...receipt,pending_bills_notes:[{code:'chapter_table_differs',chapter_total}]}});
  await expect(getCountyPendingBills('71', undefined, '2026-06-30')).rejects.toThrow(/does not match/);
});
test.each(['0', '0.00', '86000000000', '86000000000.00'])('explicit chapter decimal %s is retained', async chapter_total => {
  const value = {...receipt,pending_bills_notes:[{code:'chapter_table_differs',chapter_total}]}; get.mockResolvedValue({data:value});
  expect(await getCountyPendingBills('71', undefined, '2026-06-30')).toEqual(value);
});

const countyTreasury = {
  county_code: '029', as_at: '2025-12-31', currency: 'KES', measure: 'outstanding_trade_payables',
  basis: 'county_treasury_self_report', total_pending: 561805456, executive_pending: 561805456,
  assembly_pending: 0, assembly_basis: 'explicit_nil_in_narrative', component_difference_kes: 1,
  aging_buckets: null, aging_absent_reason: 'published_aging_repeats_opening_stock',
  source: {
    publisher: 'Nandi County Treasury', title: 'Quarter Two Nandi County Budget Implementation Review Report, FY 2025/26',
    url: 'https://nandi.go.ke/wp-content/uploads/Q2%20COUNTY%20BUDGET%20IMPLEMENTATION%20REVIEW%20REPORT%20FY%202025-2026.pdf',
    page: 7, table: 'Table 1.2', sha256: '4a392367aab6fe629fba716c733ac2dde0942efc98d05145c98e6cb1a3d8e3b0',
  },
};
const nandiHistory = {
  county: 'Nandi County', county_id: 'nandi', total_pending: null, selection: { as_at: '2025-12-31' },
  county_treasury_observation: countyTreasury,
};

test('county treasury history preserves explicit Assembly zero and separate comparable absence', async () => {
  get.mockResolvedValue({data: nandiHistory});
  expect(await getCountyPendingBills('nandi', undefined, '2025-12-31')).toEqual(nandiHistory);
  await expect(getCountyPendingBills('nandi')).rejects.toThrow(/does not match/);
  get.mockResolvedValue({data: {...nandiHistory, selection: {as_at: '2026-06-30'}, county_treasury_observation: {...countyTreasury, as_at: '2026-06-30'}}});
  await expect(getCountyPendingBills('nandi', undefined, '2026-06-30')).rejects.toThrow(/does not match/);
});

test.each([
  {as_at: '2026-06-30'}, {assembly_pending: null}, {aging_buckets: {'180d+': 10}},
  {source: {...countyTreasury.source, url: 'https://nandi.go.ke/other-report.pdf'}},
  {source: {...countyTreasury.source, page: 8}}, {source: {...countyTreasury.source, table: 'Table 1.3'}},
  {source: {...countyTreasury.source, title: 'Another quarterly report'}},
])('misbound county treasury observation is refused: %j', async candidate => {
  get.mockResolvedValue({data: {...nandiHistory, county_treasury_observation: {...countyTreasury, ...candidate}}});
  await expect(getCountyPendingBills('nandi', undefined, '2025-12-31')).rejects.toThrow(/does not match/);
});

test('a Nandi receipt cannot be returned for a resolved Kiambu result', async () => {
  get.mockResolvedValue({data: {...nandiHistory, county_id: 'kiambu', county: 'Kiambu County'}});
  await expect(getCountyPendingBills('kiambu', undefined, '2025-12-31')).rejects.toThrow(/does not match/);
});
