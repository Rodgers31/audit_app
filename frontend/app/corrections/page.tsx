import type { Metadata } from 'next';
import CorrectionsPage from '@/components/corrections/CorrectionsPage';
import { correctionPrefill } from '@/lib/corrections/contracts';
import { correctionsTransport } from './draft-mode';

export const metadata: Metadata = {
  title: 'Corrections and right of reply',
  description: 'Report an error or reply to an AuditGava finding.',
  alternates: { canonical: '/corrections' },
  referrer: 'no-referrer',
};

export default async function Page({ searchParams }: {
  searchParams: Promise<{ page?: string | string[]; finding?: string | string[] }>;
}) {
  const { page, finding } = await searchParams;
  const target = correctionPrefill(page, finding);
  const transport = await correctionsTransport();
  return <CorrectionsPage key={JSON.stringify(target)} target={target} transport={transport} />;
}
