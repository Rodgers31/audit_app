'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useLang } from '@/lib/i18n/LangProvider';
import { termsMessages } from '../terms/messages';
import { Placeholder } from '../terms/termsSections';
import { privacySections, privacyShortVersion } from './privacySections';
import styles from '../terms/terms.module.css';

const draftCopy = {
  sw: {
    english: 'Rasimu ya Sera ya Faragha inapatikana kwa Kiingereza.',
    read: 'Soma sera kamili iliyo hapa chini kwa maelezo zaidi.',
    terms: 'Masharti ya Matumizi',
  },
  en: {
    english: '',
    read: 'Read the full policy below for details.',
    terms: 'Terms of Use',
  },
  plain: {
    english: '',
    read: 'Read the full policy below for details.',
    terms: 'Terms of Use',
  },
} as const;

export function PrivacyDraft() {
  const { lang, t } = useLang();
  const copy = (key: keyof typeof termsMessages) => termsMessages[key][lang];
  const [currentSection, setCurrentSection] = useState<string>(privacySections[0].id);

  useEffect(() => {
    function updateSection() {
      const target = window.location.hash.slice(1);
      const section = privacySections.find(({ id }) => id === target);
      setCurrentSection(section?.id ?? privacySections[0].id);
    }
    updateSection();
    window.addEventListener('hashchange', updateSection);
    return () => window.removeEventListener('hashchange', updateSection);
  }, []);

  return (
    <div className='bg-gov-sand pt-[var(--public-header-height)] text-neutral-text dark:bg-surface-sunken'>
      <div data-privacy-draft className={styles.layout}>
        <header className={styles.header}>
          <div className={styles.titleBand}>
            <h1 className='audit-figure text-audit-title uppercase'>{copy('privacy')}</h1>
          </div>
          <div className={styles.metadata}>
            <dl>
              <div><dt>{copy('updated')}</dt><dd><Placeholder>[last updated date]</Placeholder></dd></div>
              <div><dt>{copy('effective')}</dt><dd><Placeholder>[date]</Placeholder></dd></div>
              <div><dt>{copy('version')}</dt><dd><Placeholder>[2.0]</Placeholder></dd></div>
            </dl>
            <Link href='/privacy/2026-10-22' className={styles.link}>
              {copy('previousVersion')} <span aria-hidden='true'>›</span>
            </Link>
          </div>
        </header>

        <div className={styles.intro}>
          <p className={styles.draftNotice}>
            <strong>{copy('draft')}</strong> {copy('review')}
          </p>
          {lang === 'sw' && <p className='text-sm'>{draftCopy[lang].english}</p>}
          <section aria-labelledby='privacy-summary' className={styles.summary}>
            <h2 id='privacy-summary'>{copy('shortVersion')}</h2>
            <div lang='en'>{privacyShortVersion}</div>
            <p>{draftCopy[lang].read}</p>
          </section>
        </div>

        <nav aria-labelledby='privacy-contents' className={styles.contents}>
          <h2 id='privacy-contents'>{copy('contents')}</h2>
          <ol lang='en'>
            {privacySections.map(({ id, title }, index) => (
              <li key={id}>
                <a href={`#${id}`} aria-current={id === currentSection ? 'location' : undefined}>
                  <span>{index + 1}. {title}</span>
                  <span aria-hidden='true'>›</span>
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <article aria-labelledby='privacy-full-text' className={styles.article} lang='en'>
          <h2 id='privacy-full-text' className='sr-only'>Full draft of the Privacy Policy</h2>
          {privacySections.map(({ id, title, body }, index) => (
            <section key={id} aria-labelledby={id}>
              <h3 id={id} tabIndex={-1}>{index + 1}. {title}</h3>
              {body}
            </section>
          ))}
          <div className={styles.related} lang={lang === 'sw' ? 'sw' : 'en'}>
            <Link href='/about' className={styles.link}>{copy('about')}</Link>
            <Link href='/terms' className={styles.link}>{draftCopy[lang].terms}</Link>
            <Link href='/accessibility' className={styles.link}>{t('shell.accessibility')}</Link>
          </div>
        </article>
      </div>
    </div>
  );
}
