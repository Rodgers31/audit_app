'use client';

import { TextLink } from '@/components/kit';
import { correctionsHref } from '@/lib/corrections/contracts';
import { useLang } from '@/lib/i18n/LangProvider';
import { useCorrectionsAvailable } from './CorrectionsAvailability';
import { correctionsText } from './messages';

/** "Report a mistake", about the page at `path`. Nothing while the form is off. */
export default function CorrectionEntry({ path }: { path: string }) {
  const available = useCorrectionsAvailable();
  const { lang } = useLang();
  return available ? <TextLink href={correctionsHref(path)}>{correctionsText(lang, 'reportMistake')}</TextLink> : null;
}
