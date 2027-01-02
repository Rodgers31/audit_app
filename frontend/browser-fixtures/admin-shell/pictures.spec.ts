import { test, expect } from '@playwright/test';
import sharp from 'sharp';
import type { BrowserContext } from '@playwright/test';
import { session } from './service.cjs';
import { FIGURES } from '../admin-redesign/figures.cjs';

const authenticate = (context: BrowserContext, role = 'admin') => context.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session(role))).toString('base64url'), domain: '127.0.0.1', path: '/' }]);
const address = (key: string, style = '') => `/admin/posts/pictures/file?key=${encodeURIComponent(key)}${style && `&style=${style}`}`;

test('every figure becomes a 1080 square JPEG with its words inside the edges', async ({ context }) => {
  await authenticate(context);
  for (const figure of FIGURES) {
    const answer = await context.request.get(address(figure.key));
    expect(answer.status(), figure.key).toBe(200);
    expect(answer.headers()['cache-control']).toBe('private, no-store');
    const file = await answer.body(), facts = await sharp(file).metadata();
    expect([facts.format, facts.width, facts.height]).toEqual(['jpeg', 1080, 1080]);
    // The margin on the right is bare paper from under the flag to over the foot: nothing ran off.
    const { data, info } = await sharp(file).extract({ left: 1032, top: 40, width: 40, height: 900 }).raw().toBuffer({ resolveWithObject: true });
    let darkest = 255; for (let i = 0; i < data.length; i += info.channels) darkest = Math.min(darkest, data[i + 1]);
    expect(darkest, `${figure.key} keeps its right margin`).toBeGreaterThan(225);
  }
});

test('only an admin gets the picture file', async ({ context }) => {
  for (const role of [null, 'editor']) {
    await context.clearCookies();
    if (role) await authenticate(context, role);
    const answer = await context.request.get(address(FIGURES[0].key), { maxRedirects: 0 });
    expect(answer.status()).toBe(307);
    expect(answer.headers().location).toMatch(role ? /unauthorized=1/ : /authRequired=1/);
  }
});
