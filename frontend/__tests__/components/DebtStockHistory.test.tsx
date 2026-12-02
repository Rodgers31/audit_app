import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import DebtStockHistory from '@/app/debt/DebtStockHistory';
import { stockRow } from '../../test/fixtures/debtStock';

const latest = stockRow(2025, '06', 11_000_000_000_001.25);
const early = stockRow(2013, '12', 2_110_000_000_000);

it('labels the observed dates, shows gaps and links exact values to the matching CBK publication', () => {
  const { container } = render(<DebtStockHistory timeline={[latest, early]} />);
  const region = screen.getByRole('region', { name: 'Public debt over time' });
  const chart = within(region).getByRole('figure');
  expect(chart).toHaveTextContent('KES 2.11T in December 2013 · KES 11.00T in June 2025');
  expect(chart).toHaveTextContent('Verified amounts are available for 2 of 13 years');
  expect(chart).not.toHaveTextContent(/10-year|Debt rose|Debt fell|GDP/);
  expect(chart.querySelectorAll('[data-debt-line-segment]')).toHaveLength(2);
  expect(container.querySelector('[aria-live]')).toHaveTextContent('June 2025 · KES 11.00T');
  expect(within(chart).getByRole('link')).toHaveAttribute('href', 'https://www.centralbank.go.ke/synthetic-stock-2025.pdf#page=56');
  fireEvent.change(within(region).getByRole('combobox', { name: 'Choose a year' }), { target: { value: '2014' } });
  expect(container.querySelector('[aria-live]')).toHaveTextContent('2014 · Unavailable');
  expect(within(chart).queryByRole('link')).not.toBeInTheDocument();
  // JSDOM does not toggle a native details disclosure from a click.
  region.querySelector('details')!.open = true;
  const table = within(region).getByRole('table', { name: 'Debt figures by year' });
  const datum = within(table).getByRole('rowheader', { name: 'June 2025' }).closest('tr')!;
  expect(datum).toHaveTextContent('KES 11,000,000,000,001.25');
  expect(within(datum).getByRole('link')).toHaveAttribute('href', 'https://www.centralbank.go.ke/synthetic-stock-2025.pdf#page=56');
  expect(within(table).getByRole('rowheader', { name: '2014' }).closest('tr')).toHaveTextContent('Unavailable');
});

it.each([
  { previous: 10e12, recent: 9e12, text: 'Debt fell 10% from December 2024 to December 2025.' },
  { previous: 10e12, recent: 11e12, text: 'Debt rose 10% from December 2024 to December 2025.' },
  { previous: 10e12, recent: 10e12, text: 'Debt was unchanged from December 2024 to December 2025.' },
])('describes the direction of a comparable annual change', ({ previous, recent, text }) => {
  render(<DebtStockHistory timeline={[stockRow(2025, '12', recent), stockRow(2024, '12', previous)]} />);
  expect(screen.getByText(text)).toBeInTheDocument();
});

it.each([
  [stockRow(2024, '12', 12e12), latest],
  [stockRow(2023, '06', 12e12), latest],
  [stockRow(2024, '06', 0), latest],
  [stockRow(2023, '12', 12e12), stockRow(2024, '12', 10e12), { ...latest, total: null }],
])('withholds annual change for a noncomparable or missing latest month', (...timeline) => {
  render(<DebtStockHistory timeline={timeline} />);
  expect(screen.queryByText(/Debt (rose|fell|was unchanged)/)).not.toBeInTheDocument();
});

it.each([
  { ...latest, total: null },
  { ...latest, qualifications: undefined },
  { ...latest, period: { ...latest.period!, stock_as_of_month: '2025-12' } },
  { ...latest, qualifications: { total: { ...latest.qualifications!.total, source_url: 'javascript:alert(1)' } } },
  { ...latest, qualifications: { total: { ...latest.qualifications!.total, source_url: 'https://unrelated.example/report.pdf' } } },
  { ...latest, qualifications: { total: { ...latest.qualifications!.total, status: 'conflicting' as const } } },
])('withholds an amount when its source evidence is missing or incompatible', row => {
  render(<DebtStockHistory timeline={[row]} />);
  expect(screen.getByText('No dated, verified debt amounts are available.')).toBeInTheDocument();
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
});

it('does not pick a winner for a duplicate year', () => {
  render(<DebtStockHistory timeline={[early, latest, stockRow(2025, '12', 123)]} />);
  const chart = screen.getByRole('figure');
  expect(chart.querySelector('[data-debt-point="2025"]')).toBeNull();
  expect(chart).toHaveTextContent('Verified amounts are available for 1 of 13 years');
  expect(chart).toHaveTextContent('December 2013 · KES 2.11T');
});
