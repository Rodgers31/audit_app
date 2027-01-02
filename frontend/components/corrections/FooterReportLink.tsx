'use client';

import { usePathname } from 'next/navigation';
import { useState } from 'react';
import MenuLink from '@/components/MenuLink';
import { correctionsHref } from '@/lib/corrections/contracts';
import { useLang } from '@/lib/i18n/LangProvider';
import { useCorrectionsAvailable } from './CorrectionsAvailability';
import { correctionsText } from './messages';

/** "Report a mistake" in the footer of every page. The form opens with the page, the tab and the finding the reader has open. */
export default function FooterReportLink({ className }: { className: string }) {
  const available = useCorrectionsAvailable();
  const pathname = usePathname() ?? '/';
  const { lang } = useLang();
  const [search, setSearch] = useState('');
  if (!available) return null;
  // The tab and the finding change without a new page, so they are read when the reader goes for the link.
  const look = () => setSearch(window.location.search);
  // On the form itself it must not empty what was typed.
  const href = pathname === '/corrections' ? '#corrections-form-title' : correctionsHref(pathname + search);
  return <MenuLink href={href} onPointerEnter={look} onFocus={look} className={className}>{correctionsText(lang, 'reportMistake')}</MenuLink>;
}
