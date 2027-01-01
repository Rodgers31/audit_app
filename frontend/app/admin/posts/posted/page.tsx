import { AdminPage } from '@/components/admin/kit';
import PostedPage from './PostedPage';

export default function Page() {
  return <AdminPage at='/admin/posts/posted'><PostedPage /></AdminPage>;
}
