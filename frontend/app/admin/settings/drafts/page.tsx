import { AdminPage, TodaysPage } from '@/components/admin/kit';
import AutomationPage from '@/app/admin/social/automation/page';

export default function Page() {
  return <AdminPage at='/admin/settings/drafts'><TodaysPage><AutomationPage /></TodaysPage></AdminPage>;
}
