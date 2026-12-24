import { bondYears } from '@/components/debt/Bonds';
import { lenderNameOf } from '@/components/debt/LoanList';
import { wholeShare } from '@/components/budget/HundredShillings';
import { AUDITOR_PICKS, AUDIT_REPORT } from '@/data/pages/budget';
import type { NationalLoan } from '@/lib/api/debt';
import { loanRow } from '@/lib/debt/pageQueries';
import { askedYear, ministryReport, yearToShow } from '@/lib/fiscal/budgetYear';
import { amountInWords, fullDate, nearly, roundAmount, shareAmount, timesInWords } from '@/lib/fiscal/say';
import { groupSources } from '@/lib/fiscal/sources';
import { LOANS, sample } from '@/test/moneyPages';

describe('amounts in words', () => {
  it.each([[13_532_780_000_000, 'KES 13.53 trillion'], [172_460_000_000, 'KES 172 billion'], [26_937_000, 'KES 27 million'], [999_700_000_000, 'KES 1.00 trillion'], [0, 'KES 0 million']])('%d', (kes, said) => {
    expect(amountInWords(kes, 'en')).toBe(said);
  });
  it('never turns a missing amount into zero', () => {
    for (const missing of [null, undefined, NaN, Infinity]) {
      expect(amountInWords(missing, 'en')).toBeNull();
      expect(roundAmount(missing)).toBeNull();
    }
  });
  it('says the number last in Kiswahili', () => expect(amountInWords(4_785_200_000_000, 'sw')).toBe('KES trilioni 4.79'));
  it('rounds a share to the nearest thousand', () => expect(shareAmount(235_220.4)).toBe('KES 235,000'));
  it('says how many times without overstating', () => {
    expect([6.9, 5.6, 5, 8.7].map(value => nearly(value))).toEqual([
      { side: 'almost', whole: 7 }, { side: 'more', whole: 5 }, { side: 'exact', whole: 5 }, { side: 'almost', whole: 9 }]);
    expect(timesInWords(5.6, 'en')).toBe('more than five times');
    expect(timesInWords(6.9, 'sw')).toBe('karibu mara saba');
  });
  it('writes a date as people say it', () => expect(fullDate('2026-09-30', 'en')).toBe('30 September 2026'));
});

it('rounds a share once, from the shillings', () => {
  // The route's own share is 13.5 for this one. Rounding that again gives 14.
  const parts = [{ amount_kes: 13_460 }, { amount_kes: 86_540 }];
  expect(wholeShare(parts, parts[0])).toBe(13);
  expect(wholeShare([], undefined)).toBe(0);
});

describe('the budget year in the address', () => {
  it.each([['2025-26', '2025-26'], ['2025/26', '2025-26'], [['2024-25', '2023-24'], '2024-25'], ['2025-27', null], ['1999-00', null], ['<b>', null], [undefined, null]])('%s', (value, year) => {
    expect(askedYear(value as string)).toBe(year);
  });
  it('shows the newest year when the one asked for is not held', () => {
    expect(yearToShow('2019-20', sample('s4-fiscal-years'))).toBe('2026-27');
    expect(yearToShow('2023-24', sample('s4-fiscal-years'))).toBe('2023-24');
    expect(yearToShow(null, undefined)).toBeNull();
  });
  it('reads the whole year when it is out, the months so far when it is not, and nothing when we hold no report', () => {
    const periods = sample('s3-periods');
    expect(ministryReport('2025-26', periods)).toEqual({ year: '2025-26', part: undefined });
    expect(ministryReport('2026-27', periods)).toEqual({ year: '2026-27', part: 'first-3-months' });
    expect(ministryReport('2023-24', periods)).toBeNull();
  });
});

describe('what the auditor questioned', () => {
  // The ten groups `/budget-records/national` sends for every year.
  const groups = ['agriculture', 'education', 'energy-roads-ict', 'environment-water', 'health', 'justice-law-order', 'national-security', 'public-administration', 'social-protection', 'trade-economy'];
  it('has one finding for every group of ministries', () => {
    expect(AUDITOR_PICKS.map(pick => pick.group).sort()).toEqual(groups);
  });
  it.each(AUDITOR_PICKS.map(pick => [pick.group, pick] as const))('%s has a page, a quote and the printed sum', (_, pick) => {
    expect(pick.page).toBeGreaterThan(0);
    expect(pick.amountPage).toBeGreaterThan(0);
    expect(pick.quote.length).toBeGreaterThan(30);
    expect(Number(pick.printed.replace(/,/g, ''))).toBe(pick.kes);
    expect(pick.title.sw).not.toBe(pick.title.en);
    expect(pick.key).toMatch(/^oag:/);
  });
  it('comes from the auditor’s own site', () => expect(new URL(AUDIT_REPORT.url).hostname).toBe('oagkenya.go.ke'));
});

it('keeps two reports apart even when they share a name', () => {
  const page = (link: string, number: number) => ({ publisher: 'Central Bank of Kenya', title: 'Statistical Bulletin, June 2026', page: number, link: `${link}#page=${number}` });
  const groups = groupSources([page('https://a.example/1.pdf', 56), page('https://a.example/1.pdf', 12), page('https://a.example/1.pdf', 56), page('https://a.example/2.pdf', 56), null], 'en');
  expect(groups.map(({ name, pages }) => [name, pages.map(({ page }) => page)])).toEqual([
    ['Central Bank of Kenya, June 2026', [12, 56]], ['Central Bank of Kenya, June 2026', [56]]]);
});

describe('one loan', () => {
  const [japan, bonds, italy] = (LOANS.loans as unknown as NationalLoan[]).map(loanRow);
  it('keeps the interest a report gives, with its year and address', () => {
    expect(japan).toMatchObject({ kind: 'bilateral', left_kes: 150_540_000_000, interest_kes: 588_800_000, interest_year: '2025', interest_link: 'https://api.worldbank.org/v2/interest' });
  });
  it('never shows an estimate as money paid', () => expect(bonds).toMatchObject({ interest_kes: null, interest_year: null, interest_link: null }));
  it('opens the source at its page', () => expect(bonds.source).toEqual({ publisher: 'Central Bank of Kenya', link: 'https://www.centralbank.go.ke/bulletin.pdf#page=57', page: 57 }));
  it('leaves a missing balance missing', () => expect(italy).toMatchObject({ left_kes: null, source: { link: null, page: null } }));
  it('shows the lender without its label', () => {
    expect(lenderNameOf('Multilateral (World Bank-IDA)')).toEqual({ name: 'World Bank-IDA', bankOf: false });
    expect(lenderNameOf('Commercial banks (Italy)')).toEqual({ name: 'Italy', bankOf: true });
    expect(lenderNameOf('Domestic Treasury Bills (91-day, 182-day, 364-day)').name).toBe('Domestic Treasury Bills (91-day, 182-day, 364-day)');
  });
});

it('keeps a place for a year with no bonds, and leaves out years already past', () => {
  const years = bondYears(sample('s4-debt-bonds'));
  expect(years[0].year).toBe(2027);
  expect(years.find(({ year }) => year === 2045)).toEqual({ year: 2045, kes: 0 });
  expect(years.map(({ year }) => year)).toEqual(Array.from({ length: 21 }, (_, i) => 2027 + i));
});
