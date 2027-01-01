import { AdminPage, TodaysPage } from '@/components/admin/kit';
import AccountsPage from '@/app/admin/social/accounts/page';

export default function Page() {
  return <AdminPage at='/admin/settings'><TodaysPage><AccountsPage /></TodaysPage></AdminPage>;
}
