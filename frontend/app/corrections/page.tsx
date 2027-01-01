import type { Metadata } from 'next';
import CorrectionsPage from '@/components/corrections/CorrectionsPage';
import { correctionPrefill } from '@/lib/corrections/contracts';
import { openForm } from './draft-mode';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const open = await openForm() !== null;
  return {
    title: open ? 'Corrections and right of reply' : 'Corrections',
    description: open ? 'Report an error or reply to an AuditGava finding.' : 'Figures AuditGava has changed, and how to report a wrong one.',
    alternates: { canonical: '/corrections' },
    referrer: 'no-referrer',
  };
}

export default async function Page({ searchParams }: {
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const target = correctionPrefill((await searchParams).page);
  return <CorrectionsPage key={target} page={target} form={await openForm()} />;
}
