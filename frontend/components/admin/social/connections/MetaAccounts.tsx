'use client';
import { recoveredSocialCommand } from '@/lib/api/socialCommandRecovery';
import { connectionApi, ConnectionError, MetaDiscoveredFlow } from '@/lib/api/socialConnections';
import type { SocialAccount } from '@/lib/api/social';
import { useSocialAccounts } from '@/lib/hooks/useSocial';
import { useMetaAccountHealth, useMetaConnectionStatus } from '@/lib/hooks/useSocialConnections';
import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';
import { useCallback, useEffect, useRef, useState } from 'react';
import { receiveMetaCallback, receiveDirectMetaCallback, launchDirectMeta } from './callbackSecurity';
import { forgetConnectionRecovery, readConnectionRecovery, saveConnectionRecovery } from './connectionRecovery';
import { AdminTag, DangerButton, Dialog, Facts } from '@/components/admin/kit';
import { Box, Button, LinkButton } from '@/components/kit';
import { dayMonthYear } from '@/lib/admin/kenyaTime';
import styles from '@/components/admin/posting/posting.module.css';

function useActorEpoch(actor: string | undefined) {
  const epoch = useRef({ actor, revision: 0, mounted: true });
  if (epoch.current.actor !== actor) {
    epoch.current.actor = actor; epoch.current.revision += 1;
  }
  useEffect(() => {
    epoch.current.mounted = true;
    return () => { epoch.current.mounted = false; epoch.current.revision += 1; };
  }, []);
  return useCallback(() => {
    const { actor, revision } = epoch.current;
    return () => epoch.current.mounted && epoch.current.actor === actor && epoch.current.revision === revision;
  }, []);
}

function ErrorNotice({ error }: { error: unknown }) {
  if (!error) return null;
  return <p role='alert' className={styles.wrong}>{error instanceof ConnectionError ? <>{error.message}{error.requestId ? ` If you ask for help, give this number: ${error.requestId}.` : ''}</> : 'We can’t tell right now how the accounts stand. Look again before you go on.'}</p>;
}
const ends = (moment: string | null) => moment ? dayMonthYear(moment) : 'No date given';
function AccountCard({ account, actor, onReconnect, refresh, connectAvailable }: { account: SocialAccount; actor: string | undefined; connectAvailable: boolean; onReconnect: (id: string) => void; refresh: () => void }) {
  const [expanded, setExpanded] = useState(false), [asking, setAsking] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState<unknown>();
  const health = useMetaAccountHealth(account.id, expanded);
  const { isAdmin } = useAdmin();
  const captureEpoch = useActorEpoch(isAdmin ? actor : undefined);
  async function disconnect() {
    if (!isAdmin || !health.data || busy) return;
    const current = captureEpoch();
    setAsking(false); setBusy(true); setError(undefined);
    const version = health.data.credential_version, credential = health.data.credential_id;
    try { await recoveredSocialCommand(actor, 'post', `/accounts/${account.id}/disconnect`, { expected_credential_id: credential, expected_credential_version: version, reason: 'Administrator disabled the local connection' }, key => connectionApi.disconnect(account.id, credential, version, key), current); if (!current()) return; await health.refetch(); if (current()) refresh(); }
    catch (e) { if (current()) setError(e); }
    finally { if (current()) setBusy(false); }
  }
  const name = account.platform === 'facebook' ? 'Facebook' : 'Instagram', connected = (health.data?.connection_state ?? account.connection_state) === 'connected';
  return <article className={styles.connection}>
    <div className={styles.connectionTop}>
      <h3>{name}: {account.display_name}{account.handle ? ` (@${account.handle})` : ''}</h3>
      <AdminTag tone={connected ? 'green' : 'grey'}>{connected ? 'Connected' : 'Not connected'}</AdminTag>
      <LinkButton aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>Details</LinkButton>
      {connectAvailable && <Button disabled={busy} onClick={() => onReconnect(account.id)}>Connect again</Button>}
    </div>
    {expanded && <>
      {health.isPending && <p role='status'>Loading…</p>}
      <ErrorNotice error={health.error ?? error} />
      {health.data && <>
        <Facts items={[
          { label: `Its number at ${name}`, value: health.data.external_account_id },
          { label: 'Permission to post ends', value: ends(health.data.access_expires_at) },
          { label: 'Permission to read results ends', value: ends(health.data.data_access_expires_at) },
          { label: 'The sign-in behind it ends', value: ends(health.data.parent_access_expires_at) },
          { label: 'Last time it answered us', value: health.data.last_api_success_at ? dayMonthYear(health.data.last_api_success_at) : 'We can’t tell' },
          { label: 'Allowed', value: health.data.granted_scopes.join(', ') || 'Nothing' },
          ...(health.data.missing_scopes.length ? [{ label: 'Not allowed yet', value: health.data.missing_scopes.join(', '), wrong: true }] : []),
        ]} />
        {health.data.connection_state !== 'disconnected' && <DangerButton disabled={busy} onClick={() => setAsking(true)}>{busy ? 'Disconnecting…' : 'Disconnect'}</DangerButton>}
      </>}
    </>}
    <Dialog open={asking} title={`Disconnect ${account.display_name}?`} onClose={() => setAsking(false)} actions={<><DangerButton onClick={disconnect}>Yes, disconnect</DangerButton><Button onClick={() => setAsking(false)}>Keep it</Button></>}>
      <p>Facebook and Instagram share one permission, so both are disconnected. Nothing can be posted to them until they are connected again.</p>
      {!connectAvailable && <p>New connections are off for now, so you can’t connect them again yet.</p>}
    </Dialog>
  </article>;
}

