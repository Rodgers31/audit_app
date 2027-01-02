/** The list behind "See old drafts": which posts, kept in the address so Back returns to the same place. */
export type QueueView = 'old' | 'dropped' | 'drafts' | 'pending' | 'scheduled' | 'history' | 'needs_attention' | 'archived';
export interface QueueSelection { view: QueueView; page: number; origin: string; category: string }
export const queueDefaults: QueueSelection = {view:'old',page:1,origin:'',category:''};
const views = new Set<QueueView>(['old','dropped','drafts','pending','scheduled','history','needs_attention','archived']);
const topics = new Set(['dataset_availability','new_report','debt_update','budget_update','audit_finding','correction']);
export function readQueueSelection(query: string): QueueSelection {
  const params=new URLSearchParams(query),view=params.get('view'),page=params.get('page')??'1',origin=params.get('origin')??'',category=params.get('topic')??'';
  return {view:views.has(view as QueueView)?view as QueueView:'old',page:/^[1-9]\d{0,5}$/.test(page)?Number(page):1,origin:['manual','generated'].includes(origin)?origin:'',category:topics.has(category)?category:''};
}
export function queueQuery(selection: QueueSelection): string {
  const safe=readQueueSelection(new URLSearchParams({view:selection.view,page:String(selection.page),origin:selection.origin,topic:selection.category}).toString());
  const params=new URLSearchParams({view:safe.view});
  if(safe.page!==1)params.set('page',String(safe.page));
  if(safe.origin)params.set('origin',safe.origin);
  if(safe.category)params.set('topic',safe.category);
  return params.toString();
}
/** Never takes an address from the query: only the choices above, on our own page. */
export function queueReturnHref(raw: string | null): string { return raw&&new URLSearchParams(raw).has('view')?'/admin/posts?'+queueQuery(readQueueSelection(raw)):'/admin/posts'; }
