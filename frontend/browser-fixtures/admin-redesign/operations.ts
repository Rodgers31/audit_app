import { NIGHTS, WAITING } from '../../app/admin-kit-preview/samples';
import { people } from './people';
import { dataFixture } from './data';
import { mistakes } from './mistakes';
import { today } from './today';
import { postFigures } from './posts';
import { answer as posting } from './posting.cjs';
/** Closed browser fixtures. All unknown reads and every write refuse. */
const respond=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private,no-store'}});
const domains=['treasury','cob','oag','knbs','opendata','cra'];
const now=()=>new Date().toISOString();
const unknownGeneration={state:'failed',reason:'generation_timeout_execution_unverified',execution_unverified:true,processed:null,drafts_created:null,baselines:null,unchanged:null,refused:null,confirmed:{processed:11,drafts_created:0,baselines:11,unchanged:0,refused:0}};
const job=(id:number,domain:string,status='completed')=>({id,domain,status,dry_run:false,started_at:'2026-10-28T01:00:00Z',finished_at:'2026-10-28T01:02:00Z',duration_seconds:120,items_processed:46,items_created:2,items_updated:44,errors:status==='failed'?['Withheld']:[],error_count:status==='failed'?1:0,diagnostics_redacted:true,created_at:'2026-10-28T01:00:00Z',metadata:{source_mode:'live',post_commit_generation:unknownGeneration}});
const jobs=[job(3516,'pending_bills'),job(3515,'national_budget','failed'),job(3514,'revenue_by_source')];
const person={id:'00000000-0000-4000-8000-000000000099',display_name:'Fixture reviewer',email:'reviewer@example.invalid',roles:['admin'],created_at:'2026-10-01T12:00:00Z',last_sign_in_at:'2026-10-28T12:00:00Z',email_confirmed:true,banned_until:null};
export function sourceRecordsFixture(u:URL){const domain=u.searchParams.get('domain')!,ingestion_id=Number(u.searchParams.get('ingestion_id')),page=Number(u.searchParams.get('page')??1);return respond({domain,ingestion_id,reports:u.searchParams.get('reports')==='true',page,page_size:25,total:46,record_ids:Array.from({length:46},(_,i)=>i+1).slice((page-1)*25,page*25),has_more:page*25<46});}
export async function GET(req:Request){
 const u=new URL(req.url),path=u.pathname.replace('/api/v1',''),params=u.searchParams,about=people(path,params);if(about)return respond(about);
 if(path==='/admin/ingestion-jobs'){const rows=jobs.filter(j=>(!params.get('domain')||j.domain===params.get('domain'))&&(!params.get('status')||j.status===params.get('status'))),page=Number(params.get('page')??1),size=Number(params.get('page_size')??20);return respond({jobs:rows.slice((page-1)*size,page*size),total:rows.length,page,page_size:size,has_more:page*size<rows.length});}
 if(/^\/admin\/ingestion-jobs\/\d+$/.test(path)){const value=jobs.find(j=>j.id===Number(path.split('/').pop()));return respond(value??{detail:'Fixture job missing'},value?200:404);}
 if(path==='/admin/ingestion-jobs/stats/summary')return respond({total_jobs:3,completed:2,failed:1,running:0,pending:0,completed_with_errors:0,total_items_processed:138,total_items_created:6,total_items_updated:132,domains:{pending_bills:1,national_budget:1,revenue_by_source:1}});
 if(path==='/admin/users/stats')return respond({total_users:1,admin_users:1,new_last_7_days:0,new_last_30_days:1});
 if(path==='/admin/users'){const page=Number(params.get('page')??1),size=Number(params.get('page_size')??20),rows=(!params.get('q')||person.email.includes(params.get('q')!))?[person]:[];return respond({users:page===1?rows:[],total:rows.length,page,page_size:size,has_more:false});}
 if(path==='/admin/users/'+person.id)return respond({...person,updated_at:null,app_metadata:{},user_metadata:{}});
 if(path==='/admin/audit-log'){const page=Number(params.get('page')??1),size=Number(params.get('page_size')??25);return respond({entries:page===1?[{id:1,actor_id:person.id,actor_email:person.email,action:'users.update_roles',target_type:'user',target_id:person.id,payload:{roles:['admin']},created_at:'2026-10-28T12:00:00Z'}]:[],total:1,page,page_size:size,has_more:false,snapshot_id:1,as_of:now(),visibility_snapshot:null});}
 if(path.startsWith('/admin/sources'))return dataFixture(u);
 const mine=today(path);if(mine)return mine;
 const reported=mistakes(u);if(reported)return respond(reported);
 if(path.startsWith('/admin/post-figures'))return postFigures(u);
 if(path==='/admin/waiting')return respond(WAITING);
 if(path==='/admin/nights')return respond({nights:NIGHTS.slice(0,Number(params.get('count')??14)),next_due_at:'2027-01-02T02:00:00Z',github:'ok',github_asked_at:now()});
 if(path.startsWith('/admin/nights/')){const night=NIGHTS.find(n=>n.night===path.split('/').pop());return respond(night??{detail:'No such night'},night?200:404);}
 if(path==='/admin/etl/health')return respond({timestamp:now(),scheduler_status:'unverified',plan_status:'available',worker_status:'unverified',data_freshness:'unverified',manual_trigger:{available:false,reason:'Worker held in offline fixture'}});
 if(path==='/admin/etl/schedule/summary')return respond({timestamp:now(),running_today:0,skipping_today:6,total_sources:6,efficiency:{vs_fixed_schedule:'Offline planning fixture'},sources_to_run:[]});
 if(path==='/admin/etl/schedule')return respond({timestamp:now(),evidence:'calendar_plan',manual_trigger:{available:false,reason:'Offline fixture'},summary:{sources_running_today:0,sources_skipping_today:6,total_sources:6,skip_percentage:100,efficiency_vs_fixed_schedule:'Offline planning fixture',sources_to_run:[],sources_not_running:domains},sources:Object.fromEntries(domains.map(source=>[source,{should_run:false,reason:'Offline planning fixture',next_run:null,next_reason:'Unverified',current_period:'Fixture'}]))});
 if(path==='/admin/etl/dispatch')return respond({timestamp:now(),evidence:'worker_dispatch',available:false,reason:'Dedicated worker is held in this offline fixture.',generation:null,worker:{status:'unavailable',last_seen_at:null,expires_at:null},sources:Object.fromEntries(domains.map(source=>[source,{available:false,reason:'Worker held in offline fixture'}]))});
 if(path==='/admin/etl/commands')return respond({entries:[],total:0,page:1,page_size:20,has_more:false});
 if(path==='/system/pipeline-health/v2')return respond({schema_version:2,status:'unknown',checked_at:now(),auto_seeder:{is_running:false},database:{entities:{total:48,counties:47,has_national:true}},sources:{cob:{key:'cob',name:'Controller of Budget',url:'https://cob.go.ke',freshness:'unknown',outcome:'not_observed',reachable:null}},source_checks_in_progress:false,execution:{owner:'dedicated',status:'not_observed',evidence_url:'/admin/etl'},alerts:[],summary:{errors:0,warnings:0,total_alerts:0}});
 const posted=posting(new URL(req.url));if(posted)return respond(posted[1],posted[0]);
 return respond({detail:'Unlisted inert read refused'},404);
}
export async function POST(){return respond({detail:'All operations writes held in offline fixture'},403);}
