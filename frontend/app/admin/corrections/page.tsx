import type { Metadata } from 'next';
import ModerationPage from '@/components/corrections/ModerationPage';
import { correctionsTransport } from '@/app/corrections/draft-mode';

export const metadata: Metadata = {
  title: 'Corrections moderation',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function Page() {
  // The existing admin middleware and AdminGuard wrap this route. This page
  // has no private server props and fetches only through the enabled, guarded transport.
  return <ModerationPage transport={await correctionsTransport()} />;
}
