import { getAuditFindings } from '@/lib/api/audits';
import { getPublicMinistry } from '@/lib/api/ministries';
import { isAxiosError } from 'axios';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import MinistryAuditHistory from './MinistryAuditHistory';

const PAGE_SIZE = 20;
const readMinistry = cache(async (id: number) => {
  try {
    const ministry = await getPublicMinistry(id, AbortSignal.timeout(4000));
    return ministry ? { state: 'ready' as const, ministry } : { state: 'missing' as const };
  } catch (error) {
    return {
      state: isAxiosError(error) && error.response?.status === 404 ? 'missing' as const : 'unavailable' as const,
    };
  }
});

type RouteProps = {
  params: Promise<{ ministryId: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
};

function ministryId(value: string) {
  const id = /^[1-9][0-9]{0,9}$/.test(value) ? Number(value) : 0;
  if (!id || id > 2_147_483_647) notFound();
  return id;
}

export async function generateMetadata({ params }: RouteProps): Promise<Metadata> {
  const result = await readMinistry(ministryId((await params).ministryId));
  return { title: result.state === 'ready' ? `${result.ministry.canonical_name} audit findings` : 'Ministry audit findings' };
}

export default async function MinistryAuditPage({ params, searchParams }: RouteProps) {
  const id = ministryId((await params).ministryId);
  const result = await readMinistry(id);
  if (result.state === 'missing') notFound();
  if (result.state !== 'ready') return <MinistryAuditHistory id={id} />;

  const rawPage = (await searchParams).page;
  const page = typeof rawPage === 'string' && /^[1-9][0-9]{0,2}$/.test(rawPage) ? Number(rawPage) : 1;
  let findings = null;
  try {
    const response = await getAuditFindings({ ministry_id: id, page, limit: PAGE_SIZE }, AbortSignal.timeout(4000));
    if (response.ministry_id === id && response.page === page && response.limit === PAGE_SIZE
        && Number.isInteger(response.total) && response.total >= 0 && Array.isArray(response.items)
        && response.items.every(item => item.entity_id === id)) {
      findings = response;
    }
  } catch {
    // The named ministry remains visible when its evidence cannot be loaded.
  }

  return <MinistryAuditHistory id={id} name={result.ministry.canonical_name} findings={findings} />;
}
