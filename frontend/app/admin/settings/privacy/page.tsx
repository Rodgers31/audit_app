import { AdminPage } from '@/components/admin/kit';
import Privacy from '@/components/admin/people/Privacy';

export default function Page() {
  return <AdminPage at='/admin/settings/privacy'><Privacy /></AdminPage>;
}
