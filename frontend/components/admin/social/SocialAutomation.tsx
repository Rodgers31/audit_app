'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AdminTag, LoadingShape, NoServer, Row, Rows, Switch, Tick } from '@/components/admin/kit';
import { SOURCES } from '@/components/admin/drafts/sources';
import { PLATFORM_NAMES, posts } from '@/components/admin/posting/words';
import styles from '@/components/admin/drafts/drafts.module.css';
import { Box, Button, TextLink } from '@/components/kit';
import { dayMonthYear } from '@/lib/admin/kenyaTime';
import { decodeRule, describeShadowReason, generationApi, type DraftControls, type ShadowRule } from '@/lib/api/socialGeneration';
import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';
import { useSocialAccounts, useSocialMutation } from '@/lib/hooks/useSocial';
import GenerationPreview from './GenerationPreview';
import { SocialErrorBanner } from './SocialNotice';

const flip = (values: readonly string[], value: string) => values.includes(value) ? values.filter(one => one !== value) : [...values, value];
const named = (key: string) => SOURCES.find(source => source.key === key)?.name ?? key;

function useGeneration() {
  const { user } = useAuth(), { isAdmin } = useAdmin();
  return { root: ['admin', 'social', user?.id, 'generation'], enabled: isAdmin };
}

function Pages({ page, more, onPage, what }: { page: number; more: boolean; onPage: (page: number) => void; what: string }) {
  return page === 1 && !more ? null : <div className={styles.pages}><Button disabled={page === 1} onClick={() => onPage(page - 1)}>Newer<span className='sr-only'> {what}</span></Button><Button disabled={!more} onClick={() => onPage(page + 1)}>Older<span className='sr-only'> {what}</span></Button></div>;
}

/** Drafts it checked against its rules. It only says what it would have done: every one still waited for a person. */
export function WouldHaveApproved() {
  const { root, enabled } = useGeneration(), [page, setPage] = useState(1);
  const { data, error, refetch, isFetching } = useQuery({ queryKey: [...root, 'decisions', page], queryFn: ({ signal }) => generationApi.decisions(page, undefined, signal), enabled, retry: false, refetchOnWindowFocus: false });
  return (
    <Box title='What it would have approved on its own' line='Only a trial. Every draft still waited for you.'>
      {!data ? error ? <NoServer unknown='what it would have approved' onRetry={() => void refetch()} retrying={isFetching} /> : <LoadingShape />
        : !data.items.length ? <p>It hasn’t checked any drafts yet.</p>
          : <Rows>{data.items.map(one => (
            <Row key={one.id} title={<TextLink href={`/admin/posts/${one.post_id}`}>{`Draft checked ${dayMonthYear(one.created_at)}`}</TextLink>} note={one.reasons.map(describeShadowReason).join(' ')}
              tag={one.outcome === 'would_allow' ? <AdminTag tone='green'>Would approve</AdminTag> : <AdminTag tone='amber'>Would ask you</AdminTag>} />))}</Rows>}
      {data && <Pages page={page} more={data.has_more} onPage={setPage} what='drafts' />}
    </Box>
  );
}

/** Where new drafts are addressed, and whether it also tries out its rules. */
function WhereTheyGo({ controls, onSave, busy }: { controls: DraftControls; onSave: (change: Partial<DraftControls>) => void; busy: boolean }) {
  const { data: accounts } = useSocialAccounts();
  const chosen = controls.targets.map(target => target.account_id);
  return (
    <Box title='Where new drafts are for' line='Each draft starts with these accounts. You can change them on the draft.'>
      {accounts?.length ? accounts.map(account => (
        <Tick key={account.id} checked={chosen.includes(account.id)} disabled={busy} note={account.display_name}
          onChange={yes => onSave({ targets: yes ? [...controls.targets, { account_id: account.id, format: 'text', overrides: {} }] : controls.targets.filter(target => target.account_id !== account.id) })}>{PLATFORM_NAMES[account.platform]}</Tick>
      )) : <p>No accounts are connected.</p>}
      <Rows><Row title='Try out the rules' note='It notes what it would have approved on its own. It never approves anything.'><Switch on={controls.shadow_enabled} busy={busy} label='Try out the rules' onChange={on => onSave({ shadow_enabled: on })} /></Row></Rows>
    </Box>
  );
}

const EMPTY = { id: undefined as string | undefined, version: 0, name: '', mode: 'disabled' as 'disabled' | 'shadow', sources: [] as string[], accounts: [] as string[], daily: 3, minutes: 60, hours: 24, reason: '' };

