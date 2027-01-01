'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import api from '@/lib/api/axios';
import { useAuth } from '@/lib/auth/AuthProvider';
import { useAdmin } from '@/lib/auth/admin';
import { useSocialMutation } from '@/lib/hooks/useSocial';
import { generationApi, decodeDetection } from '@/lib/api/socialGeneration';
import { parseIngestionList, parseIngestionJob, formatIngestionTime } from '@/lib/admin/ingestion';
import { sourceLabel } from '@/lib/admin/sourceLabels';
import { describeGenerationReason } from '@/lib/socialGenerationReasons';
import { SocialErrorBanner } from './SocialNotice';
import drafts from '@/components/admin/drafts/drafts.module.css';
import { Button } from '@/components/kit';

/** What came of one figure, in words */
const STATUS:Record<string,string>={baseline:'a starting point, so no draft',unchanged:'not changed',eligible_change:'could become a draft',refused:'can’t be used',unsupported_source:'can’t give drafts',draft_created:'draft written'};
type Selection = {domain:string;ingestion_id:number;record_ids:number[];reports:boolean;backfill:boolean};
export default function GenerationPreview(){
  const {user}=useAuth(),{isAdmin}=useAdmin();
  return <GenerationSourceFlow key={isAdmin&&user?.id?user.id:'no-access'}/>;
}

