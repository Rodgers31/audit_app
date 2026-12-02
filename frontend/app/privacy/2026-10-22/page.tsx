import type { Metadata } from 'next';
import PrivacyPolicy20261022 from '../PrivacyPolicy20261022';

export const metadata: Metadata = {
  title: 'Privacy Policy archive (22 October 2026)',
  description: 'The AuditGava Privacy Policy as last updated on 22 October 2026.',
};

export default function ArchivedPrivacyPage() {
  return (
    <div lang='en'>
      <PrivacyPolicy20261022 archived />
    </div>
  );
}
