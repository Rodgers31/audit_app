/** Preserve county-detail data and navigation while its presentation changes. */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import CountyDetailClient from '@/app/counties/[id]/CountyDetailClient';
import { LangProvider } from '@/lib/i18n/LangProvider';
import type { CountyComprehensive } from '@/types';
import MERU from './fixtures/meru-comprehensive.json';

let mockData: CountyComprehensive;
let mockSearch = new URLSearchParams();
const mockReplace = jest.fn();
const mockComprehensive = jest.fn();
let mockAccountability: {
  accountability_grade: string | null;
  accountability_score: number | null;
};

jest.mock('next/navigation', () => ({
  useParams: () => ({ id: '012' }),
  usePathname: () => '/counties/012',
  useSearchParams: () => new URLSearchParams(window.location.search),
  useRouter: () => ({ replace: mockReplace, back: jest.fn() }),
}));
jest.mock('@/lib/react-query/useCounties', () => ({
  useCountyComprehensive: (id: string, year: string | undefined) => {
    mockComprehensive(id, year);
    return { data: mockData, isLoading: false, error: null };
  },
  useCountyFiscalYears: () => ({
    data: {
      years: [{ label: 'FY2025/26 9M', source: 'cob_cbirr', counties: 47 }],
      default: 'FY2025/26 9M',
    },
  }),
  useCountyAccountability: () => ({ data: mockAccountability }),
}));
// The contract under test is the detail shell; each lazy tab has separate
// coverage and is exercised against the real running app as well.
jest.mock(
  'next/dynamic',
  () => () =>
    function MockLazyTab() {
      return <div>Lazy tab content</div>;
    }
);
jest.mock(
  '@/components/WatchButton',
  () =>
    function MockWatchButton() {
      return <button>Watch</button>;
    }
);
jest.mock(
  '@/components/PDFExportButton',
  () =>
    function MockPdfExport() {
      return <button>Export PDF</button>;
    }
);

function renderPage() {
  window.history.replaceState(null, '', `/counties/012?${mockSearch.toString()}#source-anchor`);
  return render(
    <LangProvider>
      <CountyDetailClient />
    </LangProvider>
  );
}
function metric(label: string) {
  return screen.getByText(label, { selector: 'p' }).parentElement as HTMLElement;
}

beforeEach(() => {
  mockData = JSON.parse(JSON.stringify(MERU)) as CountyComprehensive;
  mockSearch = new URLSearchParams('fy=FY2025%2F26%209M&from=transparency');
  mockAccountability = { accountability_grade: 'B', accountability_score: 71.2 };
  mockReplace.mockClear();
  mockComprehensive.mockClear();
  Element.prototype.scrollIntoView = jest.fn();
});

function gradeRow(kind: 'money' | 'audit') {
  return screen.getByRole('region', { name: /County report card/ })
    .querySelector<HTMLElement>(`[data-county-report-grade="${kind}"]`)!;
}

function openMethod() {
  const trigger = screen.getByRole('button', { name: 'What these grades mean' });
  fireEvent.click(trigger);
  const dialog = screen.getByRole('dialog', { name: 'What these grades mean' }) as HTMLDialogElement;
  return { dialog, trigger };
}

// JSDOM exposes the dialog element but does not implement modal behavior.
const originalShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
const originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
beforeAll(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = true;
      this.querySelector('button')?.focus();
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = false;
      fireEvent(this, new Event('close'));
    },
  });
});
afterAll(() => {
  if (originalShowModal) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', originalShowModal);
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  if (originalClose) Object.defineProperty(HTMLDialogElement.prototype, 'close', originalClose);
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
});

it('retains all five headline figures, period, population, and governor', () => {
  renderPage();
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Meru County');
  expect(metric('Budget')).toHaveTextContent('KES 16.02B');
  expect(metric('Execution')).toHaveTextContent('68.4%');
  expect(metric('Total Debt')).toHaveTextContent('Unavailable');
  expect(metric('Pending Bills')).toHaveTextContent('KES 1.74B');
  expect(metric('Audit Issues').querySelector('strong')).toHaveTextContent(/^31$/);
  expect(screen.getByText(/1.55M residents/)).toHaveTextContent('Isaac Mutuma');
  expect(screen.getByText(/Financial data from/)).toHaveTextContent('FY2024/25');
  expect(mockComprehensive).toHaveBeenCalledWith('012', 'FY2025/26 9M');
});

