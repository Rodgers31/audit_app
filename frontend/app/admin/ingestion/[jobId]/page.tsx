'use client';

import { useParams, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { AdminPage, LoadingShape, NoServer } from '@/components/admin/kit';
import { Box } from '@/components/kit';
import { isSource, statusOf, useRecordPlace } from '@/lib/admin/sources';

/** An old link to one read. It opens the night that read it, or its source when no night did. */
export default function Page() {
  const { jobId } = useParams<{ jobId: string }>();
  const router = useRouter();
  const { data, error, isFetching, refetch } = useRecordPlace(jobId);
  const gone = !/^[1-9]\d{0,9}$/.test(jobId) || statusOf(error) === 404 || statusOf(error) === 422;
  const to = gone ? '/admin/data' : !data ? null : data.night ? `/admin/data/nights/${data.night}`
    : data.source && isSource(data.source) ? `/admin/data/sources/${data.source}` : '/admin/data';
  useEffect(() => { if (to) router.replace(to); }, [router, to]);
  return (
    <AdminPage at='/admin/data'>
      <Box caption='This page'>
        {error && !to ? <NoServer unknown='which night this was' onRetry={() => void refetch()} retrying={isFetching} /> : <LoadingShape />}
      </Box>
    </AdminPage>
  );
}
