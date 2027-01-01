import { AdminPage } from '@/components/admin/kit';
import PostingPage from './PostingPage';

export default function Page() {
  return <AdminPage at='/admin/settings'><PostingPage /></AdminPage>;
}
