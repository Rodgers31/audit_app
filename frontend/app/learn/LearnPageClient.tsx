'use client';

import { Box, ButtonLink, Page, PageHeader, TapedNote, TextLink, TornNote, VerdictFile } from '@/components/kit';
import ConstitutionBook from '@/components/learn/constitution/ConstitutionBook';
import styles from '@/components/learn/learn.module.css';
import PopularQuestions from '@/components/learn/PopularQuestions';
import { NAIROBI, OF_100, VERDICT_COUNTS } from '@/data/learnFigures';
import { useLang } from '@/lib/i18n/LangProvider';
import { learnHome, type LearnHomeWord } from '@/lib/i18n/messages/learnHome';
import type { ReactNode } from 'react';

const NOTE = { wide: { width: 330, height: 66 }, phone: { width: 326, height: 62 } };
const THICK = { wide: { width: 274, height: 96 }, phone: { width: 274, height: 96 } };

const MORE = [
  { title: 'whoseJob', line: 'whoseJobLine', link: 'findWho', href: '/learn/government' },
  { title: 'words', line: 'wordsLine', link: 'seeWords', href: '/learn/glossary' },
  { title: 'quiz', line: 'quizLine', link: 'startQuiz', href: '/learn/quiz' },
] as const;

export default function LearnPageClient() {
  const { lang } = useLang();
  const word = (key: LearnHomeWord, values?: Record<string, number>) => learnHome(lang, key, values);
  const { in: into, out } = OF_100;
  const file = (verdict: 'clean' | 'wrong', name: string) =>
    <VerdictFile verdict={verdict} above={word('accountsOf')} name={name} year={VERDICT_COUNTS.year} size='small' />;

  const guides: { id: string; href: string; title: LearnHomeWord; line: LearnHomeWord; steps: number; picture: ReactNode }[] = [
    {
      id: 'budget-path', href: '/learn/budget-guide', title: 'budgetCard', line: 'budgetCardLine', steps: 5,
      picture: <div role='img' aria-label={word('budgetPicture')} className={styles.notes}>
        <div aria-hidden='true'>
          <TapedNote label='' {...NOTE} pieces={[
            { share: into.tax, text: String(into.tax), tone: 'green' },
            { share: into.ministryFees, text: String(into.ministryFees), tone: 'greenMid' },
            { share: into.other, tone: 'greenPale' },
            { share: into.missing, text: String(into.missing), tone: 'red' },
          ]} />
          <TornNote label='' {...NOTE} pieces={[
            { share: out.interest, text: String(out.interest), tone: 'red' },
            { share: out.running, text: String(out.running), tone: 'green' },
            { share: out.development, text: String(out.development), tone: 'greenMid' },
            { share: out.counties, text: String(out.counties), tone: 'greenPale' },
          ]} />
        </div>
      </div>,
    },
    {
      id: 'county-path', href: '/learn/county-money-guide', title: 'countyCard', line: 'countyCardLine', steps: 4,
      picture: <div className={`${styles.notes} ${styles.oneNote}`}><TapedNote label={word('countyPicture')} {...THICK} pieces={[
        { share: NAIROBI.equitableShare, tone: 'green' }, { share: NAIROBI.raised, tone: 'greenMid' }, { share: NAIROBI.leftOver, tone: 'greenPale' },
      ]} /></div>,
    },
    {
      id: 'auditor-general-path', href: '/learn/auditor-general-guide', title: 'auditorCard', line: 'auditorCardLine', steps: 4,
      picture: <div className={styles.cardFiles}>{file('clean', 'Makueni')}{file('wrong', 'Tana River')}</div>,
    },
  ];

  return (
    <Page header={<PageHeader title={word('title')} line={word('line')} />}>
      <ConstitutionBook />

      <section id='guided-paths' aria-labelledby='guided-paths-title' className={styles.guides}>
        <h2 id='guided-paths-title'>{word('guides')}</h2>
        <div>
          {guides.map(guide => (
            <article key={guide.id} id={guide.id}>
              <div className={styles.cardPicture}>{guide.picture}</div>
              <div className={styles.cardWords}>
                <h3>{word(guide.title)}</h3>
                <p>{word(guide.line)}</p>
                <div>
                  <ButtonLink kind='main' href={guide.href}>{word('start')}<span className='sr-only'>: {word(guide.title)}</span></ButtonLink>
                  <span>{word('steps', { count: guide.steps })}</span>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      <Box title={word('more')}>
        <div className={styles.more}>
          {MORE.map(item => (
            <div key={item.href}>
              <h3>{word(item.title)}</h3>
              <p>{word(item.line)}</p>
              <TextLink href={item.href}>{word(item.link)}</TextLink>
            </div>
          ))}
        </div>
      </Box>

      <PopularQuestions />
    </Page>
  );
}
