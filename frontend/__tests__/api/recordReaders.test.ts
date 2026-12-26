import { readFileSync } from 'fs';
import { join } from 'path';
import type { Finding } from '@/components/kit';
import * as audit from '@/lib/api/auditRecords';
import { apiClient } from '@/lib/api/axios';
import * as budget from '@/lib/api/budgetRecords';
import * as debt from '@/lib/api/debtRecords';
import * as fiscal from '@/lib/api/fiscalYears';
import { UnexpectedAnswer } from '@/lib/api/shape';

jest.mock('@/lib/api/axios', () => ({ apiClient: { get: jest.fn() } }));
const get = apiClient.get as jest.Mock;
const sample = (name: string) => JSON.parse(readFileSync(join(__dirname, '../fixtures/records', `${name}.json`), 'utf8'));
const answerWith = (data: unknown) => get.mockResolvedValue({ data });
beforeEach(() => get.mockReset());

const year = { year: '2025/26' };
const months = { year: '2026-27', part: 'first-3-months' } as const;
const ROUTES: [sample: string, url: string, read: () => Promise<unknown>][] = [
  ['s1-report-list', '/audit-reports', () => audit.getAuditReportList()],
  ['s2-findings-nairobi-2024-25', '/audit-records/findings?county=nairobi&year=2024%2F25', () => audit.getFindings({ county: 'nairobi', year: '2024/25' })],
  ['s2-findings-education-search', '/audit-records/findings?scope=national&group=education&q=enrolment', () => audit.getFindings({ scope: 'national', group: 'education', q: 'enrolment' })],
  ['s2-findings-unread-year', '/audit-records/findings?scope=national&year=2022%2F23', () => audit.getFindings({ scope: 'national', year: '2022/23' })],
  ['s2-counts-tana-river', '/audit-records/counts?county=tana-river', () => audit.getFindingCounts({ county: 'tana-river' })],
  ['s2-counts-all-counties-cut-to-3', '/audit-records/counts', () => audit.getFindingCounts()],
  ['s2-verdicts-tana-river', '/audit-records/verdicts?scope=county&county=tana-river', () => audit.getCountyVerdicts({ county: 'tana-river' })],
  ['s2-verdicts-national-cut-to-3-accounts', '/audit-records/verdicts?scope=national', () => audit.getNationalVerdicts()],
  ['s2-ministries-cut-to-3-groups', '/audit-records/ministries', () => audit.getMinistryGroups()],
  ['s2-ministry-education', '/audit-records/ministries/education', () => audit.getMinistryGroup('education')],
  ['s2-ministry-health', '/audit-records/ministries/health', () => audit.getMinistryGroup('health')],
  ['s2-daily-words', '/audit-records/daily-words', () => audit.getDailyWords()],
  ['s3-periods', '/budget-records/periods', () => budget.getBudgetPeriods()],
  ['s3-counties-2025-26-cut-to-3-counties', '/budget-records/counties?year=2025-26', () => budget.getCountiesBudget(year)],
  ['s3-counties-2026-27-first-3-months-cut-to-3-counties', '/budget-records/counties?year=2026-27&part=first-3-months', () => budget.getCountiesBudget(months)],
  ['s3-counties-2024-25-ages-together', '/budget-records/counties?year=2024-25', () => budget.getCountiesBudget({ year: '2024-25' })],
  ['s3-county-nairobi-2025-26', '/budget-records/counties/nairobi?year=2025-26', () => budget.getCountyBudget('nairobi', year)],
  ['s3-county-nandi-2025-26', '/budget-records/counties/nandi?year=2025-26', () => budget.getCountyBudget('nandi', year)],
  ['s3-county-with-blanks-2025-26', '/budget-records/counties/any?year=2025-26', () => budget.getCountyBudget('any', year)],
  ['s3-national-2024-25', '/budget-records/national?year=2024-25', () => budget.getNationalBudget({ year: '2024/25' })],
  ['s3-national-2025-26', '/budget-records/national?year=2025-26', () => budget.getNationalBudget(year)],
  ['s3-national-2026-27-first-3-months', '/budget-records/national?year=2026-27&part=first-3-months', () => budget.getNationalBudget(months)],
  ['s4-debt-records', '/debt/records', () => debt.getDebtOverview()],
  ['s4-debt-lenders', '/debt/records/lenders', () => debt.getDebtLenders()],
  ['s4-debt-payments', '/debt/records/payments', () => debt.getDebtPayments()],
  ['s4-debt-bonds', '/debt/records/bonds', () => debt.getDebtBonds()],
  ['s4-debt-history', '/debt/records/history', () => debt.getDebtHistory()],
  ['s4-fiscal-years', '/fiscal/years', () => fiscal.getFiscalYears()],
  ['s4-fiscal-2023-24', '/fiscal/years/2023-24', () => fiscal.getFiscalYear('2023/24')],
  ['s4-fiscal-2025-26', '/fiscal/years/2025-26', () => fiscal.getFiscalYear('2025-26')],
  ['s4-fiscal-2026-27', '/fiscal/years/2026-27', () => fiscal.getFiscalYear('2026-27')],
];

describe.each(ROUTES)('%s', (name, url, read) => {
  it('comes through exactly as sent, nulls included', async () => {
    answerWith(sample(name));
    expect(await read()).toEqual(sample(name));
    expect(get).toHaveBeenCalledWith(url);
  });

  it('fails when any part is missing', async () => {
    for (const part of Object.keys(sample(name))) {
      const cut = sample(name);
      delete cut[part];
      answerWith(cut);
      await expect(read()).rejects.toThrow(UnexpectedAnswer);
    }
  });

  it.each([['a web page', '<!doctype html>'], ['nothing', null], ['a list', []], ['an error', { detail: 'Not found' }]])('fails when the answer is %s', async (_, answer) => {
    answerWith(answer);
    await expect(read()).rejects.toThrow(UnexpectedAnswer);
  });
});

