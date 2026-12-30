import {test,expect, type BrowserContext} from '@playwright/test';
import { GET as readSocialFixture } from '../../browser-fixtures/admin-redesign/api';
const adminId='00000000-0000-4000-8000-000000000001';
const viewerId='00000000-0000-4000-8000-000000000002';
function session(id=adminId) {
  const exp=Math.floor(Date.now()/1000)+3600;
  const encoded=(v:unknown)=>Buffer.from(JSON.stringify(v)).toString('base64url');
  const access_token=`${encoded({alg:'HS256',typ:'JWT'})}.${encoded({sub:id,aud:'authenticated',exp,email:'operations@example.invalid'})}.inert-signature`;
  return {access_token,refresh_token:'inert-refresh-token',token_type:'bearer',expires_in:3600,expires_at:exp,
    user:{id,aud:'authenticated',role:'authenticated',email:'operations@example.invalid',app_metadata:{},user_metadata:{},created_at:'2026-01-01T00:00:00Z'}};
}
async function signIn(context:BrowserContext,id=adminId) {
  const value='base64-'+Buffer.from(JSON.stringify(session(id))).toString('base64url');
  await context.addCookies([{name:'sb-127-auth-token',value,domain:'127.0.0.1',path:'/'}]);
}
test.beforeEach(async ({context}) => {
  await signIn(context);
  await context.route('**/*',route=>{
    const url=new URL(route.request().url());
    return ['127.0.0.1','localhost'].includes(url.hostname) ? route.continue() : route.abort();
  });
});
test('real list filters, pagination, history and keyboard detail navigation',async ({page})=>{
  await page.goto('/admin/ingestion');
  await expect(page.getByText('45 matching jobs in the last 7 days.')).toBeVisible();
  await page.getByRole('button',{name:'Next',exact:true}).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page.getByText('Page 2',{exact:true})).toBeVisible();
  await page.getByRole('combobox',{name:'Outcome',exact:true}).selectOption('failed');
  await expect(page).toHaveURL(/status=failed/);
  await expect(page).not.toHaveURL(/page=/);
  await expect(page.getByText('15 matching jobs in the last 7 days.')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/page=2/);
  const link=page.getByRole('link',{name:'Inspect outcome → County budgets job #21',exact:true});
  await link.focus(); await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/admin\/ingestion\/21\?page=2$/);
  await expect(page.getByText('Data update · job #21',{exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Data outcome'})).toBeVisible();
  await expect(page.getByText('PRIVATE_DIAGNOSTIC')).toHaveCount(0);
  await page.getByRole('button',{name:'Refresh outcome',exact:true}).click();
  await page.getByRole('link',{name:'Back to data updates'}).click();
  await expect(page).toHaveURL(/\/admin\/ingestion\?page=2$/);
  await expect(page.getByText('Page 2',{exact:true})).toBeVisible();
  await page.getByRole('combobox',{name:'Source',exact:true}).selectOption('audits');
  await expect(page).toHaveURL(/domain=audits/);
  await expect(page).not.toHaveURL(/page=/);
  await expect(page.getByText('22 matching jobs in the last 7 days.')).toBeVisible();
  await page.getByRole('combobox',{name:'Time window',exact:true}).selectOption('30');
  await expect(page).toHaveURL(/days=30/);
  await expect(page.getByText('22 matching jobs in the last 30 days.')).toBeVisible();
  await page.getByRole('button',{name:'Clear filters',exact:true}).click();
  await expect(page).toHaveURL(/\/admin\/ingestion$/);
  await expect(page.getByText('45 matching jobs in the last 7 days.')).toBeVisible();
});
test('bad URL values are canonicalized, empty later pages can recover, missing IDs are distinct',async ({page})=>{
  const requests:string[]=[];page.on('request',request=>{if(request.url().includes('/api/v1/admin/ingestion-jobs')) requests.push(request.url());});
  await page.goto('/admin/ingestion?days=NaN&page=-2&status=alien');
  await expect(page).toHaveURL(/\/admin\/ingestion$/);
  await expect(page.getByText('45 matching jobs in the last 7 days.')).toBeVisible();
  expect(requests.some(url=>url.includes('NaN') || url.includes('alien') || url.includes('page=-2'))).toBe(false);
  await page.goto('/admin/ingestion?page=4');
  await expect(page.getByText('No jobs on this page.')).toBeVisible();
  await page.getByRole('button',{name:'Prev',exact:true}).click();
  await expect(page.getByText('Page 3',{exact:true})).toBeVisible();
  await page.goto('/admin/ingestion/999');
  await expect(page.getByText('Job not found.',{exact:true})).toBeVisible();
  await page.goto('/admin/ingestion/invalid');
  await expect(page.getByRole('heading',{name:'Invalid job ID'})).toBeVisible();
});
test('calendar plan and disabled execution controls agree with real rejection',async ({page,request})=>{
  await page.goto('/admin/etl');
  await page.getByText('Source calendar · planning evidence',{exact:true}).click();
  await expect(page.getByText('Planned today',{exact:true})).toBeVisible();
  await expect(page.getByText(/^unverified$/i)).toBeVisible();
  await expect(page.getByText(/This calendar predicts source checks/)).toBeVisible();
  for(const control of ['Trigger','Dry-run']) {
    const buttons=page.getByRole('button',{name:control,exact:true});
    await expect(buttons).toHaveCount(6);
    for(const button of await buttons.all()) await expect(button).toBeDisabled();
  }
  await page.getByRole('button',{name:'Refresh',exact:true}).click();
  const token=session().access_token;
  for(const dry_run of [true,false]) {
    const response=await request.post('http://127.0.0.1:8152/api/v1/admin/etl/trigger/oag',
      {headers:{Authorization:`Bearer ${token}`},data:{dry_run}});
    expect(response.status()).toBe(503);
    expect((await response.json()).detail.code).toBe('manual_dispatch_unavailable');
  }
});
test('mobile job cards preserve dry-run and navigation without horizontal overflow',async ({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/admin/ingestion');
  await expect(page.getByText('45 matching jobs in the last 7 days.')).toBeVisible();
  const card=page.getByRole('article').filter({hasText:'Job #1 ·'});
  const mobile=card.getByRole('link',{name:'Inspect outcome → County budgets job #1', exact:true});
  await expect(mobile).toBeVisible();
  await expect(card.getByText(/Job #1 · .* · Dry run/)).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await mobile.click();
  await expect(page.getByText('Data update · job #1',{exact:true})).toBeVisible();
});
test('malformed API refreshes fail safely and retry recovers',async ({page})=>{
  await page.goto('/admin/ingestion');
  await expect(page.getByText('45 matching jobs in the last 7 days.')).toBeVisible();
  await page.route('**/api/v1/admin/ingestion-jobs?*',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({jobs:null,total:true})}));
  await page.getByRole('button',{name:'Refresh updates',exact:true}).click();
  await expect(page.getByText('Could not load data updates. Their outcomes are unknown.')).toBeVisible();
  await expect(page.getByText('45 matching jobs in the last 7 days.')).toHaveCount(0);
  await page.unroute('**/api/v1/admin/ingestion-jobs?*');
  await page.getByRole('button',{name:'Retry',exact:true}).click();
  await expect(page.getByText('45 matching jobs in the last 7 days.')).toBeVisible();
});
test('middleware and real route admin guards reject inert viewer and anonymous access',async ({page,context,request})=>{
  await context.clearCookies();await signIn(context,viewerId);
  await page.goto('/admin/ingestion');
  await expect(page).toHaveURL(/unauthorized=1/);
  const response=await request.get('http://127.0.0.1:8152/api/v1/admin/ingestion-jobs',
    {headers:{Authorization:`Bearer ${session(viewerId).access_token}`}});
  expect(response.status()).toBe(403);
  await context.clearCookies();await page.goto('/admin/etl');
  await expect(page).toHaveURL(/authRequired=1/);
});

test('operator status refresh shows current observations and links to worker receipts', async ({ page }) => {
  let requests = 0;
  await page.route('**/api/v1/system/pipeline-health/v2', route => {
    requests += 1;
    return route.fulfill({ json: {
      schema_version: 2, status: 'unknown', checked_at: new Date().toISOString(), auto_seeder: null,
      database: {}, alerts: [], summary: { errors: 0, warnings: 0, total_alerts: 0 },
      execution: { owner: 'dedicated seeding runner', status: 'not_observed', evidence_url: '/admin/etl' },
      source_checks_in_progress: false,
      sources: {
        knbs: {
          key: 'knbs', name: 'KNBS', url: 'https://www.knbs.or.ke',
          ...(requests === 1
            ? { freshness: 'unknown', outcome: 'not_observed', reachable: null }
            : { freshness: 'fresh', outcome: 'timeout', reachable: false, observed_at: new Date().toISOString() }),
        },
      },
    } });
  });
  await page.goto('/status');
  await expect(page.getByRole('heading', { name: 'System status', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Government source homepages' })).toBeVisible();
  const source = page.getByRole('article').filter({ hasText: 'KNBS' });
  await expect(source.getByText('Not yet observed', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Refresh observations', exact: true }).click();
  await expect(source.getByText('Timeout', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Check worker & command receipts' }).click();
  await expect(page).toHaveURL(/\/admin\/etl$/);
});

test('operator can reach every Social workspace from the actual navigation', async ({ page }) => {
  await page.route('**/api/v1/admin/social/**', async route => {
    if (route.request().method() !== 'GET') return route.fulfill({ status: 403, json: { detail: 'Fixture holds all writes' } });
    const response = await readSocialFixture(new Request(route.request().url()));
    return route.fulfill({ status: response.status, contentType: 'application/json', body: await response.text() });
  });

  await page.goto('/admin/social');
  const navigation = page.getByRole('navigation', { name: 'Social workspace' });
  await expect(page.getByRole('heading', { name: 'Social drafts', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: /Open draft: Mombasa County pending bills/ }).click();
  await expect(page.getByRole('heading', { name: 'Review draft', level: 1 })).toBeVisible();
  await navigation.getByRole('link', { name: 'Write a post' }).click();
  await expect(page.getByRole('heading', { name: 'Write a post', level: 1 })).toBeVisible();
  await navigation.getByRole('link', { name: 'Studio & calendar' }).click();
  await expect(page.getByRole('heading', { name: 'Social studio', level: 1 })).toBeVisible();

  for (const [link, title] of [
    ['Draft automation', 'Source checks & draft controls'],
    ['Media library', 'Media library'],
    ['Connected accounts', 'Connected accounts'],
    ['Privacy & retention', 'Privacy review'],
  ]) {
    const target = navigation.getByRole('link', { name: link, exact: true });
    if (!await target.isVisible()) await navigation.getByText('Manage social', { exact: true }).press('Enter');
    await target.click();
    await expect(page.getByRole('heading', { name: title, level: 1, exact: true })).toBeVisible();
  }
  await navigation.getByRole('link', { name: 'Review drafts' }).click();
  await expect(page.getByRole('heading', { name: 'Social drafts', level: 1 })).toBeVisible();
});


test('loading a saved draft keeps the public footer below the private workspace', async ({ page }) => {
  const postId = '00000000-0000-4000-8000-000000000011';
  let releaseDraft!: () => void;
  const draftReady = new Promise<void>(resolve => { releaseDraft = resolve; });
  await page.route('**/api/v1/admin/social/**', async route => {
    if (route.request().method() !== 'GET') return route.fulfill({ status: 403, json: { detail: 'Fixture holds all writes' } });
    if (new URL(route.request().url()).pathname.endsWith('/posts/' + postId)) await draftReady;
    const response = await readSocialFixture(new Request(route.request().url()));
    return route.fulfill({ status: response.status, contentType: 'application/json', body: await response.text() });
  });

  try {
    await page.goto('/admin/social/' + postId);
    await expect(page.getByText('Loading draft…', { exact: true })).toBeVisible();
    expect(await page.getByRole('contentinfo').evaluate(node => node.getBoundingClientRect().top >= innerHeight)).toBe(true);
  } finally {
    releaseDraft();
  }
  await expect(page.getByRole('heading', { name: 'Mombasa County pending bills · illustrative' })).toBeVisible();
  expect(await page.getByRole('contentinfo').evaluate(node => node.getBoundingClientRect().top >= innerHeight)).toBe(true);
});

test('connected account sections use settled initial data without blocking later refreshes', async ({ page }) => {
  let releaseAccounts!: () => void;
  const accountsReady = new Promise<void>(resolve => { releaseAccounts = resolve; });
  let releaseRefresh!: () => void;
  const refreshReady = new Promise<void>(resolve => { releaseRefresh = resolve; });
  let accountsRequests = 0;
  await page.route('**/api/v1/admin/social/**', async route => {
    if (route.request().method() !== 'GET') return route.fulfill({ status: 403 });
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/accounts')) {
      accountsRequests++;
      await (accountsRequests === 1 ? accountsReady : refreshReady);
    }
    const response = await readSocialFixture(new Request(route.request().url()));
    return route.fulfill({ status: response.status, contentType: 'application/json', body: await response.text() });
  });

  try {
    await page.goto('/admin/social/accounts');
    await expect(page.getByRole('heading', { name: 'Connected accounts', exact: true })).toBeVisible();
    await expect(page.getByText('Threads, X and TikTok connections', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Loading connected accounts…', { exact: true })).toBeVisible();
  } finally {
    releaseAccounts();
  }
  await expect(page.getByRole('heading', { name: 'Connected identities' })).toBeVisible();
  await expect(page.getByText('Threads, X and TikTok connections', { exact: true })).toBeVisible();
  try {
    await page.getByRole('button', { name: 'Refresh accounts', exact: true }).click();
    await expect.poll(() => accountsRequests).toBe(2);
    await expect(page.getByRole('heading', { name: /Facebook Page · AuditGava facebook/ })).toBeVisible();
  } finally {
    releaseRefresh();
  }
});
