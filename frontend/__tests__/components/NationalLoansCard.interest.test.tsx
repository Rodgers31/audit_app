/**
 * The homepage loans card, rendered from the /debt/loans payload (issue #235).
 *
 * On production 2026-09-26 this card listed its fourteen smallest rows, every
 * one reading "0.00%  KES 0", under an "Annual Service Cost" of KES 1.02T —
 * three April-2025 fixture rates times three balances. Rows are now absent
 * ("—") unless a publisher gives the figure, and the headline is the current
 * fiscal year's published debt service.
 */
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import type { NationalLoansResponse } from '@/lib/api/debt';

const absent = {
  interest_rate: null,
  interest_rate_pct: null,
  interest_rate_basis: null,
  interest_rate_label: null,
  interest_rate_source: null,
  interest_rate_absent_reason: 'World Bank IDS reports the interest Kenya paid this creditor, not the interest rate on the loans.',
  annual_service_cost: null,
  annual_service_basis: null,
  annual_service_label: null,
  annual_service_source: null,
  annual_service_absent_reason: 'World Bank IDS publishes no interest-paid figure for this creditor for 2024.',
};

const row = (lender: string, amount: number) => ({
  lender,
  lender_type: 'external_bilateral',
  principal: String(amount),
  outstanding: String(amount),
  outstanding_numeric: amount,
  principal_numeric: amount,
  issue_date: '2024-12-31',
  maturity_date: '',
  status: null,
  ...absent,
});

const PAYLOAD: NationalLoansResponse = {
  loans: [
    row('Bilateral (Finland)', 0.2e9),
    {
      ...row('Bilateral (China)', 723.6e9),
      annual_service_cost: 45.0e9,
      annual_service_basis: 'published',
      annual_service_label: 'Interest paid in 2024',
      annual_service_absent_reason: null,
    },
  ],
  total_loans: 2,
  total_outstanding: 723.8e9,
  total_annual_service_cost: null,
  annual_debt_service: {
    value_kes: 2_315_900_000_000,
    fiscal_year: 'FY 2026/27',
    measure: 'Total debt service: interest plus principal redemptions, domestic and external',
    source: {
      publisher: 'The National Treasury',
      title: 'Programme Based Budget FY 2026/27 (Approved)',
      url: 'https://www.treasury.go.ke/x.pdf',
      page: 'CFS summary PDF p.1193',
    },
    absent_reason: null,
  },
  source: 'World Bank IDS',
  source_url: 'https://api.worldbank.org/',
};

// framer-motion's whileInView needs IntersectionObserver, which jsdom lacks.
jest.mock('framer-motion', () => ({
  motion: new Proxy(
    {},
    {
      get:
        () =>
        ({ children, initial, animate, whileInView, viewport, transition, exit, ...props }: any) => (
          <div {...props}>{children}</div>
        ),
    }
  ),
  AnimatePresence: ({ children }: any) => <>{children}</>,
}));

const mockLoans = jest.fn();
jest.mock('@/lib/react-query/useDebt', () => ({
  useNationalLoans: () => mockLoans(),
}));
jest.mock('@/lib/i18n/LangProvider', () => ({
  useLang: () => ({ t: (k: string) => k, lang: 'en' }),
}));
jest.mock('@/components/dashboard/DebtExplainerModal', () => () => null);

import NationalLoansCard from '@/components/dashboard/NationalLoansCard';

