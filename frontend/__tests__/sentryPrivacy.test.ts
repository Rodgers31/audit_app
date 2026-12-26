import type { ErrorEvent } from '@sentry/nextjs';
import { webMonitoringOptions } from '@/lib/monitoring/sentry';

test('the outgoing error retains symbolication and route grouping without carrying request data', () => {
  const secret = 'sensitive-fixture@example.test';
  const generated = '/_next/static/chunks/app/counties/%5Bid%5D/page-0123456789abcdef.js';
  const file = window.location.origin + generated;
  const normalized = 'app:///_next/static/chunks/page-0123456789abcdef.js';
  const foreignFile = 'https://oauth.example/_next/static/chunks/123-1111111111111111.js';
  const id = 'c1d60b7a-bcd5-47e8-b483-6b61d3fd36a0';
  const event: ErrorEvent = {
    type: undefined, environment: secret, platform: secret, release: secret,
    message: secret, request: { url: 'https://app.example/counties/045?token=' + secret, cookies: { session: secret } },
    user: { email: secret }, contexts: { nextjs: { request_path: secret } },
    tags: { access_token: secret }, extra: { body: secret }, breadcrumbs: [{ message: secret }],
    exception: { values: [{ type: 'TypeError', value: secret, stacktrace: { frames: [
      { filename: file + '?token=' + secret, lineno: 12, colno: 34, vars: { key: secret }, context_line: secret },
      { filename: foreignFile },
      { filename: window.location.origin + '/_next/static/chunks/secret_key_from_callback.js' },
      { filename: 'https://oauth.example/reset/' + secret, function: secret },
    ] } }] },
    debug_meta: { images: [{ type: 'sourcemap', code_file: file, debug_id: id }, { type: 'sourcemap', code_file: foreignFile, debug_id: id }] },
  };
  const output = webMonitoringOptions('browser').beforeSend(event);
  expect(JSON.stringify(output)).not.toContain(secret);
  expect(output).toMatchObject({
    platform: 'javascript', environment: 'test', tags: { runtime: 'browser', route: '/counties/[id]' },
    exception: { values: [{ type: 'TypeError', stacktrace: { frames: [
      { filename: normalized, lineno: 12, colno: 34 },
    ] } }] },
    debug_meta: { images: [{ type: 'sourcemap', code_file: normalized, debug_id: id }] },
  });
});

test.each([
  ['/audits/ministries?year=2023%2F24', '/audits/ministries'],
  ['/audits/ministries/health?office=1', '/audits/ministries/[group]'],
])('an error on %s names its page, and nothing the reader chose', (address, route) => {
  const event = webMonitoringOptions('browser').beforeSend!({
    exception: { values: [{ type: 'Error', value: 'x', mechanism: { handled: false } }] }, request: { url: 'https://app.example' + address },
  } as never, {} as never) as { tags?: { route?: string } } | null;
  expect(event?.tags?.route).toBe(route);
});
