import { notFound } from 'next/navigation';
import Preview from './Preview';

export const metadata = { title: 'Admin parts', robots: { index: false, follow: false } };

/** Every admin part in every state, for testing. It answers only on a developer's own machine. */
export default function AdminKitPreviewPage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <Preview />;
}
