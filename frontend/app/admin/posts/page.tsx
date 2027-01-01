import { AdminPage, TodaysPage } from '@/components/admin/kit';
import { ButtonLink } from '@/components/kit';
import SocialPage from '@/app/admin/social/page';

export default function Page() {
  return (
    <AdminPage at='/admin/posts' actions={<ButtonLink kind='main' href='/admin/posts/new'>Write a post</ButtonLink>}>
      <TodaysPage><SocialPage /></TodaysPage>
    </AdminPage>
  );
}
