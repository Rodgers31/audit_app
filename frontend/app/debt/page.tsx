import { cache } from 'react';
import type { Metadata } from 'next';
import { connection } from 'next/server';
import { hashKey, HydrationBoundary } from '@tanstack/react-query';
import type { DebtOverview } from '@/lib/api/debtRecords';
import { YearsProvider } from '@/components/YearsProvider';
import { debtPageQueries } from '@/lib/debt/pageQueries';
import { fromSnapshot, pageSnapshot, withoutPeriods, yearsIn } from '@/lib/fiscal/pageSnapshot';
import { amountInWords, fullDate, shareAmount } from '@/lib/fiscal/say';
import { DEBT_PAGE } from '@/lib/i18n/messages/debtPage';
import { fillWord } from '@/lib/i18n/words';
import { prefetchRecords } from '@/lib/react-query/recordsQuery';
import { budgetRecordQueries } from '@/lib/react-query/useBudgetRecords';
import { debtRecordQueries } from '@/lib/react-query/useDebtRecords';
import { TYPED_YEARS, yearsFrom } from '@/lib/years';
import DebtPageClient from './DebtPageClient';

/** Five answers at once is the most our server takes from one page, so the rest wait for the first five. */
const snapshot = cache(() => pageSnapshot('debt-page', async client => {
  await prefetchRecords(client, Object.values(debtRecordQueries).map(query => query()), 4000);
  const periods = budgetRecordQueries.periods();
  // The unpaid bills are asked for along with the list of periods, which says their year,
  // and again only if that is not the year we knew.
  const known = debtPageQueries.unpaid(TYPED_YEARS);
  await prefetchRecords(client, [debtPageQueries.loans(), periods, known], 4000);
  const newest = debtPageQueries.unpaid(yearsFrom(client.getQueryData(periods.queryKey)));
  if (hashKey(newest.queryKey) === hashKey(known.queryKey)) return;
  client.removeQueries({ queryKey: known.queryKey, exact: true });
  await prefetchRecords(client, [newest], 4000);
}, client => client.getQueryData(debtRecordQueries.overview().queryKey) !== undefined));

export async function generateMetadata(): Promise<Metadata> {
  await connection();
  const debt = fromSnapshot<DebtOverview>(await snapshot(), debtRecordQueries.overview().queryKey);
  const title = fillWord(DEBT_PAGE.browserTitle, 'en');
  const description = `${debt ? fillWord(DEBT_PAGE.line, 'en', {
    total: amountInWords(debt.total.amount_kes, 'en')!, date: fullDate(debt.total.as_of, 'en'), share: shareAmount(debt.share.per_person_kes),
  }) : fillWord(DEBT_PAGE.lineNone, 'en')} See who is owed, what the law allows, and when old bonds must be paid back.`;
  return {
    title, description,
    openGraph: { title, description, url: '/debt', siteName: 'AuditGava', locale: 'en_KE', type: 'website', images: ['/og-image.png'] },
    twitter: { card: 'summary_large_image', title, description, images: ['/og-image.png'] },
  };
}

export default async function DebtPage() {
  // Rendered on request: a build with no server to ask must not publish an empty page for an hour.
  await connection();
  const state = await snapshot();
  return <HydrationBoundary state={withoutPeriods(state)}><YearsProvider years={yearsIn(state)}><DebtPageClient /></YearsProvider></HydrationBoundary>;
}
