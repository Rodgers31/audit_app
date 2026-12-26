import type { Metadata } from 'next';
import PrivacyPolicy20261022 from '../PrivacyPolicy20261022';

export const metadata: Metadata = {
  title: 'Privacy Policy archive (22 October 2026, with Sentry disclosure)',
  description: 'The AuditGava Privacy Policy dated 22 October 2026, including the Sentry error-reporting disclosure.',
};

export default function ArchivedPrivacyWithSentryDisclosurePage() {
  return <PrivacyPolicy20261022 edition='sentry-disclosure' />;
}
