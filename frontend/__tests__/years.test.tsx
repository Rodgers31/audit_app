import { render, screen } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { periodFor, figuresQueries } from '@/app/transparency/moneyView';
import { viewFrom, viewQuery } from '@/app/counties/[id]/countyView';
import { yearsAsked } from '@/app/counties/[id]/countyQueries';
import { Ministries, promiseTone } from '@/components/budget/Ministries';
import { YearsProvider } from '@/components/YearsProvider';
import { getBudgetPeriods, type BudgetPeriods, type NationalBudget } from '@/lib/api/budgetRecords';
import { ministryReport } from '@/lib/fiscal/budgetYear';
import { LangProvider } from '@/lib/i18n/LangProvider';
import { apiClient } from '@/lib/api/axios';
import { budgetRecordQueries } from '@/lib/react-query/useBudgetRecords';
import { auditYears, periodOf, sharedSpendingYear, TYPED_YEARS, yearsFrom, yearsInWords } from '@/lib/years';
import { oldProblems } from '@/data/pages/issues';
import { sample } from '@/test/moneyPages';

jest.mock('@/lib/api/axios', () => ({ apiClient: { get: jest.fn() } }));
const get = apiClient.get as jest.Mock;
const periods = sample('s3-periods') as BudgetPeriods;
const sent = { county_spending: '2026-27', national_spending: '2026-27', plan: '2027-28', county_audit: '2025/26', national_audit: '2025/26' };
const withPart = (part: 'first-6-months' | 'first-9-months') => ({
  ...periods, counties: periods.counties.map(period => period.part ? { ...period, part } : period), national: periods.national.map(period => period.part ? { ...period, part } : period),
}) as BudgetPeriods;

describe('the years the server sends', () => {
  it('are used as they are', () => expect(yearsFrom({ ...periods, years: sent })).toEqual(sent));
  it.each([
    ['no answer', undefined], ['an older server', periods], ['null', { ...periods, years: null }], ['a list', { ...periods, years: [] }], ['text', { ...periods, years: '2026-27' }],
    ['nulls', { ...periods, years: { county_spending: null, plan: null } }], ['another shape', { ...periods, years: { county_spending: '2026/27', county_audit: '2025-26', plan: 2027, national_audit: 'soon', national_spending: '' } }],
  ])('%s: the typed ones', (_, answer) => expect(yearsFrom(answer as BudgetPeriods | undefined)).toEqual(TYPED_YEARS));
  it('one that can’t be read doesn’t lose the others, or the list of periods', async () => {
    get.mockResolvedValue({ data: { ...periods, years: { ...sent, plan: {} } } });
    expect(yearsFrom(await getBudgetPeriods())).toEqual({ ...sent, plan: TYPED_YEARS.plan });
  });
  it.each([null, '2026-05'])('a report published on %s keeps the list of periods', async published_on => {
    get.mockResolvedValue({ data: { ...periods, years: sent, counties: periods.counties.map(period => ({ ...period, published_on })), national: periods.national.map(period => ({ ...period, published_on })) } });
    expect(yearsFrom(await getBudgetPeriods())).toEqual(sent);
  });
  it('a sum of two reports is for the last year both have', () => {
    expect(sharedSpendingYear({ ...TYPED_YEARS, county_spending: '2026-27' })).toBe('2025-26');
    expect(sharedSpendingYear({ ...TYPED_YEARS, national_spending: '2026-27' })).toBe('2025-26');
    expect(sharedSpendingYear({ ...TYPED_YEARS, ...sent })).toBe('2026-27');
  });
  it('counts the audits we hold, in words', () => {
    expect(auditYears('2024/25')).toEqual(['2020/21', '2021/22', '2022/23', '2023/24', '2024/25']);
    expect([yearsInWords('2024/25', 'en'), yearsInWords('2024/25', 'sw'), yearsInWords('2025/26', 'en'), yearsInWords('2025/26', 'sw')]).toEqual(['five', 'mitano', 'six', 'sita']);
  });
});

