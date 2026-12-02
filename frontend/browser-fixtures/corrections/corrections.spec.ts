import { expect, test, type BrowserContext, type Page, type Route } from '@playwright/test';
import axe from 'axe-core';
import type { CorrectionSubmission } from '../../lib/api/corrections-intake';
import type { PrivateCorrection, ModerationDecision } from '../../lib/api/corrections-moderation';
import { session } from '../admin-shell/service.cjs';

const intake = '/corrections?page=%2Faudits&finding=47';
const synthetic = {
  name: 'Sample Contact', email: 'private-contact@example.invalid', organisation: 'Private Fixture Organisation',
  page: '/audits', message: 'Private submission text.', evidence: 'https://example.invalid/private-evidence',
  findingId: 47, kind: 'reply',
} as const satisfies CorrectionSubmission;
const sizes = [360, 390, 768, 1024, 1280, 1440];
// Dev-only inspector buttons are unrelated to the interface under review.
const screenshotStyle = 'nextjs-portal, .tsqd-parent-container { visibility: hidden; }';
const summary = 'The sample public body supplied the signed reconciliation.';
const publicBody = 'Sample Public Body';

function fixture() {
  const rows = new Map<string, PrivateCorrection>();
  const log: Array<Record<string, unknown>> = [];
  const submissions: string[] = [];
  const decisions: ModerationDecision[] = [];
  let nextRequest: 'lostReceipt' | 'rateLimited' | 'rejected' | 'malformedSuccess' | null = null;
  let loseDecision = false;

  async function intercept(route: Route, admin: boolean) {
    const path = new URL(route.request().url()).pathname.split('/').slice(2);
    const method = route.request().method();
    if (path[0] === 'log' && method === 'GET') return route.fulfill({ json: log });
    if (path[0] === 'submissions' && method === 'POST') {
      const key = route.request().headers()['idempotency-key'];
      submissions.push(key);
      const fault = nextRequest;
      nextRequest = null;
      if (fault === 'rateLimited') return route.fulfill({ status: 429, json: {} });
      if (fault === 'rejected') return route.fulfill({ status: 422, json: {} });
      if (fault === 'malformedSuccess') return route.fulfill({ status: 201, json: { outcome: 'received' } });
      const duplicate = rows.get(key);
      if (duplicate) return route.fulfill({ status: 409, json: { outcome: 'duplicate', receiptId: duplicate.id } });
      const row = { ...route.request().postDataJSON(), status: 'received', revision: 1, id: 'sample-' + rows.size } as PrivateCorrection;
      rows.set(key, row);
      if (fault === 'lostReceipt') return route.abort('connectionreset');
      return route.fulfill({ status: 201, json: { outcome: 'received', receiptId: row.id } });
    }
    if (path[0] !== 'moderation' || !admin) return route.fulfill({ status: 403, json: {} });
    if (method === 'GET') return route.fulfill({ json: Array.from(rows.values()) });
    const row = Array.from(rows.values()).find(item => item.id === path[1]);
    const decision = route.request().postDataJSON() as ModerationDecision & { revision: number };
    decisions.push(decision);
    if (!row || row.revision !== decision.revision) return route.fulfill({ status: 409, json: {} });
    if (decision.action === 'publish') {
      if (row.status !== 'accepted') return route.fulfill({ status: 409, json: {} });
      row.status = 'published';
      const entry = {
        id: 'public-' + row.id, kind: row.kind, status: 'published', date: '2026-11-22', path: row.page,
        summary: decision.summary,
      };
      log.push(row.kind === 'reply' ? { ...entry, findingId: row.findingId, namedBody: decision.namedBody } : entry);
    } else {
      if (row.status !== 'received') return route.fulfill({ status: 409, json: {} });
      row.status = decision.action === 'accept' ? 'accepted' : 'rejected';
    }
    row.revision++;
    if (loseDecision) {
      loseDecision = false;
      return route.abort('connectionreset');
    }
    return route.fulfill({ json: row });
  }

  return {
    rows, log, submissions, decisions, intercept,
    fault: (value: typeof nextRequest) => { nextRequest = value; },
    loseDecision: () => { loseDecision = true; },
  };
}

