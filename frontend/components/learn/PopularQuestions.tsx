'use client';

import { Box, ButtonLink, TextLink } from '@/components/kit';
import { POPULAR_QUESTIONS, type PopularQuestion } from '@/data/popularQuestions';
import { useLang } from '@/lib/i18n/LangProvider';
import { learnHome } from '@/lib/i18n/messages/learnHome';
import { useId } from 'react';
import LawSource, { articleHref } from './LawSource';
import styles from './learn.module.css';

function Question({ item, name }: { item: PopularQuestion; name: string }) {
  const { lang } = useLang();
  const { question, short, more, law, link } = item;
  return (
    <details name={name}>
      <summary>{question[lang]}
        <svg width='14' height='14' viewBox='0 0 14 14' fill='none' stroke='currentColor' strokeWidth='2' aria-hidden='true'><path d='M2 4.5l5 5 5-5' /></svg>
      </summary>
      <div>
        <p><b>{short[lang]}</b> {more[lang].replaceAll('{year}', String(new Date().getFullYear()))}</p>
        {law && <div>
          <LawSource {...law} />
          <ButtonLink href={articleHref(law.article)}>{learnHome(lang, 'readArticle', { number: law.article })}</ButtonLink>
        </div>}
        {link && <TextLink href={link.href}>{link.label[lang]}</TextLink>}
      </div>
    </details>
  );
}

/** One answer open at a time in each list. */
export default function PopularQuestions() {
  const { lang } = useLang();
  const name = useId();
  const half = Math.ceil(POPULAR_QUESTIONS.length / 2);
  return (
    <Box title={learnHome(lang, 'questions')} line={learnHome(lang, 'questionsLine')}>
      <div className={styles.questions}>
        {[POPULAR_QUESTIONS.slice(0, half), POPULAR_QUESTIONS.slice(half)].map(items => (
          <div key={items[0]!.id}>{items.map(item => <Question key={item.id} item={item} name={name} />)}</div>
        ))}
      </div>
    </Box>
  );
}
