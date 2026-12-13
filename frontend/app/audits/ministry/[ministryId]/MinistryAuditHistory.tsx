'use client';

import PageShell from '@/components/layout/PageShell';
import type { FindingsListData } from '@/lib/api/audits';
import { evidenceUrl } from '@/lib/evidence/qualification';
import { useLang } from '@/lib/i18n/LangProvider';
import { AUDITS_MESSAGES } from '@/lib/i18n/messages/audits';
import Link from 'next/link';

const messages = {
  title: { en: 'Ministry audit findings', sw: 'Matokeo ya ukaguzi wa wizara', plain: 'Ministry audit findings' },
  back: { en: 'Back to Audit findings', sw: 'Rudi kwenye matokeo ya ukaguzi', plain: 'Back to audit findings' },
  unavailable: {
    en: 'The published findings could not be loaded.',
    sw: 'Matokeo ya ukaguzi yaliyochapishwa hayakuweza kupakiwa.',
    plain: 'We could not load the published findings.',
  },
  empty: {
    en: 'No published audit findings on this page.',
    sw: 'Hakuna matokeo ya ukaguzi yaliyochapishwa kwenye ukurasa huu.',
    plain: 'There are no published findings on this page.',
  },
  pages: { en: 'Finding pages', sw: 'Kurasa za matokeo', plain: 'Finding pages' },
  previous: { en: 'Previous', sw: 'Uliopita', plain: 'Previous' },
  next: { en: 'Next', sw: 'Unaofuata', plain: 'Next' },
};

export default function MinistryAuditHistory({ id, name, findings }: {
  id: number;
  name?: string;
  findings?: FindingsListData | null;
}) {
  const { lang } = useLang();
  const path = `/audits/ministry/${id}`;
  return (
    <PageShell title={name ?? messages.title[lang]} back={{ href: '/audits', label: messages.back[lang] }}>
      {name && <h2 className='font-display text-2xl font-semibold text-neutral-text'>{messages.title[lang]}</h2>}
      {!findings ? <p role='status' className='text-neutral-muted'>{messages.unavailable[lang]}</p> : (
        <>
          {findings.items.length === 0 ? <p className='text-neutral-muted'>{messages.empty[lang]}</p> : (
            <ul className='divide-y divide-neutral-border rounded border border-neutral-border bg-surface-base' role='list'>
              {findings.items.map(finding => {
                const source = evidenceUrl(finding.source_document_url);
                return (
                  <li key={finding.id} className='space-y-2 p-4 [overflow-wrap:anywhere]'>
                    <h3 className='font-semibold text-neutral-text'>{finding.finding_title || AUDITS_MESSAGES['audits.finding'][lang]}</h3>
                    {finding.audit_year != null && <p className='text-sm text-neutral-muted'>{finding.audit_year}</p>}
                    <p className='text-sm leading-relaxed text-neutral-text'>{finding.finding_text}</p>
                    {source && (
                      <a href={source} className='audit-receipt'>
                        {[AUDITS_MESSAGES['audits.source_report'][lang], finding.page_ref].filter(Boolean).join(' · ')}
                      </a>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {(findings.page > 1 || findings.page * findings.limit < findings.total) && (
            <nav aria-label={messages.pages[lang]} className='flex flex-wrap gap-2'>
              {findings.page > 1 && <Link className='audit-control' href={`${path}?page=${findings.page - 1}`}>{messages.previous[lang]}</Link>}
              {findings.page * findings.limit < findings.total && findings.page < 999
                && <Link className='audit-control' href={`${path}?page=${findings.page + 1}`}>{messages.next[lang]}</Link>}
            </nav>
          )}
        </>
      )}
    </PageShell>
  );
}
