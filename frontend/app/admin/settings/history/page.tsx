import { AdminPage, TodaysPage } from '@/components/admin/kit';
import AuditLogPage from '@/app/admin/audit-log/page';

export default function Page() {
  return <AdminPage at='/admin/settings/history'><TodaysPage><AuditLogPage /></TodaysPage></AdminPage>;
}
