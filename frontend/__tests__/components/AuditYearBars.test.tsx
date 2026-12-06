import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import AuditYearBars from '@/app/audits/AuditYearBars';
import type { AuditTrendsData } from '@/lib/api/audits';

const trends = (counts: Record<string, number>): AuditTrendsData => ({
  years: Object.keys(counts).map(Number), findings_per_year: counts,
  amount_per_year: {}, opinion_per_year: null, opinion_per_year_reason: null,
});

it('labels exact counts, exposes the same readout by focus and pointer, and clears selection', () => {
  const { container } = render(<AuditYearBars trends={trends({ '2023': 0, '2024': 15, '2025': 20 })} />);
  expect(screen.getByText('35 published findings have a recorded audit year.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '2023 · 0 Findings' })).toHaveTextContent('2023 · 0 Findings');
  expect(screen.getByText('Reports read per year unavailable')).toBeInTheDocument();
  const year = screen.getByRole('button', { name: '2024 · 15 Findings' });
  const readout = container.querySelector('[aria-live]')!;
  fireEvent.focus(year);
  expect(readout).toHaveTextContent('2024 · 15');
  fireEvent.click(year);
  expect(year).toHaveAttribute('aria-pressed', 'true');
  fireEvent.blur(year);
  expect(readout).toHaveTextContent('2024 · 15');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(year).toHaveAttribute('aria-pressed', 'false');
  expect(readout).toBeEmptyDOMElement();
  fireEvent.click(year);
  fireEvent.click(year);
  expect(readout).toBeEmptyDOMElement();
  fireEvent.pointerEnter(year, { pointerType: 'mouse' });
  fireEvent.pointerLeave(year);
  fireEvent.click(year);
  fireEvent.pointerDown(document.body);
  expect(readout).toBeEmptyDOMElement();
  expect(year).toHaveAttribute('aria-pressed', 'false');
  const table = screen.getByRole('table', { hidden: true });
  expect(within(table).getAllByRole('row', { hidden: true })).toHaveLength(4);
});

it('keeps an absent or invalid count separate from a valid zero without fabricating years', () => {
  const input = trends({ '2023': 0, '2024': -3, '2025': Number.NaN });
  input.years = [2021, ...input.years, 2023];
  render(<AuditYearBars trends={input} />);
  expect(screen.getByRole('button', { name: '2021 · Unavailable Findings' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '2023 · 0 Findings' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '2024 · Unavailable Findings' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '2025 · Unavailable Findings' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^2022/ })).not.toBeInTheDocument();
  expect(screen.getByText('Published findings with a recorded audit year')).toBeInTheDocument();
});

it('shows the recorded-year absence explicitly when the series is empty', () => {
  render(<AuditYearBars trends={trends({})} />);
  expect(screen.getByText('No published findings with a recorded audit year are available.')).toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('scrolls the focused region by arrow key while keeping bar keys independent', () => {
  render(<AuditYearBars trends={trends({ '2024': 15, '2025': 20 })} />);
  const region = screen.getByRole('region', { name: 'Audit year bars' });
  Object.defineProperty(region, 'clientWidth', { value: 300 });
  fireEvent.keyDown(region, { key: 'ArrowRight' });
  expect(region.scrollLeft).toBe(150);
  fireEvent.keyDown(region, { key: 'ArrowLeft' });
  expect(region.scrollLeft).toBe(0);
  fireEvent.keyDown(screen.getByRole('button', { name: '2024 · 15 Findings' }), { key: 'ArrowRight' });
  expect(region.scrollLeft).toBe(0);
});

const report = (title: string, hash: string) => ({
  title,
  url: `https://www.oagkenya.go.ke/wp-content/uploads/${title.toLowerCase()}.pdf`,
  fiscal_year: '2023/2024',
  sha256: hash.repeat(64),
});

it('puts the bound report count under the matching year and in the focused and table readouts', () => {
  const input = trends({ '2024': 0, '2025': 20 });
  input.report_coverage_per_year = {
    '2024': { reports_read: 2, basis: 'reviewed_oag_report_editions', reason: null,
      reports: [report('Executives', 'a'), report('Assemblies', 'b')] },
    '2025': { reports_read: null, basis: null, reason: 'report_read_unconfirmed', reports: [] },
  };
  const { container } = render(<AuditYearBars trends={input} />);
  const matched = screen.getByRole('button', { name: /^2024 · 0 Findings/ });
  expect(within(matched).getByText('2 reports read')).toBeVisible();
  expect(screen.getByRole('button', { name: /^2025 · 20 Findings/ })).toHaveTextContent('Unavailable');
  fireEvent.focus(matched);
  expect(container.querySelector('[aria-live]')).toHaveTextContent('2024 · 0 · 2 reports read');
  expect(within(screen.getByRole('table', { hidden: true })).getByText('2 reports read')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Reports read for this chart'));
  expect(screen.getByRole('link', { name: '2024 · Executives' })).toHaveAttribute('href', report('Executives', 'a').url);
});

it.each(['duplicate edition', 'different fiscal year', 'different publisher', 'denominator mismatch'])(
  'withholds malformed report coverage for %s',
  issue => {
    const first = report('Executives', 'a');
    const second = report('Assemblies', 'b');
    if (issue === 'duplicate edition') second.sha256 = first.sha256;
    if (issue === 'different fiscal year') second.fiscal_year = '2024/2025';
    if (issue === 'different publisher') second.url = 'https://example.com/assemblies.pdf';
    const input = trends({ '2024': 10 });
    input.report_coverage_per_year = {
      '2024': { reports_read: issue === 'denominator mismatch' ? 1 : 2,
        basis: 'reviewed_oag_report_editions', reason: null, reports: [first, second] },
    };

    render(<AuditYearBars trends={input} />);
    expect(screen.getByText('Reports read per year unavailable')).toBeVisible();
    expect(screen.getByRole('button', { name: '2024 · 10 Findings' })).toBeVisible();
  },
);
