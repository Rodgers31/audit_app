import type { ErrorEvent } from '@sentry/nextjs';
import { webMonitoringOptions } from '@/lib/monitoring/sentry';

test('the outgoing error retains symbolication and route grouping without carrying request data', () => {
  const secret = 'sensitive-fixture@example.test';
  const file = 'app:///_next/static/chunks/123-abcdef.js';
  const id = 'c1d60b7a-bcd5-47e8-b483-6b61d3fd36a0';
  const event: ErrorEvent = {
    type: undefined,
    message: secret, request: { url: 'https://app.example/counties/045?token=' + secret, cookies: { session: secret } },
    user: { email: secret }, contexts: { nextjs: { request_path: secret } },
    tags: { access_token: secret }, extra: { body: secret }, breadcrumbs: [{ message: secret }],
    exception: { values: [{ type: 'TypeError', value: secret, stacktrace: { frames: [
      { filename: file + '?token=' + secret, lineno: 12, colno: 34, vars: { key: secret }, context_line: secret },
      { filename: 'https://oauth.example/reset/' + secret, function: secret },
    ] } }] },
    debug_meta: { images: [{ type: 'sourcemap', code_file: file, debug_id: id }] },
  };
  const output = webMonitoringOptions('browser').beforeSend(event);
  expect(JSON.stringify(output)).not.toContain(secret);
  expect(output).toMatchObject({
    tags: { runtime: 'browser', route: '/counties/[id]' },
    exception: { values: [{ type: 'TypeError', stacktrace: { frames: [
      { filename: file, lineno: 12, colno: 34 },
    ] } }] },
    debug_meta: { images: [{ type: 'sourcemap', code_file: file, debug_id: id }] },
  });
});
