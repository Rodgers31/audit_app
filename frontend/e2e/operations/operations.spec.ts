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
test('the Data page shows every source and night from the real server, by keyboard too',async ({page})=>{
  await page.goto('/admin/data');
  const table=page.getByRole('table',{name:'The last 14 nights'});
  await expect(table.getByRole('rowheader')).toHaveCount(15);
  await expect(table.getByRole('link',{name:/^The night of/})).toHaveCount(14);
  // The fixture's database has no reports, and that is not the same as holding none.
  await expect(table.getByText('We can’t tell right now')).toHaveCount(15);
  const source=table.getByRole('link',{name:'County budgets',exact:true});
  await source.focus(); await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/admin\/data\/sources\/counties_budget$/);
  await expect(page.getByRole('heading',{name:'What we hold'})).toBeVisible();
  await page.goBack();
  await expect(table).toBeVisible();
});
test('old links lead to the pages that took their place, and never show private words',async ({page})=>{
  for(const old of ['/admin/ingestion','/admin/ingestion?days=NaN&page=-2&status=alien','/admin/ingestion/999','/admin/ingestion/invalid']) {
    await page.goto(old); await expect(page).toHaveURL(/\/admin\/data$/);
    await expect(page.getByRole('table')).toBeVisible();
  }
  await page.goto('/admin/ingestion/1');
  await expect(page).toHaveURL(/\/admin\/data\/(nights\/\d{4}-\d\d-\d\d|sources\/counties_budget)$/);
  await expect(page.getByRole('heading',{name:/What we hold|Who was read, and when/})).toBeVisible();
  const record=page.getByRole('button',{name:'Show the record'});
  if(await record.count()) { await record.click(); await expect(page.locator('summary').first()).toBeVisible(); }
  await expect(page.getByText(/PRIVATE/)).toHaveCount(0);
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
test('on a phone each source is a card that fits',async ({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/admin/data');
  await expect(page.getByRole('rowheader')).toHaveCount(15);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.getByRole('link',{name:'County budgets',exact:true}).click();
  await expect(page).toHaveURL(/counties_budget$/);
});
test('a malformed answer is no answer, and trying again recovers',async ({page})=>{
  await page.route('**/api/v1/admin/nights?*',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({nights:null})}));
  await page.goto('/admin/data');
  await expect(page.getByText(/we don’t know how the nights went/)).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
  await page.unroute('**/api/v1/admin/nights?*');
  await page.getByRole('button',{name:'Try again',exact:true}).click();
  await expect(page.getByRole('table')).toBeVisible();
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

test('operator can reach every Posts and Settings page from the menu and its tabs', async ({ page }) => {
  await page.route('**/api/v1/admin/social/**', async route => {
    if (route.request().method() !== 'GET') return route.fulfill({ status: 403, json: { detail: 'Fixture holds all writes' } });
    const response = await readSocialFixture(new Request(route.request().url()));
    return route.fulfill({ status: response.status, contentType: 'application/json', body: await response.text() });
  });

  await page.goto('/admin/social');
  const menu = page.getByRole('navigation', { name: 'Admin', exact: true });
  await expect(page.getByRole('heading', { name: 'Social drafts', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: /Open draft: Mombasa County pending bills/ }).click();
  await expect(page.getByRole('heading', { name: 'Review draft', level: 1 })).toBeVisible();
  await menu.getByRole('link', { name: /^Posts/ }).click();
  await expect(page.getByRole('heading', { name: 'Posts', level: 1, exact: true })).toBeVisible();
  for (const [item, tabs] of [
    ['Posts', ['Scheduled', 'Posted', 'Pictures']],
    ['Settings', ['Automatic drafts', 'Alerts', 'People', 'Privacy', 'History', 'Posting']],
  ] as const) {
    await menu.getByRole('link', { name: new RegExp(`^${item}`) }).click();
    await expect(page.getByRole('heading', { name: item, level: 1, exact: true })).toBeVisible();
    for (const name of tabs) {
      const tab = page.getByRole('navigation', { name: / sections$/ }).getByRole('link', { name, exact: true });
      await tab.click();
      await expect(tab).toHaveAttribute('aria-current', 'page');
      await expect(page.getByRole('heading', { name: item === 'Settings' ? 'Settings' : name, level: 1, exact: true })).toBeVisible();
    }
  }
});


test('a saved draft never shows the public footer, while it loads or after', async ({ page }) => {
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
    await expect(page.getByRole('contentinfo')).toHaveCount(0);
  } finally {
    releaseDraft();
  }
  await expect(page.getByRole('heading', { name: 'Mombasa County pending bills · illustrative' })).toBeVisible();
  await expect(page.getByRole('contentinfo')).toHaveCount(0);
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
