'use client';

import { Box, NothingFound, Page, PageHeader, SearchField } from '@/components/kit';
import { WORD_GROUPS, type Official, type SimpleWord } from '@/data/simpleWords';
import { useLang } from '@/lib/i18n/LangProvider';
import type { Translation } from '@/lib/i18n/messages';
import { say } from '@/lib/i18n/messages/learnHome';
import { useEffect, useState } from 'react';
import styles from './learn.module.css';

const PAGE = {
  title: say('Words made simple', 'Maneno kwa lugha rahisi'),
  line: say('{count} words you will meet on this site, and what official reports call them.', 'Maneno {count} utakayokutana nayo kwenye tovuti hii, na jinsi ripoti rasmi zinavyoyaita.'),
  find: say('Find a word', 'Tafuta neno'),
  official: say('What official reports call it', 'Jinsi ripoti rasmi zinavyoliita'),
  reportsSay: say('Reports say: {name}', 'Ripoti husema: {name}'),
  ours: say('Our own words', 'Maneno yetu wenyewe'),
  same: say('Same word', 'Neno lile lile'),
  found: say('{count} words found', 'Maneno {count} yamepatikana'),
  foundOne: say('1 word found', 'Neno 1 limepatikana'),
};

const COUNT = WORD_GROUPS.reduce((sum, group) => sum + group.words.length, 0);
const plain = (text: string) => text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘]/g, "'").toLowerCase();

export default function SimpleWords() {
  const { lang } = useLang();
  const [words, setWords] = useState('');
  const [target, setTarget] = useState('');
  const word = (message: Translation) => message[lang];
  const official = (name: Official) => name === 'ours' ? word(PAGE.ours) : name === 'same' ? word(PAGE.same) : name;

  // An (i) mark on another page opens this page at its word.
  useEffect(() => {
    const read = () => setTarget(decodeURIComponent(window.location.hash.replace('#term-', '')));
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);

  const query = plain(words.trim());
  const matches = ({ word: name, meaning, official: said }: SimpleWord) =>
    [name.en, name[lang], meaning.en, meaning[lang], official(said)].some(text => plain(text).includes(query));
  const groups = WORD_GROUPS.map(group => ({ ...group, words: group.words.filter(matches) })).filter(group => group.words.length);
  const count = groups.reduce((sum, group) => sum + group.words.length, 0);

  return (
    <Page header={<PageHeader title={word(PAGE.title)} line={word(PAGE.line).replace('{count}', String(COUNT))} crumbs={[{ label: lang === 'sw' ? 'Jifunze' : 'Learn', href: '/learn' }, { label: word(PAGE.title), href: '/learn/glossary' }]}
      actions={<div className={styles.find}><SearchField label={word(PAGE.find)} value={words} onChange={setWords} autoComplete='off' /></div>} />}>
      <p role='status' className='sr-only'>{query && count > 0 ? word(count === 1 ? PAGE.foundOne : PAGE.found).replace('{count}', String(count)) : ''}</p>
      {groups.map(group => (
        <Box key={group.id} flush title={word(group.title)} meta={<span className={styles.wideOnly}>{word(PAGE.official)}</span>}>
          <dl className={styles.words}>
            {group.words.map(item => (
              <div key={item.id} id={`term-${item.id}`} data-here={target === item.id || item.also?.includes(target) ? '' : undefined}>
                <dt>{item.also?.map(id => <i key={id} id={`term-${id}`} />)}{word(item.word)}</dt>
                <dd>{word(item.meaning)}</dd>
                <dd>
                  {item.official === 'ours' || item.official === 'same' ? official(item.official) : <>
                    <span className={styles.wideOnly} lang='en'>{item.official}</span>
                    <span className={styles.phoneOnly}>{word(PAGE.reportsSay).replace('{name}', item.official)}</span>
                  </>}
                </dd>
              </div>
            ))}
          </dl>
        </Box>
      ))}
      {!groups.length && <NothingFound words={words.trim()} searchLabel={word(PAGE.find)} onChange={setWords} onClear={() => setWords('')} />}
    </Page>
  );
}
