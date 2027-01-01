import { Suspense } from 'react';
import { AdminPage } from '@/components/admin/kit';
import { ButtonLink } from '@/components/kit';
import ScheduledPage from './ScheduledPage';

export default function Page() {
  return <AdminPage at='/admin/posts/scheduled' actions={<ButtonLink kind='main' href='/admin/posts/new'>Write a post</ButtonLink>}><Suspense><ScheduledPage /></Suspense></AdminPage>;
}
