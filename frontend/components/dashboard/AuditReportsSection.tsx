'use client';

import { SkeletonCard } from '@/components/ui/Skeleton';
import { useLang } from '@/lib/i18n/LangProvider';
import type { TranslationKey } from '@/lib/i18n/messages';
import type { ModifiedOpinion } from '@/lib/api/audits';
import { topStatedFindings, useFederalAuditsHomeSummary } from '@/lib/react-query/useAudits';
import { ArrowRight, ChevronRight, ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';

/* ─── helpers ─── */
function fmtKES(val: number): string {
  if (val >= 1_000_000_000_000) return `${(val / 1_000_000_000_000).toFixed(1)}T`;
  if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(1)}B`;
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  return val.toLocaleString();
}

const shortMinistry = (n: string) =>
  n
    .replace(/^Ministry of /, '')
    .replace(/^The /, '')
    .replace('National Treasury and Economic Planning', 'National Treasury')
    .replace(', Housing & Urban Development', '')
    .replace(' and ', ' & ');

const SEV_CFG: Record<
  'CRITICAL' | 'WARNING' | 'INFO',
  { color: string; labelKey: TranslationKey; text: string }
> = {
  CRITICAL: { color: 'var(--gov-copper, #C94A4A)', labelKey: 'home.audits.sev_critical', text: 'text-signal-alarm' },
  WARNING: { color: 'var(--gov-gold, #D9A441)', labelKey: 'home.audits.sev_significant', text: 'text-signal-caution' },
  INFO: { color: 'var(--gov-sage, #4A7C5C)', labelKey: 'home.audits.sev_minor', text: 'text-neutral-muted' },
};

/* ─── SVG donut ─── */
function SeverityDonut({ sev }: { sev: Record<string, number> }) {
  const { t } = useLang();
  // The rendered count is the real sum. The `|| 1` denominator exists ONLY
  // to keep the arc arithmetic finite — it must never surface as a count
  // (it used to: an empty severity map rendered as "1 findings").
  const total = Object.values(sev).reduce((a, b) => a + b, 0);
  const denom = total || 1;
  const r = 44;
  const circ = 2 * Math.PI * r;
  let offset = 0;

  const arcs = (['CRITICAL', 'WARNING', 'INFO'] as const).map((level) => {
    const pct = (sev[level] || 0) / denom;
    const dash = circ * pct;
    const arc = { level, dash, gap: circ - dash, offset, color: SEV_CFG[level].color };
    offset += dash;
    return arc;
  });

  return (
    <div className='relative w-[140px] h-[140px] flex-shrink-0'>
      <svg viewBox='0 0 100 100' className='w-full h-full -rotate-90'>
        <circle cx='50' cy='50' r={r} fill='none' stroke='#E2DDD5' strokeWidth='10' opacity='0.3' />
        {arcs.map((a) => (
          <circle
            key={a.level}
            cx='50'
            cy='50'
            r={r}
            fill='none'
            stroke={a.color}
            strokeWidth='10'
            strokeDasharray={`${a.dash} ${a.gap}`}
            strokeDashoffset={-a.offset}
            strokeLinecap='round'
            className='motion-safe:transition-[stroke-dasharray,stroke-dashoffset] duration-700'
          />
        ))}
      </svg>
      <div className='absolute inset-0 flex flex-col items-center justify-center'>
        <span className='font-display text-audit-stat font-semibold text-neutral-text leading-none'>{total}</span>
        <span className='text-xs text-neutral-muted mt-0.5'>{t('home.audits.findings_label')}</span>
      </div>
    </div>
  );
}

/* ═══════════════ MAIN COMPONENT ═══════════════ */
export default function AuditReportsSection() {
  const { t } = useLang();
  const { data, isLoading, error } = useFederalAuditsHomeSummary();
  const [expandedFinding, setExpandedFinding] = useState<number | null>(null);

  // Derived data
  const { sev, sevTotal, topFindings, ministryBars } = useMemo(() => {
    if (!data)
      return {
        sev: {} as Record<string, number>,
        sevTotal: 0,
        topFindings: [],
        ministryBars: [],
      };

    const s: Record<string, number> = {};
    for (const [k, v] of Object.entries(data.by_severity || {})) {
      const key = k.toUpperCase();
      s[key] = (s[key] || 0) + v;
    }

    const maxMinistry = Math.max(...(data.top_ministries || []).map((m) => m.finding_count), 1);

    const statedFindings = topStatedFindings(data.findings ?? []);
    return {
      sev: s,
      // Real sum — 0 means 0. Guards against division live at use sites.
      sevTotal: Object.values(s).reduce((a, b) => a + b, 0),
      // "Largest findings" means largest STATED figure — one computation,
      // shared with the homepage prefetch, which ships only these rows.
      // The trimmed API keeps one cited row when none has a stated amount.
      // Show that row instead of an empty findings list beside a nonzero count.
      topFindings: statedFindings.length > 0 ? statedFindings : (data.findings ?? []).slice(0, 1),
      ministryBars: (data.top_ministries || []).slice(0, 5).map((m) => ({
        ...m,
        pct: (m.finding_count / maxMinistry) * 100,
        short: shortMinistry(m.ministry),
      })),
    };
  }, [data]);

  /* ─── Loading / Error ─── */
  if (isLoading) {
    return <SkeletonCard className='min-h-[400px]' />;
  }
  if (error || !data) {
    return (
      <div className='audit-panel p-10 flex flex-col items-center justify-center min-h-[400px] gap-2'>
        <p className='text-xs text-neutral-muted'>{t('home.audits.unavailable')}</p>
      </div>
    );
  }

  const headline = data.headline;
  const OPINION_KEY: Record<ModifiedOpinion, TranslationKey> = {
    Adverse: 'home.audits.adverse',
    Disclaimer: 'home.audits.disclaimer',
    Qualified: 'home.audits.qualified',
  };
  // One line per gate reason, each saying what is actually wrong with those
  // rows. A single "held back for lack of a traceable source document" line
  // used to count the unreadable-text row under a reason it did not have.
  const WITHHELD_KEY: Record<string, TranslationKey> = {
    source_document_has_no_url: 'home.audits.withheld_source_document_has_no_url',
    source_document_has_invalid_url: 'home.audits.withheld_source_document_has_invalid_url',
    finding_text_unreadable_cid: 'home.audits.withheld_finding_text_unreadable_cid',
    no_page_reference: 'home.audits.withheld_no_page_reference',
  };
  const withheldLines = Object.entries(data.withheld_findings_by_reason ?? {})
    .filter(([, n]) => n > 0)
    .map(([reason, n]) => {
      const key = Object.prototype.hasOwnProperty.call(WITHHELD_KEY, reason)
        ? WITHHELD_KEY[reason]
        : 'home.audits.withheld_other_publication_check';
      return t(key).replace('{n}', String(n));
    });

  // Zero publishable findings is a real state that deserves a real empty
  // state — not an empty donut over a bare button. Everything rendered
  // below comes from the response (withheld_findings, findings_reason,
  // next_expected); no schedule fact is hand-written here.
  const isEmpty = (data.findings?.length ?? 0) === 0;
  // eslint-disable-next-line local/no-zero-fallback-on-published-figure -- count of WITHHELD findings; zero withheld is a true statement
  const withheld = data.withheld_findings ?? 0;
  const nx = data.next_expected;
  const fmtWindowMonth = (iso: string) =>
    new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-KE', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  const cadenceWord = (cadence: string | null | undefined) => {
    if (cadence === 'annual') return t('home.audits.cadence_annual');
    if (cadence === 'quarterly') return t('home.audits.cadence_quarterly');
    if (cadence === 'monthly') return t('home.audits.cadence_monthly');
    return cadence ?? '';
  };
  const lagPhrase =
    nx?.lag != null
      ? t(nx.lag_unit === 'days' ? 'home.audits.lag_days' : 'home.audits.lag_months').replace(
          '{lag}',
          String(nx.lag)
        )
      : '';
  const windowSentence =
    nx?.window_start && nx?.window_end
      ? t('home.audits.empty_window')
          .replace('{publisher}', nx.publisher ?? 'Office of the Auditor-General')
          .replace('{cadence}', cadenceWord(nx.cadence))
          .replace('{lag}', lagPhrase)
          .replace('{start}', fmtWindowMonth(nx.window_start))
          .replace('{end}', fmtWindowMonth(nx.window_end))
      : null;

  return (
    <section aria-labelledby='home-audits-heading' className='audit-panel overflow-hidden'>
      {/* ════════ HEADER ════════ */}
      <div className='bg-surface-elevated px-6 sm:px-8 pt-6 pb-5 flex items-start justify-between gap-3 border-b border-neutral-border'>
        <div>
          <h2 id='home-audits-heading' className='font-display text-xl sm:text-audit-stat text-gov-dark dark:text-white leading-tight'>
            {t('home.audits.report_title')}
          </h2>
          {data.fiscal_year && (
            <p className='text-sm text-neutral-muted mt-0.5'>
              {t('home.audits.national_govt_fy').replace('{fy}', String(data.fiscal_year))}
            </p>
          )}
        </div>
        <a
          href='https://www.oagkenya.go.ke'
          target='_blank'
          rel='noopener noreferrer'
          className='inline-flex min-h-11 shrink-0 items-center gap-1 text-xs text-neutral-muted transition-colors hover:text-gov-forest dark:text-emerald-100'>
          OAG Kenya <ExternalLink aria-hidden='true' className='w-3 h-3' />
        </a>
      </div>

      {/* ════════ OPINION BANNER ════════ */}
      {/* Derived from the report's own "Basis for … Opinion" section headings
          (issue #233), each vote linked to the page it was found on. There is
          no single "national opinion": the report is a compilation of
          separately audited accounts, so this shows what was found and how
          much of the report it could be read from — never a clean bill. */}
      {headline && headline.entities_opinion_read > 0 ? (
        <div className='mx-6 sm:mx-8 my-5 rounded bg-surface-elevated border border-neutral-border px-5 py-4'>
          <div className='flex items-center gap-2 mb-2'>
            <span className='text-xs font-semibold text-neutral-text'>
              {t('home.audits.modified_title')}
            </span>
          </div>
          {headline.modified_opinions.length === 0 ? (
            <p className='text-sm text-gov-dark/80 dark:text-white/80 leading-relaxed'>
              {t('home.audits.modified_none').replace('{read}', String(headline.entities_opinion_read))}
            </p>
          ) : (
            <>
              <ul className='flex flex-wrap gap-x-5 gap-y-1 mb-2'>
                {headline.modified_opinions.map((m) => (
                  <li key={m.opinion} className='text-sm text-gov-dark dark:text-white'>
                    <span className='font-semibold'>{t(OPINION_KEY[m.opinion])}</span>{' '}
                    <span className='text-neutral-muted tabular-nums'>
                      {t('home.audits.opinion_votes')
                        .replace('{n}', String(m.entities))
                        .replace('{f}', String(m.findings))}
                    </span>
                  </li>
                ))}
              </ul>
              <ul className='space-y-0.5'>
                {headline.entities.map((e) => (
                  <li
                    key={`${e.entity}-${e.opinion}`}
                    className='text-xs text-gov-dark/80 dark:text-white/80 flex flex-wrap items-baseline gap-x-1.5'>
                    <span>{shortMinistry(e.entity)}</span>
                    <span className='text-neutral-muted'>— {t(OPINION_KEY[e.opinion])}</span>
                    {e.source_url && e.page_ref && (
                      <a
                        href={e.source_url}
                        target='_blank'
                        rel='noopener noreferrer'
                        className='inline-flex min-h-11 min-w-11 items-center gap-0.5 text-gov-forest underline underline-offset-2 dark:text-emerald-100'>
                        {e.page_ref}
                        <ExternalLink className='w-2.5 h-2.5' />
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
          <p className='text-xs text-neutral-muted mt-2 leading-relaxed'>
            {t('home.audits.modified_coverage')
              .replace('{read}', String(headline.entities_opinion_read))
              .replace('{total}', String(headline.entities_with_findings))}
          </p>
          {withheldLines.map((line) => (
            <p key={line} className='text-xs text-neutral-muted mt-1'>
              {line}
            </p>
          ))}
        </div>
      ) : (
        <div className='mx-6 sm:mx-8 my-5 rounded bg-surface-elevated border border-neutral-border px-5 py-4'>
          <div className='flex items-center gap-2 mb-2'>
            <span className='text-xs font-semibold text-neutral-text'>
              Audit opinion not yet published here
            </span>
          </div>
          <p className='text-sm text-gov-dark/70 dark:text-white/70 leading-relaxed'>
            No Auditor-General opinion is shown because none currently traces to
            a page of a published report. This is not a finding that the
            national accounts are clean.
          </p>
          {withheldLines.map((line) => (
            <p key={line} className='text-xs text-neutral-muted mt-2'>
              {line}
            </p>
          ))}
        </div>
      )}

      {/* ════════ STAT CARDS ════════ */}
      <div className='px-6 sm:px-8 mb-5 grid grid-cols-2 sm:grid-cols-4 gap-3'>
        {([
          {
            labelKey: 'home.audits.stat_votes' as TranslationKey,
            // Votes with at least one publishable extracted finding in this
            // report. Not "audited": every vote is audited, and a vote the
            // extractor found nothing under is not evidence of anything.
            value: headline?.entities_with_findings ?? '—',
            unit: null,
            href: null,
          },
          {
            labelKey: 'home.audits.stat_amount' as TranslationKey,
            // The report's own questioned total; nothing extracts it, so the
            // honest answer is an em-dash — never a fabricated sum.
            value:
              data.total_amount_questioned != null
                ? `KES ${fmtKES(data.total_amount_questioned)}`
                : '—',
            unit: null,
            href: null,
          },
          {
            labelKey: 'home.audits.stat_critical' as TranslationKey,
            value: sev.CRITICAL ?? '—',
            unit: null,
            href: null,
          },
          {
            labelKey: 'home.audits.stat_unresolved' as TranslationKey,
            // Votes whose report carries the Auditor-General's own
            // "Unresolved Prior Year Matters" paragraph. Honest "—" when
            // unavailable: a fake "0" reads as "nothing recurs".
            value: headline?.recurring_prior_year?.entities ?? '—',
            unit: headline?.recurring_prior_year ? t('home.audits.unit_votes') : null,
            href: headline?.recurring_prior_year?.source_url ?? null,
          },
        ] as const).map((s) => (
          <div
            key={s.labelKey}
            className='rounded border border-neutral-border bg-surface-elevated px-4 py-3'>
            <div className='flex items-center gap-1.5 mb-2'>
              <span className='text-xs text-neutral-muted font-medium'>
                {t(s.labelKey)}
              </span>
            </div>
            <span className={`font-display text-xl font-semibold leading-none ${s.labelKey === 'home.audits.stat_critical' ? 'text-signal-alarm' : 'text-neutral-text'}`}>
              {s.value}
            </span>
            {s.unit && ' '}
            {s.unit && (
              <span className='text-xs text-neutral-muted'>
                {s.href ? (
                  <a href={s.href} target='_blank' rel='noopener noreferrer' className='inline-flex min-h-11 min-w-11 items-center underline underline-offset-2'>
                    {s.unit}
                  </a>
                ) : (
                  s.unit
                )}
              </span>
            )}
          </div>
        ))}
      </div>

      {/* The partial, stated as a partial.
          `total_amount_questioned` is the Auditor-General's OWN questioned
          total and is null whenever the report's machine-readable section
          omits it — true for FY2024/25 — so the tile above shows an em-dash,
          correctly. But the findings themselves do state figures, and hiding
          that sum publishes less than we know.
          It is only shown when the authoritative total is absent (otherwise
          two competing money figures sit side by side), and always with its
          coverage, so it cannot be read as the headline. */}
      {data.total_amount_questioned == null &&
        data.total_amount_in_findings != null &&
        data.findings_with_amount != null &&
        data.findings_with_amount > 0 && (
          <div className='mx-6 mb-5 rounded border border-neutral-border bg-surface-elevated px-4 py-3 sm:mx-8'>
            <p className='text-sm font-semibold text-gov-dark dark:text-white tabular-nums'>
              {t('home.audits.amount_partial')
                .replace('{amount}', fmtKES(data.total_amount_in_findings))
                .replace('{n}', String(data.findings_with_amount))
                .replace('{total}', String(data.total_findings))}
            </p>
            <p className='mt-1 text-xs leading-relaxed text-neutral-muted'>
              {t('home.audits.amount_partial_note')}
            </p>
          </div>
        )}

      {/* ════════ TWO-COL: Findings + Ministries ════════ */}
      <div className='px-6 sm:px-8 pb-5 grid grid-cols-1 lg:grid-cols-[1fr_280px] gap-5'>
        {/* ── Left: Findings + Donut ── */}
        <div className='rounded bg-surface-elevated border border-neutral-border p-4'>
          <h3 className='font-display text-base text-gov-dark dark:text-white mb-4'>{t('home.audits.findings_overview')}</h3>

          {isEmpty ? (
            <div className='flex flex-col items-start gap-2 py-4'>
              <div className='flex items-center gap-2'>
                <p className='text-sm font-semibold text-gov-dark dark:text-white'>
                  {t('home.audits.empty_title')}
                </p>
              </div>
              {withheldLines.length > 0
                ? withheldLines.map((line) => (
                    <p key={line} className='text-xs text-neutral-muted leading-relaxed'>
                      {line}
                    </p>
                  ))
                : withheld > 0 && (
                    <p className='text-xs text-neutral-muted leading-relaxed'>
                      {t('home.audits.empty_withheld').replace('{n}', String(withheld))}
                    </p>
                  )}
              {windowSentence && (
                <p className='text-xs text-neutral-muted leading-relaxed'>{windowSentence}</p>
              )}
            </div>
          ) : (
          <div className='flex gap-5 items-start'>
            {/* Findings list */}
            <div className='flex-1 min-w-0 space-y-1'>
              {topFindings.map((f) => {
                const sevKey = f.severity?.toUpperCase() || 'INFO';
                const cfg = SEV_CFG[sevKey as keyof typeof SEV_CFG] || SEV_CFG.INFO;
                const isOpen = expandedFinding === f.id;

                const detailId = `home-audit-finding-${f.id}`;
                return (
                  <div key={f.id} className='border-b border-neutral-border'>
                    <button
                      type='button'
                      aria-expanded={isOpen}
                      aria-controls={detailId}
                      onClick={() => setExpandedFinding(isOpen ? null : f.id)}
                      className='flex min-h-11 w-full items-start gap-2.5 rounded px-3 py-2.5 text-left transition-colors hover:bg-surface-sunken'>
                      <span className='min-w-0 flex-1'>
                        <span className='block text-sm font-semibold text-neutral-text leading-snug'>
                          {shortMinistry(f.entity_name)}
                        </span>
                        <span className={`block text-xs font-semibold ${cfg.text}`}>
                          {t(cfg.labelKey)}
                        </span>
                        <span className={`block text-xs text-neutral-muted leading-relaxed mt-0.5 ${isOpen ? '' : 'line-clamp-2'}`}>
                          {f.finding}
                        </span>
                      </span>
                      <ChevronRight
                        aria-hidden='true'
                        className={`w-3.5 h-3.5 shrink-0 text-neutral-muted mt-1.5 ${isOpen ? 'rotate-90' : ''}`}
                      />
                    </button>
                    <div id={detailId} hidden={!isOpen} className='px-3 pb-2.5'>
                      <p className='text-xs text-neutral-muted leading-relaxed'>
                        <span className='font-semibold text-neutral-text'>{t('home.audits.amount_prefix')}</span>{' '}
                        {f.amount_unavailable_reason === 'invalid_stored_amount' ||
                        (!f.amount_involved && f.provenance_metadata_status === 'invalid')
                          ? t('home.audits.amount_unavailable')
                          : f.amount_involved || t('home.audits.amount_not_recorded')}
                      </p>
                      {f.recommended_action && (
                        <p className='text-xs text-neutral-muted leading-relaxed mt-1'>
                          <span className='font-semibold text-neutral-text'>{t('home.audits.action_prefix')}</span>{' '}
                          {f.recommended_action}
                        </p>
                      )}
                      {/* The source URL is resolved from the stored report locator. */}
                      {f.source_page_url && f.page_ref && (
                        <a
                          href={f.source_page_url}
                          target='_blank'
                          rel='noopener noreferrer'
                          className='inline-flex min-h-11 items-center gap-1 text-xs text-gov-forest underline underline-offset-2 dark:text-emerald-100'>
                          <ExternalLink aria-hidden='true' className='w-3 h-3 shrink-0' />
                          {t('home.audits.source_page').replace('{page}', f.page_ref)}
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Donut */}
            <div className='hidden sm:flex flex-col items-center gap-3'>
              <SeverityDonut sev={sev} />
              <div className='space-y-1.5'>
                {(['CRITICAL', 'WARNING', 'INFO'] as const).map((level) => {
                  const pct = sevTotal ? Math.round(((sev[level] || 0) / sevTotal) * 100) : 0;
                  return (
                    <div key={level} className='flex items-center gap-2'>
                      <span
                        className='w-2.5 h-2.5 rounded-full'
                        style={{ backgroundColor: SEV_CFG[level].color }}
                      />
                      <span className='text-xs text-neutral-muted'>
                        {t(SEV_CFG[level].labelKey)} ({sev[level] || 0})
                      </span>
                      <span className='text-xs font-semibold text-gov-dark dark:text-white tabular-nums ml-auto'>
                        {pct}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          )}

          {/* ── Emphasis of Matter ── */}
          {headline?.emphasis_of_matter?.most_common_title && (
            <div className='mt-4 rounded bg-surface-sunken border border-neutral-border px-4 py-3 flex items-start gap-2.5'>
              <div className='min-w-0'>
                <p className='text-xs font-semibold text-neutral-text mb-1'>
                  {t('home.audits.emphasis')}
                </p>
                <p className='text-xs text-gov-dark/70 dark:text-white/70 leading-relaxed'>
                  {t('home.audits.emphasis_summary')
                    .replace('{n}', String(headline.emphasis_of_matter.entities))
                    .replace('{f}', String(headline.emphasis_of_matter.findings))
                    .replace('{title}', headline.emphasis_of_matter.most_common_title)
                    .replace('{c}', String(headline.emphasis_of_matter.most_common_findings ?? ''))}
                </p>
                {headline.emphasis_of_matter.source_url && headline.emphasis_of_matter.page_ref && (
                  <a
                    href={headline.emphasis_of_matter.source_url}
                    target='_blank'
                    rel='noopener noreferrer'
                    className='inline-flex min-h-11 items-center gap-1 text-xs text-gov-forest underline underline-offset-2 dark:text-emerald-100'>
                    <ExternalLink className='w-3 h-3' />
                    {t('home.audits.source_page').replace('{page}', headline.emphasis_of_matter.page_ref)}
                  </a>
                )}
              </div>
            </div>
          )}
        </div>

        {/* ── Right: Top Ministries Flagged ── */}
        <div className='rounded border border-neutral-border bg-surface-elevated p-4'>
          <h4 className='font-display text-sm text-gov-dark dark:text-white mb-4'>{t('home.audits.top_ministries')}</h4>
          {ministryBars.length === 0 && (
            <p className='text-xs text-neutral-muted leading-relaxed'>
              {t('home.audits.empty_ministries')}
            </p>
          )}
          <div className='space-y-3'>
            {ministryBars.map((m) => (
              <div key={m.ministry}>
                <div className='flex items-center justify-between mb-1'>
                  <div className='flex items-center gap-2 min-w-0'>
                    <span className='text-xs text-gov-dark dark:text-white truncate'>{m.short}</span>
                  </div>
                  <span
                    className='ml-2 inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-surface-sunken px-1 text-xs font-semibold text-neutral-text tabular-nums'>
                    {m.finding_count}
                  </span>
                </div>
                <div className='h-1.5 rounded-full bg-neutral-border/30 overflow-hidden'>
                  <div
                    className='h-full rounded-full'
                    style={{
                      width: `${m.pct}%`,
                      backgroundColor:
                        m.finding_count >= 3
                          ? '#C94A4A'
                          : m.finding_count >= 2
                            ? '#D9A441'
                            : '#4A7C5C',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>

          <Link
            href='/audits'
            className='mt-5 flex min-h-11 w-full items-center justify-center gap-1.5 rounded bg-gov-forest px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-gov-forest/90'>
            {t('home.audits.view_all_findings')}
            <ArrowRight className='w-3.5 h-3.5' aria-hidden='true' />
          </Link>
        </div>
      </div>
    </section>
  );
}
