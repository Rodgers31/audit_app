'use client';

import InfoSheet from '@/components/ui/InfoSheet';
import { glossaryById } from '@/data/glossaryTerms';
import { useLang } from '@/lib/i18n/LangProvider';
import { learnCopy } from '@/lib/i18n/messages/learn';
import Link from 'next/link';
import type { ReactNode } from 'react';

// Match specific names in the original English text. Generic words such as
// "fund", "budget" and "tax" can have a different meaning within a clause.
const phrases = new Map([
  ['consolidated fund', 'consolidated-fund'],
  ['controller of budget', 'controller-of-budget'],
  ['equitable share', 'equitable-share'],
  ['public debt', 'debt'],
  ['public procurement', 'procurement'],
  ['pending bills', 'pending-bills'],
  ['qualified opinion', 'audit-qualified'],
]);
const phrasePattern = new RegExp(`\\b(?:${Array.from(phrases.keys(), phrase => phrase.replaceAll(' ', '\\s+')).join('|')})\\b`, 'gi');
export function glossaryMatches(text: string, seen: Set<string>) {
  return Array.from(text.matchAll(phrasePattern)).flatMap(match => {
    const id = phrases.get(match[0].toLowerCase().replace(/\s+/g, ' '));
    if (!id || seen.has(id) || !glossaryById.has(id)) return [];
    seen.add(id);
    return [{ id, start: match.index ?? 0, text: match[0] }];
  });
}

export function GlossaryInProse({ termId, children }: { termId: string; children: ReactNode }) {
  const { t, lang } = useLang();
  const term = glossaryById.get(termId);
  if (!term) return children;
  const definitionSources = [term.definitionSource ?? []].flat();
  return (
    <InfoSheet inline title={term.term} trigger={props => (
      <button {...props} type='button'
        className='inline rounded text-gov-sage underline decoration-dotted underline-offset-4 hover:decoration-solid focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2'>
        {children}
      </button>
    )}>
      <p lang='en' className='text-base'>{term.shortDef}</p>
      {definitionSources.map(source => (
        <a key={source.href} href={source.href} target='_blank' rel='noopener noreferrer' className='audit-receipt'>
          {definitionSources.length === 1 ? learnCopy(lang, 'glossarySource') : <span lang='en'>{source.label}</span>}
        </a>
      ))}
      <Link href={`/learn/glossary#term-${term.id}`} className='audit-receipt'>{t('foundation.glossary_link')}</Link>
    </InfoSheet>
  );
}
