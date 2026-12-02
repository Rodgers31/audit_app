'use client';

import { useLang } from '@/lib/i18n/LangProvider';
import type { TranslationKey } from '@/lib/i18n/messages';
import { BarChart3, Globe, Map, Search } from 'lucide-react';
import Link from 'next/link';

interface Feature {
  titleKey: TranslationKey;
  subKey: TranslationKey;
  icon: typeof Globe;
  href: string;
}

const features: Feature[] = [
  { titleKey: 'home.features.debt.title', subKey: 'home.features.debt.sub', icon: Globe, href: '/debt' },
  { titleKey: 'home.features.budget.title', subKey: 'home.features.budget.sub', icon: BarChart3, href: '/budget' },
  { titleKey: 'home.features.explore.title', subKey: 'home.features.explore.sub', icon: Map, href: '/counties' },
  { titleKey: 'home.features.audits.title', subKey: 'home.features.audits.sub', icon: Search, href: '/audits' },
];

export default function FeatureNavCards() {
  const { t } = useLang();
  return (
    <div className='grid grid-cols-2 lg:grid-cols-4 gap-4'>
      {features.map(feat => (
        <Link key={feat.titleKey} href={feat.href}
          className='flex min-h-11 min-w-0 flex-col items-center gap-2 rounded border border-neutral-border bg-surface-elevated p-4 text-center text-neutral-text transition-colors hover:bg-surface-sunken sm:p-5'>
          <feat.icon className='size-6 text-gov-sage' strokeWidth={1.75} aria-hidden='true' />
          <span className='break-words text-sm font-semibold'>{t(feat.titleKey)}</span>
          <span className='break-words text-xs text-neutral-muted'>{t(feat.subKey)}</span>
        </Link>
      ))}
    </div>
  );
}
