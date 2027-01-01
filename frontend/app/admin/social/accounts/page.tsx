import { redirect } from 'next/navigation';

/** Accounts moved to Settings. The two sign-in addresses under this one stay where they are. */
export default function Page() {
  redirect('/admin/settings');
}
