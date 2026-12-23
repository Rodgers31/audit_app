import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import AuditTab from '@/app/counties/[id]/tabs/AuditTab';
import type { CountyComprehensive } from '@/types';

const absentAudit: CountyComprehensive['audit'] = {
  status: 'pending',
  grade: null,
  health_score: null,
  findings_count: 0,
  total_amount_involved: null,
  by_severity: { critical: 0 },
  findings: [],
};

function renderAudit(audit: CountyComprehensive['audit']) {
  render(<AuditTab data={{ name: 'Baringo', audit, missing_funds: { cases: [] } } as unknown as CountyComprehensive} />);
}

const valueFor = (label: string) => screen.getByText(label, { exact: true }).nextElementSibling;

test('explains absent audit counts, amounts and statuses without presenting zero', () => {
  renderAudit(absentAudit);
  expect(screen.getByText('No published audit findings are available for this county.')).toBeInTheDocument();
  expect(valueFor('Total Findings')).toHaveTextContent(/^Count unavailable$/);
  expect(valueFor('Critical Issues')).toHaveTextContent(/^Count unavailable$/);
  expect(valueFor('Amounts stated in findings')).toHaveTextContent(/^We don’t add up audit amounts$/);
  expect(valueFor('Resolved')).toHaveTextContent(/^Status unavailable$/);
});

test('preserves a measured zero and the dated scope of a partial amount', () => {
  renderAudit({
    ...absentAudit,
    status: 'qualified',
    findings_count: 3,
    total_amount_involved: 1_250_000,
    period_labels: ['FY2024/25'],
    amount_coverage: {
      status: 'partial', reason: null, total_findings: 3, findings_with_amount: 1,
      findings_without_amount: 2, findings_with_invalid_amount: 0, withheld_findings: 1,
    },
  });
  expect(valueFor('Total Findings')).toHaveTextContent(/^3$/);
  expect(valueFor('Critical Issues')).toHaveTextContent(/^0$/);
  expect(valueFor('Amounts stated in findings')).toHaveTextContent('KES 1.3M');
  expect(valueFor('Amounts stated in findings')).toHaveTextContent('FY2024/25');
  expect(valueFor('Amounts stated in findings')).toHaveTextContent('From 1 of 3 published findings');
});
