import { AdminPage, TodaysPage } from '@/components/admin/kit';
import MediaPage from '@/app/admin/social/media/page';

export default function Page() {
  return <AdminPage at='/admin/posts/pictures'><TodaysPage><MediaPage /></TodaysPage></AdminPage>;
}