function GenerationSourceFlow() {
  const { user } = useAuth(), { isAdmin } = useAdmin(), params=useSearchParams();
  const root=['admin','social',user?.id,'generation'];
  const [domain,setDomain]=useState(params?.get('domain') ?? 'pending_bills');
  const initialJob=params?.get('job') ?? '';
  const [job,setJob]=useState(/^[1-9]\d{0,9}$/.test(initialJob)&&Number(initialJob)<=2147483647 ? initialJob : '');
  const [jobPage,setJobPage]=useState(1),[page,setPage]=useState(1);
  const [reports,setReports]=useState(false),[backfill,setBackfill]=useState(false),[reason,setReason]=useState('');
  const [results,setResults]=useState<ReturnType<typeof decodeDetection>>([]);
  const capabilities=useQuery({queryKey:[...root,'capabilities'],queryFn:({signal})=>generationApi.capabilities(signal),enabled:isAdmin&&!!user?.id,retry:false});
  const selected=capabilities.data?.find(c=>c.domain===domain);
  const supported=!!selected&&(reports?selected.reports:selected.financial);
  const jobs=useQuery({queryKey:[...root,'jobs',domain,jobPage],enabled:isAdmin&&supported,retry:false,queryFn:async({signal})=>parseIngestionList((await api.get('/admin/ingestion-jobs',{params:{domain,status:'completed',days:365,page:jobPage,page_size:20},signal})).data,{page:jobPage,page_size:20})});
  const committed=(j:ReturnType<typeof parseIngestionJob>)=>j.domain===domain&&j.status==='completed'&&!j.dry_run&&j.error_count===0&&j.metadata.source_mode==='live';
  const chosen=useQuery({queryKey:[...root,'selected-job',job],enabled:isAdmin&&supported&&!!job,retry:false,queryFn:async({signal})=>{const value=parseIngestionJob((await api.get(`/admin/ingestion-jobs/${Number(job)}`,{signal})).data);if(value.id!==Number(job))throw new Error('Mismatched job');return value;}});
  const jobValid=!!chosen.data&&!chosen.error&&committed(chosen.data);
  const records=useQuery({queryKey:[...root,'source-records',domain,job,reports,page],enabled:isAdmin&&supported&&jobValid,retry:false,queryFn:({signal})=>generationApi.sourceRecords({domain,ingestion_id:Number(job),reports,page},signal)});
  const selection:Selection={domain,ingestion_id:Number(job),reports,backfill,record_ids:records.data?.record_ids ?? []};
  const identity=JSON.stringify(selection);
  const preview=useMutation({mutationFn:async(body:Selection)=>({body,result:await generationApi.preview(body)})});
  const command=useSocialMutation();
  const current=preview.data&&!preview.error&&JSON.stringify(preview.data.body)===identity ? preview.data : undefined;
  const summaries:Record<string,{status:string;reason:string;count:number}>={};
  for(const item of current?.result.results??[]){const key=item.status+':'+item.reason;summaries[key]??={status:item.status,reason:item.reason,count:0};summaries[key].count++;}
  const busy=preview.isPending||command.isPending;
  const canPreview=isAdmin&&supported&&jobValid&&!chosen.isFetching&&!records.isFetching&&!records.error&&!!selection.record_ids.length;
  const reset=()=>{preview.reset();setResults([]);setReason('');};
  async function detect(){if(!current||!current.result.drafts_enabled||!reason.trim()||!canPreview)return;try{const {domain,ingestion_id,record_ids,backfill,reports:reportMode}=current.body;setResults(await command.run(reportMode?'/generation/detect-reports':'/generation/detect',{domain,ingestion_id,record_ids,backfill,reason},decodeDetection));}catch{/* The command hook retains the exact retry intent. */}}
  return <section className={drafts.hand} aria-label='Check one load by hand'>
    <p>Pick a source and one of its loads. Looking saves nothing. The first time we see a figure, it only becomes the starting point. A later change can become a draft, and it waits for you.</p>
    {capabilities.error&&<SocialErrorBanner error={capabilities.error} onRetry={()=>capabilities.refetch()}/>}
    {capabilities.data&&!selected&&<p role='alert'>We don’t know that source. Pick one from the list.</p>}
    <fieldset disabled={!isAdmin||busy} className={drafts.part}><legend>1. Pick a load</legend>
      <label>Source<select value={domain} onChange={e=>{setDomain(e.target.value);setJob('');setJobPage(1);setPage(1);reset();}}>{capabilities.data?.map(c=><option key={c.domain} value={c.domain}>{sourceLabel(c.domain)}</option>)}</select></label>
      <label>What to look for<select value={reports?'report':'financial'} onChange={e=>{setReports(e.target.value==='report');setPage(1);reset();}}><option value='financial'>Figures</option><option value='report'>A new report</option></select></label>
      {selected&&!supported&&<p>{describeGenerationReason(selected.reason)}</p>}
      {!supported&&selected&&<p role='status'>This source can’t give that kind of draft. Pick another source, or something else to look for.</p>}
      {supported&&<><label>Load<select value={job} disabled={jobs.isFetching} onChange={e=>{setJob(e.target.value);setPage(1);reset();}}><option value=''>Pick a load</option>{jobValid&&!jobs.data?.jobs.some(j=>String(j.id)===job)&&<option value={job}>{sourceLabel(domain)} · {formatIngestionTime(chosen.data!.finished_at)} · load {job}</option>}{jobs.data?.jobs.filter(committed).map(j=><option key={j.id} value={j.id}>{sourceLabel(j.domain)} · {formatIngestionTime(j.finished_at)} · load {j.id}</option>)}</select></label>
        {jobs.error&&<SocialErrorBanner error={jobs.error} onRetry={()=>jobs.refetch()}/>}{jobs.data&&!jobs.data.jobs.filter(committed).length&&<p>No finished loads here. Look at older ones.</p>}
        <div className={drafts.buttons}><Button disabled={jobPage===1||jobs.isFetching} onClick={()=>setJobPage(p=>p-1)}>Newer loads</Button><Button disabled={!jobs.data?.has_more||jobs.isFetching} onClick={()=>setJobPage(p=>p+1)}>Older loads</Button><Link href={`/admin/ingestion?domain=${encodeURIComponent(domain)}`}>See all loads</Link></div>
      </>}
      {chosen.error&&<SocialErrorBanner error={chosen.error} onRetry={()=>chosen.refetch()}/>}{chosen.data&&!chosen.error&&!jobValid&&<p role='alert'>This load didn’t finish without problems, or it is for another source. Pick another one.</p>}
      {records.error&&<SocialErrorBanner error={records.error} onRetry={()=>records.refetch()}/>}
      {jobValid&&records.data&&!records.error&&<><p>{records.data.total} things to check. {records.data.record_ids.length?`Checking ${(page-1)*25+1}–${Math.min(page*25,records.data.total)}.`:'Nothing in this load can be checked.'}</p><div className={drafts.buttons}><Button disabled={page===1||records.isFetching} onClick={()=>{setPage(p=>p-1);reset();}}>Previous</Button><Button disabled={!records.data.has_more||records.isFetching} onClick={()=>{setPage(p=>p+1);reset();}}>Next</Button></div></>}
      <details><summary>Write about an older figure</summary><div><label><input type='checkbox' checked={backfill} onChange={e=>{setBackfill(e.target.checked);reset();}}/> Look at it as if it were new</label><p>This is only for you to use by hand. Step 3 can then write a draft about an older figure.</p></div></details>
      <Button kind='main' disabled={!canPreview} onClick={()=>{setResults([]);preview.mutate(selection);}}>2. Look, and save nothing</Button>
    </fieldset>
    {preview.isPending&&<p role='status'>Checking the load…</p>}{preview.error&&<SocialErrorBanner error={preview.error}/>}
    {current&&<div className={drafts.part} aria-live='polite'><h3>What it found</h3><p>Drafts from this source are {current.result.drafts_enabled?'on':'off'}.</p>{Object.entries(summaries).map(([key,r])=><article key={key}><strong>{r.count} {r.count===1?'thing':'things'} · {STATUS[r.status]??'we can’t tell'}</strong><p>{describeGenerationReason(r.reason)}</p></article>)}<details><summary>One by one</summary><div>{current.result.results.map(r=><p key={r.record_id}>Number {r.record_id} · {STATUS[r.status]??'we can’t tell'} · {describeGenerationReason(r.reason)}{r.source_document_id?` Report ${r.source_document_id}.`:''}</p>)}</div></details>
      <details><summary>3. Write the drafts</summary><div className={drafts.part}><p>It checks everything once more. It may save a starting point, or a draft that waits for you. It posts nothing.</p><label>Why are you doing this?<input value={reason} disabled={busy} onChange={e=>setReason(e.target.value)}/></label><Button disabled={busy||!current.result.drafts_enabled||!reason.trim()||!canPreview} onClick={detect}>Write the drafts</Button>{!current.result.drafts_enabled&&<p>Drafts from this source are off. Turn them on first.</p>}</div></details>
    </div>}
    {command.error&&<SocialErrorBanner error={command.error}/>}{results.map((r,i)=><p key={i} role='status'>{STATUS[r.status]??'we can’t tell'}{r.post_id&&<> · <Link href={`/admin/posts/${r.post_id}`}>See the draft</Link></>}</p>)}
  </section>;
}
