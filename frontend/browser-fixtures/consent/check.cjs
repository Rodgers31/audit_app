// Run against a loopback next dev on :3265, with both API URLs and
// NEXT_PUBLIC_CONSENT_FIXTURE_ORIGIN set to http://127.0.0.1:8265. Pass --production
// to exercise a production build on the same origin with the same environment.
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { mkdir } = require('node:fs/promises');
const { chromium, expect } = require('@playwright/test');
const { startFixture, site, api } = require('./service.cjs');

async function run() {
  const fixture = await startFixture();
  const browser = await chromium.launch();
  const shots = process.env.CONSENT_SCREENSHOT_DIR;
  if (shots) await mkdir(shots, { recursive: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce', bypassCSP: false });
    await context.route('**/*', route => {
      const { hostname } = new URL(route.request().url());
      return ['127.0.0.1', 'localhost'].includes(hostname) ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    const requests = [];
    context.on('request', request => requests.push(request));
    async function confirmFonts() {
      const fonts = await page.evaluate(async () => {
        await document.fonts.ready;
        return [...document.fonts].map(font => font.status);
      });
      assert.deepEqual(fonts, ['loaded', 'loaded']);
    }
    async function checkAxe(scope) {
      // CDP evaluation targets the isolated test browser; the production CSP stays intact.
      await page.evaluate(require('node:fs').readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'));
      const violations = await page.evaluate(async element => (await axe.run(element, {
        runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'],
      })).violations.map(v => v.id), scope);
      assert.deepEqual(violations, []);
    }
    async function shot(locator, key) {
      if (shots) await locator.screenshot({ path: join(shots, key + '.png'), animations: 'disabled' });
    }
    async function targets(scope) {
      const dimensions = await scope.locator('input:not([type=checkbox]), button, a, label:has(input[type=checkbox]), label[for=signup-agreement]:first-child').evaluateAll(
        elements => elements.filter(el => el.getClientRects().length && !el.parentElement.matches('#signup-wording'))
          .map(e => { const box = e.getBoundingClientRect(); return [e.tagName, box.width, box.height]; }),
      );
      assert.ok(dimensions.every(([, width, height]) => width >= 44 && height >= 44), JSON.stringify(dimensions));
    }
    async function openSignup() {
      const signIn = page.getByRole('button', { name: /^(sign in|ingia)$/i });
      const menu = page.getByRole('button', { name: /menu|menyu/i }).first();
      // The auth controls appear after session initialization on a cold build.
      await signIn.or(menu).filter({ visible: true }).first().waitFor();
      if (!(await signIn.isVisible())) await menu.click();
      await signIn.focus();
      await page.keyboard.press('Enter');
      await page.getByRole('button', { name: 'Sign up', exact: true }).click();
    }
    await page.goto(site + '/#newsletter');
    const banner = page.locator('#newsletter section');
    if (process.argv.includes('--production')) {
      await expect(banner.getByRole('heading', { name: 'Audit and budget updates by email' })).toBeVisible();
      await expect(banner).toContainText('No account required.');
      await expect(banner).not.toContainText('Local test only');
      await openSignup();
      await expect(page.getByRole('dialog').getByRole('checkbox')).toHaveCount(0);
      await expect(page.getByRole('dialog').locator('a[href="/privacy"]')).toBeVisible();
      await page.keyboard.press('Escape');
      const response = await page.goto(site + '/newsletter/confirm#confirm=' + 'X'.repeat(43));
      await confirmFonts();
      assert.match(response.headers()['content-security-policy'], /connect-src 'none'/);
      await expect(page).toHaveURL(site + '/newsletter/confirm');
      await expect(page.getByRole('status')).toContainText('does not use confirmation links');
      await expect(page.getByRole('button')).toHaveCount(0);
      assert.equal(requests.filter(request => request.url().includes('/consent-draft/')).length, 0);
      console.log('Passed production exclusion on loopback with the fixture environment supplied.');
      return;
    }
    await expect(banner).toContainText('Local test only', { timeout: 30000 });
    // Remove the framework’s development-only toolbar from the review images.
    await page.addStyleTag({ content: 'nextjs-portal { display: none }' });
    for (const width of [360, 390, 768, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const theme of ['light', 'dark']) {
        await page.evaluate(value => {
          localStorage.setItem('theme', value);
          document.documentElement.classList.toggle('dark', value === 'dark');
        }, theme);
        await banner.scrollIntoViewIfNeeded();
        assert.ok(await banner.evaluate(e => e.scrollWidth <= e.clientWidth + 1));
        await targets(banner);
        await shot(banner, 'newsletter-' + width + '-' + theme);
        await checkAxe('#newsletter section');
        await openSignup();
        const dialog = page.getByRole('dialog', { name: 'Create an account' });
        await expect(dialog.getByRole('checkbox')).not.toBeChecked();
        assert.ok(await dialog.evaluate(e => e.scrollWidth <= e.clientWidth + 1));
        await targets(dialog);
        await shot(dialog, 'signup-' + width + '-' + theme);
        await checkAxe('dialog[open]');
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
        await expect(page.getByRole('button', { name: width < 1024 ? 'Open navigation menu' : 'Sign in', exact: true })).toBeFocused();
      }
    }

    const address = 'reader@example.test';
    await banner.getByLabel('Email', { exact: true }).fill(address);
    await banner.getByRole('button', { name: 'Subscribe' }).click();
    await expect(banner.getByRole('status')).toContainText('test inbox');
    const receipt = fixture.inbox.get(address);
    assert.equal(receipt.confirmed, false);
    await page.reload();
    await banner.getByLabel('Email', { exact: true }).fill(address);
    await banner.getByRole('button', { name: 'Subscribe' }).click();
    await expect(banner.getByRole('status')).toContainText('test inbox');
    assert.equal(fixture.inbox.size, 1);
    assert.equal(fixture.inbox.get(address), receipt);

    await openSignup();
    const dialog = page.getByRole('dialog');
    const email = dialog.getByLabel('Email', { exact: true });
    await email.fill('citizen@example.test');
    await dialog.getByLabel('Password', { exact: true }).fill('example-test-only');
    await dialog.getByLabel('Display name (optional)').fill('Fixture reader');
    await expect(dialog.locator('button[type=submit]')).toBeDisabled();
    await dialog.locator('form').evaluate(form => form.requestSubmit());
    assert.equal(fixture.agreements.length, 0);
    for (const target of ['/terms', '/privacy']) {
      await expect(dialog.locator('a[href="' + target + '"]')).toHaveAttribute('rel', 'noreferrer');
    }
    const agreement = dialog.getByRole('checkbox');
    await agreement.focus();
    await page.keyboard.press('Space');
    await expect(agreement).toBeChecked();
    // Follow the two legal links and then submit from the keyboard.
    for (const target of ['/terms', '/privacy']) {
      await page.keyboard.press('Tab');
      await expect(dialog.locator('a[href="' + target + '"]')).toBeFocused();
    }
    await page.keyboard.press('Tab');
    await page.route(api + '/consent-draft/signup', route => route.fulfill({ json: {
      status: 'draft_received', wording: 'other-wording', lang: 'en',
    } }), { times: 1 });
    await page.keyboard.press('Enter');
    await expect(dialog.getByRole('alert')).toContainText('Please try again');
    assert.equal(fixture.agreements.length, 0);
    await dialog.locator('button[type=submit]').click();
    await expect(dialog.getByRole('status')).toContainText('No account was created');
    const [{ receivedAt, ...acceptance }] = fixture.agreements;
    assert.ok(Number.isFinite(Date.parse(receivedAt)));
    assert.deepEqual(acceptance, { email: 'citizen@example.test', lang: 'en', wording: 'signup-draft-2026-11-22', agreed: true });
    await page.keyboard.press('Escape');
    await openSignup();
    await expect(agreement).not.toBeChecked();
    await page.keyboard.press('Escape');

    // A full document visit cannot mount the app shell or exchange a token on GET.
    // Cookies are scoped by host, not port. A credentialed confirmation POST would carry this marker.
    await context.addCookies([{ name: 'consent-fixture-session', value: 'synthetic', url: site, httpOnly: true }]);
    const mark = requests.length;
    const confirm = site + '/newsletter/confirm';
    const link = confirm + '#confirm=' + receipt.token;
    const response = await page.goto(link);
    assert.equal(response.headers()['referrer-policy'], 'no-referrer');
    assert.match(response.headers()['cache-control'], /no-store/);
    await expect(page).toHaveURL(confirm);
    await expect(page.locator('header,footer,script[src]')).toHaveCount(0);
    assert.equal(receipt.confirmed, false);
    await confirmFonts();
    await checkAxe('main');
    await targets(page.locator('main'));
    for (const width of [360, 390, 768, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const theme of ['light', 'dark']) {
        await page.evaluate(value => document.documentElement.classList.toggle('dark', value === 'dark'), theme);
        assert.ok(await page.locator('main').evaluate(e => e.scrollWidth <= e.clientWidth + 1));
        await shot(page.locator('main'), 'confirm-' + width + '-' + theme);
      }
    }
    const button = page.getByRole('button', { name: 'Confirm subscription' });
    // A malformed success cannot be taken as evidence. Retrying the same token works.
    await page.route(api + '/consent-draft/confirm', route => route.fulfill({ json: { status: 'confirmed' } }), { times: 1 });
    await button.click();
    await expect(page.getByRole('status')).toContainText('try again');
    await button.click();
    await expect(page.getByRole('status')).toContainText('is confirmed');
    assert.equal(receipt.confirmed, true);
    await page.goto(link);
    await button.click();
    await expect(page.getByRole('status')).toContainText('already confirmed');
    await page.goto(confirm + '#confirm=' + 'Z'.repeat(43));
    await button.click();
    await expect(page.getByRole('status')).toContainText('invalid or expired');
    const delayed = page.waitForRequest(api + '/consent-draft/confirm');
    let release;
    const hold = new Promise(resolve => { release = resolve; });
    await page.route(api + '/consent-draft/confirm', async route => {
      await hold;
      await route.fulfill({ json: { status: 'already_confirmed', purpose: 'newsletter-confirm' } });
    }, { times: 1 });
    await page.goto(link);
    await button.click();
    await delayed;
    await page.goto(confirm + '#not-a-link');
    await expect(page.getByRole('status')).toContainText('invalid or expired');
    const completed = page.waitForResponse(api + '/consent-draft/confirm');
    release();
    await completed;
    await expect(page.getByRole('status')).toContainText('invalid or expired');

    receipt.expires = 0;
    await page.goto(link);
    await button.click();
    await expect(page.getByRole('status')).toContainText('invalid or expired');
    for (const fragment of ['', '#status=confirmed', '#confirm=bad', '#unsubscribe=' + receipt.token]) {
      if (!fragment) await page.reload();
      else await page.goto(confirm + fragment);
      await expect(page.getByRole('status')).toContainText('missing, invalid or expired');
      await expect(button).toHaveCount(0);
    }
    for (const request of requests.slice(mark)) {
      const url = new URL(request.url());
      // Playwright includes the fragment in some navigational metadata; HTTP never sends it.
      assert.ok(!url.search.includes(receipt.token) && !url.pathname.includes(receipt.token));
      const headers = await request.allHeaders();
      assert.ok(!JSON.stringify(headers).includes(receipt.token));
      if (request.postData()?.includes(receipt.token)) {
        assert.equal(request.url(), api + '/consent-draft/confirm');
        for (const key of ['cookie', 'authorization', 'referer']) assert.ok(!(key in headers));
      }
      assert.ok(!/analytics|speed-insights|auth\/v1/.test(url.pathname));
    }
    assert.ok(await page.evaluate(value =>
      ![JSON.stringify(localStorage), JSON.stringify(sessionStorage), JSON.stringify(history.state), document.body.innerText].some(v => v.includes(value)), receipt.token));
    assert.equal(requests.filter(r => /auth\/v1\/signup/.test(r.url())).length, 0);

    for (const [language, name] of [['sw', 'Thibitisha usajili wako wa jarida'], ['plain', 'Confirm your email for the newsletter']]) {
      await page.evaluate(lang => localStorage.setItem('auditgava-lang', lang), language);
      await page.reload();
      await expect(page.getByRole('heading', { name })).toBeVisible();
    }

    // Same build on a different origin exercises the real single-opt-in transport with a stub response.
    await page.goto(site + '/#newsletter');
    for (const [language, heading, signup] of [
      ['sw', 'Pata muhtasari wa ukaguzi na bajeti', 'Fungua akaunti'],
      ['plain', 'Get audit and budget updates', 'Create an account'],
    ]) {
      await page.evaluate(lang => localStorage.setItem('auditgava-lang', lang), language);
      await page.setViewportSize({ width: 360, height: 800 });
      await page.reload();
      await expect(banner.getByRole('heading', { name: heading })).toBeVisible();
      await openSignup();
      await expect(dialog.getByRole('heading', { name: signup })).toBeVisible();
      assert.ok(await dialog.evaluate(e => e.scrollWidth <= e.clientWidth + 1));
      await shot(dialog, 'signup-' + language + '-360');
      await expect(dialog.getByRole('checkbox')).not.toBeChecked();
      await page.keyboard.press('Escape');
    }
    await page.goto('http://localhost:3265/#newsletter');
    await expect(banner.getByRole('heading', { name: 'Audit and budget updates by email' })).toBeVisible();
    await expect(banner).toContainText('No account required.');
    await page.route(api + '/api/v1/newsletter/subscribe', route => route.fulfill({ json: { status: 'subscribed' } }));
    await banner.getByLabel('Your email', { exact: true }).fill(address);
    await banner.getByRole('button', { name: 'Subscribe' }).click();
    await expect(banner.getByRole('status')).toHaveText('You’re subscribed.');
    await openSignup();
    await expect(dialog.getByRole('checkbox')).toHaveCount(0);
    await expect(dialog.locator('a[href="/privacy"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.goto('http://localhost:3265/newsletter/confirm#confirm=' + receipt.token);
    await expect(page.getByRole('status')).toContainText('does not use confirmation links');
    await expect(button).toHaveCount(0);
    console.log('Passed six widths, two themes, scoped axe, consent handoff, confirmation/replay/errors, token privacy and legacy fallback.');
  } finally {
    await browser.close();
    await fixture.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
