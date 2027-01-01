'use client';

import { notFound, useParams } from 'next/navigation';
import { AdminPage, BeingBuilt, LoadingShape, NoServer } from '@/components/admin/kit';
import { Box } from '@/components/kit';
import { nightDate, useNight } from '@/lib/admin/nights';

export default function Page() {
  const { night } = useParams<{ night: string }>();
  const { data, error, isFetching, refetch } = useNight(night);
  const status = (error as { response?: { status?: number } } | null)?.response?.status;
  if (status === 404 || status === 422) notFound();
  return (
    <AdminPage at='/admin/data/nights/[night]' title={data ? `The night of ${nightDate(data.due_at)}` : error ? 'One night' : null}>
      {data ? <BeingBuilt /> : (
        <Box caption='This page'>
          {error ? <NoServer unknown='how that night went' onRetry={() => void refetch()} retrying={isFetching} /> : <LoadingShape />}
        </Box>
      )}
    </AdminPage>
  );
}
