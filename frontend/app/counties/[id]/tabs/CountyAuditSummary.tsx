import { DataRow } from '@/components/ui/StatCard';
import { normalizeCountyName } from '@/lib/counties/regions';
import { evidenceUrl } from '@/lib/evidence/qualification';
import { useLang } from '@/lib/i18n/LangProvider';
import { AUDITS_MESSAGES } from '@/lib/i18n/messages/audits';
import { COUNTY_AUDIT_SUMMARY_MESSAGES } from '@/lib/i18n/messages/countyDetail';
import type { AuditFinding } from '@/types';
import { useId } from 'react';

const SEVERITIES = [
  { id: 'critical', label: 'audits.severity_serious', fill: 'bg-signal-alarm' },
  { id: 'warning', label: 'audits.severity_warning', fill: 'bg-signal-caution-fill' },
  { id: 'info', label: 'audits.severity_note', fill: 'bg-chart-context' },
] as const;

const OFFICES = ['executive', 'assembly'] as const;
type Office = (typeof OFFICES)[number];

function countyKey(name: string) {
  const key = normalizeCountyName(name);
  return key === 'nairobicity' ? 'nairobi' : key;
}

function auditedOffice(label: string | null | undefined, county: string): Office | null {
  if (!label || !county) return null;
  const front = /^county\s+(assembly|executive)\s+of\s+(.+)$/i.exec(label);
  const back = /^(.+?)\s+county\s+(assembly|executive)$/i.exec(label);
  const name = front?.[2] ?? back?.[1];
  const role = front?.[1] ?? back?.[2];
  if (!name || !role || countyKey(name) !== county) return null;
  return role.toLowerCase() === 'assembly' ? 'assembly' : 'executive';
}

export default function CountyAuditSummary({ countyName, findings, reportedCount }: {
  countyName?: string | null;
  findings: AuditFinding[];
  reportedCount: number;
}) {
  const { lang } = useLang();
  const id = useId();
  const number = new Intl.NumberFormat(lang === 'sw' ? 'sw-KE' : 'en-KE');
  const copy = (key: keyof typeof COUNTY_AUDIT_SUMMARY_MESSAGES) => COUNTY_AUDIT_SUMMARY_MESSAGES[key][lang];
  const years = new Map<number, number>();
  const severities = new Map<AuditFinding['severity'], number>();
  const offices = new Map<Office, number>();
  const county = typeof countyName === 'string' ? countyKey(countyName) : '';
  const currentYear = new Date().getUTCFullYear();
  let dated = 0;
  let classified = 0;
  let attributed = 0;
  for (const finding of findings) {
    if (!evidenceUrl(finding.source_url)) continue;
    const year = String(finding.audit_year ?? '');
    if (/^[12]\d{3}$/.test(year) && Number(year) <= currentYear) {
      const value = Number(year);
      years.set(value, (years.get(value) ?? 0) + 1);
      dated += 1;
    }
    if (SEVERITIES.some(level => level.id === finding.severity)) {
      severities.set(finding.severity, (severities.get(finding.severity) ?? 0) + 1);
      classified += 1;
    }
    const office = auditedOffice(finding.audited_entity_name, county);
    if (office) {
      offices.set(office, (offices.get(office) ?? 0) + 1);
      attributed += 1;
    }
  }
  const total = findings.length;
  const coverage = (key: 'missingYear' | 'missingSeverity' | 'missingOffice', count: number) =>
    count < total && (
      <p className='text-sm text-neutral-muted'>
        {copy(key).replace('{known}', number.format(count)).replace('{total}', number.format(total))}
      </p>
    );
  const yearRows = Array.from(years.entries()).sort(([left], [right]) => left - right);
  const tallest = Math.max(1, ...yearRows.map(([, count]) => count));
  const levels = SEVERITIES.flatMap(level => {
    const count = severities.get(level.id);
    return count == null ? [] : [{ ...level, count }];
  });

  return (
    <section aria-labelledby={id} className='audit-panel space-y-3 p-4'>
      <h3 id={id} className='font-display text-xl font-semibold text-neutral-text'>{copy('title')}</h3>
      {!total ? <p className='text-sm text-neutral-muted'>{copy('empty')}</p> : <>
        <p className='text-sm text-neutral-muted'>{copy('collection').replace('{count}', number.format(total))}</p>
        {total !== reportedCount && <p className='text-sm text-neutral-muted'>{copy('incompleteCollection')}</p>}
        <div className='grid min-w-0 gap-4 lg:grid-cols-2'>
          <section aria-labelledby={`${id}-year`} className='min-w-0 space-y-2'>
            <h4 id={`${id}-year`} className='text-sm font-semibold'>{copy('year')}</h4>
            {dated > 0 && (
              <ul role='list' className='flex flex-wrap gap-1 text-sm text-neutral-text'>
                {yearRows.map(([year, count]) => (
                  <li key={year} className='flex min-w-[3rem] flex-col items-center text-center tabular-nums'>
                    <span className='order-2 pt-1'>{year}<span className='sr-only'> · </span></span>
                    <div className='order-1 flex min-h-14 w-full flex-col items-center justify-end border-b border-neutral-muted'>
                      <span className='font-semibold'>
                        {number.format(count)}<span className='sr-only'> {AUDITS_MESSAGES['audits.year_count'][lang]}</span>
                      </span>
                      <span aria-hidden='true' className='w-2/3 rounded-t-sm border border-neutral-muted bg-chart-context'
                        style={{ height: `${count / tallest * 32}px` }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {coverage('missingYear', dated)}
          </section>
          <section aria-labelledby={`${id}-severity`} className='min-w-0 space-y-2'>
            <h4 id={`${id}-severity`} className='text-sm font-semibold'>{AUDITS_MESSAGES['audits.severity_title'][lang]}</h4>
            {levels.length > 0 && <>
              {classified === total && <div aria-hidden='true' className='flex h-7 gap-0.5' data-county-audit-severity-plot>
                {levels.map(level => (
                  <span key={level.id} className={`min-w-0 rounded-sm border border-neutral-muted ${level.fill}`}
                    style={{ flex: `${level.count} 1 0%` }} />
                ))}
              </div>}
              <ul role='list' className='flex flex-wrap gap-x-3 gap-y-1 text-sm text-neutral-text'>
                {levels.map(level => (
                  <li key={level.id} className='flex items-center gap-1.5'>
                    <span aria-hidden='true' className={`size-2.5 rounded-sm border border-neutral-muted ${level.fill}`} />
                    {AUDITS_MESSAGES[level.label][lang]} <strong className='tabular-nums'>{number.format(level.count)}</strong>
                  </li>
                ))}
              </ul>
              <p className='text-sm text-neutral-muted'>{copy('severityBasis')}</p>
            </>}
            {coverage('missingSeverity', classified)}
          </section>
          <section aria-labelledby={`${id}-office`} className='min-w-0 space-y-2 lg:col-span-2'>
            <h4 id={`${id}-office`} className='text-sm font-semibold'>{copy('offices')}</h4>
            {attributed > 0 && <dl>
              {OFFICES.map(office => {
                const count = offices.get(office);
                return count == null ? null : <DataRow key={office} label={copy(office)} value={number.format(count)} />;
              })}
            </dl>}
            {coverage('missingOffice', attributed)}
          </section>
        </div>
      </>}
    </section>
  );
}
