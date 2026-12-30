'use client';

import Link from 'next/link';
import { useLang } from '@/lib/i18n/LangProvider';
import type { PublicCorrection } from '@/lib/corrections/contracts';
import { correctionsText } from './messages';

export function CorrectionEntry({ entry, embedded = false }: { entry: PublicCorrection; embedded?: boolean }) {
  const { lang } = useLang();
  const date = new Intl.DateTimeFormat(lang === 'sw' ? 'sw-KE' : 'en-KE', {
    dateStyle: 'medium', timeZone: 'UTC',
  }).format(new Date(entry.date));
  const title = entry.kind === 'reply'
    ? correctionsText(lang, 'replyFrom').replace('{body}', () => entry.namedBody)
    : correctionsText(lang, 'correction');
  return (
    <article className='min-w-0 break-words border-b border-neutral-border py-4 last:border-b-0'>
      {embedded
        ? <p className='text-base font-semibold'>{title}</p>
        : <h3 className='text-base font-semibold'>{title}</h3>}
      <p className='mt-1 text-sm text-neutral-muted'><time dateTime={entry.date}>{date}</time></p>
      <p className='mt-2 whitespace-pre-wrap text-base'>{entry.summary}</p>
      {!embedded && (
        <Link href={entry.path} prefetch={false} className='audit-receipt'>
          {correctionsText(lang, 'pageLink')} <span aria-hidden='true'>›</span>
          <span className='sr-only'> {entry.path}</span>
        </Link>
      )}
    </article>
  );
}

export default function PublishedCorrections({ entries, embedded }: {
  entries: readonly PublicCorrection[];
  embedded?: boolean;
}) {
  return (
    <div>
      {entries.map(entry => <CorrectionEntry key={entry.id} entry={entry} embedded={embedded} />)}
    </div>
  );
}
