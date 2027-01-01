import { AdminPage, TodaysPage } from '@/components/admin/kit';
import EditPostPage from '@/app/admin/social/[postId]/page';

export default function Page() {
  return <AdminPage at='/admin/posts/[postId]'><TodaysPage><EditPostPage /></TodaysPage></AdminPage>;
}
