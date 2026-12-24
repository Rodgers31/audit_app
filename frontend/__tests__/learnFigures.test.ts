/** The guides' figures agree with each other, and their sentences with the figures. */
import { BUDGET, COUNTY_SHARES, DEBT, NAIROBI, OF_100, VERDICT_COUNTS } from '@/data/learnFigures';
import { BUDGET_GUIDE } from '@/lib/i18n/messages/budgetGuide';
import { COUNTY_GUIDE } from '@/lib/i18n/messages/countyMoneyGuide';

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const { spending, interest, running, development, contingency, counties, tax, ministryFees, other, borrowing } = BUDGET;

test('both sides of the budget add up to what is spent', () => {
  // The report rounds to 0.1 billion.
  expect(Math.abs(interest + running + development + contingency + counties - spending)).toBeLessThan(0.2);
  expect(Math.abs(tax + ministryFees + other + borrowing - spending)).toBeLessThan(0.2);
});

test('each hundred adds to 100 and rounds the real figures', () => {
  expect(sum(Object.values(OF_100.out))).toBe(100);
  expect(sum(Object.values(OF_100.in))).toBe(100);
  const share = (value: number) => (value / spending) * 100;
  for (const [shown, value] of [
    [OF_100.out.interest, interest], [OF_100.out.running, running], [OF_100.out.development, development], [OF_100.out.counties, counties],
    [OF_100.in.tax, tax], [OF_100.in.ministryFees, ministryFees], [OF_100.in.other, other], [OF_100.in.missing, borrowing],
  ] as const) expect(Math.abs(shown - share(value))).toBeLessThan(0.75);
});

test('the sentences repeat the figures', () => {
  expect(BUDGET_GUIDE.spendFigure.en).toBe(`KES ${(spending / 1000).toFixed(2)} trillion`);
  expect(BUDGET_GUIDE.borrowFigure.en).toBe(`KES ${(borrowing / 1000).toFixed(2)} trillion`);
  expect(BUDGET_GUIDE.countyFigure.en).toBe(`KES ${Math.round(counties)} billion`);
  expect(BUDGET_GUIDE.borrowText.en).toContain((DEBT.total / 1000).toFixed(2));
  expect(COUNTY_GUIDE.shareFigure.en).toBe(`KES ${BUDGET.equitableShare} billion`);
  expect(COUNTY_GUIDE.splitFigure.en).toBe(`KES ${(NAIROBI.equitableShare / 1e9).toFixed(1)} billion`);
  expect(COUNTY_GUIDE.raiseFigure.en).toBe(`KES ${(NAIROBI.raised / 1e9).toFixed(1)} billion`);
  expect(COUNTY_GUIDE.spendFigure.en).toBe(`KES ${(NAIROBI.spent / 1e9).toFixed(1)} billion`);
});

test('Nairobi and the 47 counties add up', () => {
  expect(NAIROBI.equitableShare + NAIROBI.extra + NAIROBI.raised + NAIROBI.leftOver).toBeCloseTo(NAIROBI.total, -1);
  expect(COUNTY_SHARES).toHaveLength(47);
  expect(new Set(COUNTY_SHARES.map(county => county.name)).size).toBe(47);
  expect(sum(COUNTY_SHARES.map(county => county.value))).toBe(415_087_740_201);
  expect(COUNTY_SHARES[0]).toMatchObject({ name: 'Nairobi', value: NAIROBI.equitableShare });
  expect(VERDICT_COUNTS.clean + VERDICT_COUNTS.parts + VERDICT_COUNTS.wrong + VERDICT_COUNTS.unjudged).toBe(47);
});
