'use client';

import type { enactedEquitableShare } from '@/lib/api/civic';
import { useLang } from '@/lib/i18n/LangProvider';

export default function EnactedEquitableShare({
  share,
}: { share: NonNullable<ReturnType<typeof enactedEquitableShare>> }) {
  const { lang, t } = useLang();
  const amount = new Intl.NumberFormat(lang === 'sw' ? 'sw-KE' : 'en-KE', {
    notation: 'compact', compactDisplay: 'long', maximumFractionDigits: 2,
  }).format(share.amountKes);
  return (
    <>
      <p className='text-sm text-neutral-text'>
        {t('budget.enacted_equitable_share').replace('{period}', share.period).replace('{amount}', `KES ${amount}`)}
      </p>
      <a href={share.sourceHref} className='audit-receipt min-w-11 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-signal-good'>
        <span lang='en'>{share.sourceLabel}</span> · {t('budget.enacted_equitable_share_page').replace('{page}', String(share.sourcePage))}
      </a>
    </>
  );
}
