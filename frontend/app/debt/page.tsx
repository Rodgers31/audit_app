import { cache } from 'react';
import type { Metadata } from 'next';
import { connection } from 'next/server';
import { HydrationBoundary } from '@tanstack/react-query';
import type { DebtOverview } from '@/lib/api/debtRecords';
import { debtPageQueries } from '@/lib/debt/pageQueries';
import { fromSnapshot, pageSnapshot } from '@/lib/fiscal/pageSnapshot';
import { amountInWords, fullDate, shareAmount } from '@/lib/fiscal/say';
import { DEBT_PAGE } from '@/lib/i18n/messages/debtPage';
import { fillWord } from '@/lib/i18n/words';
import { prefetchRecords } from '@/lib/react-query/recordsQuery';
import { debtRecordQueries } from '@/lib/react-query/useDebtRecords';
import DebtPageClient from './DebtPageClient';

/** Five answers at once is the most our server takes from one page, so the last two wait for the first five. */
const snapshot = cache(() => pageSnapshot('debt-page', async client => {
  await prefetchRecords(client, Object.values(debtRecordQueries).map(query => query()), 4000);
  await prefetchRecords(client, [debtPageQueries.loans(), debtPageQueries.unpaid()], 4000);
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
  return <HydrationBoundary state={await snapshot()}><DebtPageClient /></HydrationBoundary>;
}
