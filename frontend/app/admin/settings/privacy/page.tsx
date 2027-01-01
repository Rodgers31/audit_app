import { AdminPage, TodaysPage } from '@/components/admin/kit';
import PrivacyPage from '@/app/admin/social/privacy/page';

export default function Page() {
  return <AdminPage at='/admin/settings/privacy'><TodaysPage><PrivacyPage /></TodaysPage></AdminPage>;
}
