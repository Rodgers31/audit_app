'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { correctionsUiEnabled } from '@/lib/api/corrections';
import { correctionPrefill, correctionsHref } from '@/lib/corrections/contracts';
import { useLang } from '@/lib/i18n/LangProvider';
import FindingReply from './FindingReply';
import { correctionsText } from './messages';

export default function CorrectionEntry({ path, findingId }: {
  path?: string;
  findingId?: number;
}) {
  const pathname = usePathname();
  const { lang } = useLang();
  const anchor = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const target = correctionPrefill(path ?? (pathname ? pathname + '?tab=audit' : ''), findingId);

  useEffect(() => {
    if (target.finding === null || visible || !anchor.current) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setVisible(true);
    }, { rootMargin: '160px' });
    observer.observe(anchor.current);
    return () => observer.disconnect();
  }, [target.finding, visible]);

  if (!correctionsUiEnabled || !target.page || (findingId !== undefined && target.finding === null)) {
    return null;
  }

  return (
    <div ref={anchor}>
      {visible && target.finding !== null && <FindingReply findingId={target.finding} />}
      <Link
        href={correctionsHref(target.page, target.finding ?? undefined)}
        className='inline-flex min-h-11 min-w-11 items-center text-sm font-semibold text-gov-sage underline underline-offset-4'>
        {correctionsText(lang, 'report')}
      </Link>
    </div>
  );
}
