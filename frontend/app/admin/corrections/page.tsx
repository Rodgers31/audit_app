import { redirect } from 'next/navigation';

/** What readers report is under Readers now. */
export default function Page() {
  redirect('/admin/readers');
}
