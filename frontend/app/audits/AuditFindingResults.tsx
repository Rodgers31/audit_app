'use client';

import CorrectionEntry from '@/components/corrections/CorrectionEntry';
import { getAuditFindings, type FindingsFilters, type FindingsListData } from '@/lib/api/audits';
import type { Lang } from '@/lib/i18n/messages';
import { AUDITS_MESSAGES, auditSectionLabel } from '@/lib/i18n/messages/audits';
import { SSR_HYDRATED_STALE_TIME_MS } from '@/lib/react-query/isr';
import { auditFindingsKey, useAuditFindings } from '@/lib/react-query/useAudits';
import { useQueries } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import AuditFindingsDesktop from './AuditFindingsDesktop';
import { FINDING_SEVERITY, formatFindingAmount } from './auditFindingPresentation';

const PAGE_SIZE = 20;
type Copy = (key: keyof typeof AUDITS_MESSAGES) => string;
type Query = ReturnType<typeof useAuditFindings>;
type ResultsProps = {
  filters: FindingsFilters; title: string; lang: Lang; copy: Copy; hasActiveFilters: boolean; focusHeading: () => void;
};

function checkedPage(data: FindingsListData | undefined, page: number) {
  if (!data || data.page !== page || data.limit !== PAGE_SIZE || !Array.isArray(data.items) ||
    !Number.isSafeInteger(data.total) || data.total < 0 || data.items.length > PAGE_SIZE ||
    data.items.some(item => !item || !Number.isSafeInteger(item.id) || item.id < 1) ||
    (data.items.length ? (page - 1) * PAGE_SIZE + data.items.length > data.total : (page - 1) * PAGE_SIZE < data.total)) return undefined;
  return data;
}

function Retry({ text, copy, retry, busy }: { text: string; copy: Copy; retry: () => void; busy: boolean }) {
  return <div className='space-y-2 text-sm text-neutral-muted'>
    <p role='alert'>{text}</p>
    <button type='button' onClick={retry} disabled={busy} className='audit-control underline'>{copy('audits.retry')}</button>
  </div>;
}

function DesktopResults({ filters, lang, copy, hasActiveFilters, focusHeading, first }: ResultsProps & { first: Query }) {
  const [page, setPage] = useState(1);
  const focusAfterPaging = useRef(false);
  const later = useAuditFindings({ ...filters, page }, { enabled: page !== 1 });
  const query = page === 1 ? first : later;
  const findings = checkedPage(query.data, page);
  const items = findings ? Array.from(new Map(findings.items.map(item => [item.id, item])).values()) : [];
  const pages = findings ? Math.ceil(findings.total / PAGE_SIZE) : 0;
  const number = new Intl.NumberFormat(lang === 'sw' ? 'sw-KE' : 'en-KE');
  useLayoutEffect(() => {
    if (focusAfterPaging.current && !query.isLoading) {
      focusAfterPaging.current = false;
      focusHeading();
    }
  }, [focusHeading, query.isLoading, page]);
  function changePage(next: number) {
    focusAfterPaging.current = true;
    setPage(next);
  }

  return <div className='hidden min-w-0 space-y-4 md:block'>
    {query.isLoading ? <p role='status' className='py-8 text-sm text-neutral-muted'>{copy('audits.findings_loading')}</p>
      : !findings ? <Retry text={copy('audits.findings_error')} copy={copy} retry={() => void query.refetch()} busy={query.isFetching} />
      : <>
        {query.isError && <Retry text={copy('audits.findings_refresh_error')} copy={copy} retry={() => void query.refetch()} busy={query.isFetching} />}
        {items.length > 0 ? <>
          <div className='flex flex-wrap justify-between gap-x-3 text-sm text-neutral-muted'>
            <p role='status'>
              {copy('audits.findings_range')
                .replace('{first}', number.format((page - 1) * PAGE_SIZE + 1))
                .replace('{last}', number.format((page - 1) * PAGE_SIZE + items.length))
                .replace('{total}', number.format(findings.total))}
            </p>
            <p>{copy('audits.sort_current_page')}</p>
          </div>
          <AuditFindingsDesktop key={page} items={items} lang={lang} />
        </> : <p role='status' className='py-8 text-sm text-neutral-muted'>
          {copy(hasActiveFilters ? 'audits.findings_no_match' : 'audits.findings_empty')}
        </p>}
        {(pages > 1 || page > 1) && <div className='flex items-center justify-between pt-2'>
          <button type='button' onClick={() => changePage(page - 1)} disabled={page <= 1} className='audit-control'>
            <ChevronLeft size={16} aria-hidden='true' /> {copy('audits.findings_previous')}
          </button>
          {page <= pages && <span className='text-sm text-neutral-muted'>
            {copy('audits.findings_page_of').replace('{page}', number.format(page)).replace('{total}', number.format(pages))}
          </span>}
          <button type='button' onClick={() => changePage(page + 1)} disabled={page >= pages} className='audit-control'>
            {copy('audits.findings_next')} <ChevronRight size={16} aria-hidden='true' />
          </button>
        </div>}
      </>}
  </div>;
}

