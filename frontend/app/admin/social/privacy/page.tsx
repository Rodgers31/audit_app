import { redirect } from 'next/navigation';

/** This page moved. Old links still get there. */
export default function Page() {
  redirect('/admin/settings/privacy');
}
