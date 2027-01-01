import { AdminPage, TodaysPage } from '@/components/admin/kit';
import UsersPage from '@/app/admin/users/page';

export default function Page() {
  return <AdminPage at='/admin/settings/people'><TodaysPage><UsersPage /></TodaysPage></AdminPage>;
}
