'use client';

import { useLang } from '@/lib/i18n/LangProvider';
import { learnCopy } from '@/lib/i18n/messages/learn';
import { BookOpen } from 'lucide-react';
import Link from 'next/link';

export default function ConstitutionLinks({ articles }: { articles: readonly number[] }) {
  const { lang } = useLang();
  return (
    <div className='flex min-w-0 flex-wrap items-center gap-x-2 text-sm text-neutral-muted'>
      <BookOpen size={16} className='shrink-0' aria-hidden='true' />
      <span>{learnCopy(lang, 'lawBehindThis')}</span>
      {articles.map(number => (
        <Link key={number} href={`/learn?article=${number}#constitution-book`}
          className='audit-receipt min-w-11' prefetch={false}>
          {learnCopy(lang, 'constitutionArticle', { number })}
        </Link>
      ))}
    </div>
  );
}
