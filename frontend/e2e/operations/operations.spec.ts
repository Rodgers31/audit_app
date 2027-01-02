import {test,expect, type BrowserContext} from '@playwright/test';
import { GET as readSocialFixture } from '../../browser-fixtures/admin-redesign/api';
import { HEALTH as FACTS } from '../../browser-fixtures/admin-redesign/today';

const HEALTH = { server: { state: 'up' }, ...FACTS };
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
  for(const old of ['/admin/ingestion','/admin/ingestion?days=NaN&page=-2&status=alien','/admin/ingestion/999','/admin/ingestion/invalid','/admin/etl']) {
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
test('without a key for GitHub there is no button, and the server refuses too',async ({page,request})=>{
  await page.goto('/admin/data/sources/counties_budget');
  await expect(page.getByRole('heading',{name:'What we hold'})).toBeVisible();
  await expect(page.getByRole('link',{name:'Run it now'})).toHaveCount(0);
  await page.goto('/admin/data/run/counties_budget');
  await expect(page.getByText(/The server has no key for GitHub/)).toBeVisible();
  await expect(page.getByRole('button',{name:'Start'})).toHaveCount(0);
  const headers={Authorization:`Bearer ${session().access_token}`};
  for(const data of [{kind:'try'},{kind:'load',of:adminId}]) {
    const response=await request.post('http://127.0.0.1:8152/api/v1/admin/runs/counties_budget',{headers,data});
    expect(response.status()).toBe(503);
    expect((await response.json()).code).toBe('no_key');
  }
  // The second way to start a load stays off.
  const second=await request.post('http://127.0.0.1:8152/api/v1/admin/etl/trigger/oag',{headers,data:{dry_run:true}});
  expect(second.status()).toBe(503);
  expect((await second.json()).detail.code).toBe('manual_dispatch_unavailable');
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
  await context.clearCookies();await page.goto('/admin/data/run/counties_budget');
  await expect(page).toHaveURL(/authRequired=1/);
});

test('the old status address opens "Is the site OK?", and its button looks again', async ({ page }) => {
  let looked = 0;
  await page.route('**/api/v1/admin/health**', route => {
    if (route.request().url().includes('again=true')) looked += 1;
    return route.fulfill({ json: { ...HEALTH, checked_at: new Date().toISOString(), website: looked
      ? { state: 'down', addresses: [{ address: 'auditgava.com', state: 'up' }, { address: 'auditgava.org', state: 'down' }] } : HEALTH.website } });
  });
  await page.goto('/status');
  await expect(page).toHaveURL(/\/admin\/health$/);
  await expect(page.getByRole('heading', { name: 'Is the site OK?', level: 1 })).toBeVisible();
  await expect(page.getByText('auditgava.com and auditgava.org both open.')).toBeVisible();
  await page.getByRole('button', { name: 'Check again', exact: true }).click();
  await expect(page.getByText('auditgava.org doesn’t open.')).toBeVisible();
  await page.getByRole('link', { name: 'Change alerts' }).click();
  await expect(page).toHaveURL(/\/admin\/settings\/alerts$/);
});

test('operator can reach every Posts and Settings page from the menu and its tabs', async ({ page }) => {
  await page.route('**/api/v1/admin/social/**', async route => {
    if (route.request().method() !== 'GET') return route.fulfill({ status: 403, json: { detail: 'Fixture holds all writes' } });
    const response = await readSocialFixture(new Request(route.request().url()));
    return route.fulfill({ status: response.status, contentType: 'application/json', body: await response.text() });
  });

  // The old address still works, and lands on the new page.
  await page.goto('/admin/social?view=pending');
  const menu = page.getByRole('navigation', { name: 'Admin', exact: true });
  await expect(page).toHaveURL(/\/admin\/posts\?view=pending$/);
  await page.getByRole('link', { name: /Open it: Mombasa County pending bills/ }).click();
  await expect(page.getByRole('heading', { name: 'Mombasa County pending bills · illustrative', level: 1 })).toBeVisible();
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
    await expect(page.getByRole('status', { name: 'Loading the post' })).toBeVisible();
    await expect(page.getByRole('contentinfo')).toHaveCount(0);
  } finally {
    releaseDraft();
  }
  await expect(page.getByRole('heading', { name: 'Mombasa County pending bills · illustrative' })).toBeVisible();
  await expect(page.getByRole('contentinfo')).toHaveCount(0);
});

test('the posting page says nothing before it knows, and keeps what it knew while it asks again', async ({ page }) => {
  let releasePosting!: () => void;
  const postingReady = new Promise<void>(resolve => { releasePosting = resolve; });
  await page.route('**/api/v1/admin/social/**', async route => {
    if (route.request().method() !== 'GET') return route.fulfill({ status: 403 });
    if (new URL(route.request().url()).pathname.endsWith('/social/posting')) await postingReady;
    const response = await readSocialFixture(new Request(route.request().url()));
    return route.fulfill({ status: response.status, contentType: 'application/json', body: await response.text() });
  });
  try {
    await page.goto('/admin/social/accounts');
    await expect(page).toHaveURL(/\/admin\/settings$/);
    await expect(page.getByRole('heading', { name: 'Settings', level: 1, exact: true })).toBeVisible();
    await expect(page.getByText(/Posting is (on|off)/)).toHaveCount(0);
  } finally {
    releasePosting();
  }
  await expect(page.getByText(/Posting is off/).first()).toBeVisible();
  await expect(page.getByText('Facebook', { exact: true }).first()).toBeVisible();
});
