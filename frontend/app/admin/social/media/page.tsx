import { redirect } from 'next/navigation';

/** Moved. A saved link still works. */
export default function Page() {
  redirect('/admin/posts/pictures');
}