async function bind(page: Page, local = fixture(), admin = false) {
  await page.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname !== '127.0.0.1' || !['3264', '8264'].includes(url.port)) return route.abort('blockedbyclient');
    if (url.pathname.startsWith('/__corrections_fixture/')) return local.intercept(route, admin);
    return route.continue();
  });
  return local;
}

async function axeMain(page: Page) {
  await page.addScriptTag({ content: axe.source });
  return page.evaluate(async () => {
    const api = (window as Window & { axe?: typeof axe }).axe;
    if (!api) throw new Error('axe was not loaded');
    const result = await api.run('main', { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] });
    return result.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(node => node.target) }));
  });
}

async function auth(context: BrowserContext, role: 'admin' | 'editor') {
  await context.addCookies([{ name: 'sb-127-auth-token', domain: '127.0.0.1', path: '/',
    value: 'base64-' + Buffer.from(JSON.stringify(session(role))).toString('base64url') }]);
}

async function fill(page: Page) {
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(synthetic.name);
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(synthetic.email);
  await page.getByRole('textbox', { name: 'Organisation (optional)' }).fill(synthetic.organisation);
  await page.getByRole('textbox', { name: 'What is wrong or what would you like to reply to?' }).fill(synthetic.message);
  await page.getByRole('textbox', { name: 'Evidence link (optional)' }).fill(synthetic.evidence);
}

