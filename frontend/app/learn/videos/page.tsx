// Keep the previous video URL pointing to the Learning Hub.
import { redirect } from 'next/navigation';

export default function VideosPage() {
  redirect('/learn');
}