function MobileResults({ filters, title, lang, copy, hasActiveFilters, first }: ResultsProps & { first: Query }) {
  const [requested, setRequested] = useState(1);
  const list = useRef<HTMLUListElement>(null);
  const focusIndex = useRef<number | null>(null);
  const additional = useQueries({
    queries: Array.from({ length: requested - 1 }, (_, index) => {
      const pageFilters = { ...filters, page: index + 2 };
      return {
        queryKey: auditFindingsKey(pageFilters),
        queryFn: ({ signal }: { signal: AbortSignal }) => getAuditFindings(pageFilters, signal),
        staleTime: SSR_HYDRATED_STALE_TIME_MS,
      };
    }),
  });
  const firstPage = checkedPage(first.data, 1);
  const rows = new Map<number, FindingsListData['items'][number]>();
  let loaded = 0;
  for (const [index, query] of Array.from([first, ...additional].entries())) {
    const page = checkedPage(query.data, index + 1);
    // Every request carries its own offset and a total from its own query.
    // Stop at the first gap or changed total rather than mixing snapshots.
    if (!page || page.total !== firstPage?.total) break;
    loaded++;
    for (const item of page.items) if (!rows.has(item.id)) rows.set(item.id, item);
  }
  const next = loaded > 0 ? additional[loaded - 1] : undefined;
  const appendBusy = Boolean(next?.isPending || next?.isFetching);
  const appendFailed = Boolean(next && !appendBusy);
  const changed = next?.data != null && next.data.total !== firstPage?.total;
  const remaining = firstPage ? Math.max(0, firstPage.total - loaded * PAGE_SIZE) : 0;
  const number = new Intl.NumberFormat(lang === 'sw' ? 'sw-KE' : 'en-KE');
  useLayoutEffect(() => {
    const index = focusIndex.current;
    if (index == null || index >= rows.size) return;
    focusIndex.current = null;
    list.current?.children[index]?.querySelector<HTMLElement>('h3')?.focus();
  }, [rows.size]);

  function loadMore(fromKeyboard: boolean) {
    if (fromKeyboard) focusIndex.current = rows.size;
    setRequested(loaded + 1);
  }

  return <div className='min-w-0 space-y-4 md:hidden'>
    {first.isLoading ? <p role='status' className='py-8 text-sm text-neutral-muted'>{copy('audits.findings_loading')}</p>
      : !firstPage ? <Retry text={copy('audits.findings_error')} copy={copy} retry={() => void first.refetch()} busy={first.isFetching} />
      : <>
        {first.isError && <Retry text={copy('audits.findings_refresh_error')} copy={copy} retry={() => void first.refetch()} busy={first.isFetching} />}
        {rows.size === 0 ? <p role='status' className='py-8 text-sm text-neutral-muted'>
          {copy(hasActiveFilters ? 'audits.findings_no_match' : 'audits.findings_empty')}
        </p> : <>
          <ul ref={list} role='list' aria-label={title} className='space-y-2'>
            {Array.from(rows.values(), finding => <MobileFindingCard key={finding.id} finding={finding} lang={lang} />)}
          </ul>
          <div className='space-y-2 text-center text-sm text-neutral-muted'>
            <p role='status'>
              {copy('audits.findings_showing').replace('{count}', number.format(rows.size)).replace('{total}', number.format(firstPage.total))}
            </p>
            {appendFailed ? <Retry text={copy(changed ? 'audits.findings_changed' : 'audits.findings_more_error')} copy={copy}
              busy={appendBusy} retry={() => {
                if (changed) void first.refetch();
                void next?.refetch();
              }} />
              : (remaining > 0 || appendBusy) && <button type='button' disabled={appendBusy} className='audit-control'
                onClick={event => loadMore(event.detail === 0)}>
                {appendBusy ? copy('audits.findings_loading') : copy('audits.findings_show_more').replace('{count}', number.format(Math.min(PAGE_SIZE, remaining)))}
              </button>}
          </div>
        </>}
      </>}
  </div>;
}

