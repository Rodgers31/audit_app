import { AdminPage } from '@/components/admin/kit';
import { websiteShowsTheForm } from '@/app/corrections/draft-mode';
import Mistakes from './Mistakes';

/** The website's own setting is read when the page is asked for, not when the site is built. */
export const dynamic = 'force-dynamic';

export default function Page() {
  return <AdminPage at='/admin/readers'><Mistakes website={websiteShowsTheForm()} /></AdminPage>;
}
