import { AdminPage, BeingBuilt } from '@/components/admin/kit';

export default function Page() {
  return <AdminPage at='/admin/readers/mistakes/[id]' title='One mistake'><BeingBuilt /></AdminPage>;
}
