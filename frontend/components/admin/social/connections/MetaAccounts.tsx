'use client';
import { recoveredSocialCommand } from '@/lib/api/socialCommandRecovery';
import { connectionApi, ConnectionError, MetaDiscoveredFlow } from '@/lib/api/socialConnections';
import type { SocialAccount } from '@/lib/api/social';
import { useSocialAccounts } from '@/lib/hooks/useSocial';
import { useMetaAccountHealth, useMetaConnectionStatus } from '@/lib/hooks/useSocialConnections';
import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { receiveMetaCallback, receiveDirectMetaCallback, launchDirectMeta } from './callbackSecurity';
import { forgetConnectionRecovery, readConnectionRecovery, saveConnectionRecovery } from './connectionRecovery';
import AccountPublishingControl from './AccountPublishingControl';
import styles from '../social.module.css';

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
  return <div className={`${styles.notice} ${styles.error}`} role='alert'>{error instanceof ConnectionError ? <><p>{error.message}</p><p className={styles.muted}>{error.code}{error.requestId ? ` · Request ${error.requestId}` : ''}</p></> : <p>Account status is unavailable. Refresh before continuing.</p>}</div>;
}
function AccountCard({ account, actor, onReconnect, refresh, connectAvailable }: { account: SocialAccount; actor: string | undefined; connectAvailable: boolean; onReconnect: (id: string) => void; refresh: () => void }) {
  const [expanded, setExpanded] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState<unknown>();
  const health = useMetaAccountHealth(account.id, expanded);
  const { isAdmin } = useAdmin();
  const captureEpoch = useActorEpoch(isAdmin ? actor : undefined);
  async function disconnect() {
    if (!isAdmin || !health.data || busy) return;
    const current = captureEpoch();
    setBusy(true); setError(undefined);
    const version = health.data.credential_version, credential = health.data.credential_id;
    try { await recoveredSocialCommand(actor, 'post', `/accounts/${account.id}/disconnect`, { expected_credential_id: credential, expected_credential_version: version, reason: 'Administrator disabled the local connection' }, key => connectionApi.disconnect(account.id, credential, version, key), current); if (!current()) return; await health.refetch(); if (current()) refresh(); }
    catch (e) { if (current()) setError(e); }
    finally { if (current()) setBusy(false); }
  }
  return <article className={styles.accountCard}>
    <h3>{account.platform === 'facebook' ? 'Facebook Page' : 'Instagram'} · {account.display_name}</h3>
    <p>{account.handle ? `@${account.handle}` : 'Page identity'} · {health.data?.connection_state ?? account.connection_state}</p>
    <p className={styles.muted}>Publishing {account.publishing_enabled ? 'enabled by account controls' : 'disabled'}. {account.capabilities.adapter_available ? 'Publishing adapter registered; delivery gates still apply.' : 'Publishing adapter unavailable.'}</p>
    <div className={styles.actions}><button className={styles.button} type='button' aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>Connection details</button><button className={styles.button} type='button' disabled={busy || !connectAvailable} onClick={() => onReconnect(account.id)}>Reconnect identity</button></div>
    <AccountPublishingControl accountId={account.id} name={account.display_name} refresh={refresh} canVerifyMeta />
    {expanded && <div className={styles.fields}>
      {health.isPending && <p role='status'>Loading connection health…</p>}
      <ErrorNotice error={health.error ?? error} />
      {health.data && <><p>Account ID: {health.data.external_account_id}</p><p>Method: Facebook Login · {health.data.api_product}</p><p>Granted permissions: {health.data.granted_scopes.join(', ') || 'none'}</p><p>Missing permissions: {health.data.missing_scopes.join(', ') || 'none reported'}</p><p>Grant expiry: {health.data.access_expires_at ? new Date(health.data.access_expires_at).toLocaleString() : 'No timed expiry reported; authorization remains revocable'}</p><p>Data access expiry: {health.data.data_access_expires_at ? new Date(health.data.data_access_expires_at).toLocaleString() : 'Not reported'}</p><p>Parent user grant expiry: {health.data.parent_access_expires_at ? new Date(health.data.parent_access_expires_at).toLocaleString() : 'Not reported'}. {health.data.parent_grant_reconnect_required ? 'Reconnect the parent grant for future discovery.' : 'Parent grant does not determine a timed Page-token expiry.'}</p><p className={styles.muted}>Last successful API read: {health.data.last_api_success_at ? new Date(health.data.last_api_success_at).toLocaleString() : 'Unavailable'}. Renewal requires Facebook Login reconnection.</p><p>Disconnect disables both destinations sharing this Page grant. Provider permission removal must be confirmed separately.</p><button className={styles.button} type='button' disabled={busy || health.data.connection_state === 'disconnected'} onClick={disconnect}>{busy ? 'Disabling connection…' : 'Disable local connection'}</button></>}
      <button className={styles.button} type='button' disabled={health.isFetching} onClick={() => health.refetch()}>Refresh connection health</button>
    </div>}
  </article>;
}