it('preserves published zeroes and withholds absent figures and grades', () => {
  mockData.budget.total_allocated = 0;
  mockData.budget.utilization_rate = 0;
  mockData.debt.pending_bills = 0;
  mockData.demographics.population = null;
  mockData.audit = { ...mockData.audit, status: 'pending', findings_count: 0, findings: [] };
  mockAccountability = { accountability_grade: null, accountability_score: null };
  renderPage();
  expect(metric('Budget')).toHaveTextContent('KES 0');
  expect(metric('Execution')).toHaveTextContent('0.0%');
  expect(metric('Pending Bills')).toHaveTextContent('KES 0');
  expect(metric('Total Debt')).toHaveTextContent('Unavailable');
  expect(metric('Audit Issues')).toHaveTextContent('Unavailable');
  expect(screen.queryByText(/residents/)).not.toBeInTheDocument();
  expect(gradeRow('audit')).toHaveTextContent('Not assessed');
  expect(gradeRow('audit')).not.toHaveAttribute('data-report-letter');
  expect(screen.queryByText(/^Audit findings: \d+ serious$/)).not.toBeInTheDocument();
});

it('keeps a sourced zero audit findings count visible', () => {
  mockData.audit = { ...mockData.audit, status: 'clean', findings_count: 0, findings: [] };
  renderPage();
  expect(metric('Audit Issues').querySelector('strong')).toHaveTextContent(/^0$/);
});

it('opens all five tabs, preserving fy and origin in the URL', () => {
  renderPage();
  const historyLength = window.history.length;
  const cases: [string, string | null][] = [
    ['Money', 'money'],
    ['Budget', 'budget'],
    ['Audit', 'audit'],
    ['Score', 'accountability'],
    ['Overview', null],
  ];
  for (const [label, tab] of cases) {
    const button = screen.getByRole('tab', { name: label });
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-selected', 'true');
    const panel = screen.getByRole('tabpanel', { name: label });
    expect(panel).toHaveAttribute('id', button.getAttribute('aria-controls'));
    expect(panel).toHaveAttribute('aria-labelledby', button.id);
    expect(screen.getAllByRole('tabpanel')).toHaveLength(1);
    const url = new URL(window.location.href);
    const query = url.searchParams;
    expect(query.get('tab')).toBe(tab);
    expect(query.get('fy')).toBe('FY2025/26 9M');
    expect(query.get('from')).toBe('transparency');
    expect(url.hash).toBe('#source-anchor');
    expect(window.history.length).toBe(historyLength);
  }
  expect(mockReplace).not.toHaveBeenCalled();
});

it('restores a valid tab on first render and lets the audit grade update the URL', () => {
  mockSearch.set('tab', 'budget');
  renderPage();
  expect(screen.getByRole('tab', { name: 'Budget' })).toHaveAttribute(
    'aria-selected',
    'true'
  );
  fireEvent.click(within(gradeRow('audit')).getByRole('link', { name: 'Audit record' }));
  expect(screen.getByRole('tab', { name: 'Score' })).toHaveAttribute(
    'aria-selected',
    'true'
  );
  const query = new URL(window.location.href).searchParams;
  expect(query.get('tab')).toBe('accountability');
  expect(query.get('fy')).toBe('FY2025/26 9M');
  expect(query.get('from')).toBe('transparency');
});

it('falls back from unsupported tabs and stale fiscal years', () => {
  mockSearch = new URLSearchParams('fy=FY1900/01&tab=projects&from=home-map');
  renderPage();
  expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
  expect(mockComprehensive).toHaveBeenCalledWith('012', undefined);
  expect(screen.getByRole('link', { name: /Back to map/ })).toHaveAttribute('href', '/#home-map');
  expect(screen.getByRole('link', { name: 'All Counties' })).toHaveAttribute('href', '/counties');
});

it('retains health-methodology values in the shared explanation', async () => {
  renderPage();
  const { dialog } = openMethod();
  expect(within(dialog).getByRole('heading', { name: 'Financial Health Score' })).toBeVisible();
  await waitFor(() => expect(within(dialog).getByText('68.4%')).toBeVisible());
  expect(within(dialog).getByText('KES 16.02B')).toBeVisible();
  expect(within(dialog).getByRole('link', { name: 'See the audit score and method' }))
    .toHaveAttribute('href', '/counties/012?fy=FY2025%2F26+9M&from=transparency&tab=accountability');
});

it('explains the site index and its distinct audit signal input', () => {
  renderPage();
  const { dialog } = openMethod();
  expect(dialog).toHaveTextContent('budget absorption');
  expect(dialog).toHaveTextContent('own-source revenue');
  expect(dialog).toHaveTextContent('pending bills');
  expect(dialog).toHaveTextContent('Audit signal');
  expect(dialog).toHaveTextContent('At least two');
  expect(dialog).not.toHaveTextContent('Score = utilization percentage');
});

