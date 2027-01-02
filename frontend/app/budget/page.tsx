import { cache } from 'react';
import type { Metadata } from 'next';
import { HydrationBoundary, type QueryClient } from '@tanstack/react-query';
import { YearsProvider } from '@/components/YearsProvider';
import type { BudgetPeriods } from '@/lib/api/budgetRecords';
import type { FiscalYear, FiscalYears } from '@/lib/api/fiscalYears';
import { askedYear, ministryReport, yearToShow } from '@/lib/fiscal/budgetYear';
import { fromSnapshot, pageSnapshot, yearsIn } from '@/lib/fiscal/pageSnapshot';
import { amountInWords } from '@/lib/fiscal/say';
import { BUDGET_PAGE } from '@/lib/i18n/messages/budgetPage';
import { fillWord } from '@/lib/i18n/words';
import { prefetchRecords } from '@/lib/react-query/recordsQuery';
import { budgetRecordQueries } from '@/lib/react-query/useBudgetRecords';
import { fiscalYearQueries } from '@/lib/react-query/useFiscalYears';
import BudgetPageClient from './BudgetPageClient';

type Props = { searchParams?: Promise<Record<string, string | string[] | undefined>> };

/** The two lists say which year to read, and which report holds its ministries. Then both are read together. */
async function read(client: QueryClient, asked: string | null) {
  await prefetchRecords(client, [fiscalYearQueries.list(), budgetRecordQueries.periods()], 4000);
  const year = yearToShow(asked, client.getQueryData<FiscalYears>(fiscalYearQueries.list().queryKey));
  if (!year) return;
  const periods = client.getQueryData<BudgetPeriods>(budgetRecordQueries.periods().queryKey);
  const report = periods && ministryReport(year, periods);
  await prefetchRecords(client, [fiscalYearQueries.year(year), ...(report ? [budgetRecordQueries.national(report)] : [])], 4000);
}

const snapshotFor = cache((asked: string | null) => pageSnapshot(`budget-page-${asked ?? 'newest'}`, client => read(client, asked), client => {
  const year = yearToShow(asked, client.getQueryData<FiscalYears>(fiscalYearQueries.list().queryKey));
  return !!year && client.getQueryData(fiscalYearQueries.year(year).queryKey) !== undefined;
}));

const askedIn = async (searchParams: Props['searchParams']) => askedYear((await searchParams)?.year);

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const asked = await askedIn(searchParams);
  const snapshot = await snapshotFor(asked);
  const path = yearToShow(asked, fromSnapshot<FiscalYears>(snapshot, fiscalYearQueries.list().queryKey));
  const year = path ? fromSnapshot<FiscalYear>(snapshot, fiscalYearQueries.year(path).queryKey) : undefined;
  const say = (words: keyof typeof BUDGET_PAGE, values?: Record<string, string>) => fillWord(BUDGET_PAGE[words], 'en', values);
  const plan = year?.status === 'planned';
  const title = year ? say('browserTitle', { title: say(plan ? 'titlePlan' : 'titleDone'), year: year.year }) : say('titlePlan');
  const line = year ? `${say(plan ? 'linePlan' : 'lineDone', { amount: amountInWords(year.spending.amount_kes, 'en')!, year: year.year })} ` : '';
  const description = `${line}See where the money comes from, what ministries do with it, and what the auditor questioned.`;
  const url = asked && path === asked ? `/budget?year=${path}` : '/budget';
  return {
    title, description,
    openGraph: { title, description, url, siteName: 'AuditGava', locale: 'en_KE', type: 'website', images: ['/og-image.png'] },
    twitter: { card: 'summary_large_image', title, description, images: ['/og-image.png'] },
  };
}

export default async function BudgetPage({ searchParams }: Props) {
  const state = await snapshotFor(await askedIn(searchParams));
  return (
    <HydrationBoundary state={state}>
      <YearsProvider years={yearsIn(state)}><BudgetPageClient /></YearsProvider>
    </HydrationBoundary>
  );
}
