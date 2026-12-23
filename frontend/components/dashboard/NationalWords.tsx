'use client';

import { ButtonLink, DidNotLoad, FindingCard, Loading, TextLink } from '@/components/kit';
import type { AuditFinding } from '@/lib/api/auditRecords';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useState } from 'react';
import { homeQueries } from './homeQueries';
import styles from './home.module.css';
import { useHomeWords } from './useHomeWords';

/** Where a national finding is read in full: its ministry group's page, with this one open. */
const findingHref = ({ group, key }: AuditFinding) => group ? `/audits/ministries/${group}?finding=${encodeURIComponent(key)}` : '/audits';

/** Two findings about national government, new every day. Left out when the server has none that a person checked. */
export default function NationalWords() {
  const { say } = useHomeWords();
  const query = useQuery(homeQueries.national());
  const [pair, setPair] = useState(0);
  if (query.data === null) return null;
  const findings = query.data?.findings ?? [];
  const pairs = Math.ceil(findings.length / 2);
  const step = (by: number) => setPair(now => (now + by + pairs) % pairs);
  return (
    <section className={styles.low} aria-labelledby='home-national'>
      <div className={styles.lowHead}>
        <div><h2 id='home-national'>{say('nationalTitle')}</h2><p className={styles.quiet}>{say('notProof')}</p></div>
        {pairs > 1 && <div className={styles.step}><span>{say('everyDay')}</span>
          <div className={styles.steps}>
            <button type='button' aria-label={say('previousFindings')} onClick={() => step(-1)}><ArrowLeft size={20} aria-hidden='true' /></button>
            <button type='button' aria-label={say('nextFindings')} onClick={() => step(1)}><ArrowRight size={20} aria-hidden='true' /></button>
          </div>
        </div>}
      </div>
      {query.isError ? <div className={styles.panel}><DidNotLoad onRetry={() => void query.refetch()} retrying={query.isFetching} /></div>
        : !query.data ? <div className={styles.panel}><Loading height={180} width={1160} /></div>
          : <div className={styles.national} aria-live='polite'>
            {findings.slice(pair * 2, pair * 2 + 2).map(finding => (
              <FindingCard key={finding.key} finding={finding} showYear action={
                <span className={styles.nationalMore}>{!finding.amount && <span className={styles.small}>{say('noAmount')}</span>}<TextLink href={findingHref(finding)}>{say('readWords')}</TextLink></span>} />
            ))}
          </div>}
      <div className={styles.buttons}><ButtonLink kind='main' href='/audits/ministries'>{say('allMinistries')}</ButtonLink><ButtonLink href='/audits'>{say('everyFinding')}</ButtonLink></div>
    </section>
  );
}
