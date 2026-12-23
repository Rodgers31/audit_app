'use client';

import { Box, Page, PageHeader, TextLink } from '@/components/kit';
import { fullDate } from '@/lib/fiscal/say';
import { useLang } from '@/lib/i18n/LangProvider';
import { usePageWords } from '@/lib/i18n/pageWords';
import { accessibilityMessages, STATEMENT_DATE } from './messages';

const contact = 'auditgava@gmail.com';

export default function AccessibilityStatement() {
  const { lang, t } = useLang();
  const word = usePageWords(accessibilityMessages);
  return (
    <Page header={<PageHeader title={word('title')} line={word('intro')} />}>
      <Box id='accessibility-reading' title={word('charts')}><p>{word('alternative', { table: t('foundation.chart_table') })}</p></Box>
      <Box id='accessibility-checks' title={word('checks')}><p>{word('testing')}</p></Box>
      <Box id='accessibility-feedback' title={word('report')}
        foot={<p><time dateTime={STATEMENT_DATE}>{word('updated', { date: fullDate(STATEMENT_DATE, lang) })}</time></p>}>
        <p>{word('details')}</p>
        <p><TextLink href={`mailto:${contact}`}>{contact}</TextLink></p>
      </Box>
    </Page>
  );
}
