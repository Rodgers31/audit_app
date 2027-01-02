import { redirect } from 'next/navigation';

/** Where adding a report was before it had a page with the reports that wait. A saved link still works. */
export default function Page() {
  redirect('/admin/data/new-reports');
}