it('shows the county terms and actual denominator in an accessible dialog', () => {
  mockData.financial_summary.health_score = 45;
  mockData.financial_summary.grade = 'B-';
  mockData.financial_health = {
    score: 45,
    grade: 'B-',
    weighting: 'audit_opinion_weighted',
    weights: { budget_absorption: 1, own_source_revenue: 1, pending_bills: 1, audit_opinion: 3 },
    effective_weight: 2,
    minimum_components: 2,
    absent_reason: null,
    available_inputs: ['budget_absorption', 'own_source_revenue'],
    unavailable_inputs: [
      { name: 'pending_bills', reason: 'pending_bills_not_reported' },
      { name: 'audit_opinion', reason: 'no_publishable_audit_signal' },
    ],
    components: [
      {
        name: 'budget_absorption', score: 50, observed: 50, basis: 'spent vs allocated',
        weight: 1, share_pct: 50, source_period: 'FY2025/26 9M',
        source_url: 'https://cob.go.ke/report.pdf', as_at: null,
      },
      {
        name: 'own_source_revenue', score: 40, observed: 40, basis: 'revenue vs target',
        weight: 1, share_pct: 50, source_period: 'FY2025/26 9M',
        source_url: 'https://cob.go.ke/report.pdf', as_at: null,
        measurement_basis: 'cash_receipts',
      },
    ],
  };
  renderPage();
  const { dialog, trigger } = openMethod();
  expect(dialog).toHaveAttribute('open');
  expect(within(dialog).getByText(/\(50\.0 × 1 \+ 40\.0 × 1\)/)).toHaveTextContent('/ 2 = 45.0 / 100');
  expect(within(dialog).getAllByText(/FY2025\/26 9M/)).toHaveLength(2);
  expect(within(dialog).getAllByRole('link', { name: 'Source report' })).toHaveLength(2);
  expect(dialog).toHaveTextContent('Measured from cash receipts');
  expect(dialog).toHaveTextContent('Unavailable inputs, excluded from the score');
  expect(within(dialog).getByRole('button', { name: 'Close' })).toHaveFocus();
  dialog.close();
  expect(screen.queryByRole('dialog', { name: 'What these grades mean' })).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});

it('withholds an unavailable budget execution and health grade', () => {
  Object.assign(mockData.budget, { total_allocated: null, utilization_rate: null });
  Object.assign(mockData.financial_summary, { grade: null, health_score: null });
  renderPage();
  expect(metric('Budget')).toHaveTextContent('Unavailable');
  expect(metric('Execution')).toHaveTextContent('Unavailable');
  expect(gradeRow('money')).toHaveTextContent('Not assessed');
  expect(gradeRow('money')).not.toHaveAttribute('data-report-letter');
});

it('opens methodology with an unassessed health score and unavailable execution', async () => {
  Object.assign(mockData.financial_summary, { grade: null, health_score: null });
  Object.assign(mockData.budget, { utilization_rate: null });
  renderPage();
  const { dialog } = openMethod();
  await waitFor(() => expect(within(dialog).getByText('Not assessed')).toBeVisible());
  expect(within(dialog).queryByText('0.0%')).not.toBeInTheDocument();
  expect(dialog.textContent).not.toMatch(/NaN|null|undefined/);
});

it('retains a published zero health score as assessed', () => {
  Object.assign(mockData.financial_summary, { grade: 'C', health_score: 0 });
  mockAccountability = { accountability_grade: 'F', accountability_score: 0 };
  renderPage();
  expect(gradeRow('money')).toHaveTextContent('Poor · 0 / 100');
  expect(gradeRow('money')).toHaveAttribute('data-report-letter', 'C');
  expect(gradeRow('audit')).toHaveTextContent('Poor · 0 / 100');
  expect(gradeRow('audit')).toHaveAttribute('data-report-letter', 'F');
});

it('uses the separate health and audit grade meanings in the detail header', () => {
  Object.assign(mockData.financial_summary, { grade: 'B', health_score: 60 });
  mockAccountability = { accountability_grade: 'D', accountability_score: 35 };
  renderPage();
  expect(gradeRow('money')).toHaveTextContent('Fair · 60 / 100');
  expect(gradeRow('audit')).toHaveTextContent('Needs Improvement · 35 / 100');
});

it('retains a recorded grade from an older response while withholding the missing score', () => {
  mockAccountability = { accountability_grade: 'D', accountability_score: null };
  renderPage();
  expect(gradeRow('audit')).toHaveAttribute('data-report-letter', 'D');
  expect(gradeRow('audit')).toHaveTextContent('Needs Improvement · Not published yet');
  expect(gradeRow('audit')).not.toHaveTextContent('/ 100');
});

it('names a published executive opinion separately from the grade and serious count', () => {
  mockData.audit.signal = { published_executive_opinion: { code: 'qualified' } };
  mockData.audit.by_severity = { critical: 4 };
  renderPage();
  const report = screen.getByRole('region', { name: /County report card/ });
  expect(within(report).getByText('Qualified opinion')).toBeVisible();
  expect(within(report).getByText('Audit findings: 4 serious')).toBeVisible();
  expect(gradeRow('audit')).toHaveAttribute('data-report-letter', 'B');
});
