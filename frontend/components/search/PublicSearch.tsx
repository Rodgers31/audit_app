'use client';

import { useLang } from '@/lib/i18n/LangProvider';
import { searchPublicMinistries } from '@/lib/api/ministries';
import { PUBLIC_SEARCH_MESSAGES as copy } from '@/lib/i18n/messages/publicSearch';
import { useAuditFindings } from '@/lib/react-query/useAudits';
import { useNationalLoans } from '@/lib/react-query/useDebt';
import { AUDIT_SEARCH_LIMIT, findPublishedAuditResults, findPublishedLenderResults } from '@/lib/search/publishedSearch';
import { findLocalPublicResults, findPublicArticles, hasPublicSearchQuery, type ArticleSearch } from '@/lib/search/publicSearch';
import { Search, X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { PHONE_MENU_MESSAGES as menuCopy } from '@/lib/i18n/messages/phoneMenu';
import menuStyles from '@/components/phone-menu/PhoneMenu.module.css';

type SearchState = ArticleSearch & { query: string };

interface ResultGroup {
  id: 'counties' | 'ministries' | 'articles' | 'glossary' | 'findings' | 'lenders';
  results: Array<{ href: string; title: string; context?: string; key?: number }>;
  action?: string;
}

interface PublicSearchProps {
  autoFocus?: boolean;
  compact?: boolean;
  onNavigate?: () => void;
  /** The phone menu's look: the same search and results, in one framed list. */
  menu?: {
    /** Pages a word can lead to, found by name */
    pages: readonly { href: string; title: string }[];
    /** What the results take the place of, from two letters on */
    children: ReactNode;
  };
}

const focusClass = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-signal-good';
const SEARCHABLE_CHARACTER = new RegExp('[\\p{L}\\p{N}]', 'u');

export default function PublicSearch({ autoFocus = false, compact = false, onNavigate, menu }: PublicSearchProps) {
  const { lang } = useLang();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState('');
  const [state, setState] = useState<SearchState | null>(null);
  const [publishedQuery, setPublishedQuery] = useState('');
  const query = value.trim();
  const canSearch = hasPublicSearchQuery(query);
  const searchRecords = query.length >= 3 && SEARCHABLE_CHARACTER.test(query);
  const searchPublished = searchRecords && publishedQuery === query;
  const audits = useAuditFindings({ q: publishedQuery, page: 1, limit: AUDIT_SEARCH_LIMIT }, { enabled: searchPublished });
  const ministries = useQuery({
    queryKey: ['public-ministries', publishedQuery],
    queryFn: ({ signal }) => searchPublicMinistries(publishedQuery, signal),
    enabled: searchPublished,
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
  const loans = useNationalLoans({ enabled: searchRecords });
  const auditData = searchPublished && !audits.isError && audits.data?.search_query === query
    && Array.isArray(audits.data.items) ? audits.data : null;
  const loanData = searchRecords && !loans.isError && Array.isArray(loans.data?.loans) ? loans.data : null;

  useEffect(() => {
    if (autoFocus) input.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  useEffect(() => {
    if (!canSearch) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      setPublishedQuery(query);
      try {
        const result = await findPublicArticles(query);
        if (active) setState({ query, ...result });
      } catch {
        if (active) setState({ query, coverage: 'unavailable', articles: [] });
      }
    }, 180);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [canSearch, query]);

  const current = state?.query === query ? state : null;
  const local = findLocalPublicResults(query);
  const auditResults = auditData ? findPublishedAuditResults(auditData, query) : [];
  const groups: ResultGroup[] = [
    { id: 'counties', results: local.counties },
    { id: 'ministries', results: searchPublished && !ministries.isError ? ministries.data?.map(ministry => ({
      href: `/audits/ministry/${ministry.id}`, title: ministry.canonical_name,
    })) ?? [] : [] },
    {
      id: 'findings',
      results: auditResults,
      action: copy.openReportPage[lang],
    },
    { id: 'articles', results: current?.articles.map(result => ({
      ...result,
      context: copy.article[lang].replace('{number}', String(result.number)),
    })) ?? [] },
    { id: 'glossary', results: local.glossary },
    {
      id: 'lenders',
      results: loanData ? findPublishedLenderResults(loanData, query) : [],
      action: copy.openLoanRegister[lang],
    },
  ];
  const visibleCount = groups.reduce((total, group) => total + group.results.length, 0);

  const resultCount = visibleCount === 0 ? '' : visibleCount === 1 ? copy.one[lang]
    : copy.many[lang].replace('{count}', String(visibleCount));
  let message = '';
  if (query && !canSearch) message = [resultCount, copy.short[lang]].filter(Boolean).join(' ');
  if (canSearch) {
    const loading = !current || (searchRecords && (!searchPublished || audits.isPending || ministries.isPending || loans.isPending));
    const notices = [
      current && current.coverage !== 'complete' ? copy[current.coverage][lang] : '',
      searchPublished && !audits.isPending && !auditData ? copy.findingsUnavailable[lang] : '',
      searchPublished && ministries.isError ? copy.ministriesUnavailable[lang] : '',
      auditData && auditData.total > 0 && auditResults.length === 0 ? copy.noCitedFindings[lang] : '',
      searchRecords && !loans.isPending && !loanData ? copy.lendersUnavailable[lang] : '',
    ].filter(Boolean);
    const empty = !loading && notices.length === 0 && !resultCount;
    message = [empty ? copy.empty[lang] : resultCount, loading ? copy.loading[lang] : '', ...notices]
      .filter(Boolean).join(' ');
  }

  function handleNavigate(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
      onNavigate?.();
    }
  }

  const inMenu = (event: KeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape' && value) {
      // Escape clears what was typed first. A second one closes the menu.
      event.preventDefault();
      updateValue('');
      input.current?.focus();
    } else if (event.key === 'Enter' && event.target === input.current) {
      event.currentTarget.querySelector<HTMLAnchorElement>('ul a')?.click();
    }
  };

  function updateValue(next: string) {
    if (next.trim() !== query) setState(null);
    setValue(next);
  }

  if (menu) {
    const typed = query.length > 1 || canSearch;
    const start = query.toLowerCase();
    const pages = typed ? menu.pages.filter(({ title }) =>
      title.toLowerCase().split(/\s+/).some((_, i, words) => words.slice(i).join(' ').startsWith(start))) : [];
    const kinds: Partial<Record<ResultGroup['id'], string>> = {
      counties: menuCopy.county[lang], ministries: menuCopy.ministry[lang], glossary: menuCopy.word[lang],
    };
    const rows = [
      ...pages.map(page => ({ ...page, id: `page:${page.href}`, kind: menuCopy.page[lang], detail: undefined as string | undefined, english: false })),
      ...groups.flatMap(({ id, results, action }) => results.map(result => ({
        href: result.href, title: result.title, id: `${id}:${result.key ?? result.href}`,
        kind: kinds[id] ?? action ?? result.context ?? '',
        detail: id === 'findings' ? result.context : undefined, english: id !== 'counties',
      }))),
    ];
    const nothing = message === copy.empty[lang];
    // The list shows how many there are. The count is only said aloud.
    const note = resultCount ? message.replace(resultCount, '').trim() : message;
    return (
      <search aria-label={copy.label[lang]} className={menuStyles.search} onKeyDown={inMenu}>
        <p id={`${inputId}-help`} className='sr-only'>{copy.help[lang]}</p>
        <div className={menuStyles.field}>
          <Search aria-hidden='true' size={20} />
          <input ref={input} id={inputId} type='search' value={value} autoComplete='off' maxLength={120} spellCheck={false}
            aria-label={copy.label[lang]} aria-describedby={`${inputId}-help`} placeholder={menuCopy.searchPlaceholder[lang]}
            onChange={event => updateValue(event.target.value)} />
          {value && <button type='button' aria-label={copy.clear[lang]} onClick={() => { updateValue(''); input.current?.focus(); }}>
            <X aria-hidden='true' size={18} />
          </button>}
        </div>
        {typed ? <>
          {rows.length > 0 && <ul className={menuStyles.results} role='list'>
            {rows.map(({ id, href, title, kind, detail, english }) => (
              <li key={id}><Link href={href} replace prefetch={false}>
                <span lang={english ? 'en' : undefined}><b>{title}</b>{detail && <small>{detail}</small>}</span>{' '}
                <span className={menuStyles.kind}>{kind}</span>
              </Link></li>
            ))}
          </ul>}
          <p role='status' className={!message ? 'sr-only' : nothing ? pages.length ? 'sr-only' : menuStyles.nothing : menuStyles.note}>
            {nothing ? menuCopy.nothing[lang].replace('{query}', () => query) : <>{resultCount && <span className='sr-only'>{resultCount} </span>}{note}</>}
          </p>
          {auditResults.length > 0 && <p className={menuStyles.note}>{copy.findingsCoverage[lang]}</p>}
        </> : menu.children}
      </search>
    );
  }

  return (
    <search aria-label={copy.label[lang]} className={`block min-w-0 space-y-2 ${compact ? '' : 'rounded bg-surface-base p-3'}`}>
      <label htmlFor={inputId} className={compact ? 'sr-only' : 'block text-base font-semibold text-neutral-text'}>{copy.label[lang]}</label>
      <p id={`${inputId}-help`} className={compact ? 'sr-only' : 'text-sm text-neutral-muted'}>{copy.help[lang]}</p>
      <div className='relative'>
        <Search aria-hidden='true' className='pointer-events-none absolute left-3 top-1/2 size-[18px] -translate-y-1/2 text-neutral-muted' />
        <input
          ref={input}
          id={inputId}
          type='search'
          value={value}
          autoComplete='off'
          maxLength={120}
          spellCheck={false}
          placeholder={compact ? copy.placeholder[lang] : undefined}
          onChange={(event) => updateValue(event.target.value)}
          aria-describedby={`${inputId}-help`}
          className={`min-h-12 w-full rounded border border-neutral-text bg-surface-elevated pl-10 pr-12 text-base text-neutral-text placeholder:text-neutral-muted [&::-webkit-search-cancel-button]:hidden ${focusClass}`}
        />
        {value && (
          <button
            type='button'
            aria-label={copy.clear[lang]}
            onClick={() => {
              updateValue('');
              input.current?.focus();
            }}
            className={`absolute inset-y-0 right-px grid min-w-11 place-items-center rounded text-neutral-text hover:bg-surface-sunken focus-visible:-outline-offset-2 ${focusClass}`}>
            <X aria-hidden='true' size={18} />
          </button>
        )}
      </div>
      <p role='status' className={message ? 'text-sm text-neutral-muted' : 'sr-only'}>{message}</p>
      {auditResults.length > 0 && (
        <p className='text-sm text-neutral-muted'>{copy.findingsCoverage[lang]}</p>
      )}
      {visibleCount > 0 && (
        <div className='overflow-hidden rounded border border-neutral-border bg-surface-base'>
          {groups.map(({ id, results, action }) => results.length > 0 && (
            <section key={id} aria-labelledby={`${inputId}-${id}`} className='border-b border-neutral-border last:border-b-0'>
              <h2 id={`${inputId}-${id}`} className='border-b border-neutral-border bg-surface-sunken px-3 py-2 font-display text-lg font-semibold text-neutral-text'>
                {copy[id][lang]}
              </h2>
              <ul className='divide-y divide-neutral-border' role='list'>
                {results.map(result => (
                  <li key={result.key ?? result.href}>
                    <Link
                      href={result.href}
                      prefetch={false}
                      onClick={handleNavigate}
                      className={`flex min-h-11 flex-wrap items-center gap-x-2 px-3 py-2 text-sm text-neutral-text [overflow-wrap:anywhere] hover:bg-surface-elevated hover:underline focus-visible:-outline-offset-2 ${focusClass}`}>
                      {id === 'articles' && <span className='font-mono text-neutral-muted'>{result.context}</span>}
                      <span lang={id === 'counties' ? undefined : 'en'} className='min-w-0 font-semibold'>{result.title}</span>
                      {id === 'findings' && result.context && (
                        <span lang='en' className='w-full text-neutral-muted'>{result.context}</span>
                      )}
                      {action && <span className='w-full text-neutral-muted'>{action}</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </search>
  );
}
