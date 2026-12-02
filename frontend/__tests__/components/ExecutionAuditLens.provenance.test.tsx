/**
 * The execution panel says what it measures, what it covers and where it
 * comes from (#241).
 *
 * Its footer read "Source: Controller of Budget · Quarterly Budget
 * Implementation Review" whatever it showed — a fixture, or nothing. Its rows
 * are now actual expenditure from the ANNUAL report's Section 4 sector
 * summaries, which cover ministerial spending only: Consolidated Fund
 * Services (KES 1.98T in FY 2025/26 — debt, pensions) sit outside every
 * sector. A total over ten ministerial sectors reads as the whole budget
 * unless the page says otherwise.
 */
import ExecutionAuditLens, { type ExecutionRow } from '@/components/budget/ExecutionAuditLens';
import type { FigureQualification } from '@/lib/evidence/qualification';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

jest.mock('framer-motion', () => ({
  motion: new Proxy(
    {},
    {
      get:
        () =>
        ({ children, initial: _i, animate: _a, whileInView: _w, viewport: _v, transition: _t, ...props }: any) => (
          <div {...props}>{children}</div>
        ),
    }
  ),
}));

// Two rows exactly as /api/v1/budget/enhanced serves them from the FY 2025/26
// annual NG-BIRR (Table 4.1 p.94, Table 4.149 p.243).
const ROWS: ExecutionRow[] = [
  {
    sector: 'Agriculture, Rural and Urban Development',
    allocated: 117.41e9,
    spent: 103.98e9,
    unspent: 13.43e9,
    execution_rate: 88.6,
    page_ref: 'p.94',
  },
  { sector: 'Health', allocated: 164.92e9, spent: 157.2e9, unspent: 7.72e9, execution_rate: 95.3, page_ref: 'p.243' },
];

const SOURCE = {
  publisher: 'Controller of Budget',
  title: 'CoB Annual NG-BIRR FY 2025/26',
  url: 'https://cob.go.ke/download/national-government-budget-implementation-review-report-fy-2025-2026/?wpdmdl=16454',
};

it('credits the document the rows come from, with a link to it', () => {
  render(<ExecutionAuditLens rows={ROWS} fiscalYear='FY2025/26' source={SOURCE} />);
  const credit = screen.getByTestId('execution-source');
  expect(credit).toHaveTextContent('Controller of Budget · CoB Annual NG-BIRR FY 2025/26');
  expect(credit).not.toHaveTextContent('Quarterly');
  expect(credit.querySelector('a')).toHaveAttribute('href', SOURCE.url);
});

it('names the Consolidated Fund Services it leaves out', () => {
  render(
    <ExecutionAuditLens
      rows={ROWS}
      fiscalYear='FY2025/26'
      source={SOURCE}
      coverage={{ sectors_expected: 10, sectors_reported: 10, sectors_missing: [], reconciles: true }}
      excludes={{
        label: 'Consolidated Fund Services',
        description: 'public debt, pensions and constitutional office holders’ salaries',
        expenditure_bn: '1982.52',
      }}
    />
  );
  const line = screen.getByTestId('execution-coverage');
  expect(line).toHaveTextContent('Ministerial spending, 10 of 10 sectors');
  expect(line).toHaveTextContent('Excludes Consolidated Fund Services (KES 1.98T spent');
});

it('says which sectors are missing instead of drawing them at zero', () => {
  render(
    <ExecutionAuditLens
      rows={ROWS}
      fiscalYear='FY2025/26'
      coverage={{
        sectors_expected: 10,
        sectors_reported: 9,
        sectors_missing: ['National Security'],
        reconciles: true,
      }}
    />
  );
  expect(screen.getByTestId('execution-coverage')).toHaveTextContent(
    'not shown: National Security — figures did not reconcile'
  );
  expect(screen.queryByText('National Security')).toBeNull();
});

it('says so when the sectors do not add up to the report’s own total', () => {
  render(
    <ExecutionAuditLens
      rows={ROWS}
      fiscalYear='FY2024/25'
      coverage={{
        sectors_expected: 10,
        sectors_reported: 10,
        sectors_missing: [],
        sector_expenditure_bn: '2212.41',
        mda_expenditure_bn: '2215.18',
        reconciles: false,
      }}
    />
  );
  expect(screen.getByTestId('execution-coverage')).toHaveTextContent(
    "the sectors sum to KES 2212.41B against the report's ministerial total of KES 2215.18B"
  );
});

it('offers only the exact verified annual expenditure and revised gross cells', () => {
  const receipt: FigureQualification = {
    status: 'verified', reason: 'retained_source_and_observation_matched', source_kind: 'pdf',
    identity: { entity_id: 1, geography: 'KEN', period: 'FY2025/26', measure: 'actual_spent', unit: 'KES',
      basis: 'actual', dimensions: { category: 'Health', subcategory: 'Recurrent & Development', line_type: null } },
    source_document_id: 8, receipt_id: 9, digest: 'a'.repeat(64),
    publisher: SOURCE.publisher, source_url: SOURCE.url,
    locator: { page: 268, table: 'Table 4.149', cell: 'Sector Summary / Total / Expenditure' },
    document_bytes_checked: true, value_checked: true,
  };
  const health: ExecutionRow = {
    ...ROWS[1], qualifications: {
      actual_spent: receipt,
      allocated_amount: { ...receipt, identity: { ...receipt.identity, measure: 'allocated_amount' },
        locator: { ...receipt.locator, cell: 'Sector Summary / Total / Revised Gross' } },
      execution_rate: { ...receipt, identity: { ...receipt.identity, measure: 'execution_rate', unit: 'percent', basis: 'derived' } },
    },
  };
  const { rerender } = render(<ExecutionAuditLens rows={[ROWS[0], health]} fiscalYear='FY2025/26' source={SOURCE} />);
  const trigger = screen.getByRole('button', { name: 'Share this figure · Where approved money went unspent' });
  const sheet = document.getElementById(trigger.getAttribute('aria-controls')!)!;
  Object.defineProperty(sheet, 'showModal', { value: () => sheet.setAttribute('open', '') });
  fireEvent.click(trigger);
  const preview = within(sheet);
  expect(preview.getAllByRole('option')).toHaveLength(2);
  expect(preview.getByText('Kenya · Health · Actual expenditure')).toBeVisible();
  expect(preview.getByText('KES 157,200,000,000')).toBeVisible();
  expect(preview.getByRole('link', { name: 'Controller of Budget · FY2025/26 · PDF p. 268' }))
    .toHaveAttribute('href', `${SOURCE.url}#page=268`);
  fireEvent.change(preview.getByLabelText('Figure to share'), { target: { value: 'Health-allocated_amount' } });
  expect(preview.getByText('KES 164,920,000,000')).toBeVisible();

  rerender(<ExecutionAuditLens rows={[health]} fiscalYear='FY2024/25' source={SOURCE} />);
  expect(screen.queryByRole('button', { name: /Share this figure/ })).toBeNull();
  rerender(<ExecutionAuditLens rows={[{
    ...health, qualifications: {
      actual_spent: { ...receipt, locator: { ...receipt.locator, cell: 'Exchequer Issues' } },
    },
  }]} fiscalYear='FY2025/26' source={SOURCE} />);
  expect(screen.queryByRole('button', { name: /Share this figure/ })).toBeNull();
});
