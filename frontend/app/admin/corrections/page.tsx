import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import ModerationPage from '@/components/corrections/ModerationPage';
import { correctionsTransport } from '@/app/corrections/draft-mode';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  if (!await correctionsTransport()) return {};
  return {
    title: 'Corrections moderation',
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
  };
}

export default async function Page() {
  // The existing admin middleware and AdminGuard wrap this route. This page
  // has no private server props and fetches only through the enabled, guarded transport.
  const transport = await correctionsTransport();
  if (!transport) notFound();
  return <ModerationPage transport={transport} />;
}
