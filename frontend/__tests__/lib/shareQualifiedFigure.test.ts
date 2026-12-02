import type { FigureQualification } from '@/lib/evidence/qualification';
import { preparePublicFigure } from '@/lib/sharing/figureShare';
import { shareQualifiedFigure } from '@/lib/sharing/shareQualifiedFigure';

const identity: FigureQualification['identity'] = {
  measure: 'allocated_amount', geography: 'Baringo County', entity_id: 3, period: 'FY2025/26',
  unit: 'KES', basis: 'actual', dimensions: { category: 'Total' },
};
const report: FigureQualification = {
  status: 'verified', reason: 'retained_source_and_observation_matched', source_kind: 'pdf', identity,
  publisher: 'Controller of Budget', source_url: 'https://www.cob.go.ke/fixture.pdf#page=88',
  source_document_id: 1, receipt_id: 2, digest: 'a'.repeat(64), locator: { table: 'Allocations', page: 5 },
  document_bytes_checked: true, value_checked: true,
};
const figure = { metric: 'Baringo County · Allocation', value: 'KES 10,000' };

test('the source caption and link use the physical page from the exact receipt', () => {
  const share = shareQualifiedFigure(report, identity, figure, 'sw');
  expect(preparePublicFigure(share)).toEqual({ status: 'ready', figure: {
    ...figure, publisher: 'Controller of Budget', period: 'FY2025/26',
    sourceUrl: 'https://www.cob.go.ke/fixture.pdf#page=5', location: 'PDF uk. 5',
  } });
});

test.each<Partial<FigureQualification>>([
  { status: 'qualified' }, { status: 'conflicting' }, { value_checked: false },
  { document_bytes_checked: false }, { publisher: null }, { receipt_id: null },
  { digest: 'short' }, { locator: { table: 'Allocations' } }, { locator: { page: 5 } },
  { source_kind: 'web', locator: { table: 'Allocations' } },
  { source_kind: 'api', locator: { table: 'Allocations' } },
  { source_url: 'javascript:alert(1)' },
])('withholds an incomplete or conflicting receipt %p', overrides => {
  expect(shareQualifiedFigure({ ...report, ...overrides }, identity, figure, 'en')).toBeNull();
});

test.each<Partial<typeof identity>>([
  { measure: 'actual_spent' }, { period: 'FY2024/25' }, { unit: 'billion_KES' }, { basis: 'projected' },
  { geography: 'KEN' }, { entity_id: null }, { dimensions: { category: 'Development' } },
])('refuses a different observation %p', overrides => {
  expect(shareQualifiedFigure(report, { ...identity, ...overrides }, figure, 'en')).toBeNull();
});
