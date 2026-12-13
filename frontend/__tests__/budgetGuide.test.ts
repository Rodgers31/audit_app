import { BUDGET_GUIDE_STEPS, budgetGuideHref, findBudgetGuideStep, readBudgetGuideFigure } from '@/app/learn/budget-guide/budgetGuideData';
import { approvedBudgetFixture, budgetFixtureYear as currentYear } from '../e2e/fixtures/budget-guide';
const duringYear = new Date('2026-11-19T12:00:00Z');

it('links each ordered step to its live context and exact guide URL', () => {
  expect(BUDGET_GUIDE_STEPS.map(step => step.destination)).toEqual([
    '/budget', '/learn/glossary#term-revenue', '/debt', '/transparency',
  ]);
  expect(budgetGuideHref(findBudgetGuideStep('financing'))).toBe('/learn/budget-guide?step=financing');
  expect(findBudgetGuideStep().key).toBe('spending');
  expect(findBudgetGuideStep('5').key).toBe('spending');
  expect(findBudgetGuideStep(['counties', 'revenue']).key).toBe('spending');
});

it('reveals each individually qualified amount with the same approved fiscal period and exact PDF page', () => {
  const { response } = approvedBudgetFixture();
  const figures = BUDGET_GUIDE_STEPS.map(step => readBudgetGuideFigure(response, step, duringYear));
  expect(figures).toEqual([120.5, 85, 30, 12.5].map(amountBillion => ({
    state: 'available', fiscalYear: currentYear, amountBillion,
    sourceLabel: 'Synthetic Treasury fixture · Synthetic approved budget test · Annex Table 2a, PDF p.7',
    sourceUrl: 'https://www.treasury.go.ke/synthetic-budget-guide.pdf#page=7',
  })));
});

it('rolls over to the new fiscal year at midnight in Nairobi', () => {
  const { response } = approvedBudgetFixture();
  const step = findBudgetGuideStep();
  expect(readBudgetGuideFigure(response, step, new Date('2026-06-30T20:59:59Z'))).toEqual({
    state: 'yearUnavailable', fiscalYear: 'FY 2025/26',
  });
  expect(readBudgetGuideFigure(response, step, new Date('2026-06-30T21:00:00Z')).state).toBe('available');
  expect(readBudgetGuideFigure(response, step, new Date('2027-06-30T21:00:00Z'))).toEqual({
    state: 'yearUnavailable', fiscalYear: 'FY 2027/28',
  });
});

it('withholds a legacy raw value without the measure qualification contract', () => {
  const { response } = approvedBudgetFixture();
  const framework = response.current.fiscal_framework!;
  delete framework.measure_contract_version;
  delete framework.measure_qualifications;
  expect(framework.total_expenditure_billion).toBe(120.5);
  expect(readBudgetGuideFigure(response, findBudgetGuideStep(), duringYear)).toEqual({
    state: 'figureUnavailable', fiscalYear: currentYear,
  });
});

it('withholds only the county cell when its qualification is missing from an otherwise reconciled column', () => {
  const { response, qualifications } = approvedBudgetFixture();
  delete qualifications.county_transfers_billion;
  expect(readBudgetGuideFigure(response, findBudgetGuideStep('counties'), duringYear).state).toBe('figureUnavailable');
  expect(readBudgetGuideFigure(response, findBudgetGuideStep(), duringYear).state).toBe('available');
});

it('requires matching source, period and Approved column', () => {
  const { response, source, fiscalFramework, qualifications } = approvedBudgetFixture();
  const step = findBudgetGuideStep();
  qualifications[step.measure].source.page = '8';
  expect(readBudgetGuideFigure(response, step, duringYear).state).toBe('figureUnavailable');
  qualifications[step.measure].source.page = source.page;
  fiscalFramework.fiscal_year = 'FY 2025/26';
  expect(readBudgetGuideFigure(response, step, duringYear).state).toBe('figureUnavailable');
  fiscalFramework.fiscal_year = currentYear;
  source.column = 'Preliminary';
  for (const proof of Object.values(qualifications)) {
    proof.vintage = 'Preliminary';
    proof.source.column = 'Preliminary';
  }
  expect(readBudgetGuideFigure(response, step, duringYear).state).toBe('figureUnavailable');
});

it('preserves a bare PDF page accepted by the fiscal source contract', () => {
  const { response, source, qualifications } = approvedBudgetFixture();
  source.page = 'p. 7';
  for (const proof of Object.values(qualifications)) proof.source.page = source.page;
  expect(readBudgetGuideFigure(response, findBudgetGuideStep(), duringYear)).toMatchObject({
    state: 'available', sourceUrl: 'https://www.treasury.go.ke/synthetic-budget-guide.pdf#page=7',
  });
});

it('sets a single page fragment and keeps rejecting sources with a populated fragment', () => {
  const { response, source, qualifications } = approvedBudgetFixture();
  const step = findBudgetGuideStep();
  const original = source.url;
  source.url = original + '#';
  for (const proof of Object.values(qualifications)) proof.source.url = source.url;
  expect(readBudgetGuideFigure(response, step, duringYear)).toMatchObject({
    state: 'available', sourceUrl: original + '#page=7',
  });
  source.url = original + '#other-section';
  for (const proof of Object.values(qualifications)) proof.source.url = source.url;
  expect(readBudgetGuideFigure(response, step, duringYear).state).toBe('figureUnavailable');
});