export default function MetaAccounts({ children }: { children?: ReactNode }) {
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
  return <div className={styles.workspace}>
    <div className={styles.toolbar}><Link href='/admin/social'>Back to social publishing</Link><button className={styles.button} type='button' disabled={busy} onClick={() => { void accounts.refetch(); void status.refetch(); }}>Refresh accounts</button></div>
    <div className={styles.status}><strong>Manual account connection</strong><span>New connections keep publishing disabled.</span></div>
    <ErrorNotice error={error ?? accounts.error ?? status.error} />
    {recoveryUnavailable && <p role='status'>This browser cannot retain the connection recovery reference. If account selection is lost, start a new connection.</p>}
    {recoverFlow && <div className={styles.notice}><p>A connection may have finished in the Meta window. Recover its account choices before starting again.</p><button className={styles.button} type='button' disabled={busy} onClick={recover}>Recover account choices</button></div>}

    {discovery && <section className={styles.accountCard} aria-label='Choose exact Meta identities'><h2>Confirm account identities</h2><p>Granted permissions: {discovery.granted_scopes.join(', ')}</p>{discovery.choices.length === 0 && <p>No connectable Pages were returned. Review the Meta grant and Page content access, then reconnect.</p>}<label>Facebook Page<select value={page} disabled={busy || expired} onChange={e => { setPage(e.target.value); setIncludeInstagram(false); }}><option value=''>Choose an exact Page</option>{discovery.choices.map(c => <option key={c.page_id} value={c.page_id} disabled={!c.page_eligible}>{c.display_name} · {c.page_id}{!c.page_eligible ? ' · insufficient permissions or content tasks' : ''}</option>)}</select></label>{selected && <><p>Page tasks: {selected.tasks.join(', ') || 'none reported'}</p>{selected.instagram_id ? <label className={styles.reviewCheck}><input type='checkbox' checked={includeInstagram} disabled={busy || expired || !selected.instagram_eligible} onChange={e => setIncludeInstagram(e.target.checked)} /><span>Also connect {selected.instagram_name} · @{selected.instagram_handle} · {selected.instagram_id}{!selected.instagram_eligible && <small> · professional eligibility, content tasks or permissions missing: {selected.missing_instagram_scopes.join(', ') || 'eligibility unverified'}</small>}</span></label> : <p>No accessible professional Instagram identity is linked to this Page.</p>}</>}{expired && <p role='alert'>This selection flow expired. Start a new connection.</p>}<button className={`${styles.button} ${styles.primary}`} type='button' disabled={busy || expired || !selected?.page_eligible} onClick={confirm}>Confirm selected identities</button></section>}
    {confirmed && <p className={styles.success} role='status'>Selected accounts connected. Publishing remains disabled.</p>}
    <section className={styles.accountList} aria-label='Connected Meta accounts'><h2>Connected identities</h2>{accounts.data?.filter(a => ['facebook','instagram'].includes(a.platform)).length === 0 && <p className={styles.empty}>No Meta accounts are connected. Manual drafts can be saved without a destination.</p>}{accounts.data?.filter(a => ['facebook','instagram'].includes(a.platform)).map(account => <AccountCard key={`${user?.id}:${account.id}`} actor={user?.id} account={account} connectAvailable={connectAvailable && !busy} onReconnect={id => start(id)} refresh={() => accounts.refetch()} />)}</section>
    <details className={styles.details}><summary>Connect another Facebook or Instagram identity</summary><div>
    {status.data && <div className={styles.accountCard}><h2>Facebook and Instagram</h2><p>Connect the AuditGava Facebook Page and explicitly choose its linked professional Instagram account.</p>{!status.data.available && <div className={styles.notice}><p>{status.data.blockers.includes('CALLBACK_INGRESS_UNVERIFIED') ? 'New connections are paused until callback privacy is verified. Existing account maintenance remains available.' : 'Meta connections are unavailable until registered app configuration and server credentials are validated.'}</p><p className={styles.muted}>{status.data.blockers.join(' · ')}</p></div>}<p className={styles.muted}>Access: {status.data.access_mode.replaceAll('_', ' ')}. Requested permissions: {status.data.scopes.join(', ')}. Threads uses the separate connection panel below.</p><button className={`${styles.button} ${styles.primary}`} type='button' disabled={busy || !connectAvailable} onClick={() => start()}>{busy ? 'Connecting…' : 'Connect owned Meta accounts'}</button>{pending.current && <p role='status'>Complete authorization in the Meta popup. The same administrator session must confirm the accounts.</p>}</div>}
    </div></details>
    {children}
  </div>;
}
