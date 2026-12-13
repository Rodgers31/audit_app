'use client';

import type { AuditStatistics } from '@/lib/api/audits';
import { useLang } from '@/lib/i18n/LangProvider';
import { AUDITS_MESSAGES } from '@/lib/i18n/messages/audits';
import { useAuditStatistics } from '@/lib/react-query/useAudits';
import { useId, useState } from 'react';

const INITIAL_COUNT = 10;

function readRanking(data: AuditStatistics | undefined) {
  const rows = data?.county_critical_ranking;
  if (!Array.isArray(rows) || !rows.every(row => row &&
    Number.isSafeInteger(row.entity_id) && row.entity_id > 0 &&
    typeof row.county === 'string' && row.county.trim() &&
    Number.isSafeInteger(row.critical_count) && row.critical_count > 0)) return null;
  if (new Set(rows.map(row => row.entity_id)).size !== rows.length) return null;
  return rows;
}

export default function AuditCountyRanking() {
  const { lang } = useLang();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const { data, isPending, isError, isFetching, refetch } = useAuditStatistics();
  const copy = (key: keyof typeof AUDITS_MESSAGES) => AUDITS_MESSAGES[key][lang];
  const number = new Intl.NumberFormat(lang === 'sw' ? 'sw-KE' : 'en-KE');
  const rows = readRanking(data);
  const max = Math.max(1, ...(rows ?? []).map(row => row.critical_count));
  return (
    <section aria-labelledby={id} className='min-w-0 space-y-3'>
      <h2 id={id} className='font-display text-xl text-neutral-text'>{copy('audits.county_ranking_title')}</h2>
      <p className='text-sm leading-relaxed text-neutral-muted'>{copy('audits.county_ranking_limits')}</p>
      {isError ? (
        <div className='space-y-2'>
          <p role='alert' className='text-sm'>{copy('audits.county_ranking_error')}</p>
          <button type='button' className='audit-control' disabled={isFetching}
            onClick={() => void refetch({ cancelRefetch: false })}>
            {copy(isFetching ? 'audits.county_ranking_loading' : 'audits.retry')}
          </button>
        </div>
      ) : isPending ? (
        <p role='status' className='text-sm text-neutral-muted'>{copy('audits.county_ranking_loading')}</p>
      ) : rows === null ? (
        <p role='status' className='text-sm text-neutral-muted'>{copy('audits.county_ranking_unavailable')}</p>
      ) : rows.length === 0 ? (
        <p role='status' className='text-sm text-neutral-muted'>{copy('audits.county_ranking_empty')}</p>
      ) : (
        <>
          <ol id={`${id}-rows`} role='list' aria-label={copy('audits.county_ranking_title')}
            className='divide-y divide-neutral-border border-y border-neutral-border text-sm text-neutral-text'>
            {(expanded ? rows : rows.slice(0, INITIAL_COUNT)).map(row => (
              <li key={row.entity_id} className='grid grid-cols-[minmax(0,1.25fr)_minmax(1rem,1fr)_auto] items-center gap-2 py-2'>
                <span className='min-w-0 font-medium [overflow-wrap:anywhere]'>{row.county}</span>
                <span aria-hidden='true' className='min-w-0 rounded-sm bg-surface-sunken'>
                  <span className='block h-3 rounded-sm border border-neutral-muted bg-chart-teal'
                    style={{ width: `${row.critical_count / max * 100}%` }} />
                </span>
                <span className='text-right font-semibold tabular-nums'>
                  {number.format(row.critical_count)}<span className='sr-only'> {copy('audits.year_count')}</span>
                </span>
              </li>
            ))}
          </ol>
          {rows.length > INITIAL_COUNT && (
            <button type='button' className='audit-control underline' aria-expanded={expanded}
              aria-controls={`${id}-rows`} onClick={() => setExpanded(current => !current)}>
              {expanded ? copy('audits.county_ranking_show_top')
                : copy('audits.county_ranking_show_all').replace('{count}', number.format(rows.length))}
            </button>
          )}
          <p className='text-sm leading-relaxed text-neutral-muted'>{copy('audits.county_ranking_scope')}</p>
        </>
      )}
    </section>
  );
}