test('project only a reviewed dated reply and correction after guarded moderation', async ({ browser, page }) => {
  const local = await bind(page);
  await page.goto(intake);
  await expect(page.getByRole('textbox', { name: 'Page URL' })).toHaveValue('/audits');
  await expect(page.getByText('Audit finding #47')).toBeVisible();
  await fill(page);
  await page.getByRole('checkbox', { name: 'I am replying on behalf of a named body' }).check();
  await page.getByRole('button', { name: 'Send submission' }).click();
  await expect(page.getByText('The fixture received your sample submission.')).toBeFocused();

  const privateContext = await browser.newContext();
  const moderation = await privateContext.newPage();
  try {
    await auth(privateContext, 'admin');
    await bind(moderation, local, true);
    await moderation.goto('http://127.0.0.1:3264/admin/corrections');
    await moderation.getByText('Private submission', { exact: true }).click();
    await expect(moderation.getByText(synthetic.email)).toBeVisible();

    local.loseDecision();
    await moderation.getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(moderation.getByText(/The change could not be confirmed/)).toBeFocused();
    await moderation.getByRole('button', { name: 'Reload queue' }).click();
    await expect(moderation.getByText('Accepted', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText('There are no published entries in this preview.')).toBeVisible();
    await expect(moderation.getByRole('textbox', { name: 'Public summary' })).toBeEmpty();
    await expect(moderation.getByRole('textbox', { name: 'Verified public body name' })).toBeEmpty();
    await moderation.getByRole('textbox', { name: 'Public summary' }).fill(summary);
    await moderation.getByRole('textbox', { name: 'Verified public body name' }).fill(publicBody);
    await moderation.getByRole('button', { name: 'Publish to the preview log' }).click();
    await expect(moderation.getByText('Published in the preview', { exact: true }).first()).toBeFocused();
    expect(local.decisions[1]).toEqual({ action: 'publish', revision: 2, summary, namedBody: publicBody });

    await page.getByRole('button', { name: 'Send submission' }).waitFor();
    await fill(page);
    await page.getByRole('button', { name: 'Send submission' }).click();
    await expect(page.getByText('The fixture received your sample submission.')).toBeFocused();
    local.rows.set('rejection-sample', { ...synthetic, id: 'rejection-sample', status: 'received', revision: 1 });
    await moderation.reload();
    const rejected = moderation.getByRole('article').filter({ hasText: 'Reply requested · rejection-sample' });
    await rejected.getByRole('button', { name: 'Reject', exact: true }).click();
    await expect(rejected.getByText('Rejected', { exact: true })).toBeVisible();
    const correction = moderation.getByRole('article').filter({ hasText: 'Correction · sample-1' });
    await correction.getByRole('button', { name: 'Accept', exact: true }).click();
    await correction.getByRole('textbox', { name: 'Public summary' }).fill('The report page reference was corrected.');
    await correction.getByRole('button', { name: 'Publish to the preview log' }).click();
    await expect(correction.getByText('Published in the preview')).toBeVisible();

    // Even an overbroad public fixture read must not render private fields.
    Object.assign(local.log[0], { name: synthetic.name, email: synthetic.email, organisation: synthetic.organisation,
      message: synthetic.message, evidence: synthetic.evidence, operatorNotes: 'Private review note' });
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Reply from ' + publicBody })).toBeVisible();
    await expect(page.getByText(summary)).toBeVisible();
    await expect(page.getByText('The report page reference was corrected.')).toBeVisible();
    await expect(page.locator('time[datetime="2026-11-22"]')).toHaveCount(2);
    await expect(page.getByRole('link', { name: 'View related page /audits' })).toHaveCount(2);
    const html = await page.content();
    for (const value of [synthetic.name, synthetic.email, synthetic.organisation, synthetic.message, synthetic.evidence, 'Private review note']) {
      expect(html).not.toContain(value);
    }
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain(synthetic.email);
  } finally {
    await privateContext.close();
  }
});

test('the About contact section opens intake with the page prefilled', async ({ page }) => {
  await bind(page);
  await page.goto('/about');
  const practices = page.getByRole('region', { name: 'How we work' });
  await expect(practices.getByRole('link', { name: 'Read the corrections log' })).toHaveAttribute(
    'href', '/corrections#corrections-log-title'
  );
  const contact = page.getByRole('region', { name: 'Contact' });
  await contact.getByRole('link', { name: 'Report an error or reply' }).click();
  await expect(page.getByRole('textbox', { name: 'Page URL' })).toHaveValue('/about');
});

test('the Learn correction action links to intake with the guide prefilled', async ({ page }) => {
  await bind(page);
  await page.goto('/learn/why-it-matters');
  const actions = page.getByRole('region', { name: 'What you can do' });
  await actions.getByRole('link', { name: 'Tell us about an error Corrections' }).click();
  await expect(page.getByRole('textbox', { name: 'Page URL' })).toHaveValue('/learn/why-it-matters');
});

test('anonymous and non-admin visitors cannot mount the private queue', async ({ page, context }) => {
  let calls = 0;
  await bind(page);
  page.on('request', request => { if (request.url().includes('/__corrections_fixture/moderation')) calls++; });
  for (const role of ['anonymous', 'editor'] as const) {
    if (role === 'editor') await auth(context, role);
    const response = await page.request.get('/admin/corrections', { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(response.headers().location).toContain(role === 'editor' ? 'unauthorized=1' : 'authRequired=1');
    await page.goto('/admin/corrections');
    await expect(page.getByRole('heading', { name: 'Corrections moderation' })).toHaveCount(0);
  }
  expect(calls).toBe(0);
});

test('validation, service rejection and ambiguous retries preserve the draft', async ({ page }) => {
  const local = await bind(page);
  await page.goto(intake);
  const send = page.getByRole('button', { name: 'Send submission' });
  const name = page.getByRole('textbox', { name: 'Name', exact: true });
  await send.focus();
  await page.keyboard.press('Enter');
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute('aria-invalid', 'true');
  await expect(name).toHaveAccessibleDescription('Enter your name.');
  await name.fill(synthetic.name);
  await expect(name).toBeFocused();
  expect(local.submissions).toHaveLength(0);
  await fill(page);

  for (const [fault, message] of [
    ['rateLimited', /Too many submissions/],
    ['rejected', /The submission could not be accepted/],
    ['malformedSuccess', /Receipt could not be confirmed/],
    ['lostReceipt', /Receipt could not be confirmed/],
  ] as const) {
    local.fault(fault);
    await send.click();
    await expect(page.getByText(message)).toBeVisible();
    await expect(name).toHaveValue(synthetic.name);
  }
  await name.fill('Edited sample name');
  local.fault('rejected');
  await send.click();
  await expect(page.getByText(/The submission could not be accepted/)).toBeVisible();
  await name.fill(synthetic.name);
  await send.click();
  await expect(page.getByText('The fixture already received this sample submission.')).toBeFocused();
  expect(new Set(local.submissions.filter((_, index) => index !== 4)).size).toBe(1);
  expect(local.submissions[4]).not.toBe(local.submissions[0]);
  expect(local.rows.size).toBe(1);
  await page.getByRole('button', { name: 'Send another submission' }).click();
  await expect(name).toBeFocused();
  await expect(name).toBeEmpty();

  local.log.push({ status: 'accepted' });
  await page.reload();
  await expect(page.getByText('The online corrections log is unavailable.')).toBeVisible();
  local.log.length = 0;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'Public corrections log' })).toBeFocused();
  await expect(page.getByText('There are no published entries in this preview.')).toBeVisible();
});

