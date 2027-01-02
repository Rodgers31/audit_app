/** The newest date from each publisher, out of answers the other pages already use. */
import { countiesQueries } from '@/app/counties/countiesQueries';
import type { AuditReportList } from '@/lib/api/auditRecords';
import type { BudgetPeriods } from '@/lib/api/budgetRecords';
import type { DebtOverview } from '@/lib/api/debtRecords';
import type { FiscalYear } from '@/lib/api/fiscalYears';
import { getFiscalYear, getFiscalYears } from '@/lib/api/fiscalYears';
import { debtPageQueries, type Loans } from '@/lib/debt/pageQueries';
import { recordQuery } from '@/lib/react-query/recordsQuery';
import { auditRecordQueries } from '@/lib/react-query/useAuditRecords';
import { budgetRecordQueries } from '@/lib/react-query/useBudgetRecords';
import { debtRecordQueries } from '@/lib/react-query/useDebtRecords';
import type { Years } from '@/lib/years';

/** Prices for the newest budget year, which carries the newest month. */
async function readPrices(signal?: AbortSignal) {
  const { years } = await getFiscalYears(signal);
  const [newest] = [...years].sort((a, b) => b.path.localeCompare(a.path));
  if (!newest) throw new Error('The list of budget years came back empty');
  return (await getFiscalYear(newest.path, signal)).prices;
}

export const sourceQueries = {
  periods: () => budgetRecordQueries.periods(),
  reports: () => auditRecordQueries.reports(),
  debt: () => debtRecordQueries.overview(),
  loans: () => debtPageQueries.loans(),
  prices: () => recordQuery(['sources', 'prices'], readPrices),
};

/** The three answers in the file the Counties page saves too. */
export const downloadQueries = (years: Years) => [countiesQueries.budget(years), countiesQueries.verdicts(), countiesQueries.counts()] as const;

/** `null` when the answer holds no such date. It is never guessed. */
export interface Newest { date: string; months?: number; href: string | null }

const later = <T,>(items: readonly T[], date: (item: T) => string | null | undefined) =>
  items.reduce<T | null>((best, item) => (date(item) ?? '') > ((best && date(best)) ?? '') ? item : best, null);

export function newestBudget(periods: BudgetPeriods): Newest | null {
  const period = later([...periods.counties, ...periods.national], item => item.covers_to);
  if (!period) return null;
  const [from, to] = [period.covers_from, period.covers_to].map(day => day.split('-').map(Number));
  return { date: period.covers_to, months: (to[0] - from[0]) * 12 + to[1] - from[1] + 1, href: period.url };
}

export function newestAudit({ reports, site }: AuditReportList): Newest | null {
  const report = later(reports, item => item.year);
  return report && { date: report.year, href: report.url ?? site };
}

const fromTotal = ({ as_of, link }: { as_of: string | null; link: string }): Newest | null => as_of ? { date: as_of, href: link } : null;
export const newestTreasury = (debt: DebtOverview) => fromTotal(debt.total.source);
export function newestCentralBank(debt: DebtOverview): Newest | null {
  const source = later(debt.other_totals.flatMap(({ source }) => source?.publisher === 'Central Bank of Kenya' ? [source] : []), item => item.as_of);
  return source && fromTotal(source);
}

export const newestPrices = (prices: FiscalYear['prices']): Newest | null =>
  prices.source.publisher === 'Kenya National Bureau of Statistics' ? { date: prices.to_month, href: prices.source.link } : null;

export function newestWorldBank({ loans }: Loans): Newest | null {
  const loan = later(loans.filter(({ source }) => source.publisher === 'World Bank'), item => item.as_of);
  // The bank's own address in the answer is a data feed, so the name opens its page for Kenya.
  return loan?.as_of ? { date: loan.as_of, href: null } : null;
}
