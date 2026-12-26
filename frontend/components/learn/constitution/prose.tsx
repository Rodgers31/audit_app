/**
 * prose.tsx — turn a Constitution paragraph into clickable JSX.
 *
 * The transforms compose without wrapping links inside other links
 * other and produce double-wrapped markup:
 *   1. Cross-references (see references.ts) become links. A plain click
 *      calls the caller's navigate handler, so "Back" can return here.
 *   2. Search highlight — a case-insensitive literal match for `query`
 *      gets wrapped in <mark>.
 *   3. An exact glossary phrase gets a disclosure in passage text.
 *
 * Unknown article/chapter numbers (e.g. a typo in the JSON) are left
 * as plain text, so we never ship a dead link.
 */
import type React from 'react';

import { GlossaryInProse, glossaryMatches } from './GlossaryInProse';
import { findReferences, referenceArticle, type ReferenceTarget } from './references';

export type { ReferenceTarget };

interface RenderProseOptions {
  query?: string;
  queryTerms?: string[];
  onRefClick?: (target: ReferenceTarget) => void;
  glossarySeen?: Set<string>;
}

/** Single entry point — returns JSX ready to splat into a <p>. */
export function renderProse(
  text: string,
  { query, queryTerms, onRefClick, glossarySeen }: RenderProseOptions = {},
): React.ReactNode {
  const refs = findReferences(text);
  const out: React.ReactNode[] = [];
  let cursor = 0;
  let key = 0;

  function appendText(segment: string) {
    let offset = 0;
    const matches = glossarySeen ? glossaryMatches(segment, glossarySeen) : [];
    for (const match of matches) {
      out.push(<span key={`t-${key++}`}>{highlightSearch(segment.slice(offset, match.start), query, queryTerms)}</span>);
      out.push(<GlossaryInProse key={`g-${key++}`} termId={match.id}>
        {highlightSearch(match.text, query, queryTerms)}
      </GlossaryInProse>);
      offset = match.start + match.text.length;
    }
    if (offset < segment.length) {
      out.push(<span key={`t-${key++}`}>{highlightSearch(segment.slice(offset), query, queryTerms)}</span>);
    }
  }

  for (const ref of refs) {
    // Plain text before this reference — still needs search-highlight.
    if (ref.start > cursor) {
      appendText(text.slice(cursor, ref.start));
    }
    const label = text.slice(ref.start, ref.end);
    if (ref.target && onRefClick) {
      out.push(
        <a
          key={`r-${key++}`}
          href={`/learn?article=${referenceArticle(ref.target)}#constitution-book`}
          onClick={(event) => {
            // Let the browser open a new tab or window when the reader asks for one.
            if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            event.preventDefault();
            onRefClick(ref.target!);
          }}
          className='font-semibold text-gov-forest underline decoration-2 underline-offset-2 hover:decoration-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 dark:text-emerald-100'>
          {highlightSearch(label, query, queryTerms)}
        </a>,
      );
    } else {
      // Unknown article/chapter number — render as plain text so we
      // never ship a button that goes nowhere.
      out.push(
        <span key={`u-${key++}`}>{highlightSearch(label, query, queryTerms)}</span>,
      );
    }
    cursor = ref.end;
  }
  if (cursor < text.length) {
    appendText(text.slice(cursor));
  }
  return <>{out}</>;
}

/** Prefer the full phrase, then show literal keyword matches when provided. */
export function highlightSearch(text: string, query?: string, queryTerms?: string[]): React.ReactNode {
  const q = query?.trim();
  if (!q || q.length < 2) return text;
  const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = text.toLowerCase().includes(q.toLowerCase())
    ? escape(q)
    : queryTerms?.length ? `\\b(?:${queryTerms.map(escape).join('|')})\\b` : '';
  if (!pattern) return text;
  return <>{text.split(new RegExp(`(${pattern})`, 'gi')).map((part, index) =>
    index % 2 === 0 ? part : (
      <mark
        key={index}
        className='rounded bg-gov-gold/30 px-0.5 text-gov-dark dark:text-white'>
        {part}
      </mark>
    )
  )}</>;
}
