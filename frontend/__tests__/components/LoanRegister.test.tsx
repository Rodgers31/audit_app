import { fireEvent, render, screen, within } from '@testing-library/react';
import LoanRegister from '@/app/debt/LoanRegister';
import LoanInterestNotes from '@/components/debt/LoanInterestNotes';
import type { NationalLoan, NationalLoansResponse } from '@/lib/api/debt';

let mockSearchParams = new URLSearchParams();
jest.mock('next/navigation', () => ({ useSearchParams: () => mockSearchParams }));

describe('LoanRegister request states', () => {
  it('distinguishes first load, first error, fetching a retry and a successful empty list', () => {
    const retry = jest.fn();
    const { rerender } = render(
      <LoanRegister data={undefined} isLoading isError={false} isFetching retry={retry} />
    );
    expect(screen.getByRole('status')).toHaveTextContent('Loading the loan register');
    expect(screen.queryByText('No loan register records are available.')).toBeNull();

    rerender(<LoanRegister data={undefined} isLoading={false} isError isFetching={false} retry={retry} />);
    expect(screen.getByRole('alert')).toHaveTextContent('The loan register could not be loaded.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);

    rerender(<LoanRegister data={undefined} isLoading={false} isError isFetching retry={retry} />);
    expect(screen.getByRole('button', { name: 'Loading the loan register…' })).toBeDisabled();

    const data: NationalLoansResponse = {
      loans: [], total_loans: 0, total_outstanding: null, total_annual_service_cost: null,
      annual_debt_service: { value_kes: null, absent_reason: null }, source: '', source_url: '',
    };
    rerender(<LoanRegister data={data} isLoading={false} isError={false} isFetching={false} retry={retry} />);
    expect(screen.getByText('No loan register records are available.')).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();
  });
});

test('uses a single validated lender query and preserves manual edits and sort across navigation', () => {
  const lender = 'Synthetic Window (Water & Energy)';
  const other = 'Different Fixture Lender';
  const loans = [lender, other].map(name => ({
    lender: name, lender_type: 'external_multilateral', outstanding_numeric: 1,
  }) as NationalLoan);
  const data: NationalLoansResponse = {
    loans, total_loans: 2, total_outstanding: null, total_annual_service_cost: null,
    annual_debt_service: { value_kes: null, absent_reason: null }, source: '', source_url: '',
  };
  const element = () => <LoanRegister data={data} isLoading={false} isError={false} isFetching={false} retry={jest.fn()} />;
  mockSearchParams = new URLSearchParams({ lender });
  const { rerender } = render(element());
  const input = screen.getByRole('searchbox');
  const sort = screen.getByRole('combobox');
  expect(input).toHaveValue(lender);
  expect(screen.queryByText(other, { exact: true })).not.toBeInTheDocument();

  fireEvent.change(input, { target: { value: 'different' } });
  fireEvent.change(sort, { target: { value: 'rate' } });
  rerender(element());
  expect(input).toHaveValue('different');
  expect(screen.queryByText(lender, { exact: true })).not.toBeInTheDocument();

  mockSearchParams = new URLSearchParams({ lender: other });
  rerender(element());
  expect(input).toHaveValue(other);
  expect(sort).toHaveValue('rate');

  for (const query of ['lender=one&lender=two', 'lender=%0Atest', `lender=${'x'.repeat(201)}`]) {
    mockSearchParams = new URLSearchParams(query);
    rerender(element());
    expect(input).toHaveValue('');
  }
  mockSearchParams = new URLSearchParams();
});

test('shows the CBK reporting date alongside the balance and preserves instrument maturities', () => {
  const aggregate = {
    id: 381, lender: 'Domestic Treasury Bonds', lender_type: 'domestic_bonds',
    outstanding_numeric: 6021154100000, reporting_date: '2026-06-30',
    issue_date: '', maturity_date: '', status: null,
  } as NationalLoan;
  const instrument = {
    id: 901, lender: 'Dated Instrument', lender_type: 'external_multilateral',
    outstanding_numeric: 100, issue_date: '2025-07-01', maturity_date: '2044-12-31', status: 'active',
  } as NationalLoan;
  const data: NationalLoansResponse = {
    loans: [aggregate, instrument], total_loans: 2, total_outstanding: null, total_annual_service_cost: null,
    annual_debt_service: { value_kes: null, absent_reason: null }, source: '', source_url: '',
  };
  const { rerender } = render(
    <LoanRegister data={data} isLoading={false} isError={false} isFetching={false} retry={jest.fn()} />
  );

  const register = screen.getByRole('region', { name: /loan register/i });
  for (const layout of [within(register).getByRole('table'), within(register).getByRole('list')]) {
    const view = within(layout);
    const dates = view.getAllByText('30 June 2026').filter(element => !element.closest('dialog'));
    expect(dates).toHaveLength(1);
    expect(dates[0]).toHaveAttribute('datetime', '2026-06-30');
    expect(view.getByText('Date unavailable')).toBeVisible();
    expect(view.getByText('2044-12-31')).toBeVisible();
    expect(view.queryByText('2025-07-01')).not.toBeInTheDocument();
  }

  rerender(<LoanInterestNotes loan={aggregate} />);
  expect(screen.getByText('Reporting date')).toBeVisible();
  expect(screen.getByText('30 June 2026')).toBeVisible();
  expect(screen.queryByText('Maturity')).not.toBeInTheDocument();
  rerender(<LoanInterestNotes loan={instrument} />);
  expect(screen.getByText('Maturity')).toBeVisible();
  expect(screen.getByText('31 December 2044')).toBeVisible();
});

test('shows the exact auction rate, signing and issue dates for a retained CBK result', () => {
  const source = {
    publisher: 'Central Bank of Kenya', title: 'Treasury Bills Auction Results',
    url: 'https://centralbank.go.ke/example.pdf', date_basis: 'auction_results_signed_date',
    publisher_date: '2026-12-03', issue_date: '2026-12-07', as_of: '2026-12-03',
  };
  const loan = {
    id: 1, lender: 'Treasury Bills', lender_type: 'domestic_bills',
    outstanding_numeric: 100, interest_rate_pct: 8.7493, interest_rate_basis: 'auction_yield',
    interest_rate_source: source, annual_service_cost: null,
  } as NationalLoan;
  const data: NationalLoansResponse = {
    loans: [loan], total_loans: 1, total_outstanding: 100, total_annual_service_cost: null,
    annual_debt_service: { value_kes: null, absent_reason: null }, source: '', source_url: '',
  };
  const register = (snapshot: NationalLoansResponse) => <LoanRegister data={snapshot} isLoading={false}
    isError={false} isFetching={false} retry={jest.fn()} />;
  const { rerender } = render(register(data));
  const table = within(screen.getByRole('table'));
  expect(table.getByText('8.7493%')).toBeVisible();
  expect(table.getByRole('link', { name: '91-day Treasury bill yield' })).toHaveAttribute('href', source.url);
  expect(table.getByText('Last verified results signed 3 December 2026 · Issue date 7 December 2026')).toBeVisible();

  rerender(register({ ...data, loans: [{ ...loan, interest_rate_source: { ...source, as_of: null } }] }));
  expect(table.queryByText(/Last verified results/)).toBeNull();
  expect(table.getByText('Results signed 3 December 2026 · Issue date 7 December 2026')).toBeVisible();
});
