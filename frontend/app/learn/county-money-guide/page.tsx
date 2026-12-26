import type { Metadata } from 'next';
import { COUNTY_GUIDE } from '@/lib/i18n/messages/countyMoneyGuide';
import CountyMoneyGuide from './CountyMoneyGuide';

export const metadata: Metadata = {
  title: COUNTY_GUIDE.title.en,
  description: COUNTY_GUIDE.metadata,
};

export default async function CountyMoneyGuidePage({ searchParams }: { searchParams: Promise<{ step?: string | string[] }> }) {
  const { step } = await searchParams;
  return <CountyMoneyGuide step={typeof step === 'string' ? step : undefined} />;
}
