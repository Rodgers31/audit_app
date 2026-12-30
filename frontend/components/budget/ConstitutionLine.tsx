'use client';

import { TextLink } from '@/components/kit';
import { usePageWords } from '@/lib/i18n/pageWords';
import { same } from '@/lib/i18n/words';
import styles from './money.module.css';

const WORDS = {
  says: same('What the Constitution says', 'Katiba inasema nini'),
  201: same('Article 201: how public money must be used', 'Ibara ya 201: jinsi pesa za umma zinavyopaswa kutumika'),
  214: same('Article 214: what counts as public debt', 'Ibara ya 214: ni nini huhesabiwa kuwa deni la umma'),
};

/** Opens the article inside Learn, at the same address as the other pages use. The browser's Back returns here. */
export function ConstitutionLine({ article }: { article: 201 | 214 }) {
  const word = usePageWords(WORDS);
  return (
    <p className={styles.constitution}>
      <span>{word('says')}</span>
      <TextLink href={`/learn?article=${article}#constitution-book`}>{word(article)}</TextLink>
    </p>
  );
}
