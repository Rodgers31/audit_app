import { AdminPage, TodaysPage } from '@/components/admin/kit';
import StatusPage from '@/app/status/page';

export default function Page() {
  return <AdminPage at='/admin/health'><TodaysPage><StatusPage /></TodaysPage></AdminPage>;
}
