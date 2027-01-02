import { redirect } from 'next/navigation';

/** The list of reads is the Data page now. */
export default function Page() {
  redirect('/admin/data');
}
