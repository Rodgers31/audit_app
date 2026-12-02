'use client';

import { Ellipsis } from 'lucide-react';
import PDFExportButton from '@/components/PDFExportButton';
import { useLang } from '@/lib/i18n/LangProvider';

export default function PagePdfActions({ documentTitle }: { documentTitle?: string }) {
  const { t } = useLang();

  return (
    <details className='relative shrink-0 print:hidden' onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
    }} onKeyDown={event => {
      if (event.key !== 'Escape' || !event.currentTarget.open) return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.open = false;
      event.currentTarget.querySelector('summary')?.focus();
    }}>
      <summary className='inline-flex size-11 cursor-pointer list-none items-center justify-center rounded text-gov-cream hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gov-cream [&::-webkit-details-marker]:hidden'>
        <Ellipsis size={21} aria-hidden='true' />
        <span className='sr-only'>{t('shell.page_actions')}</span>
      </summary>
      <div className='audit-panel absolute right-0 top-full z-30 mt-1 w-max max-w-[calc(100vw-2rem)] p-2 text-neutral-text shadow-elevated'>
        <PDFExportButton
          label={t('shell.export_pdf')}
          lockedLabel={t('shell.export_pdf_locked')}
          documentTitle={documentTitle}
          className='w-full text-left'
        />
      </div>
    </details>
  );
}
