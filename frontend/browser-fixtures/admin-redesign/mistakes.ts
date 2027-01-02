import { mistake, ONE, READY, row } from '../../tests/adminMistakes';

/** Made-up reports, with the words of the drawings. Only in the browser tests: the page itself never shows an example. */
export function mistakes(u: URL) {
  const path = u.pathname.replace('/api/v1', '');
  if (path === `/admin/mistakes/${ONE}`) return mistake({ setup: { ...READY, server: false } });
  if (path !== '/admin/mistakes') return null;
  const done = [row({ id: '33333333-3333-4333-8333-333333333335', title: 'National debt', state: 'we_right', message: 'Your total doesn’t match the Treasury’s page.', received_at: '2026-12-28T10:00:00' })];
  const waiting = [row(), row({ id: '33333333-3333-4333-8333-333333333334', title: 'Example ministry', message: 'We have since paid this bill. The receipt is attached.', sender: 'ministry', received_at: '2026-12-30T10:00:00' })];
  const shown = u.searchParams.get('done') === 'true' ? done : waiting;
  return { setup: { ...READY, server: false }, total: shown.length, mistakes: shown };
}
