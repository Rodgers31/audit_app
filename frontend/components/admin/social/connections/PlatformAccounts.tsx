'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAdmin } from '@/lib/auth/admin';
import { useAuth } from '@/lib/auth/AuthProvider';
import { useSocialAccounts } from '@/lib/hooks/useSocial';
import { recoveredSocialCommand } from '@/lib/api/socialCommandRecovery';
import { ConnectionError } from '@/lib/api/socialConnections';
import { ConnectionPlatform, PlatformChoice, PlatformHealth, platformConnectionApi } from '@/lib/api/socialPlatformConnections';
import { AdminTag, DangerButton, Dialog, Facts } from '@/components/admin/kit';
import { Box, Button, LinkButton } from '@/components/kit';
import { dayMonthYear } from '@/lib/admin/kenyaTime';
import styles from '@/components/admin/posting/posting.module.css';

const labels = { threads: 'Threads', x: 'X', tiktok: 'TikTok' };
function ProviderAccounts({ provider, actor }: { provider: ConnectionPlatform; actor: string }) {
  const status=useQuery({queryKey:['social-platform-status',provider,actor],queryFn:()=>platformConnectionApi.status(provider),retry:false,refetchOnWindowFocus:false});
  const accounts=useSocialAccounts();
  const maintenanceAvailable=!!status.data && !status.error && status.data.blockers.every(b=>b==='CALLBACK_INGRESS_UNVERIFIED');
  const [choice,setChoice]=useState<PlatformChoice>();
  const [health,setHealth]=useState<PlatformHealth>();
  const [error,setError]=useState<string>();
  const [busy,setBusy]=useState(false);
  const [asking,setAsking]=useState(false);
  const [recover,setRecover]=useState<string>();
  const pending=useRef<{popup:Window;state:string;redirect:string;key:string}|null>(null);
    const mounted=useRef(true);
  const storageKey=`auditgava-platform-flow:${actor}:${provider}`;
  const remember=useCallback((id?:string)=>{try{if(id)sessionStorage.setItem(storageKey,id);else sessionStorage.removeItem(storageKey);}catch{setError('Browser recovery storage is unavailable. Keep this page open until identity confirmation.');}},[storageKey]);
  useEffect(()=>{mounted.current=true;try{const id=sessionStorage.getItem(storageKey);if(id&&/^[0-9a-f-]{36}$/.test(id))setRecover(id);}catch{setError('Browser recovery storage is unavailable.');}return()=>{mounted.current=false;pending.current?.popup.close();pending.current=null;};},[storageKey]);
  useEffect(()=>{
    const receive=async(event:MessageEvent)=>{
      const flow=pending.current,v=event.data;
      if(!flow||event.source!==flow.popup||event.origin!==window.location.origin||!v||typeof v!=='object'||Array.isArray(v)||v.type!=='auditgava-platform-callback'||v.state!==flow.state||typeof v.denied!=='boolean'||Object.keys(v).some(k=>!['type','code','state','denied'].includes(k)))return;
      if(!v.denied&&(typeof v.code!=='string'||!v.code.length||v.code.length>4096))return;
      pending.current=null;flow.popup.close();setBusy(true);
      try{if(v.denied)throw new ConnectionError('OAUTH_DENIED','Authorization was declined. Start a new connection.');const result=await platformConnectionApi.complete(provider,v.code,flow.state,flow.redirect,flow.key);if(mounted.current){setChoice(result);setRecover(result.flow_id);}}
      catch(e){if(mounted.current)setError(e instanceof Error?e.message:'Connection failed. Recover its durable identity before restarting.');}
      finally{if(mounted.current)setBusy(false);}
    };
    window.addEventListener('message',receive);return()=>window.removeEventListener('message',receive);
  },[provider]);
  async function start(){
    if(!status.data?.available||busy)return;
    const popup=window.open('about:blank',`AuditGava-${provider}`,'popup,width=700,height=760');
    if(!popup){setError('Allow the connection popup to continue.');return;}
    setBusy(true);setError(undefined);pending.current?.popup.close();
    const redirect=window.location.origin+'/admin/social/accounts/platform-callback'+(provider==='tiktok'?'/':'');
    try{const flow=await platformConnectionApi.start(provider,redirect,crypto.randomUUID());if(!mounted.current){popup.close();return;}const url=new URL(flow.authorize_url);if(url.searchParams.get('redirect_uri')!==redirect||Date.parse(flow.expires_at)<=Date.now())throw new Error('The provider callback or flow expiry could not be verified.');remember(flow.flow_id);setRecover(flow.flow_id);pending.current={popup,state:url.searchParams.get('state')!,redirect,key:crypto.randomUUID()};popup.location.replace(url.href);}
    catch(e){popup.close();if(mounted.current)setError(e instanceof Error?e.message:'Connection failed.');}
    finally{if(mounted.current)setBusy(false);}
  }
  async function recoverChoice(){if(!recover||busy)return;setBusy(true);try{const c=await platformConnectionApi.choice(provider,recover);if(mounted.current){setChoice(c);}}catch(e){if(mounted.current)setError(e instanceof Error?e.message:'Recovery failed.');}finally{if(mounted.current)setBusy(false);}}
  async function confirm(){if(!choice||busy)return;setBusy(true);try{await recoveredSocialCommand(actor,'post',`/platform-connections/${provider}/flows/${choice.flow_id}/confirm`,{external_account_id:choice.external_account_id,reason:'Confirm the exact provider account'},key=>platformConnectionApi.confirm(provider,choice,key),()=>mounted.current);if(mounted.current){remember();setChoice(undefined);setRecover(undefined);await accounts.refetch();}}catch(e){if(mounted.current)setError(e instanceof Error?e.message:'Identity confirmation failed.');}finally{if(mounted.current)setBusy(false);}}
  async function inspect(id:string){setBusy(true);setError(undefined);try{const h=await platformConnectionApi.health(provider,id);if(mounted.current)setHealth(h);}catch(e){if(mounted.current)setError(e instanceof Error?e.message:'Account health unavailable.');}finally{if(mounted.current)setBusy(false);}}
  async function command(action:'refresh'|'disconnect'){if(!health||busy)return;setBusy(true);try{const h=await recoveredSocialCommand(actor,'post',`/platform-connections/${provider}/accounts/${health.account_id}/${action}`,{expected_credential_id:health.credential_id,expected_credential_version:health.credential_version,reason:action==='refresh'?'Renew the existing account grant':'Disable the local provider account'},key=>platformConnectionApi.accountCommand(provider,health.account_id,action,health,key),()=>mounted.current);if(mounted.current){setHealth(h);await accounts.refetch();}}catch(e){if(mounted.current)setError(e instanceof Error?e.message:'Account command failed.');}finally{if(mounted.current)setBusy(false);}}
  const mine=accounts.data?.filter(a=>a.platform===provider)??[], available=!!status.data?.available&&!status.error, name=labels[provider];
  // With nothing connected and nothing to connect, the row above already says all there is.
  if(!mine.length&&!available&&!recover&&!choice&&!error&&!status.error) return null;
  return <Box title={name}><div className={styles.connections} role='region' aria-label={`${name} accounts`}>
    {(status.error||error)&&<p role='alert' className={styles.wrong}>{error??`We can’t tell right now if ${name} can be connected.`}</p>}
    {mine.map(a=><article key={a.id} className={styles.connection}><div className={styles.connectionTop}><h3>{a.display_name}</h3><AdminTag tone={a.connection_state==='connected'?'green':'grey'}>{a.connection_state==='connected'?'Connected':'Not connected'}</AdminTag><LinkButton disabled={busy} onClick={()=>inspect(a.id)}>Details<span className='sr-only'>: {a.display_name}</span></LinkButton></div></article>)}
    {health&&<><Facts items={[{label:'Permission ends',value:dayMonthYear(health.access_expires_at)},{label:'How it stands',value:health.refresh_pending?'We don’t know yet if it was renewed':health.reconnect_required?'It has to be connected again':'It works',wrong:health.reconnect_required}]} />
      <div className={styles.buttons}>{maintenanceAvailable&&!health.refresh_pending&&<Button disabled={busy} onClick={()=>command('refresh')}>Renew the permission</Button>}{health.connection_state!=='disconnected'&&<DangerButton disabled={busy} onClick={()=>setAsking(true)}>Disconnect</DangerButton>}</div></>}
    {choice&&<section className={styles.connection}><h3>Is this yours?</h3><p>{choice.display_name} {choice.handle?`(@${choice.handle}, ${choice.external_account_id})`:`(${choice.external_account_id})`}</p><div><Button kind='main' disabled={busy||Date.parse(choice.expires_at)<=Date.now()} onClick={confirm}>Yes, connect it</Button></div></section>}
    <div className={styles.buttons}>{available&&<Button disabled={busy} onClick={start}>Connect {name}</Button>}{recover&&!choice&&<Button disabled={busy} onClick={recoverChoice}>Carry on connecting {name}</Button>}{(status.error||error)&&<Button disabled={busy} onClick={()=>{setError(undefined);void status.refetch();}}>Look again</Button>}</div>
    <Dialog open={asking} title={`Disconnect ${name}?`} onClose={()=>setAsking(false)} actions={<><DangerButton onClick={()=>{setAsking(false);void command('disconnect');}}>Yes, disconnect</DangerButton><Button onClick={()=>setAsking(false)}>Keep it</Button></>}>
      <p>Nothing can be posted to it until it is connected again.</p>{!available&&<p>New connections are off for now, so you can’t connect it again yet.</p>}
    </Dialog>
  </div></Box>;
}
export default function PlatformAccounts(){const {user}=useAuth(),{isAdmin}=useAdmin();if(!isAdmin||!user?.id)return <p>This is for admins.</p>;return <>{(['threads','x','tiktok'] as const).map(provider=><ProviderAccounts key={`${user.id}:${provider}`} provider={provider} actor={user.id} />)}</>;}
