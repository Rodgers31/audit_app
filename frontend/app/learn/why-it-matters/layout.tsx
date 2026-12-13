import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: { absolute: 'Why public spending figures matter | AuditGava' },
  description: 'See what county reports can tell you and how to follow up on public spending.',
};

export default function WhyItMattersLayout({ children }: { children: ReactNode }) {
  return children;
}