describe('NationalLoansCard', () => {
  beforeEach(() => mockLoans.mockReturnValue({ data: PAYLOAD, isLoading: false, error: null }));

  it('headlines the published debt service, with its year and document', () => {
    render(<NationalLoansCard />);
    const figure = screen.getByTestId('loans-annual-debt-service');
    expect(figure).toHaveTextContent('2.32T');
    expect(screen.getByText('FY 2026/27', { exact: true })).toBeVisible();
    const button = screen.getByRole('button', { name: 'foundation.sources · home.loans.annual_service' });
    const sheet = document.getElementById(button.getAttribute('aria-controls') || '');
    expect(sheet).toHaveTextContent('CFS summary PDF p.1193');
    expect(sheet).toHaveTextContent('Programme Based Budget FY 2026/27 (Approved)');
  });

  it('never prints a manufactured 0.00% or KES 0', () => {
    const { container } = render(<NationalLoansCard />);
    expect(container.textContent).not.toMatch(/0\.00%/);
    expect(container.textContent).not.toMatch(/KES 0(?![.\d])/);
  });

  it('keeps the absent value and puts its row-specific reasons in the existing evidence sheet', () => {
    render(<NationalLoansCard />);
    const row = screen.getByText('Finland').closest('li')!;
    const visibleDashes = within(row).getAllByText('—');
    expect(visibleDashes).toHaveLength(2);
    for (const dash of visibleDashes) expect(dash).not.toHaveAttribute('title');
    const sheet = row.querySelector('dialog')!;
    expect(within(sheet).getByText(absent.interest_rate_absent_reason)).toBeInTheDocument();
    expect(within(sheet).getByText(absent.annual_service_absent_reason)).toBeInTheDocument();
    expect(within(sheet).queryByText('Interest paid in 2024')).toBeNull();
  });

  it('names the creditor, not just its class', () => {
    render(<NationalLoansCard />);
    expect(screen.getByText('Finland')).toBeInTheDocument();
    expect(screen.getByText('China')).toBeInTheDocument();
  });

  it('shows the five largest register balances using the published outstanding amount', () => {
    const loans = [
      { ...row('Smallest balance', 1e9), principal_numeric: 100e9, annual_service_cost: 90e9 },
      row('Second balance', 70e9),
      row('No outstanding balance', 0),
      row('Fifth balance', 5e9),
      row('Largest balance', 80e9),
      row('Third balance', 60e9),
      row('Fourth balance', 40e9),
    ];
    mockLoans.mockReturnValue({
      data: { ...PAYLOAD, loans, total_loans: loans.length },
      isLoading: false,
      error: null,
    });

    render(<NationalLoansCard />);
    const preview = screen.getByRole('list', { name: 'debt.register.sort_balance' });
    const rows = within(preview).getAllByRole('listitem');
    expect(rows).toHaveLength(5);
    [
      ['Largest balance', 'KES 80.0B'],
      ['Second balance', 'KES 70.0B'],
      ['Third balance', 'KES 60.0B'],
      ['Fourth balance', 'KES 40.0B'],
      ['Fifth balance', 'KES 5.0B'],
    ].forEach(([name, balance], index) => {
      expect(within(rows[index]).getByText(name)).toBeVisible();
      expect(within(rows[index]).getByText(balance)).toBeVisible();
    });
    expect(screen.getByRole('link', { name: 'home.loans.see_all_n' }))
      .toHaveAttribute('href', '/debt#loan-register');
  });

  it('recognizes the commercial category capitalization in the loan fixture', () => {
    const syndicated = {
      ...row('Commercial Banks (Syndicated loans)', 400e9),
      lender_type: 'external_commercial',
    };
    mockLoans.mockReturnValue({
      data: { ...PAYLOAD, loans: [syndicated], total_loans: 1, total_outstanding: 400e9 },
      isLoading: false,
      error: null,
    });
    render(<NationalLoansCard />);
    expect(screen.getByText('Syndicated loans', { exact: true })).toBeInTheDocument();
  });

  it.each([
    ['CBK Public Debt Statistical Bulletin', 'https://www.centralbank.go.ke/public-debt/'],
    ['World Bank IDS', 'https://api.worldbank.org/'],
  ])('does not call %s a Treasury source', (source, source_url) => {
    mockLoans.mockReturnValue({ data: { ...PAYLOAD, source, source_url }, isLoading: false });
    render(<NationalLoansCard />);
    expect(screen.queryByRole('link', { name: 'Treasury' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'home.loans.source_label' }))
      .toHaveAttribute('href', source_url);
  });
});
