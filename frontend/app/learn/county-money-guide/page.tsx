import type { Metadata } from 'next';
import { COUNTY_MONEY_GUIDE_MESSAGES } from '@/lib/i18n/messages/countyMoneyGuide';
import CountyMoneyGuide from './CountyMoneyGuide';
import { findCountyMoneyGuideStep } from './countyMoneyGuideData';

export const metadata: Metadata = {
  title: { absolute: `${COUNTY_MONEY_GUIDE_MESSAGES.title.en} | AuditGava` },
  description: COUNTY_MONEY_GUIDE_MESSAGES.metadataDescription.en,
};

export default async function CountyMoneyGuidePage({ searchParams }: {
  searchParams: Promise<{ step?: string | string[] }>;
}) {
  const { step: requested } = await searchParams;
  const step = findCountyMoneyGuideStep(requested);
  return <CountyMoneyGuide step={step} linkedStep={requested === step.key} />;
}
