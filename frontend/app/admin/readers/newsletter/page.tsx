import { AdminPage } from '@/components/admin/kit';
import Newsletter, { HowManySignedUp } from '@/components/admin/people/Newsletter';

export default function Page() {
  return <AdminPage at='/admin/readers/newsletter' line={<HowManySignedUp />}><Newsletter /></AdminPage>;
}
