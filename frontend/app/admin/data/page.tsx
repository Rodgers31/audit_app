import { AdminPage, TodaysPage } from '@/components/admin/kit';
import IngestionPage from '@/app/admin/ingestion/page';

export default function Page() {
  return <AdminPage at='/admin/data'><TodaysPage><IngestionPage /></TodaysPage></AdminPage>;
}
