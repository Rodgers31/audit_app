'use client';

import InfoSheet from '@/components/ui/InfoSheet';
import type { FindingsFilters } from '@/lib/api/audits';
import { apiClient } from '@/lib/api/axios';
import { buildUrlWithParams } from '@/lib/api/endpoints';
import { apiGet } from '@/lib/api/request';
import type { Lang } from '@/lib/i18n/messages';
import { AUDITS_MESSAGES, auditSectionLabel } from '@/lib/i18n/messages/audits';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, X } from 'lucide-react';
import { useId, useState } from 'react';
import { FINDING_SEVERITY } from './auditFindingPresentation';

export type FindingFilterKey = 'county_id' | 'year' | 'severity' | 'query_type' | 'audit_opinion' | 'status';
type Copy = (key: keyof typeof AUDITS_MESSAGES) => string;
type Option = { value: string; label: string };
type Filter = { key: FindingFilterKey; label: string; placeholder: string; options: Option[] };

async function loadCountyOptions(signal: AbortSignal): Promise<Option[]> {
  // /counties uses geographic route IDs. The findings filter accepts only
  // the Entity primary key published by the county-scoped directory.
  const url = buildUrlWithParams('/entities', { country: 'KEN', entity_type: 'county', limit: 100 });
  const { data } = await apiGet<unknown>(apiClient, url, signal);
  if (!Array.isArray(data)) throw new Error('Audit county options unavailable');
  const counties = new Map<string, string>();
  for (const row of data) {
    if (!row || row.type !== 'county' || !Number.isInteger(row.id) || row.id < 1 || row.id > 2_147_483_647 ||
      typeof row.canonical_name !== 'string' || !row.canonical_name.trim()) continue;
    counties.set(String(row.id), row.canonical_name.trim().replace(/ County$/i, ''));
  }
  return Array.from(counties, ([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, 'en-KE'));
}

function FilterSelect({ filter, value, onChange, onFocus }: {
  filter: Filter; value: string; onChange: (value: string) => void; onFocus?: () => void;
}) {
  const id = useId();
  return (
    <div className='flex min-w-0 flex-col gap-1'>
      <label htmlFor={id} className='text-xs font-semibold text-neutral-muted'>{filter.label}</label>
      <div className='relative min-w-0'>
        <select id={id} value={value} onFocus={onFocus} onChange={event => onChange(event.currentTarget.value)}
          className='min-h-11 w-full min-w-0 max-w-full appearance-none rounded border border-neutral-border bg-surface-base pl-3 pr-9 text-base text-neutral-text'>
          <option value=''>{filter.placeholder}</option>
          {filter.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
        <ChevronDown size={16} aria-hidden='true' className='pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-neutral-muted' />
      </div>
    </div>
  );
}

export default function AuditFindingFilters({
  filters, fixedCounty, hydrated, years, sections, opinions, lang, copy, onChange, onRemove,
}: {
  filters: FindingsFilters; fixedCounty: boolean; hydrated: boolean; years: number[]; sections: string[];
  opinions: string[]; lang: Lang; copy: Copy; onChange: (key: FindingFilterKey, value: string) => void;
  onRemove: (key: FindingFilterKey) => void;
}) {
  const [wantsCounties, setWantsCounties] = useState(false);
  const counties = useQuery({
    queryKey: ['audit', 'county-filter-entities'],
    queryFn: ({ signal }) => loadCountyOptions(signal),
    enabled: wantsCounties && !fixedCounty,
    staleTime: 60 * 60 * 1000,
  });
  const county: Filter = { key: 'county_id', label: copy('audits.county'), placeholder: copy('audits.all_counties'), options: counties.data ?? [] };
  const year: Filter = { key: 'year', label: copy('audits.year'), placeholder: copy('audits.all_years'), options: years.map(value => ({ value: String(value), label: String(value) })) };
  const section: Filter = { key: 'query_type', label: copy('audits.section'), placeholder: copy('audits.all_sections'), options: sections.map(value => ({ value, label: auditSectionLabel(value, lang) })) };
  const severity: Filter = {
    key: 'severity', label: copy('audits.severity'), placeholder: copy('audits.all'),
    options: Object.entries(FINDING_SEVERITY).map(([value, { label }]) => ({ value: value.toUpperCase(), label: copy(label) })),
  };
  const opinion: Filter = { key: 'audit_opinion', label: copy('audits.opinion'), placeholder: copy('audits.all'), options: opinions.map(value => ({ value, label: value })) };
  const status: Filter = { key: 'status', label: copy('audits.status'), placeholder: copy('audits.all'), options: ['Unresolved', 'Resolved', 'Partially Resolved'].map(value => ({ value, label: value })) };
  const core = [...(fixedCounty ? [] : [county]), year, severity, section];
  const selected = [...core, opinion, status].flatMap(filter => {
    const value = filters[filter.key];
    if (value == null || value === '') return [];
    const label = filter.options.find(option => option.value === String(value))?.label ?? String(value);
    return [{ ...filter, selectedLabel: label }];
  });
  const desktop = [...(fixedCounty ? [] : [county]), year, section, ...(opinions.length ? [opinion] : []), severity, status];
  const countyStatus = counties.isError ? (
    <div className='space-y-2'>
      <p role='alert'>{copy('audits.counties_error')}</p>
      <button type='button' className='audit-control underline' onClick={() => void counties.refetch()}>{copy('audits.retry')}</button>
    </div>
  ) : counties.isLoading ? <p role='status'>{copy('audits.counties_loading')}</p> : null;

  return <>
    <fieldset aria-labelledby='audit-findings-heading' disabled={!hydrated} className='min-w-0 space-y-2 md:hidden'>
      <div className='grid grid-cols-2 gap-2'>
        {core.map(filter => (
          <InfoSheet key={filter.key} title={filter.label} trigger={props => (
            <button {...props} type='button' onClick={() => {
              if (filter.key === 'county_id') setWantsCounties(true);
              props.onClick();
            }} className='audit-control min-w-0 justify-between text-left disabled:text-neutral-muted disabled:opacity-100'>
              <span className='min-w-0 break-words'>{filter.label}</span><ChevronDown aria-hidden='true' size={16} className='shrink-0' />
            </button>
          )}>
            {filter.key === 'county_id' && countyStatus}
            {filter.options.length === 0 && !(filter.key === 'county_id' && countyStatus) && (
              <p className='text-neutral-muted'>{copy('audits.filter_options_unavailable')}</p>
            )}
            <ul className='divide-y divide-neutral-border' role='list'>
              {[{ value: '', label: filter.placeholder }, ...filter.options].map(option => <li key={option.value}>
                <button type='button' aria-pressed={String(filters[filter.key] ?? '') === option.value}
                  className='min-h-11 w-full break-words rounded px-2 py-2 text-left hover:bg-surface-sunken aria-pressed:font-semibold aria-pressed:text-signal-good'
                  onClick={event => {
                    onChange(filter.key, option.value);
                    event.currentTarget.closest('dialog')?.close();
                  }}>{option.label}</button>
              </li>)}
            </ul>
          </InfoSheet>
        ))}
      </div>
      {selected.length > 0 && (
        <ul aria-label={copy('audits.active_filters')} role='list' className='flex flex-wrap gap-2'>
          {selected.map(({ key, label, selectedLabel }) => <li key={key} className='min-w-0 max-w-full'>
            <button type='button' className='audit-control max-w-full text-left text-signal-good'
              aria-label={copy('audits.remove_filter').replace('{filter}', () => label).replace('{value}', () => selectedLabel)}
              onClick={() => onRemove(key)}>
              <span className='min-w-0 break-words'>{selectedLabel}</span><X aria-hidden='true' size={16} className='shrink-0' />
            </button>
          </li>)}
        </ul>
      )}
    </fieldset>
    <fieldset aria-labelledby='audit-findings-heading' disabled={!hydrated} className='hidden min-w-0 space-y-2 md:block'>
      <div className='grid min-w-0 grid-cols-3 gap-3 xl:grid-cols-6'>
        {desktop.map(filter => (
          <FilterSelect key={filter.key} filter={filter} value={String(filters[filter.key] ?? '')}
            onChange={value => onChange(filter.key, value)} onFocus={filter.key === 'county_id' ? () => setWantsCounties(true) : undefined} />
        ))}
      </div>
      {countyStatus}
    </fieldset>
  </>;
}
