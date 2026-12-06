import type { Metadata } from 'next';
import TermsOfUse20261205 from '../TermsOfUse20261205';

export const metadata: Metadata = {
  title: 'Terms of Use archive (5 December 2026)',
  description: 'The AuditGava Terms of Use as updated on 5 December 2026.',
};

export default function ArchivedTermsPage() {
  return <TermsOfUse20261205 archived />;
}
