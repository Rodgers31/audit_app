import { HydrationBoundary, QueryClient, dehydrate } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ministryGroup } from '@/data/pages/ministries';
import type { MinistryGroup } from '@/lib/api/auditRecords';
import { prefetchRecords } from '@/lib/react-query/recordsQuery';
import { auditRecordQueries } from '@/lib/react-query/useAuditRecords';
import MinistryGroupPage from './MinistryGroupPage';
import { chosenAccount } from './accounts';

type RouteProps = { params: Promise<{ group: string }>; searchParams: Promise<{ office?: string | string[] }> };

export async function generateMetadata({ params }: RouteProps): Promise<Metadata> {
  const group = ministryGroup((await params).group);
  if (!group) return {};
  const title = `What the auditor found in ${group.name.en}`;
  const description = `${group.about.en} The Auditor-General’s findings for each office, the problems still not fixed, and the page of the report they come from.`;
  return {
    title, description,
    alternates: { canonical: `/audits/ministries/${group.slug}` },
    openGraph: { title, description, url: `/audits/ministries/${group.slug}`, images: ['/og-image.png'] },
  };
}

export default async function Page({ params, searchParams }: RouteProps) {
  const { group } = await params;
  if (!ministryGroup(group)) notFound();
  const asked = (await searchParams).office;
  const client = new QueryClient();
  await prefetchRecords(client, [auditRecordQueries.ministry(group)]);
  const answer = client.getQueryData<MinistryGroup>(auditRecordQueries.ministry(group).queryKey);
  const account = answer && chosenAccount(answer, typeof asked === 'string' ? asked : null);
  if (answer && account) {
    await prefetchRecords(client, [auditRecordQueries.everyFinding({ scope: 'national', group, office: account.id, year: answer.year })]);
  }
  return <HydrationBoundary state={dehydrate(client)}><MinistryGroupPage slug={group} /></HydrationBoundary>;
}
