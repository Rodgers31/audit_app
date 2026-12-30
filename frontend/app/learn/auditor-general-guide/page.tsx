import type { Metadata } from 'next';
import { AUDITOR_GUIDE } from '@/lib/i18n/messages/auditorGuide';
import AuditorGuide from './AuditorGuide';

export const metadata: Metadata = {
  title: AUDITOR_GUIDE.title.en,
  description: AUDITOR_GUIDE.metadata,
};

export default async function AuditorGuidePage({ searchParams }: { searchParams: Promise<{ step?: string | string[] }> }) {
  const { step } = await searchParams;
  return <AuditorGuide step={typeof step === 'string' ? step : undefined} />;
}
