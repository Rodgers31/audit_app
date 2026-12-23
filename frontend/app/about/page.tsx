'use client';

import CorrectionEntry from '@/components/corrections/CorrectionEntry';
import { useCorrectionsAvailable } from '@/components/corrections/CorrectionsAvailability';
import { Box, ButtonLink, Page, PageHeader, TextLink } from '@/components/kit';
import { SOURCES_PAGE } from '@/lib/i18n/messages/sources';
import { usePageWords } from '@/lib/i18n/pageWords';
import { ABOUT_MESSAGES } from './messages';
import styles from './about.module.css';

const PRACTICES = [['figures', 'figuresDetail'], ['findings', 'findingsDetail'], ['modelled', 'modelledDetail']] as const;
const PUBLISHERS = [['cbk', 'cbkGives'], ['treasury', 'treasuryGives'], ['oag', 'oagGives'], ['cob', 'cobGives']] as const;
const CONTACT_EMAIL = 'auditgava@gmail.com';

export default function AboutPage() {
  const word = usePageWords(ABOUT_MESSAGES);
  const source = usePageWords(SOURCES_PAGE);
  const correctionsAvailable = useCorrectionsAvailable();

  return (
    <Page header={<PageHeader title={word('title')} line={word('intro')} />}>
      <Box id='about-practices' title={word('practices')} foot={<p>{word('name')}</p>}>
        <ul className={styles.practices}>
          {PRACTICES.map(([title, detail]) => <li key={title}><h3>{word(title)}</h3><p>{word(detail)}</p></li>)}
          {correctionsAvailable && (
            <li><h3>{word('corrections')}</h3><p><TextLink href='/corrections#corrections-log-title'>{word('correctionsLog')}</TextLink></p></li>
          )}
        </ul>
      </Box>
      <div className={styles.pair}>
        <Box id='about-sources' title={word('sources')} foot={<ButtonLink href='/sources'>{word('viewSources')}</ButtonLink>}>
          <dl className={styles.publishers}>
            {PUBLISHERS.map(([name, gives]) => <div key={name}><dt>{source(name)}</dt><dd>{source(gives)}</dd></div>)}
          </dl>
        </Box>
        <Box id='about-contact' title={word('contact')} foot={<nav aria-label={word('policies')}><ul className={styles.policies}>
          <li><TextLink href='/privacy'>{word('privacy')}</TextLink></li>
          <li><TextLink href='/terms'>{word('terms')}</TextLink></li>
          <li><TextLink href='/terms#intellectual-property'>{word('reuse')}</TextLink></li>
        </ul></nav>}>
          <p>{word('contactDetail')}</p>
          <div className={styles.contact}>
            <TextLink href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</TextLink>
            <CorrectionEntry path='/about' />
          </div>
        </Box>
      </div>
    </Page>
  );
}
