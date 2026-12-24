import type { Metadata } from 'next';
import { BUDGET_GUIDE } from '@/lib/i18n/messages/budgetGuide';
import BudgetGuide from './BudgetGuide';

export const metadata: Metadata = {
  title: BUDGET_GUIDE.title.en,
  description: BUDGET_GUIDE.metadata,
};

export default async function BudgetGuidePage({ searchParams }: { searchParams: Promise<{ step?: string | string[] }> }) {
  const { step } = await searchParams;
  return <BudgetGuide step={typeof step === 'string' ? step : undefined} />;
}