export default function AuditFindingResults(props: ResultsProps) {
  const first = useAuditFindings(props.filters);
  return <>
    <MobileResults {...props} first={first} />
    <DesktopResults {...props} first={first} />
  </>;
}

function MobileFindingCard({ finding, lang }: { finding: FindingsListData['items'][number]; lang: Lang }) {
  const copy = (key: keyof typeof AUDITS_MESSAGES) => AUDITS_MESSAGES[key][lang];
  const severity = FINDING_SEVERITY[finding.severity.toLowerCase()];

  return (
    <li className='min-w-0 space-y-2 rounded border border-neutral-border bg-surface-base p-3 [overflow-wrap:anywhere]'>
      <p className='flex flex-wrap items-baseline gap-x-2 text-audit-label text-neutral-muted'>
        <span className='min-w-0'>
          {finding.audited_entity_name ?? copy('audits.institution_not_identified')}
        </span>
        {finding.audit_year != null && (
          <span className='font-mono'><span aria-hidden='true'>· </span>{finding.audit_year}</span>
        )}
      </p>
      <h3 tabIndex={-1} className='scroll-mt-32 text-sm font-bold text-neutral-text'>
        {finding.finding_title ?? finding.finding_text}
      </h3>
      <p className='flex flex-wrap items-baseline gap-x-2 gap-y-1 text-audit-label text-neutral-muted'>
        <span className={`rounded bg-surface-sunken px-1.5 font-semibold ${severity?.tone ?? 'text-neutral-text'}`}>
          {severity ? copy(severity.label) : finding.severity}
        </span>
        <span>
          {finding.amount == null
            ? copy('audits.amount_not_stated')
            : `${copy('audits.finding_amount')}: ${formatFindingAmount(finding.amount)}`}
        </span>
        {finding.query_type && (
          <span>{copy('audits.section')}: {auditSectionLabel(finding.query_type, lang)}</span>
        )}
      </p>
      {finding.source_document_url && (
        <a
          href={finding.source_document_url}
          target='_blank'
          rel='noopener noreferrer'
          className='inline-flex min-h-11 min-w-11 max-w-full items-center gap-1 text-audit-label font-semibold text-signal-good underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2'>
          <span className='min-w-0'>
            {copy('audits.finding_source')}
            {finding.page_ref && <> <span className='font-mono'>{finding.page_ref}</span></>}
          </span>
          <ExternalLink className='h-3 w-3 shrink-0' aria-hidden='true' />
        </a>
      )}
      {finding.source_document_url && <CorrectionEntry path='/audits' findingId={finding.id} />}
    </li>
  );
}
