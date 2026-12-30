import type { Metadata } from 'next';
import TermsOfUse20260301 from '../TermsOfUse20260301';

export const metadata: Metadata = {
  title: 'Terms of Use archive (1 March 2026)',
  description: 'The AuditGava Terms of Use as last updated on 1 March 2026.',
};

export default function ArchivedTermsPage() {
  return <TermsOfUse20260301 archived />;
}
