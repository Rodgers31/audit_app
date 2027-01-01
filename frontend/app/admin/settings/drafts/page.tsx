import { Suspense } from 'react';
import { AdminPage } from '@/components/admin/kit';
import DraftsPage from './DraftsPage';

export default function Page() {
  return <AdminPage at='/admin/settings/drafts'><Suspense><DraftsPage /></Suspense></AdminPage>;
}
