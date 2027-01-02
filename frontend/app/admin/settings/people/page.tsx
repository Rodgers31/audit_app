import { Suspense } from 'react';
import { AdminPage, LoadingShape } from '@/components/admin/kit';
import People from '@/components/admin/people/People';
import { Box } from '@/components/kit';

export default function Page() {
  return <AdminPage at='/admin/settings/people'><Suspense fallback={<Box caption='People'><LoadingShape /></Box>}><People /></Suspense></AdminPage>;
}
