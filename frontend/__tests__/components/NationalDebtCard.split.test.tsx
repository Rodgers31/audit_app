import '@testing-library/jest-dom';
import { render, within } from '@testing-library/react';
import NationalDebtCard from '@/components/dashboard/NationalDebtCard';
import { JUNE_2026_DEBT_HEADLINE, SEPTEMBER_2026_DEBT_HEADLINE } from '../../test/fixtures/debtHeadline';

const mockHeadline = jest.fn();
jest.mock('@/lib/react-query/useDebt', () => ({
  useDebtHeadline: () => mockHeadline(),
  useNationalDebtOverview: () => ({
    data: { status: 'success', data: {
      total_outstanding: 11_615_126_528_526.28,
      categories: {},
      summary: { external_debt: 5_200_000_000_000, domestic_debt: 6_415_126_528_526.28 },
      reconciliation: { status: 'divergent', percent_diff: 15.2 },
    } },
  }),
  useDebtTimeline: () => ({ data: undefined }),
}));
jest.mock('@/lib/react-query/useFiscal', () => ({
  useFiscalSummary: () => ({ data: undefined }),
}));

function tiles() {
  const { container } = render(<NationalDebtCard />);
  return within(container.querySelector<HTMLElement>('[data-home-debt-headline-tiles]')!);
}

it('uses the same June report for total, external and domestic tiles', () => {
  mockHeadline.mockReturnValue({ data: JUNE_2026_DEBT_HEADLINE });
  const card = tiles();
  expect(card.getByText('KES 13.10T')).toBeVisible();
  expect(card.getByText('KES 5.77T')).toBeVisible();
  expect(card.getByText('KES 7.33T')).toBeVisible();
  expect(card.getByText(/30 June 2026.*Central Bank of Kenya.*Provisional/)).toBeVisible();
  expect(card.queryByText(/11\.62T|5\.20T|6\.42T/)).not.toBeInTheDocument();
});

it('shows the printed September total and components when that report is selected', () => {
  mockHeadline.mockReturnValue({ data: SEPTEMBER_2026_DEBT_HEADLINE });
  const card = tiles();
  expect(card.getByText('KES 13.53T')).toBeVisible();
  expect(card.getByText('KES 5.75T')).toBeVisible();
  expect(card.getByText('KES 7.78T')).toBeVisible();
  expect(card.getByText(/30 September 2026.*The National Treasury.*Provisional/)).toBeVisible();
});

it.each(['no_data', 'error'])('leaves the stock and split unpublished for headline status %s', status => {
  mockHeadline.mockReturnValue({ data: { status, observation: null } });
  const card = tiles();
  expect(card.getAllByText('Not published yet')).toHaveLength(4);
  expect(card.queryByText(/11\.62T|5\.20T|6\.42T|15\.2%/)).not.toBeInTheDocument();
});

it('renders a published component with its amount but no split share when the other part is missing', () => {
  mockHeadline.mockReturnValue({ data: {
    ...JUNE_2026_DEBT_HEADLINE,
    observation: { ...JUNE_2026_DEBT_HEADLINE.observation, domestic_debt_kes: null },
  } });
  const card = tiles();
  expect(card.getByText('KES 5.77T')).toBeVisible();
  expect(card.getAllByText('Not published yet')).toHaveLength(2);
  expect(card.queryByText(/of the split/)).not.toBeInTheDocument();
});
