import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import CountyAuditSummary from '@/app/counties/[id]/tabs/CountyAuditSummary';
import type { AuditFinding } from '@/types';

function finding(id: number, details: Partial<AuditFinding> = {}): AuditFinding {
  return {
    id,
    finding: 'A published finding',
    severity: 'warning',
    audited_entity_name: 'County Executive of Nairobi',
    audit_year: 2025,
    source_url: 'https://example.org/auditor.pdf#page=15',
    category: null,
    status: null,
    amount_involved: null,
    amount_label: null,
    ...details,
  };
}

const years = () => within(screen.getByRole('region', { name: 'Findings by audit year' }));
const severity = () => within(screen.getByRole('region', { name: 'Findings by severity' }));
const office = () => within(screen.getByRole('region', { name: 'Which office was audited' }));

it('groups cited years and names the two positively identified offices', () => {
  const findings = [
    finding(1, { severity: 'critical', audited_entity_name: 'Nairobi City County Assembly' }),
    finding(2, { audit_year: 2022 }),
    finding(3, { audit_year: '2025', severity: 'info' }),
    finding(4, { audit_year: 2022 }),
  ];
  const { container } = render(<CountyAuditSummary countyName='Nairobi County' findings={findings} reportedCount={4} />);
  const yearRows = years().getAllByRole('listitem');
  expect(yearRows).toHaveLength(2);
  expect(yearRows[0]).toHaveTextContent('2022 · 2 Findings');
  expect(yearRows[1]).toHaveTextContent('2025 · 2 Findings');
  expect(years().queryByText('2023')).not.toBeInTheDocument();
  expect(severity().getAllByRole('listitem').map(row => row.textContent)).toEqual(['Serious 1', 'Warning 2', 'Note 1']);
  const bar = container.querySelector('[data-county-audit-severity-plot]');
  expect(bar).toHaveAttribute('aria-hidden', 'true');
  expect(bar?.children).toHaveLength(3);
  expect(office().getByText('County Executive').parentElement).toHaveTextContent('3');
  expect(office().getByText('County Assembly').parentElement).toHaveTextContent('1');
  expect(office().queryByText(/is identified for/)).not.toBeInTheDocument();
});

it('keeps uncited, ambiguous and missing fields separate from observed counts', () => {
  const findings = [
    finding(1),
    finding(2, { audit_year: null, severity: 'info', audited_entity_name: 'Nakuru County Assembly' }),
    finding(3, { audit_year: 'FY2024/25', severity: 'unclassified' as AuditFinding['severity'], audited_entity_name: 'Nairobi County Assembly and Executive' }),
    finding(4, { audit_year: 2024, severity: 'critical', audited_entity_name: 'Nairobi County Assembly', source_url: null }),
    finding(5, { audit_year: 9999, severity: 'critical', source_url: 'javascript:alert(1)' }),
  ];
  const { container } = render(<CountyAuditSummary countyName='Nairobi' findings={findings} reportedCount={8} />);
  expect(screen.getByText(/listed findings do not match the reported total/i)).toBeInTheDocument();
  expect(years().getByText('Cited audit year available for 1 of 5 findings.')).toBeInTheDocument();
  expect(years().getAllByRole('listitem')).toHaveLength(1);
  expect(years().queryByText('2024')).not.toBeInTheDocument();
  expect(severity().getByText('Cited severity available for 2 of 5 findings.')).toBeInTheDocument();
  expect(severity().getAllByRole('listitem').map(row => row.textContent)).toEqual(['Warning 1', 'Note 1']);
  expect(container.querySelector('[data-county-audit-severity-plot]')).toBeNull();
  expect(office().getByText('A cited county office is identified for 1 of 5 findings.')).toBeInTheDocument();
  expect(office().queryByText('County Assembly')).not.toBeInTheDocument();
});

it('does not invent zero findings or charts when rows are missing', () => {
  render(<CountyAuditSummary countyName='Nairobi' findings={[]} reportedCount={7} />);
  expect(screen.getByText(/no published finding details are available/i)).toBeInTheDocument();
  expect(screen.queryByRole('list')).not.toBeInTheDocument();
  expect(screen.queryByText(/zero|0 findings/i)).not.toBeInTheDocument();
});

it('keeps cited years and severity available when the county name is missing', () => {
  render(<CountyAuditSummary findings={[finding(1)]} reportedCount={1} />);
  expect(years().getByRole('listitem')).toHaveTextContent('2025 · 1 Findings');
  expect(severity().getByRole('listitem')).toHaveTextContent('Warning 1');
  expect(office().getByText('A cited county office is identified for 0 of 1 findings.')).toBeInTheDocument();
  expect(office().queryByText('County Executive')).not.toBeInTheDocument();
});
