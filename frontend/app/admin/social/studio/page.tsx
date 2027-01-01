import { redirect } from 'next/navigation';

/** What goes out and when is under Posts now. The video maker is under Pictures. */
export default function Page() {
  redirect('/admin/posts/scheduled');
}
