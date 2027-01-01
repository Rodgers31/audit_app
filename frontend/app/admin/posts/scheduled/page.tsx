import { AdminPage, TodaysPage } from '@/components/admin/kit';
import StudioPage from '@/app/admin/social/studio/page';

export default function Page() {
  return <AdminPage at='/admin/posts/scheduled'><TodaysPage><StudioPage /></TodaysPage></AdminPage>;
}