export default function MetaAccounts() {
  const accounts = useSocialAccounts(), status = useMetaConnectionStatus(), { user } = useAuth(), { isAdmin } = useAdmin();
  const [busy, setBusy] = useState(false), [error, setError] = useState<unknown>(), [discovery, setDiscovery] = useState<MetaDiscoveredFlow>();
  const [page, setPage] = useState(''), [includeInstagram, setIncludeInstagram] = useState(false);
  const [confirmed, setConfirmed] = useState(false), [expired, setExpired] = useState(false);
  const [recoverFlow, setRecoverFlow] = useState<string>();
  const [recoveryUnavailable, setRecoveryUnavailable] = useState(false);
  const pending = useRef<{ popup: Window; state: string; redirect: string; key: string; id: string; directOrigin?: string } | null>(null);
  const openedPopup = useRef<Window | null>(null);
  const captureEpoch = useActorEpoch(isAdmin ? user?.id : undefined);
  const selected = discovery?.choices.find(c => c.page_id === page);
  const connectAvailable = !!status.data?.available && !status.error;
  useEffect(() => {
    const handler = async (event: MessageEvent) => {
      const flow = pending.current;
      const direct = !!flow?.directOrigin && receiveDirectMetaCallback(event, flow.directOrigin, flow.popup, flow.id);
      const payload = flow?.directOrigin ? null : receiveMetaCallback(event, window.location.origin, flow?.popup ?? null, flow?.state ?? null);
      if (!isAdmin || !flow || (!direct && !payload)) return;
      const current = captureEpoch();
      pending.current = null; openedPopup.current = null; flow.popup.close(); setBusy(true);
      if (payload && (payload.denied || !payload.code)) { setRecoveryUnavailable(!forgetConnectionRecovery(user!.id, flow.id)); setError(new ConnectionError('OAUTH_DENIED', 'Meta authorization was declined. Start a new connection when ready.')); setBusy(false); return; }
      try { const result = direct ? await connectionApi.completeDirect(flow.id, flow.key) : await connectionApi.complete(payload!.code!, flow.state, flow.redirect, flow.key); if (!current()) return; setDiscovery(result); setPage(''); setIncludeInstagram(false); }
      catch (e) { if (current()) {
        setError(e);
        if (e instanceof ConnectionError && e.code === 'OAUTH_DENIED') {
          setRecoverFlow(undefined); setRecoveryUnavailable(!forgetConnectionRecovery(user!.id, flow.id));
        } else setRecoverFlow(flow.id);
      } }
      finally { if (current()) setBusy(false); }
    };
    window.addEventListener('message', handler);
    return () => { window.removeEventListener('message', handler); openedPopup.current?.close(); openedPopup.current = null; pending.current = null; };
  }, [user?.id, isAdmin, captureEpoch]);
  useEffect(() => {
    setDiscovery(undefined); setPage(''); setIncludeInstagram(false); setConfirmed(false); setError(undefined); setBusy(false);
    const recovery = readConnectionRecovery(user?.id);
    setRecoverFlow(recovery.flow); setRecoveryUnavailable(!recovery.available);
  }, [user?.id, isAdmin]);
  useEffect(() => {
    if (!discovery) { setExpired(false); return; }
    const remaining = Date.parse(discovery.expires_at) - Date.now();
    setExpired(remaining <= 0);
    const timer = window.setTimeout(() => setExpired(true), Math.max(0, remaining));
    return () => window.clearTimeout(timer);
  }, [discovery]);
  async function start(reconnect?: string) {
    if (!isAdmin || busy || !connectAvailable || !user?.id) return;
    const current = captureEpoch();
    openedPopup.current?.close(); openedPopup.current = null; pending.current = null;
    const popupName = 'AuditGavaMeta' + crypto.randomUUID().replaceAll('-', '');
    const popup = window.open('about:blank', popupName, 'popup,width=700,height=760');
    if (!popup) { setError(new ConnectionError('POPUP_BLOCKED', 'Allow the connection popup and try again.')); return; }
    openedPopup.current = popup;
    setBusy(true); setError(undefined); setDiscovery(undefined); setConfirmed(false); setRecoverFlow(undefined);
    const redirect = window.location.origin + '/admin/social/accounts/callback';
    try {
      if (status.data?.direct_callback) {
        const callback = new URL(status.data.direct_callback);
        if (callback.origin === window.location.origin) throw new ConnectionError('INVALID_RESPONSE', 'Direct connection requires the approved API origin.');
        const flow = await connectionApi.startDirect(window.location.origin, status.data.direct_callback, reconnect);
        if (!current()) { popup.close(); return; }
        if (Date.parse(flow.expires_at) <= Date.now()) throw new ConnectionError('INVALID_RESPONSE', 'This connection expired. Start a new connection.');
        setRecoveryUnavailable(!saveConnectionRecovery(user.id, flow.flow_id, flow.expires_at));
        pending.current = { popup, state: '', redirect: status.data.direct_callback, directOrigin: callback.origin, key: crypto.randomUUID(), id: flow.flow_id };
        launchDirectMeta(popupName, flow);
        return;
      }
      const flow = await connectionApi.start(redirect, reconnect);
      if (!current()) { popup.close(); return; }
      const url = new URL(flow.authorize_url);
      if (url.searchParams.get('redirect_uri') !== redirect || Date.parse(flow.expires_at) <= Date.now()) throw new ConnectionError('INVALID_RESPONSE', 'The connection callback or expiry differs from this admin page.');
      setRecoveryUnavailable(!saveConnectionRecovery(user.id, flow.flow_id, flow.expires_at));
      pending.current = { popup, state: url.searchParams.get('state')!, redirect, key: crypto.randomUUID(), id: flow.flow_id };
      popup.location.replace(flow.authorize_url);
    } catch (e) { popup.close(); if (current()) { openedPopup.current = null; setError(e); } }
    finally { if (current()) setBusy(false); }
  }
  async function recover() {
    if (!isAdmin || !recoverFlow || busy) return;
    const current = captureEpoch();
    setBusy(true); setError(undefined);
    try {
      let result: MetaDiscoveredFlow;
      if (status.data?.direct_callback) {
        try { result = await connectionApi.completeDirect(recoverFlow, crypto.randomUUID()); }
        catch (e) { if (!(e instanceof ConnectionError) || e.code !== 'OAUTH_STATE_USED') throw e; result = await connectionApi.choices(recoverFlow); }
      } else result = await connectionApi.choices(recoverFlow);
      if (!current()) return; setDiscovery(result); setPage(''); setIncludeInstagram(false); setRecoverFlow(undefined);
    }
    catch (e) { if (current()) {
      setError(e);
      if (e instanceof ConnectionError && e.code === 'OAUTH_DENIED') {
        setRecoveryUnavailable(!forgetConnectionRecovery(user!.id, recoverFlow)); setRecoverFlow(undefined);
      }
    } }
    finally { if (current()) setBusy(false); }
  }
  async function confirm() {
    if (!isAdmin || !discovery || !selected || busy || expired) return;
    const current = captureEpoch();
    const instagram = includeInstagram ? selected.instagram_id : null;
    setBusy(true); setError(undefined);
    try {
      await recoveredSocialCommand(user?.id, 'post', `/connections/meta/flows/${discovery.flow_id}/select`, { page_id: page, instagram_id: instagram, reason: 'Administrator explicitly confirmed selected Meta identities' }, key => connectionApi.select(discovery.flow_id, page, instagram, key, selected), current);
      const forgotten = forgetConnectionRecovery(user!.id, discovery.flow_id);
      if (!current()) return;
      setRecoveryUnavailable(!forgotten); setDiscovery(undefined); setConfirmed(true); await accounts.refetch();
    }
    catch (e) { if (current()) setError(e); }
    finally { if (current()) setBusy(false); }
  }
  // Keep the empty list and disclosures from entering at provisional
  // positions. Cached content stays mounted during subsequent refreshes.
  if (accounts.isPending || status.isPending) {
    return <p role='status'>Loading connected accounts…</p>;
  }
  const mine = accounts.data?.filter(a => ['facebook','instagram'].includes(a.platform));
  return <Box title='Facebook and Instagram' meta={<LinkButton disabled={busy} onClick={() => { void accounts.refetch(); void status.refetch(); }}>Look again</LinkButton>}><div className={styles.connections}>
    <ErrorNotice error={error ?? accounts.error ?? status.error} />
    {recoveryUnavailable && <p role='status'>This browser can’t remember where you were. If this page closes while you connect, start again.</p>}
    {recoverFlow && <div className={styles.left}><span>You may have finished signing in to Facebook. Carry on from there before you start again.</span><Button disabled={busy} onClick={recover}>Carry on connecting</Button></div>}

    {discovery && <section className={styles.connection} aria-label='Which page is yours?'><h3>Which page is yours?</h3>
      {discovery.choices.length === 0 && <p>Facebook gave us no page. Sign in again with an account that runs the page, and allow it to post.</p>}
      <label>Facebook page<select value={page} disabled={busy || expired} onChange={e => { setPage(e.target.value); setIncludeInstagram(false); }}><option value=''>Choose a page</option>{discovery.choices.map(c => <option key={c.page_id} value={c.page_id} disabled={!c.page_eligible}>{c.display_name} ({c.page_id}){!c.page_eligible ? ', isn’t allowed to post' : ''}</option>)}</select></label>
      {selected && (selected.instagram_id ? <label className={styles.also}><input type='checkbox' checked={includeInstagram} disabled={busy || expired || !selected.instagram_eligible} onChange={e => setIncludeInstagram(e.target.checked)} /><span>Connect Instagram too: {selected.instagram_name} (@{selected.instagram_handle}, {selected.instagram_id}){!selected.instagram_eligible && '. It can’t be used yet: it isn’t a business account, or it isn’t allowed to post.'}</span></label> : <p>No Instagram business account belongs to this page.</p>)}
      {expired && <p role='alert' className={styles.wrong}>That took too long. Start connecting again.</p>}
      <div><Button kind='main' disabled={busy || expired || !selected?.page_eligible} onClick={confirm}>Connect this page</Button></div></section>}
    {confirmed && <p role='status'>Connected. Posting to it is off until you turn it on.</p>}
    {mine?.length === 0 && <p>Neither is connected.</p>}
    {mine?.map(account => <AccountCard key={`${user?.id}:${account.id}`} actor={user?.id} account={account} connectAvailable={connectAvailable && !busy} onReconnect={id => start(id)} refresh={() => accounts.refetch()} />)}
    {connectAvailable && <div><Button disabled={busy} onClick={() => start()}>{busy ? 'Connecting…' : 'Connect Facebook and Instagram'}</Button></div>}
    {pending.current && <p role='status'>Sign in to Facebook in the small window, then choose your page here.</p>}
  </div></Box>;
}
