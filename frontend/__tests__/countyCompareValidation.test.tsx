import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import CompareClient from '@/app/counties/compare/ComparePageClient';
import CompareLedger from '@/app/counties/compare/CompareLedger';
import type { CountySummary } from '@/app/counties/compare/ledgerData';
import ComparePage from '@/app/counties/compare/page';
import { getQueryClient } from '@/lib/react-query/getQueryClient';

const mockGet = jest.fn();
jest.mock('@/lib/api/axios', () => {
  const client = { get: (...args: unknown[]) => mockGet(...args) };
  return { __esModule: true, apiClient: client, default: client };
});
jest.mock('next/navigation', () => ({
  usePathname: () => '/counties/compare',
  useRouter: () => ({ replace: jest.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

beforeEach(() => {
  mockGet.mockReset();
  getQueryClient().clear();
});
afterEach(() => getQueryClient().clear());

it.each([[{ id: '001' }], { counties: [] }])('comparison rejects malformed %p in SSR and client', async (data) => {
  mockGet.mockResolvedValue({ data });
  const page = await ComparePage();
  expect(page.props.state.queries).toEqual([]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(<QueryClientProvider client={client}><CompareClient /></QueryClientProvider>);
  try {
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/Failed to load counties/));
    expect(screen.queryAllByRole('combobox')).toHaveLength(0);
  } finally {
    view.unmount();
    client.clear();
  }
});

it('comparison SSR preserves raw county fields and null financial values', async () => {
  const data = [{ id: '001', name: 'Nairobi', code: '047', total_budget: 0, pending_bills: 0, population: null, debt: null }];
  mockGet.mockResolvedValue({ data });
  const page = await ComparePage();
  expect(page.props.state.queries[0].state.data).toEqual(data);
});

const censusUrl = 'https://www.knbs.or.ke/wp-content/uploads/2023/09/2019-Kenya-population-and-Housing-Census-Volume-1-Population-By-County-And-Sub-County.pdf#page=17';

function censusCounty(id: string, name: string, population: number, allocation: number): CountySummary {
  return {
    id, name, population, population_year: 2019,
    population_source: {
      publisher: 'Kenya National Bureau of Statistics', title: '2019 Kenya Population and Housing Census Volume I',
      url: censusUrl, year: 2019, dataset: 'knbs_census_2019',
      basis: 'de_facto_count_at_2019_census_reference_night', unit: 'persons', release: '2019-11',
      sha256: '740093a7e0d3a2f34bc85bebfe343c3b45e6b8401a394470f191d281b280ae4e',
      locator: `Table 2.2, ${name}`, page: 17,
    },
    budget_source: 'cob_cbirr',
    financial_summary: {
      total_allocation: allocation, currency: 'KES', accounting_basis: 'reported_total',
      fiscal_period: { label: 'FY2025/26', start_date: '2025-07-01', end_date: '2026-06-30' },
      sources: [{ url: 'https://cob.go.ke/fiscal-report.pdf' }],
    },
  };
}

const nairobi = censusCounty('001', 'Nairobi', 4_397_073, 44_620_890_000);
const mombasa = censusCounty('047', 'Mombasa', 1_208_333, 18_725_000_000);

function renderPopulationRows(counties: CountySummary[]) {
  render(<CompareLedger counties={counties} />);
  fireEvent.click(screen.getByText('More measures', { selector: 'summary' }));
  return {
    population: within(screen.getByRole('rowheader', { name: 'Population' }).closest('tr')!).getAllByRole('cell'),
    perPerson: within(screen.getByRole('rowheader', { name: /Per-capita budget/ }).closest('tr')!).getAllByRole('cell'),
  };
}

it('shows the verified 2019 census citation beside each per-capita budget and fiscal year', () => {
  const { population, perPerson } = renderPopulationRows([nairobi, mombasa]);
  ['KES 10,148', 'KES 15,497'].forEach((amount, index) => {
    expect(perPerson[index]).toHaveTextContent(amount);
    expect(perPerson[index]).toHaveTextContent('FY2025/26');
    for (const cell of [population[index], perPerson[index]]) {
      expect(within(cell).getByRole('link', { name: 'Census 2019 · KNBS' })).toHaveAttribute('href', censusUrl);
    }
  });
});

it('keeps an older or uncited population visible and leaves its per-capita budget unavailable', () => {
  const { population, perPerson } = renderPopulationRows([
    { ...nairobi, population_year: 2009 }, { ...mombasa, population_source: null },
  ]);
  expect(population[0]).toHaveTextContent('4,397,073');
  expect(population[1]).toHaveTextContent('1,208,333');
  for (const cell of [...population, ...perPerson]) {
    expect(within(cell).queryByRole('link')).not.toBeInTheDocument();
  }
  for (const cell of perPerson) expect(cell).toHaveTextContent('—');
});