test('public layout, contrast, localized copy and touch targets', async ({ browser }, testInfo) => {
  for (const colorScheme of ['light', 'dark'] as const) {
    const context = await browser.newContext({ colorScheme, hasTouch: true, reducedMotion: 'reduce' });
    const page = await context.newPage();
    try {
      const local = await bind(page);
      local.log.push({ id: 'reply-1', kind: 'reply', date: '2026-11-22', status: 'published',
        path: '/audits', summary, namedBody: publicBody, findingId: 47 });
      await page.goto('http://127.0.0.1:3264' + intake);
      await expect(page.getByRole('heading', { name: 'Reply from ' + publicBody })).toBeVisible();
      const reply = page.getByRole('checkbox', { name: 'I am replying on behalf of a named body' });
      for (const width of sizes) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
        for (const control of await page.locator('main input:visible:not([type=checkbox]), main textarea, main label:has(input[type=checkbox]), main button, main a').all()) {
          const box = await control.boundingBox();
          expect(box?.height).toBeGreaterThanOrEqual(44);
          expect(box?.width).toBeGreaterThanOrEqual(44);
        }
        if ([360, 768, 1440].includes(width)) {
          await page.screenshot({ path: testInfo.outputPath(colorScheme + '-' + width + '.png'), fullPage: true, style: screenshotStyle });
          expect(await axeMain(page), 'axe ' + colorScheme + ' ' + width).toEqual([]);
        }
      }
      await reply.focus();
      expect(await reply.evaluate(el => {
        const style = getComputedStyle(el.closest('label')!);
        return style.outlineStyle === 'solid' && Number.parseFloat(style.outlineWidth) >= 2;
      })).toBe(true);
      await page.keyboard.press('Space');
      await expect(reply).toBeChecked();
      await reply.tap();
      await expect(reply).not.toBeChecked();
      await page.evaluate(() => localStorage.setItem('auditgava-lang', 'sw'));
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('lang', 'sw');
      await expect(page.getByRole('heading', { name: 'Masahihisho na haki ya kujibu' })).toBeVisible();
      await page.evaluate(() => localStorage.setItem('auditgava-lang', 'plain'));
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Corrections and replies' })).toBeVisible();
    } finally {
      await context.close();
    }
  }
});


test('moderation reflows in dark and light behind the real admin guard', async ({ browser }, testInfo) => {
  for (const colorScheme of ['light', 'dark'] as const) {
    const context = await browser.newContext({ colorScheme });
    try {
      await auth(context, 'admin');
      const page = await context.newPage();
      const local = await bind(page, fixture(), true);
      local.rows.set('accepted', { ...synthetic, id: 'accepted', status: 'accepted', revision: 2 });
      await page.goto('http://127.0.0.1:3264/admin/corrections');
      await page.getByText('Private submission', { exact: true }).click();
      await expect(page.getByRole('textbox', { name: 'Public summary' })).toBeVisible();
      for (const width of sizes) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
        if (width === 360 || width === 1440) {
          await page.screenshot({ path: testInfo.outputPath(colorScheme + '-' + width + '.png'), fullPage: true, style: screenshotStyle });
          expect(await axeMain(page), 'moderation axe ' + colorScheme + ' ' + width).toEqual([]);
        }
      }
    } finally {
      await context.close();
    }
  }
});
