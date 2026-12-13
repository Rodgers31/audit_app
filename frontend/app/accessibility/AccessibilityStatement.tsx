'use client';

import PageShell from '@/components/layout/PageShell';
import { useLang } from '@/lib/i18n/LangProvider';
import { accessibilityMessages } from './messages';

const contact = 'auditgava@gmail.com';

export default function AccessibilityStatement() {
  const { lang, t } = useLang();
  const copy = (key: keyof typeof accessibilityMessages) => accessibilityMessages[key][lang];
  return (
    <PageShell title={copy('title')} subtitle={copy('intro')}>
      <article className='max-w-[70ch] space-y-6 leading-relaxed text-neutral-text'>
        <p className='text-sm font-semibold text-neutral-muted'>{copy('draft')}</p>
        <section className='space-y-2' aria-labelledby='accessibility-reading'>
          <h2 id='accessibility-reading' className='font-display text-xl font-semibold'>{copy('charts')}</h2>
          <p>{copy('alternative').replace('{table}', t('foundation.chart_table'))}</p>
        </section>
        <section className='space-y-2' aria-labelledby='accessibility-checks'>
          <h2 id='accessibility-checks' className='font-display text-xl font-semibold'>{copy('checks')}</h2>
          <p>{copy('testing')}</p>
        </section>
        <section className='space-y-2' aria-labelledby='accessibility-feedback'>
          <h2 id='accessibility-feedback' className='font-display text-xl font-semibold'>{copy('report')}</h2>
          <p>{copy('details')}</p>
          <a href={`mailto:${contact}`} className='inline-flex min-h-11 items-center underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2'>
            {contact}
          </a>
        </section>
      </article>
    </PageShell>
  );
}