it('keeps an unread year null with its reason, and does not turn it into 0', async () => {
  answerWith(sample('s2-findings-unread-year'));
  expect(await audit.getFindings()).toMatchObject({ total: null, counts: null, pages: null, absent_reason: 'no_findings_read_for_this_year' });
});

it('keeps a county’s missing bills null, and a real nil as 0', async () => {
  answerWith(sample('s3-county-nandi-2025-26'));
  const nandi = await budget.getCountyBudget('nandi', year);
  expect(nandi.unpaid_bills.total_kes).toBeNull();
  expect(nandi.unpaid_bills.absent_reason).toMatch(/did not report/);
  answerWith({ ...sample('s3-county-nandi-2025-26'), unpaid_bills: { ...sample('s3-county-nandi-2025-26').unpaid_bills, total_kes: 0 } });
  expect((await budget.getCountyBudget('nandi', year)).unpaid_bills.total_kes).toBe(0);
});

it.each([
  ['a missing total with no reason', (answer: any) => { answer.absent_reason = null; }, 's2-findings-unread-year'],
  ['a count sent as text', (answer: any) => { answer.counts.serious = '10'; }, 's2-findings-nairobi-2024-25'],
  ['a level we have no word for', (answer: any) => { answer.findings[0].level = 'critical'; }, 's2-findings-nairobi-2024-25'],
  ['a finding with no words', (answer: any) => { answer.findings[0].text = null; }, 's2-findings-nairobi-2024-25'],
])('fails on %s', async (_, spoil, name) => {
  const answer = sample(name);
  spoil(answer);
  answerWith(answer);
  await expect(audit.getFindings()).rejects.toThrow(UnexpectedAnswer);
});

it('says which part was wrong, but not what was in it', async () => {
  const answer = sample('s4-debt-records');
  answer.total.amount_kes = 'a private thing';
  answerWith(answer);
  await expect(debt.getDebtOverview()).rejects.toThrow('Unexpected answer: /debt/records.total.amount_kes is not a number');
});

describe('every finding for one place and year', () => {
  const one = sample('s2-findings-nairobi-2024-25').findings[0];
  const nairobi = { scope: 'county', county: 'nairobi', year: '2024/25' } as const;
  let open = 0;
  let most = 0;
  /** A server with `total` findings, fifty to a page, that answers later pages sooner. */
  const serve = (total: number, change: (page: number, answer: any) => unknown = (_, answer) => answer) => {
    open = most = 0;
    get.mockImplementation(async (url: string, config?: { signal?: AbortSignal }) => {
      const asked = new URLSearchParams(url.split('?')[1]);
      const page = Number(asked.get('page'));
      expect(asked.get('limit')).toBe('50');
      most = Math.max(most, ++open);
      try {
        await new Promise((done, fail) => {
          const timer = setTimeout(done, 20 - page);
          config?.signal?.addEventListener('abort', () => { clearTimeout(timer); fail(new Error('stopped')); });
        });
        const findings = Array.from({ length: Math.max(0, Math.min(50, total - (page - 1) * 50)) }, (_, i) => ({ ...one, key: `oag:x:p1:${(page - 1) * 50 + i}` }));
        return { data: change(page, { ...sample('s2-findings-nairobi-2024-25'), page, limit: 50, total, pages: Math.ceil(total / 50), findings }) };
      } finally { open -= 1; }
    });
  };

  it('reads all 272 in order, with never more than three requests open', async () => {
    serve(272);
    const all = await audit.getEveryFinding(nairobi);
    // The parts of the kit take these findings as they are.
    const forTheList: Finding[] = all.findings;
    expect(forTheList.map(item => item.key)).toEqual(Array.from({ length: 272 }, (_, i) => `oag:x:p1:${i}`));
    expect(all).toMatchObject({ total: 272, absent_reason: null });
    expect(get).toHaveBeenCalledTimes(6);
    expect(most).toBe(3);
  });

  it.each([[0, 1], [50, 1], [51, 2]])('%i findings take %i requests', async (total, requests) => {
    serve(total);
    expect((await audit.getEveryFinding(nairobi)).findings).toHaveLength(total);
    expect(get).toHaveBeenCalledTimes(requests);
  });

  it('gives the reason, not an empty list with a 0, when the year was not read', async () => {
    answerWith(sample('s2-findings-unread-year'));
    expect(await audit.getEveryFinding({ scope: 'national', group: 'health', year: '2022/23' }))
      .toEqual({ findings: [], total: null, counts: null, absent_reason: 'no_findings_read_for_this_year' });
    expect(get).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['one page fails', (page: number, answer: unknown) => { if (page === 4) throw new Error('502'); return answer; }],
    ['the total changes between pages', (page: number, answer: any) => page === 3 ? { ...answer, total: 271 } : answer],
    ['a page repeats findings', (page: number, answer: any) => page === 2 ? { ...answer, findings: answer.findings.map(() => one) } : answer],
    ['a page is short', (page: number, answer: any) => page === 2 ? { ...answer, findings: answer.findings.slice(1) } : answer],
  ])('fails as a whole when %s', async (_, change) => {
    serve(272, change);
    await expect(audit.getEveryFinding(nairobi)).rejects.toThrow();
  });

  it('stops asking when the reader leaves', async () => {
    serve(272);
    const leave = new AbortController();
    const reading = audit.getEveryFinding(nairobi, leave.signal);
    leave.abort();
    await expect(reading).rejects.toThrow('stopped');
    expect(get).toHaveBeenCalledTimes(1);
  });
});
