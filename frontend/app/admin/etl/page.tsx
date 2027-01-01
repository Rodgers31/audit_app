import { redirect } from 'next/navigation';

/** Each source is run from its own page now, and the Data page leads to all of them. */
export default function Page() {
  redirect('/admin/data');
}
