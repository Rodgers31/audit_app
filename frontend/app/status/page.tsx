import { redirect } from 'next/navigation';

/** The old address of "Is the site OK?". */
export default function Page() {
  redirect('/admin/health');
}
