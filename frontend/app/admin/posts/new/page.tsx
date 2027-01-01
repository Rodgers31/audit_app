import { AdminPage, TodaysPage } from '@/components/admin/kit';
import NewPostPage from '@/app/admin/social/new/page';

export default function Page() {
  return <AdminPage at='/admin/posts/new'><TodaysPage><NewPostPage /></TodaysPage></AdminPage>;
}