describe('a part of a year', () => {
  it.each(['first-6-months', 'first-9-months'] as const)('%s is asked for on both pages', part => {
    expect(periodFor(withPart(part), '2026-27')).toEqual({ year: '2026-27', part });
    expect(ministryReport('2026-27', withPart(part))).toEqual({ year: '2026-27', part });
  });
  it('the whole year comes before any part, and a later part before an earlier one, whatever the order', () => {
    const [full, , three] = periods.counties;
    const six = { ...three, part: 'first-6-months', covers_to: '2026-12-31' } as typeof three;
    expect(periodOf([three, six], '2026-27')).toEqual({ year: '2026-27', part: 'first-6-months' });
    expect(periodOf([six, three], '2026-27')).toEqual({ year: '2026-27', part: 'first-6-months' });
    expect(periodOf([six, { ...full, year: '2026-27' }], '2026-27')).toEqual({ year: '2026-27' });
    expect(periodOf([six], '2019-20')).toBeNull();
  });
  it('a year we don’t hold opens the newest full year, and so does a list that didn’t come', () => {
    expect(periodFor({ ...periods, default_county_year: '2026-27' }, '2019-20')).toEqual({ year: '2026-27' });
    expect(periodFor(undefined, '2019-20')).toEqual({ year: TYPED_YEARS.county_spending });
  });
  it('is read by the server and the browser under one key', () => {
    const client = new QueryClient();
    client.setQueryData(budgetRecordQueries.periods().queryKey, withPart('first-6-months') as never);
    expect(figuresQueries(client, '2026-27')[0].queryKey).toEqual(['budget', 'records', 'counties', '2026-27', 'first-6-months']);
  });
  it('a promise is held to the share of the year gone by', () => {
    expect([14.9, 15, 22.9, 23].map(done => promiseTone(done, 3))).toEqual(['red', 'amber', 'amber', 'green']);
    expect([29.9, 30, 45.9, 46].map(done => promiseTone(done, 6))).toEqual(['red', 'amber', 'amber', 'green']);
    expect([44.9, 45, 68.9, 69].map(done => promiseTone(done, 9))).toEqual(['red', 'amber', 'amber', 'green']);
    expect([59.9, 60, 91.9, 92].map(done => promiseTone(done))).toEqual(['red', 'amber', 'amber', 'green']);
  });

  const three = sample('s3-national-2026-27-first-3-months') as NationalBudget;
  const show = (part: 'first-3-months' | 'first-6-months' | 'first-9-months', lang: 'en' | 'sw', months: string) => {
    localStorage.setItem('auditgava-lang', lang);
    const budget = JSON.parse(JSON.stringify(three).replaceAll('first-3-months', part)) as NationalBudget;
    const chosen = budget.groups.find(group => group.id === 'energy-roads-ict')!;
    // The sample has no dash, so one promise is given the server's words for one.
    Object.assign(chosen.promises[0], { delivered: null, delivered_pct: null, delivered_absent_reason: `The report prints a dash: nothing was reported for these ${months} months.` });
    return render(<LangProvider><YearsProvider years={{ ...TYPED_YEARS, national_audit: '2025/26' }}><Ministries budget={budget} year='2026/27' chosen={chosen.id} onChoose={() => {}} /></YearsProvider></LangProvider>);
  };
  afterEach(() => localStorage.clear());
  it.each([
    ['first-3-months', 'en', 'three', '2026/27, first 3 months', 'The line marks a quarter of the year.', 'nothing was reported for these three months.', '25%'],
    ['first-6-months', 'en', 'six', '2026/27, first 6 months', 'The line marks half of the year.', 'nothing was reported for these six months.', '50%'],
    ['first-9-months', 'en', 'nine', '2026/27, first 9 months', 'The line marks three quarters of the year.', 'nothing was reported for these nine months.', '75%'],
    ['first-3-months', 'sw', 'three', '2026/27, miezi 3 ya kwanza', 'Mstari unaonyesha robo ya mwaka.', 'hakuna kilichoripotiwa kwa miezi hii mitatu.', '25%'],
    ['first-6-months', 'sw', 'six', '2026/27, miezi 6 ya kwanza', 'Mstari unaonyesha nusu ya mwaka.', 'hakuna kilichoripotiwa kwa miezi hii sita.', '50%'],
    ['first-9-months', 'sw', 'nine', '2026/27, miezi 9 ya kwanza', 'Mstari unaonyesha robo tatu za mwaka.', 'hakuna kilichoripotiwa kwa miezi hii tisa.', '75%'],
  ] as const)('%s in %s says how much of the year it is', (part, lang, months, label, line, dash, left) => {
    const { container } = show(part, lang, months);
    expect(container).toHaveTextContent(label);
    expect(screen.getByText(line)).toBeInTheDocument();
    expect(container).toHaveTextContent(dash);
    const marks = Array.from(container.querySelectorAll('s'));
    expect(marks.length).toBeGreaterThan(0);
    expect(marks.every(mark => mark.style.left === left)).toBe(true);
  });
  it('names the newest national audit, beside a finding that keeps its own year', () => {
    const { container } = show('first-6-months', 'en', 'six');
    expect(container).toHaveTextContent('The newest audit is for 2025/26.');
    expect(container).toHaveTextContent(/Auditor-General, p\. \d+.*2024\/25/);
  });
});

describe('once a newer audit is out', () => {
  it('a county opens on it, an older one stays in the address, and all of them are asked for', () => {
    const address = (text: string) => viewFrom(new URLSearchParams(text), 'nairobi', '2025/26').year;
    expect([address(''), address('year=2024-25'), address('year=all'), address('year=2030-31')]).toEqual(['2025/26', '2024/25', 'all', '2025/26']);
    expect(viewQuery({ tab: 'auditor', year: '2025/26' }, '2025/26')).toBe('?tab=auditor');
    expect(viewQuery({ tab: 'auditor', year: '2024/25' }, '2025/26')).toBe('?tab=auditor&year=2024-25');
    expect(yearsAsked('all', '2025/26')).toHaveLength(6);
  });
  it('what was matched by hand in one report is not said of another', () => {
    const issues = [{ title: 'Budgetary Control and Performance', raised_again: false, plain: null }];
    expect(oldProblems('1066', issues, 'en')[0].again).toBe(true);
    expect(oldProblems('1066', issues, 'en', '2025/26')[0].again).toBe(false);
  });
});