/** The rules it tries out. A saved rule is never changed: a new version takes its place. */
function TrialRules() {
  const { root, enabled } = useGeneration(), qc = useQueryClient(), [page, setPage] = useState(1);
  const { data, error, refetch, isFetching } = useQuery({ queryKey: [...root, 'rules', page], queryFn: ({ signal }) => generationApi.rules(page, signal), enabled, retry: false, refetchOnWindowFocus: false });
  const { data: accounts } = useSocialAccounts(), mutation = useSocialMutation();
  const [rule, setRule] = useState(EMPTY), set = (change: Partial<typeof EMPTY>) => setRule(before => ({ ...before, ...change }));
  const edit = ({ id, version, definition: d }: ShadowRule) => setRule({ id, version, name: d.name, mode: d.mode, sources: d.source_allowlist, accounts: d.account_allowlist, daily: d.max_per_day, minutes: d.min_interval_minutes, hours: d.freshness_hours, reason: '' });
  const save = async () => {
    const id = rule.id ?? crypto.randomUUID(); set({ id });
    try {
      await mutation.run(`/automation/rules/${id}/versions`, { expected_version: rule.version, name: rule.name, mode: rule.mode, categories: ['dataset_availability', 'new_report'], source_allowlist: rule.sources, account_allowlist: rule.accounts,
        max_per_day: rule.daily, min_interval_minutes: rule.minutes, freshness_hours: rule.hours, reason: rule.reason }, decodeRule);
      await qc.invalidateQueries({ queryKey: root }); setRule(EMPTY);
    } catch { /* The name of the rule is kept, so trying again is the same command. */ }
  };
  const ready = rule.name.trim() && rule.sources.length && rule.accounts.length && rule.reason.trim();
  return (
    <Box title='Rules to try out' line='Only for drafts that say a new report or new data is out. Figures and corrections always need you.'>
      {!data && error ? <NoServer unknown='which rules there are' onRetry={() => void refetch()} retrying={isFetching} />
        : data?.items.length ? <Rows>{data.items.map(one => (
          <Row key={`${one.id}:${one.version}`} title={one.definition.name} tag={<AdminTag>{one.definition.mode === 'shadow' ? 'Trying out' : 'Off'}</AdminTag>}
            note={`${one.definition.source_allowlist.map(named).join(', ')}. Up to ${posts(one.definition.max_per_day)} a day for each account`}><Button onClick={() => edit(one)}>Change<span className='sr-only'> {one.definition.name}</span></Button></Row>))}</Rows> : data && <p>There are no rules yet.</p>}
      {data && <Pages page={page} more={data.has_more} onPage={setPage} what='rules' />}
      {mutation.error && <SocialErrorBanner error={mutation.error} />}
      <div className={styles.form} style={{ marginTop: 18 }}>
        <h3>{rule.version ? `Change “${rule.name}”` : 'Add a rule'}</h3>
        <label>Name of the rule<input value={rule.name} onChange={event => set({ name: event.target.value })} /></label>
        <label>Try it out<select value={rule.mode} onChange={event => set({ mode: event.target.value === 'shadow' ? 'shadow' : 'disabled' })}><option value='disabled'>No, keep it off</option><option value='shadow'>Yes, but never approve anything</option></select></label>
        <fieldset disabled={mutation.isPending}><legend>From these sources</legend>{SOURCES.map(source => <Tick key={source.key} checked={rule.sources.includes(source.key)} onChange={() => set({ sources: flip(rule.sources, source.key) })}>{source.name}</Tick>)}</fieldset>
        <fieldset disabled={mutation.isPending}><legend>For these accounts</legend>{accounts?.map(account => <Tick key={account.id} checked={rule.accounts.includes(account.id)} note={account.display_name} onChange={() => set({ accounts: flip(rule.accounts, account.id) })}>{PLATFORM_NAMES[account.platform]}</Tick>)}</fieldset>
        <label>Most posts a day for each account<input type='number' min='1' max='3' value={rule.daily} onChange={event => set({ daily: Number(event.target.value) })} /></label>
        <label>Minutes between posts<input type='number' min='60' max='1440' value={rule.minutes} onChange={event => set({ minutes: Number(event.target.value) })} /></label>
        <label>Oldest proof, in hours<input type='number' min='1' max='168' value={rule.hours} onChange={event => set({ hours: Number(event.target.value) })} /></label>
        <label>Why are you saving it?<input value={rule.reason} onChange={event => set({ reason: event.target.value })} /></label>
        <div><Button disabled={mutation.isPending || !ready} onClick={() => void save()}>Save the rule</Button></div>
      </div>
    </Box>
  );
}

/** The choices that are seldom needed. Nothing here posts, and nothing here approves. */
export default function SocialAutomation({ controls, onSave, busy }: { controls?: DraftControls; onSave: (change: Partial<DraftControls>) => void; busy: boolean }) {
  return (
    <div className={styles.stack}>
      {controls && <WhereTheyGo controls={controls} onSave={onSave} busy={busy} />}
      <TrialRules />
      <Box title='Check one load by hand'><GenerationPreview /></Box>
    </div>
  );
}
