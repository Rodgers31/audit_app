'use client';

import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { AdminTag, LoadingShape, NoServer, Row, Rows, Switch } from '@/components/admin/kit';
import { ability, SOURCES } from '@/components/admin/drafts/sources';
import TryIt from '@/components/admin/drafts/TryIt';
import styles from '@/components/admin/drafts/drafts.module.css';
import { Box } from '@/components/kit';
import type { Nightly } from '@/lib/api/drafts';
import type { DraftControls } from '@/lib/api/socialGeneration';
import { SocialApiError } from '@/lib/api/social';
import { useAuth } from '@/lib/auth/AuthProvider';
import { useDraftControls, useDraftSources, useNightlyDrafts, useSaveDrafts } from '@/lib/hooks/useDrafts';

const More = dynamic(() => import('@/components/admin/social/SocialAutomation'), { ssr: false, loading: () => <LoadingShape /> });
const WouldHaveApproved = dynamic(() => import('@/components/admin/social/SocialAutomation').then(all => all.WouldHaveApproved), { ssr: false, loading: () => <LoadingShape /> });

/** Starts afresh for another admin, so a late answer to the last one is never shown to the next. */
export default function DraftsPage() {
  const { user } = useAuth();
  return <Drafts key={user?.id} />;
}

/** It never says "on" alone while the nightly load writes nothing. */
function heading(on: boolean, nightly: Nightly | undefined) {
  if (!on) return 'Write drafts for me is off';
  if (nightly?.reports === 'off' && nightly.figures === 'off') return 'Write drafts for me is on, but the nightly load isn’t writing any.';
  if (nightly?.reports === 'on' || nightly?.figures === 'on') return 'Write drafts for me is on';
  return 'Write drafts for me is on, but we can’t tell yet if the nightly load writes any.';
}

const WHEN = [['reports', 'A new report comes out', 'For example, a new county report'], ['figures', 'A figure on the site changes', 'For example, a county’s unpaid bills go up']] as const;

function When({ nightly, unread }: { nightly: Nightly | undefined; unread: boolean }) {
  return (
    <Box title='Write a draft when' foot='These two are set where the nightly load runs, so they can’t be changed here.'>
      <Rows>{WHEN.map(([key, title, note]) => {
        const state = nightly?.[key];
        return <Row key={key} title={title} note={note}><AdminTag tone={state === 'on' ? 'green' : 'grey'}>{state === 'on' ? 'On' : state === 'off' ? 'Off' : state || unread ? 'We can’t tell yet' : '…'}</AdminTag></Row>;
      })}</Rows>
    </Box>
  );
}

function Drafts() {
  const controls = useDraftControls(), sources = useDraftSources(), nightly = useNightlyDrafts();
  const { save, busy } = useSaveDrafts();
  const asked = useSearchParams();
  const [error, setError] = useState<string | null>(null), [decisions, setDecisions] = useState(false), [more, setMore] = useState(!!asked.get('domain'));
  const change = async (next: Partial<DraftControls>) => {
    if (!controls.data) return;
    setError(null);
    try { await save(controls.data, next); }
    catch (e) { setError(e instanceof SocialApiError && e.code === 'VERSION_CONFLICT' ? 'Somebody changed these while this was open. Here is how they are now.' : 'We don’t know if that was saved. Here is how it is now.'); }
  };
  const says = <p>When it is on, new figures turn into drafts overnight. They always wait for you. Nothing is posted on its own.</p>;
  const failed = controls.error ?? sources.error;
  if (!controls.data || !sources.data || nightly.isPending) {
    return failed ? <Box caption='Automatic drafts'><NoServer unknown='if drafts are written for you' onRetry={() => { void controls.refetch(); void sources.refetch(); }} retrying={controls.isFetching || sources.isFetching} /></Box>
      // The same words in the same places, so nothing moves when the answers come.
      : <><section className={styles.main} aria-busy='true' aria-label='Write drafts for me'><div><h2>Write drafts for me</h2>{says}</div><span className={styles.switchSpace} /></section>
        <div className={styles.pair}><When nightly={undefined} unread={false} /><Box title='From'><LoadingShape lines={12} /></Box></div></>;
  }
  const { drafts_enabled: on, source_allowlist: from } = controls.data;
  const rows = SOURCES.map(source => ({ source, can: ability(source, sources.data) }));
  return (
    <>
      <section className={styles.main} aria-label='Write drafts for me'>
        <div>
          <h2>{heading(on, nightly.data)}</h2>
          {says}
          {error && <p role='alert' className={styles.wrong}>{error}</p>}
        </div>
        <Switch on={on} busy={busy} label='Write drafts for me' onChange={next => void change({ drafts_enabled: next })} />
      </section>
      <div className={styles.pair}>
        <When nightly={nightly.data} unread={!!nightly.error} />
        <Box title='From'>
          <Rows>{rows.map(({ source, can }) => can.can
            ? <Row key={source.key} title={source.name} note={can.note}><Switch on={from.includes(source.key)} busy={busy} label={`Drafts from ${source.name}`} onChange={next => void change({ source_allowlist: next ? [...from, source.key] : from.filter(key => key !== source.key) })} /></Row>
            : <Row key={source.key} title={source.name} note={can.why} />)}</Rows>
        </Box>
      </div>
      <TryIt sources={rows.filter(({ can }) => can.can).map(({ source }) => source)} more={decisions} onMore={() => setDecisions(shown => !shown)} />
      {decisions && <WouldHaveApproved />}
      <details className={styles.more} open={more} onToggle={event => setMore(event.currentTarget.open)}>
        <summary>More choices</summary>
        {more && <More controls={controls.data} busy={busy} onSave={next => void change(next)} />}
      </details>
    </>
  );
}
