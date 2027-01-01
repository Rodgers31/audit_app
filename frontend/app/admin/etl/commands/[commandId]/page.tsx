import { redirect } from 'next/navigation';

/** Who asked for what, and when, is in the history now. */
export default function Page() {
  redirect('/admin/settings/history');
}
