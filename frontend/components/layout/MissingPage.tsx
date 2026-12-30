'use client';

import Link from 'next/link';
import PublicSearch from '@/components/search/PublicSearch';
import { suggestCountyLink } from '@/lib/counties/lookup';
import { Page, PageHeader } from '@/components/kit/parts';
import { useLang } from '@/lib/i18n/LangProvider';

const LINKS = [
  ['shell.debt', '/debt'],
  ['shell.budget_page', '/budget'],
  ['shell.counties', '/counties'],
  ['shell.audits', '/audits'],
  ['shell.learn', '/learn'],
] as const;

export default function MissingPage({ countyId }: { countyId?: string } = {}) {
  const { t } = useLang();
  const suggestion = countyId ? suggestCountyLink(countyId) : undefined;
  return (
    <Page header={<PageHeader title={t(countyId ? 'county.page.missing' : 'shell.not_found')} line={t('shell.not_found_hint')} />}>
      <div className='max-w-xl text-neutral-text'>
        {suggestion && (
          <Link className='mb-3 inline-flex min-h-11 items-center font-semibold underline underline-offset-4'
            href={suggestion.href}>
            {t('county.page.did_you_mean').replace('{county}', suggestion.name)}
          </Link>
        )}
        <PublicSearch compact />
        <ul className='mt-4 divide-y divide-neutral-border border-b border-neutral-border'>
          {LINKS.map(([name, href]) => (
            <li key={href}>
              <Link className='flex min-h-11 items-center text-sm font-semibold underline-offset-4 hover:underline' href={href}>{t(name)}</Link>
            </li>
          ))}
        </ul>
      </div>
    </Page>
  );
}
