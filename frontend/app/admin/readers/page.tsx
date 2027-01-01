import { redirect } from 'next/navigation';

/** Newsletter is the only tab until readers can report a mistake. */
export default function Page() {
  redirect('/admin/readers/newsletter');
}
